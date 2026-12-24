import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import {
  decodeSecretKey,
  decryptEnvelope,
  encryptEnvelope,
  parsePairingInput,
  type BridgeWireMessage,
  type ChampSelectSession,
  type ChatMessage,
  type E2EEnvelope,
  type EmoteWheelSlot,
  type FullStateSnapshot,
  type LobbyState,
  type RecommendedRunePage,
  type RelayControlFrame,
  type RunePage,
} from "@riftlink/shared";
import { createRelayServer, type RelayServerInstance } from "@riftlink/relay";
import { DesktopBridge, detectLanIpv4Addresses } from "../src/bridge-core.js";
import type { BridgeStatusSummary } from "../src/dashboard-ui.js";
import { MockLcuServer } from "../src/mock-lcu.js";

class SimulatedMobileClient {
  private ws: WebSocket;
  private secretKey: Uint8Array;
  private outboundSeq = 1;
  private lastInboundSeq = 0;
  private rpcCounter = 0;

  private readonly wireQueue: BridgeWireMessage[] = [];
  private readonly wireWaiters: Array<{
    predicate: (msg: BridgeWireMessage) => boolean;
    resolve: (msg: BridgeWireMessage) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  private readonly relayControlQueue: RelayControlFrame[] = [];
  private readonly relayWaiters: Array<{
    predicate: (frame: RelayControlFrame) => boolean;
    resolve: (frame: RelayControlFrame) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  private closed = false;
  private readonly closeWaiters: Array<() => void> = [];

  private constructor(ws: WebSocket, secretKey: Uint8Array) {
    this.ws = ws;
    this.secretKey = secretKey;

    ws.on("message", (raw) => {
      const text =
        typeof raw === "string"
          ? raw
          : Buffer.isBuffer(raw)
            ? raw.toString("utf8")
            : Buffer.concat(raw as Buffer[]).toString("utf8");

      const parsed = JSON.parse(text) as RelayControlFrame | E2EEnvelope;

      if (parsed.type === "e2e") {
        let decrypted: BridgeWireMessage;
        try {
          decrypted = decryptEnvelope<BridgeWireMessage>(
            this.secretKey,
            parsed,
            this.lastInboundSeq
          );
          this.lastInboundSeq = parsed.seq;
        } catch {
          return;
        }

        const idx = this.wireWaiters.findIndex((w) => w.predicate(decrypted));
        if (idx !== -1) {
          const [waiter] = this.wireWaiters.splice(idx, 1);
          clearTimeout(waiter.timer);
          waiter.resolve(decrypted);
          return;
        }
        this.wireQueue.push(decrypted);
        return;
      }

      const ctrlIdx = this.relayWaiters.findIndex((w) => w.predicate(parsed));
      if (ctrlIdx !== -1) {
        const [waiter] = this.relayWaiters.splice(ctrlIdx, 1);
        clearTimeout(waiter.timer);
        waiter.resolve(parsed);
        return;
      }
      this.relayControlQueue.push(parsed);
    });

    ws.on("close", () => {
      this.closed = true;
      while (this.closeWaiters.length > 0) {
        this.closeWaiters.shift()!();
      }
    });
  }

  static async connectViaRelay(
    relayUrl: string,
    roomId: string,
    secretKeyBase64Url: string
  ): Promise<SimulatedMobileClient> {
    const ws = new WebSocket(relayUrl);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });

    const client = new SimulatedMobileClient(ws, decodeSecretKey(secretKeyBase64Url));
    ws.send(JSON.stringify({ type: "relay.join", roomId }));
    const joined = await client.waitForRelayFrame((f) => f.type === "relay.joined");
    if (joined.type !== "relay.joined" || !joined.bridgeOnline) {
      throw new Error("Expected bridge to be online when joining relay room");
    }
    return client;
  }

  static async connectViaLan(
    lanWsUrl: string,
    secretKeyBase64Url: string
  ): Promise<SimulatedMobileClient> {
    const ws = new WebSocket(lanWsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });
    return new SimulatedMobileClient(ws, decodeSecretKey(secretKeyBase64Url));
  }

  sendEncrypted(payload: unknown, senderId?: string): void {
    const envelope = encryptEnvelope(
      this.secretKey,
      this.outboundSeq++,
      payload,
      senderId
    );
    this.ws.send(JSON.stringify(envelope));
  }

  waitForRelayFrame(
    predicate: (frame: RelayControlFrame) => boolean,
    timeoutMs = 4000
  ): Promise<RelayControlFrame> {
    const idx = this.relayControlQueue.findIndex(predicate);
    if (idx !== -1) {
      return Promise.resolve(this.relayControlQueue.splice(idx, 1)[0]);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const wIdx = this.relayWaiters.findIndex((w) => w.resolve === resolve);
        if (wIdx !== -1) this.relayWaiters.splice(wIdx, 1);
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for relay control frame`));
      }, timeoutMs);
      this.relayWaiters.push({ predicate, resolve, reject, timer });
    });
  }

  waitForMessage(
    predicate: (msg: BridgeWireMessage) => boolean,
    timeoutMs = 4000
  ): Promise<BridgeWireMessage> {
    const idx = this.wireQueue.findIndex(predicate);
    if (idx !== -1) {
      return Promise.resolve(this.wireQueue.splice(idx, 1)[0]);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const wIdx = this.wireWaiters.findIndex((w) => w.resolve === resolve);
        if (wIdx !== -1) this.wireWaiters.splice(wIdx, 1);
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for E2E wire message`));
      }, timeoutMs);
      this.wireWaiters.push({ predicate, resolve, reject, timer });
    });
  }

  async authenticate(
    deviceId: string,
    deviceName: string
  ): Promise<{
    deviceToken: string;
    bridgeName: string;
    snapshot: FullStateSnapshot;
    lanUrls?: string[];
  }> {
    this.sendEncrypted(
      {
        kind: "auth.hello",
        deviceId,
        deviceName,
      },
      deviceId
    );

    const msg = await this.waitForMessage((m) => m.kind === "auth.ok");
    if (msg.kind !== "auth.ok") {
      throw new Error(`Expected auth.ok, got ${msg.kind}`);
    }
    return {
      deviceToken: msg.deviceToken,
      bridgeName: msg.bridgeName,
      snapshot: msg.snapshot,
      ...(msg.lanUrls ? { lanUrls: msg.lanUrls } : {}),
    };
  }

  async rpc<T = unknown>(
    method: string,
    params?: Record<string, unknown>,
    senderId?: string
  ): Promise<T> {
    const id = `rpc-${++this.rpcCounter}`;
    this.sendEncrypted(
      {
        kind: "rpc.req",
        id,
        method,
        ...(params ? { params } : {}),
      },
      senderId
    );

    const res = await this.waitForMessage(
      (m) => m.kind === "rpc.res" && m.id === id
    );
    if (res.kind !== "rpc.res") {
      throw new Error(`Unexpected response kind: ${res.kind}`);
    }
    if (!res.ok) {
      throw new Error(`RPC '${method}' failed: ${res.error ?? "unknown error"}`);
    }
    return res.data as T;
  }

  waitForClose(timeoutMs = 3000): Promise<void> {
    if (this.closed) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Timed out waiting for mobile socket close`)),
        timeoutMs
      );
      this.closeWaiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  async close(): Promise<void> {
    if (this.closed || this.ws.readyState === WebSocket.CLOSED) return;
    const closing = this.waitForClose(2000).catch(() => {});
    this.ws.close();
    await closing;
  }
}

describe("DesktopBridge + RelayServer + MockLcuServer End-to-End", () => {
  let relay: RelayServerInstance | null = null;
  let bridge: DesktopBridge | null = null;
  const openMobiles: SimulatedMobileClient[] = [];

  afterEach(async () => {
    while (openMobiles.length > 0) {
      await openMobiles.pop()!.close();
    }
    if (bridge) {
      await bridge.stop();
      bridge = null;
    }
    if (relay) {
      await relay.close();
      relay = null;
    }
  });

  async function startFullStack() {
    relay = await createRelayServer({ port: 0, host: "127.0.0.1" });
    bridge = new DesktopBridge({
      bridgeName: "QA-BattleStation",
      lanPort: 0,
      relayUrl: relay.wsUrl,
      mockLcu: true,
      disableConfigPersistence: true,
    });
    await bridge.start();

    // Wait for bridge to complete relay.register -> relay.registered
    await vi.waitFor(() => {
      expect(bridge!.getStatus().relayConnected).toBe(true);
    });

    return { relay, bridge };
  }

  it("exercises full E2EE Relay workflow: pairing URL #key=, auth snapshot, on-PC Auto-Accept, all RPCs, and direct LAN", async () => {
    const { bridge } = await startFullStack();
    const mockLcu = bridge.getMockLcu()!;
    expect(mockLcu).not.toBeNull();

    // 1. Verify compact Universal Pairing URL & #k= hash extraction
    const pairingUrl = bridge.getPairingUrl();
    expect(pairingUrl).toContain("#k=");
    const parsedPairing = parsePairingInput(pairingUrl);
    expect(parsedPairing.roomId).toBe(bridge.getStatus().roomId);
    expect(parsedPairing.pairingCode).toBe(bridge.getStatus().pairingCode);
    expect(parsedPairing.relayUrl).toBe(relay!.wsUrl);
    expect(parsedPairing.lanUrls.length).toBeGreaterThan(0);

    // 2. Connect simulated E2EE Mobile over Cloud Relay
    const mobile = await SimulatedMobileClient.connectViaRelay(
      parsedPairing.relayUrl!,
      parsedPairing.roomId,
      parsedPairing.secretKeyBase64Url
    );
    openMobiles.push(mobile);

    const auth = await mobile.authenticate("mobile-relay-1", "Pixel 9 Pro");
    expect(auth.bridgeName).toBe("QA-BattleStation");
    expect(auth.deviceToken.length).toBeGreaterThan(10);
    expect(auth.snapshot.lcuConnected).toBe(true);
    expect(auth.snapshot.isMockLcu).toBe(true);
    expect(auth.snapshot.summoner?.gameName).toBe("HextechPilot");
    expect(auth.snapshot.ranked?.highestRankedEntry?.tier).toBe("DIAMOND");
    expect(auth.snapshot.matchHistory).toHaveLength(20);
    expect(auth.snapshot.queues.length).toBeGreaterThanOrEqual(5);
    expect(auth.snapshot.friends.length).toBeGreaterThanOrEqual(5);

    // 3. On-PC Auto-Accept Engine: enable auto-accept (delayMs: 20), trigger ReadyCheck,
    //    verify Bridge automatically accepts & streams WAMP events into ChampSelect!
    const autoAcceptSettings = await mobile.rpc<{
      autoAccept: boolean;
      autoAcceptDelayMs: number;
    }>("settings.setAutoAccept", { enabled: true, delayMs: 20 }, "mobile-relay-1");
    expect(autoAcceptSettings).toMatchObject({
      autoAccept: true,
      autoAcceptDelayMs: 20,
    });

    const csPhaseEventPromise = mobile.waitForMessage(
      (m) =>
        m.kind === "lcu.event" &&
        m.event.uri === "/lol-gameflow/v1/gameflow-phase" &&
        m.event.data === "ChampSelect"
    );
    const csSessionEventPromise = mobile.waitForMessage(
      (m) =>
        m.kind === "lcu.event" &&
        m.event.uri === "/lol-champ-select/v1/session" &&
        m.event.eventType === "Create"
    );

    mockLcu.triggerReadyCheck();

    const csPhaseMsg = await csPhaseEventPromise;
    expect(csPhaseMsg.kind).toBe("lcu.event");
    const csSessionMsg = await csSessionEventPromise;
    expect(csSessionMsg.kind).toBe("lcu.event");
    expect(mockLcu.getPhase()).toBe("ChampSelect");

    // 4. Champ Select RPCs over encrypted E2EE frames:
    //    hoverChampion -> completeAction (ban 101 -> pick 201 -> skin carousel populated!)
    //    updateMySelection (spells/skin/ward) -> swap (pickOrder & position) -> reportPlayer
    await mobile.rpc(
      "champSelect.hoverChampion",
      { actionId: 101, championId: 777 },
      "mobile-relay-1"
    );
    await mobile.rpc(
      "champSelect.completeAction",
      { actionId: 101 },
      "mobile-relay-1"
    );

    await mobile.rpc(
      "champSelect.hoverChampion",
      { actionId: 201, championId: 103 },
      "mobile-relay-1"
    );
    await mobile.rpc(
      "champSelect.completeAction",
      { actionId: 201, championId: 103 },
      "mobile-relay-1"
    );

    const snapAfterLock = await mobile.rpc<FullStateSnapshot>(
      "sync.fullState",
      undefined,
      "mobile-relay-1"
    );
    expect(snapAfterLock.skinCarousel.length).toBeGreaterThanOrEqual(2);
    expect(snapAfterLock.skinCarousel[0].championId).toBe(103);

    await mobile.rpc(
      "champSelect.updateMySelection",
      {
        spell1Id: 4,
        spell2Id: 12,
        selectedSkinId: 103001,
        wardSkinId: 194,
      },
      "mobile-relay-1"
    );

    // Trigger & exercise pick-order swap + position swap
    const pickOrderSwap = mockLcu.triggerIncomingSwapRequest("pickOrder", 0)!;
    expect(pickOrderSwap.state).toBe("RECEIVED");
    await mobile.rpc(
      "champSelect.swap",
      { kind: "pickOrder", id: pickOrderSwap.id, action: "accept" },
      "mobile-relay-1"
    );

    const posSwap = mockLcu.triggerIncomingSwapRequest("position", 0)!;
    await mobile.rpc(
      "champSelect.swap",
      { kind: "position", id: posSwap.id, action: "accept" },
      "mobile-relay-1"
    );

    const snapAfterSwap = await mobile.rpc<FullStateSnapshot>(
      "sync.fullState",
      undefined,
      "mobile-relay-1"
    );
    const localCell = snapAfterSwap.champSelect!.myTeam.find(
      (m) => m.cellId === snapAfterSwap.champSelect!.localPlayerCellId
    )!;
    expect(localCell.spell2Id).toBe(12);
    expect(localCell.selectedSkinId).toBe(103001);
    expect(localCell.wardSkinId).toBe(194);
    // Swapped from middle with cell 0 (top)
    expect(localCell.assignedPosition).toBe("top");

    // Report player in Champ Select
    await mobile.rpc(
      "champSelect.reportPlayer",
      {
        offendedSummonerId: 3010,
        categories: ["VERBAL_ABUSE", "REFUSING_TO_PLAY_POSITION"],
        comment: "Threatened to troll pick",
        gameId: snapAfterSwap.champSelect!.gameId,
      },
      "mobile-relay-1"
    );
    const reports = mockLcu.getReportedPlayers();
    expect(reports).toHaveLength(1);
    expect(reports[0].offendedSummonerId).toBe(3010);
    expect(reports[0].categories).toContain("VERBAL_ABUSE");

    // 5. Runes RPCs: runes.getRecommended & runes.savePage
    const recommended = await mobile.rpc<RecommendedRunePage[]>(
      "runes.getRecommended",
      { championId: 103, position: "MIDDLE", mapId: 11 },
      "mobile-relay-1"
    );
    expect(recommended).toHaveLength(3);
    expect(recommended[0].primaryPerkStyleId).toBeGreaterThan(0);

    const savedRunePage = await mobile.rpc<RunePage>(
      "runes.savePage",
      {
        name: "RiftLink E2E Ahri",
        primaryStyleId: recommended[0].primaryPerkStyleId,
        subStyleId: recommended[0].secondaryPerkStyleId,
        selectedPerkIds: recommended[0].perks,
        current: true,
      },
      "mobile-relay-1"
    );
    expect(savedRunePage.name).toBe("RiftLink E2E Ahri");
    expect(savedRunePage.current).toBe(true);

    // 6. Cosmetics RPCs: cosmetics.setWardSkin & cosmetics.setEmoteWheel
    const wardRes = await mobile.rpc<{ equippedWardSkinId: number }>(
      "cosmetics.setWardSkin",
      { wardSkinId: 74 },
      "mobile-relay-1"
    );
    expect(wardRes.equippedWardSkinId).toBe(74);

    const emoteRes = await mobile.rpc<{
      emoteWheel: Record<EmoteWheelSlot, number | null>;
    }>(
      "cosmetics.setEmoteWheel",
      {
        wheel: {
          CENTER: 3010,
          TOP: 3005,
          VICTORY: 3002,
        },
      },
      "mobile-relay-1"
    );
    expect(emoteRes.emoteWheel.CENTER).toBe(3010);
    expect(emoteRes.emoteWheel.TOP).toBe(3005);
    expect(emoteRes.emoteWheel.VICTORY).toBe(3002);

    // 7. Lobby RPCs: create -> setPositions -> invite -> incoming invite respondInvite -> promote -> kick
    mockLcu.resetToNone();

    const createdLobby = await mobile.rpc<LobbyState>(
      "lobby.create",
      { queueId: 420 },
      "mobile-relay-1"
    );
    expect(createdLobby.gameConfig.queueId).toBe(420);

    await mobile.rpc(
      "lobby.setPositions",
      { firstPreference: "BOTTOM", secondPreference: "MIDDLE" },
      "mobile-relay-1"
    );
    await mobile.rpc(
      "lobby.invite",
      { toSummonerId: 3001 },
      "mobile-relay-1"
    );

    const snapAfterInvite = await mobile.rpc<FullStateSnapshot>(
      "sync.fullState",
      undefined,
      "mobile-relay-1"
    );
    expect(snapAfterInvite.lobby?.localMember.firstPositionPreference).toBe("BOTTOM");
    expect(
      snapAfterInvite.lobby?.invitations.some((inv) => inv.toSummonerId === 3001)
    ).toBe(true);

    // Incoming party invite -> accept via lobby.respondInvite -> puts ShadowBlade (3001) & local (1001) in party
    const incomingInv = mockLcu.triggerIncomingPartyInvite("ShadowBlade", 420);
    await mobile.rpc(
      "lobby.respondInvite",
      { invitationId: incomingInv.invitationId, accept: true },
      "mobile-relay-1"
    );

    // Promote local player (1001) then kick ShadowBlade (3001)
    await mobile.rpc(
      "lobby.promote",
      { summonerId: 1001 },
      "mobile-relay-1"
    );
    const snapAfterPromote = await mobile.rpc<FullStateSnapshot>(
      "sync.fullState",
      undefined,
      "mobile-relay-1"
    );
    expect(snapAfterPromote.lobby?.localMember.isLeader).toBe(true);
    expect(snapAfterPromote.lobby?.members).toHaveLength(2);

    await mobile.rpc(
      "lobby.kick",
      { summonerId: 3001 },
      "mobile-relay-1"
    );
    const snapAfterKick = await mobile.rpc<FullStateSnapshot>(
      "sync.fullState",
      undefined,
      "mobile-relay-1"
    );
    expect(snapAfterKick.lobby?.members).toHaveLength(1);
    expect(snapAfterKick.lobby?.members[0].summonerId).toBe(1001);

    // 8. Social RPCs: sendMessage, sendFriendRequest, blockPlayer, unblockPlayer
    const sentDm = await mobile.rpc<ChatMessage>(
      "social.sendMessage",
      {
        conversationId: "friend-shadowblade@na1.pvp.net",
        body: "Queueing up from my phone!",
      },
      "mobile-relay-1"
    );
    expect(sentDm.body).toBe("Queueing up from my phone!");

    await mobile.rpc(
      "social.sendFriendRequest",
      { gameName: "FakerFan", tagLine: "KR1" },
      "mobile-relay-1"
    );
    await mobile.rpc(
      "social.blockPlayer",
      { id: "friend-arcanejinx@na1.pvp.net" },
      "mobile-relay-1"
    );

    const snapAfterBlock = await mobile.rpc<FullStateSnapshot>(
      "sync.fullState",
      undefined,
      "mobile-relay-1"
    );
    expect(
      snapAfterBlock.friendRequests.some((r) => r.gameName === "FakerFan")
    ).toBe(true);
    expect(
      snapAfterBlock.blockedPlayers.some(
        (b) => b.id === "friend-arcanejinx@na1.pvp.net"
      )
    ).toBe(true);

    await mobile.rpc(
      "social.unblockPlayer",
      { id: "friend-arcanejinx@na1.pvp.net" },
      "mobile-relay-1"
    );
    const snapAfterUnblock = await mobile.rpc<FullStateSnapshot>(
      "sync.fullState",
      undefined,
      "mobile-relay-1"
    );
    expect(
      snapAfterUnblock.blockedPlayers.some(
        (b) => b.id === "friend-arcanejinx@na1.pvp.net"
      )
    ).toBe(false);

    // 9. bridge.setLeagueInstallDir updates bridge config & status
    const updatedSettings = await mobile.rpc<{ leagueInstallDir?: string }>(
      "bridge.setLeagueInstallDir",
      { installDir: "D:\\Games\\League of Legends" },
      "mobile-relay-1"
    );
    expect(updatedSettings.leagueInstallDir).toBe("D:\\Games\\League of Legends");
    expect(bridge.getStatus().settings.leagueInstallDir).toBe(
      "D:\\Games\\League of Legends"
    );

    // 10. Direct LAN E2EE WebSocket connection also works simultaneously
    const lanMobile = await SimulatedMobileClient.connectViaLan(
      `ws://127.0.0.1:${bridge.getLanPort()}/ws`,
      parsedPairing.secretKeyBase64Url
    );
    openMobiles.push(lanMobile);

    const lanAuth = await lanMobile.authenticate("mobile-lan-1", "iPhone 16 Pro");
    expect(lanAuth.bridgeName).toBe("QA-BattleStation");
    expect(lanAuth.snapshot.lcuConnected).toBe(true);
    expect(lanAuth.snapshot.settings.leagueInstallDir).toBe(
      "D:\\Games\\League of Legends"
    );

    // Ping/Pong over direct LAN E2EE
    lanMobile.sendEncrypted({ kind: "ping", ts: 424242 });
    const pong = await lanMobile.waitForMessage((m) => m.kind === "pong");
    expect(pong).toEqual({ kind: "pong", ts: 424242 });

    // Real-time event broadcast reaches LAN peer too
    const lanLobbyEvent = lanMobile.waitForMessage(
      (m) =>
        m.kind === "lcu.event" &&
        m.event.uri === "/lol-lobby/v2/lobby" &&
        (m.event.data as LobbyState)?.gameConfig?.queueId === 450
    );
    await lanMobile.rpc("lobby.create", { queueId: 450 });
    await lanLobbyEvent;
  });

  it("serves Companion Dashboard HTTP endpoints (/, /api/status, /api/qr.svg) and revokes paired devices on POST /api/rotate-session", async () => {
    const { bridge } = await startFullStack();
    const dashboardUrl = bridge.getDashboardUrl();
    const initialStatus = bridge.getStatus();

    // Connect a LAN mobile device so we can verify pairedDevices + revocation on session rotate
    const lanMobile = await SimulatedMobileClient.connectViaLan(
      `ws://127.0.0.1:${bridge.getLanPort()}/ws`,
      bridge.getSessionCredentials().secretKeyBase64Url
    );
    openMobiles.push(lanMobile);
    await lanMobile.authenticate("mobile-revoke-1", "iPad Mini");

    // GET /
    const htmlRes = await fetch(`${dashboardUrl}/`);
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get("content-type")).toContain("text/html");
    const html = await htmlRes.text();
    expect(html).toContain("QA-BattleStation");
    expect(html).toContain("Copy Pairing Link");
    expect(html).toContain("End-to-end encrypted &amp; private");
    expect(html).toContain("Auto-Accept Matches");
    expect(html).toContain("Advanced Options");
    // Consumer-friendly UI must not leak raw technical jargon
    expect(html).not.toContain("Hop 1");
    expect(html).not.toContain("PowerShell");
    expect(html).not.toContain("WMIC");

    // GET /api/status
    const statusRes = await fetch(`${dashboardUrl}/api/status`);
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as BridgeStatusSummary;
    expect(statusJson.bridgeName).toBe("QA-BattleStation");
    expect(statusJson.lcuConnected).toBe(true);
    expect(statusJson.isMockLcu).toBe(true);
    expect(statusJson.pairedDevices).toHaveLength(1);
    expect(statusJson.pairedDevices[0].deviceName).toBe("iPad Mini");

    // GET /api/qr.svg — high-contrast #000000 on #FFFFFF with quiet zone margin=4 and width=360
    const qrRes = await fetch(`${dashboardUrl}/api/qr.svg`);
    expect(qrRes.status).toBe(200);
    expect(qrRes.headers.get("content-type")).toContain("image/svg+xml");
    const svg = await qrRes.text();
    expect(svg).toContain("<svg");
    expect(svg.toLowerCase()).toContain("#ffffff");
    expect(svg.toLowerCase()).toContain("#000000");
    expect(svg).toContain('width="360"');
    // Quiet zone margin=4 means paths start at coordinate >= 4 (not 2)
    expect(svg).toMatch(/M4\s/);

    // POST /api/rotate-session -> revokes paired devices, sends auth.revoked, rotates room/code/key
    const revokedPromise = lanMobile.waitForMessage((m) => m.kind === "auth.revoked");
    const closedPromise = lanMobile.waitForClose();

    const rotateRes = await fetch(`${dashboardUrl}/api/rotate-session`, {
      method: "POST",
    });
    expect(rotateRes.status).toBe(200);
    const rotateJson = (await rotateRes.json()) as {
      ok: boolean;
      status: BridgeStatusSummary;
    };
    expect(rotateJson.ok).toBe(true);
    expect(rotateJson.status.roomId).not.toBe(initialStatus.roomId);
    expect(rotateJson.status.pairedDevices).toHaveLength(0);
    expect(rotateJson.status.connectedLanPeers).toBe(0);

    const revokedMsg = await revokedPromise;
    expect(revokedMsg.kind).toBe("auth.revoked");
    await closedPromise;

    // Bridge re-registers on Relay with the new roomId
    await vi.waitFor(() => {
      expect(bridge.getStatus().relayConnected).toBe(true);
    });
  });

  it("automatically pushes state.snapshot to an already-connected mobile peer when LCU connects AFTER pairing", async () => {
    bridge = new DesktopBridge({
      bridgeName: "LateLcuBridge",
      lanPort: 0,
      mockLcu: false,
      disableConfigPersistence: true,
      enableTunnel: false,
      customLockfilePath: "/nonexistent/riftlink-no-lockfile",
    });
    await bridge.start();

    // Compact pairing URL without relay is ultra-short (< 135 chars)
    const compactUrl = bridge.getPairingUrl();
    expect(compactUrl).toContain("#k=");
    expect(compactUrl.length).toBeLessThan(135);
    expect(bridge.getLanWsUrls()).toHaveLength(1);

    // Mobile connects & authenticates BEFORE League Client is running
    const lanMobile = await SimulatedMobileClient.connectViaLan(
      `ws://127.0.0.1:${bridge.getLanPort()}/ws`,
      bridge.getSessionCredentials().secretKeyBase64Url
    );
    openMobiles.push(lanMobile);

    const auth = await lanMobile.authenticate("mobile-early-1", "Galaxy S25");
    expect(auth.snapshot.lcuConnected).toBe(false);
    expect(auth.snapshot.summoner).toBeNull();

    // Listen for automatic state.snapshot push (without phone issuing sync.fullState!)
    const snapshotPushPromise = lanMobile.waitForMessage(
      (m) => m.kind === "state.snapshot" && m.snapshot.lcuConnected === true
    );

    // Now League (Mock LCU) starts and connects AFTER the phone is already paired!
    await bridge.toggleMockLcu(true);

    const pushedMsg = await snapshotPushPromise;
    expect(pushedMsg.kind).toBe("state.snapshot");
    if (pushedMsg.kind === "state.snapshot") {
      expect(pushedMsg.snapshot.lcuConnected).toBe(true);
      expect(pushedMsg.snapshot.summoner?.gameName).toBe("HextechPilot");
      expect(pushedMsg.snapshot.ranked?.highestRankedEntry?.tier).toBe("DIAMOND");
      expect(pushedMsg.snapshot.matchHistory.length).toBeGreaterThan(0);
      expect(pushedMsg.snapshot.queues.length).toBeGreaterThan(0);
      expect(pushedMsg.snapshot.friends.length).toBeGreaterThan(0);
    }
  });

  it("filters out VirtualBox and WSL/Hyper-V virtual interfaces when a real LAN IP exists", () => {
    const spy = vi.spyOn(os, "networkInterfaces").mockReturnValue({
      "vEthernet (WSL)": [
        {
          address: "172.24.16.1",
          netmask: "255.255.240.0",
          family: "IPv4",
          mac: "00:15:5d:00:00:01",
          internal: false,
          cidr: "172.24.16.1/20",
        },
      ],
      "VirtualBox Host-Only Network": [
        {
          address: "192.168.56.1",
          netmask: "255.255.255.0",
          family: "IPv4",
          mac: "0a:00:27:00:00:00",
          internal: false,
          cidr: "192.168.56.1/24",
        },
      ],
      "Wi-Fi": [
        {
          address: "192.168.1.42",
          netmask: "255.255.255.0",
          family: "IPv4",
          mac: "aa:bb:cc:dd:ee:ff",
          internal: false,
          cidr: "192.168.1.42/24",
        },
      ],
    });

    try {
      const ips = detectLanIpv4Addresses();
      expect(ips).toEqual(["192.168.1.42"]);
    } finally {
      spy.mockRestore();
    }
  });

  it("automatically recovers when lockfile is created before LCU HTTPS port binds and syncs both Web Tab and Mobile", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "riftlink-latebind-"));
    const lockfilePath = path.join(tmpDir, "lockfile");

    // Reserve a free ephemeral port, then close it so we know a port that is currently NOT listening
    const probeSrv = net.createServer();
    await new Promise<void>((resolve) => probeSrv.listen(0, "127.0.0.1", resolve));
    const reservedPort = (probeSrv.address() as net.AddressInfo).port;
    await new Promise<void>((resolve) => probeSrv.close(() => resolve()));

    const password = "late-bind-password-123";

    // Write lockfile BEFORE League HTTPS server binds (reproduces real Windows League startup!)
    fs.writeFileSync(
      lockfilePath,
      `LeagueClient:5555:${reservedPort}:${password}:https`,
      "utf8"
    );

    bridge = new DesktopBridge({
      bridgeName: "LateBindTestPC",
      lanPort: 0,
      mockLcu: false,
      disableConfigPersistence: true,
      enableTunnel: false,
      customLockfilePath: lockfilePath,
      discoveryPollIntervalMs: 80,
    });

    let lateMockLcu: MockLcuServer | null = null;
    try {
      await bridge.start();

      // Connect mobile while lockfile exists on disk but LCU HTTPS server is NOT listening yet
      const lanMobile = await SimulatedMobileClient.connectViaLan(
        `ws://127.0.0.1:${bridge.getLanPort()}/ws`,
        bridge.getSessionCredentials().secretKeyBase64Url
      );
      openMobiles.push(lanMobile);

      const auth = await lanMobile.authenticate("mobile-late-1", "Pixel 9");
      expect(auth.snapshot.lcuConnected).toBe(false);

      // Wait a couple of watcher ticks so initial connect fails on the dead port
      await new Promise((r) => setTimeout(r, 220));
      expect(bridge.isLcuConnected()).toBe(false);

      // Prepare to receive automatic snapshot push once League finishes booting on that exact port
      const snapshotPushPromise = lanMobile.waitForMessage(
        (m) => m.kind === "state.snapshot" && m.snapshot.lcuConnected === true,
        5000
      );

      // Now bind MockLcuServer on the SAME port & password (same credentials — "found" won't re-fire!)
      lateMockLcu = new MockLcuServer({ port: reservedPort, password });
      await lateMockLcu.start();

      // DesktopBridge's poll retry must connect automatically and push full snapshot!
      const pushed = await snapshotPushPromise;
      expect(pushed.kind).toBe("state.snapshot");
      if (pushed.kind === "state.snapshot") {
        expect(pushed.snapshot.lcuConnected).toBe(true);
        expect(pushed.snapshot.summoner?.gameName).toBe("HextechPilot");
      }

      // Desktop Web Tab /api/status must also immediately report connected + summonerName
      const statusRes = await fetch(`${bridge.getDashboardUrl()}/api/status`);
      const statusJson = (await statusRes.json()) as BridgeStatusSummary;
      expect(statusJson.lcuConnected).toBe(true);
      expect(statusJson.summonerName).toBe("HextechPilot#NA1");

      // Test on-demand POST /api/lcu/reconnect endpoint as well
      const reconnectRes = await fetch(`${bridge.getDashboardUrl()}/api/lcu/reconnect`, {
        method: "POST",
      });
      expect(reconnectRes.status).toBe(200);
      const reconnectJson = (await reconnectRes.json()) as { ok: boolean; lcuConnected: boolean };
      expect(reconnectJson.ok).toBe(true);
      expect(reconnectJson.lcuConnected).toBe(true);
    } finally {
      if (lateMockLcu) {
        await lateMockLcu.stop();
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("sends fast auth.ok within authSnapshotTimeoutMs even when LCU snapshot hydration is slow, then pushes full state.snapshot", async () => {
    bridge = new DesktopBridge({
      bridgeName: "FastAuthPC",
      lanPort: 0,
      mockLcu: true,
      disableConfigPersistence: true,
      enableTunnel: false,
      authSnapshotTimeoutMs: 120,
    });
    await bridge.start();

    // Artificially delay getFullStateSnapshot to simulate slow Riot Match History servers
    const origGetSnap = bridge.getFullStateSnapshot.bind(bridge);
    const slowSpy = vi
      .spyOn(bridge, "getFullStateSnapshot")
      .mockImplementation(async () => {
        await new Promise((r) => setTimeout(r, 450));
        return origGetSnap();
      });

    try {
      const mobile = await SimulatedMobileClient.connectViaLan(
        `ws://127.0.0.1:${bridge.getLanPort()}/ws`,
        bridge.getSessionCredentials().secretKeyBase64Url
      );
      openMobiles.push(mobile);

      const followUpSnapshotPromise = mobile.waitForMessage(
        (m) => m.kind === "state.snapshot" && m.snapshot.summoner?.gameName === "HextechPilot",
        3000
      );

      const t0 = Date.now();
      const auth = await mobile.authenticate("fast-auth-dev", "Pixel 9");
      const elapsed = Date.now() - t0;

      // Must complete auth.ok quickly (~120ms), well before the 450ms slow snapshot resolves
      expect(elapsed).toBeLessThan(380);
      expect(auth.snapshot.lcuConnected).toBe(true);
      expect(auth.lanUrls?.length).toBeGreaterThanOrEqual(1);

      // And full hydrated snapshot arrives right after via state.snapshot
      const followUp = await followUpSnapshotPromise;
      expect(followUp.kind).toBe("state.snapshot");
    } finally {
      slowSpy.mockRestore();
    }
  });

  it("supports creating a Practice Tool custom lobby (queueId=-1) and launching directly into Champ Select", async () => {
    const { bridge: activeBridge } = await startFullStack();

    const mobile = await SimulatedMobileClient.connectViaLan(
      `ws://127.0.0.1:${activeBridge.getLanPort()}/ws`,
      activeBridge.getSessionCredentials().secretKeyBase64Url
    );
    openMobiles.push(mobile);

    await mobile.authenticate("practice-dev-1", "iPhone 16");

    // Create Practice Tool lobby via queueId = -1
    const practiceLobby = await mobile.rpc<LobbyState>("lobby.create", {
      queueId: -1,
    });
    expect(practiceLobby.gameConfig.isCustom).toBe(true);
    expect(practiceLobby.gameConfig.gameMode).toBe("PRACTICETOOL");
    expect(practiceLobby.gameConfig.mapId).toBe(11);

    // Start Practice Tool -> calls /lol-lobby/v1/lobby/custom/start-champ-select -> ChampSelect
    const csPhaseEvent = mobile.waitForMessage(
      (m) =>
        m.kind === "lcu.event" &&
        m.event.uri === "/lol-gameflow/v1/gameflow-phase" &&
        m.event.data === "ChampSelect"
    );
    await mobile.rpc("lobby.startQueue");
    await csPhaseEvent;
  });

  it("detects League automatically when phone connects FIRST and League opens AFTER without restarting bridge", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "riftlink-openafter-"));
    const lockfilePath = path.join(tmpDir, "lockfile");

    bridge = new DesktopBridge({
      bridgeName: "OpenAfterPC",
      lanPort: 0,
      mockLcu: false,
      disableConfigPersistence: true,
      enableTunnel: false,
      customLockfilePath: lockfilePath,
      discoveryPollIntervalMs: 60_000, // relies on fs.watch instant trigger!
    });

    let laterMockLcu: MockLcuServer | null = null;
    try {
      await bridge.start();

      // 1. Phone connects while League is NOT open yet
      const mobile = await SimulatedMobileClient.connectViaLan(
        `ws://127.0.0.1:${bridge.getLanPort()}/ws`,
        bridge.getSessionCredentials().secretKeyBase64Url
      );
      openMobiles.push(mobile);

      const auth = await mobile.authenticate("open-after-dev", "Android Phone");
      expect(auth.snapshot.lcuConnected).toBe(false);

      // 2. Listen for automatic state.snapshot when League opens later
      const snapshotPromise = mobile.waitForMessage(
        (m) => m.kind === "state.snapshot" && m.snapshot.lcuConnected === true,
        4000
      );

      // 3. Open League AFTER phone is already connected (no bridge restart!)
      laterMockLcu = new MockLcuServer();
      const started = await laterMockLcu.start();
      fs.writeFileSync(
        lockfilePath,
        `LeagueClient:${started.pid}:${started.port}:${started.password}:https`,
        "utf8"
      );

      const snapMsg = await snapshotPromise;
      expect(snapMsg.kind).toBe("state.snapshot");
      if (snapMsg.kind === "state.snapshot") {
        expect(snapMsg.snapshot.summoner?.gameName).toBe("HextechPilot");
        expect(snapMsg.snapshot.queues.length).toBeGreaterThan(0);
      }

      const webStatus = (await (
        await fetch(`${bridge.getDashboardUrl()}/api/status`)
      ).json()) as BridgeStatusSummary;
      expect(webStatus.lcuConnected).toBe(true);
      expect(webStatus.summonerName).toBe("HextechPilot#NA1");
    } finally {
      if (laterMockLcu) {
        await laterMockLcu.stop();
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("creates Practice Tool (spectatorPolicy NotAllowed) & Custom 5v5 lobbies, manages teams & AI bots, and launches Champ Select", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "riftlink-custom-"));
    const lockfilePath = path.join(tmpDir, "lockfile");
    const strictMock = new MockLcuServer({
      strictPracticeToolSpectatorPolicy: true,
    });
    const started = await strictMock.start();
    fs.writeFileSync(
      lockfilePath,
      `LeagueClient:${started.pid}:${started.port}:${started.password}:https`,
      "utf8"
    );

    bridge = new DesktopBridge({
      bridgeName: "CustomLobbyPC",
      lanPort: 0,
      mockLcu: false,
      disableConfigPersistence: true,
      enableTunnel: false,
      customLockfilePath: lockfilePath,
    });

    try {
      await bridge.start();
      await vi.waitFor(() => {
        expect(bridge!.getStatus().lcuConnected).toBe(true);
      });

      const mobile = await SimulatedMobileClient.connectViaLan(
        `ws://127.0.0.1:${bridge.getLanPort()}/ws`,
        bridge.getSessionCredentials().secretKeyBase64Url
      );
      openMobiles.push(mobile);
      await mobile.authenticate("custom-dev-1", "Pixel 9");

      // 1. Practice Tool succeeds even under strict LCU spectatorPolicy enforcement
      const ptLobby = await mobile.rpc<{
        gameConfig: { isCustom: boolean; gameMode: string };
      }>("lobby.create", { queueId: -1 }, "custom-dev-1");
      expect(ptLobby.gameConfig.isCustom).toBe(true);
      expect(ptLobby.gameConfig.gameMode).toBe("PRACTICETOOL");

      // 2. Create Custom 5v5 Classic lobby
      const customLobby = await mobile.rpc<{
        gameConfig: {
          isCustom: boolean;
          gameMode: string;
          customTeam100?: Array<{ summonerId: number; isBot?: boolean }>;
          customTeam200?: Array<{ summonerId: number; isBot?: boolean }>;
        };
      }>(
        "lobby.createCustom",
        { mode: "CLASSIC", mapId: 11, pickModeId: 1, teamSize: 5 },
        "custom-dev-1"
      );
      expect(customLobby.gameConfig.isCustom).toBe(true);
      expect(customLobby.gameConfig.gameMode).toBe("CLASSIC");
      expect(customLobby.gameConfig.customTeam100?.length).toBe(1);

      // 3. Fetch available bots
      const availBots = await mobile.rpc<Array<{ id: number; name: string }>>(
        "lobby.getAvailableBots",
        undefined,
        "custom-dev-1"
      );
      expect(availBots.length).toBeGreaterThanOrEqual(5);

      // 4. Add AI bot to Red Team (200) & switch local player to Red Team
      await mobile.rpc(
        "lobby.addCustomBot",
        { championId: 103, botDifficulty: "MEDIUM", teamId: "200" },
        "custom-dev-1"
      );
      await mobile.rpc("lobby.switchCustomTeam", undefined, "custom-dev-1");

      const snapWithBot = await mobile.rpc<FullStateSnapshot>(
        "sync.fullState",
        undefined,
        "custom-dev-1"
      );
      const redTeam = snapWithBot.lobby?.gameConfig.customTeam200 ?? [];
      expect(redTeam.some((m) => m.isBot && m.botChampionId === 103)).toBe(true);
      expect(snapWithBot.lobby?.localMember.teamId).toBe(200);

      // 5. Remove the AI bot cleanly
      const botEntry = redTeam.find((m) => m.isBot && m.botChampionId === 103)!;
      await mobile.rpc(
        "lobby.removeCustomBot",
        { botId: botEntry.botId ?? "", championId: 103, teamId: "200" },
        "custom-dev-1"
      );

      const snapAfterRemove = await mobile.rpc<FullStateSnapshot>(
        "sync.fullState",
        undefined,
        "custom-dev-1"
      );
      expect(
        (snapAfterRemove.lobby?.gameConfig.customTeam200 ?? []).some(
          (m) => m.isBot
        )
      ).toBe(false);

      // 6. Launch Custom Game into Champion Select
      const csEvent = mobile.waitForMessage(
        (m) =>
          m.kind === "lcu.event" &&
          m.event.uri === "/lol-gameflow/v1/gameflow-phase" &&
          m.event.data === "ChampSelect"
      );
      await mobile.rpc("lobby.startCustomChampSelect", undefined, "custom-dev-1");
      await csEvent;
    } finally {
      await strictMock.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
