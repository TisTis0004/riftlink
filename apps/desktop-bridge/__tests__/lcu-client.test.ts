import http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import type {
  ChampSelectSession,
  ChatMessage,
  LobbyState,
  ReadyCheckState,
  RunePage,
  SearchState,
  WampEventPayload,
} from "@riftlink/shared";
import { discoverLcuCredentials } from "../src/discovery.js";
import {
  LcuClient,
  LcuHttpError,
  normalizeRecommendedRunePagesPayload,
  resolveLocalChampSelectAction,
} from "../src/lcu-client.js";
import { MockLcuServer } from "../src/mock-lcu.js";

function createEventCollector(client: LcuClient) {
  const events: WampEventPayload[] = [];
  const waiters: Array<{
    predicate: (e: WampEventPayload) => boolean;
    resolve: (e: WampEventPayload) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  client.on("event", (event: WampEventPayload) => {
    const idx = waiters.findIndex((w) => w.predicate(event));
    if (idx !== -1) {
      const [waiter] = waiters.splice(idx, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(event);
      return;
    }
    events.push(event);
  });

  function waitForEvent(
    predicate: (e: WampEventPayload) => boolean,
    timeoutMs = 3000
  ): Promise<WampEventPayload> {
    const existingIdx = events.findIndex(predicate);
    if (existingIdx !== -1) {
      const [found] = events.splice(existingIdx, 1);
      return Promise.resolve(found);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = waiters.findIndex((w) => w.resolve === resolve);
        if (idx !== -1) waiters.splice(idx, 1);
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for LCU WAMP event`));
      }, timeoutMs);
      waiters.push({ predicate, resolve, reject, timer });
    });
  }

  return { waitForEvent };
}

function httpsGetStatus(
  port: number,
  reqPath: string,
  headers: Record<string, string> = {}
): Promise<{ statusCode: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: "127.0.0.1",
        port,
        path: reqPath,
        method: "GET",
        headers,
        rejectUnauthorized: false,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer | string) =>
          chunks.push(typeof c === "string" ? Buffer.from(c) : c)
        );
        res.on("end", () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      }
    );
    req.on("error", reject);
    req.end();
  });
}

describe("LcuClient + MockLcuServer (self-signed HTTPS + WSS WAMP 1.0)", () => {
  let mockLcu: MockLcuServer | null = null;
  let lcuClient: LcuClient | null = null;

  afterEach(async () => {
    if (lcuClient) {
      lcuClient.disconnect();
      lcuClient = null;
    }
    if (mockLcu) {
      await mockLcu.stop();
      mockLcu = null;
    }
  });

  it("discovers real temp lockfile, queries self-signed HTTPS REST APIs, and streams full WAMP lifecycle events", async () => {
    mockLcu = new MockLcuServer({ autoReplyDm: true, autoReplyDelayMs: 40 });
    const started = await mockLcu.start();

    // 1. Discover credentials via the real lockfile written by MockLcuServer
    const discovered = await discoverLcuCredentials({
      customLockfilePath: started.lockfilePath,
    });
    expect(discovered).not.toBeNull();
    expect(discovered!.port).toBe(started.port);
    expect(discovered!.password).toBe(started.password);
    expect(discovered!.protocol).toBe("https");
    expect(discovered!.source).toBe("lockfile");

    // 2. Connect LcuClient over self-signed TLS + WSS WAMP 1.0
    lcuClient = new LcuClient(discovered!);
    const collector = createEventCollector(lcuClient);
    await lcuClient.connect();
    expect(lcuClient.isConnected()).toBe(true);

    // 3. Self-signed HTTPS REST calls: Profile, Ranked, 20-game Match History + 10-player details, Queues
    const summoner = await lcuClient.getCurrentSummoner();
    expect(summoner.gameName).toBe("HextechPilot");
    expect(summoner.tagLine).toBe("NA1");
    expect(summoner.summonerId).toBe(1001);

    const ranked = await lcuClient.getCurrentRankedStats();
    expect(ranked.queues.length).toBeGreaterThanOrEqual(2);
    expect(ranked.highestRankedEntry?.tier).toBe("DIAMOND");

    const history = await lcuClient.getMatchHistory(0, 19);
    expect(history).toHaveLength(20);

    const firstGame = await lcuClient.getMatchDetails(history[0].gameId);
    expect(firstGame.gameId).toBe(history[0].gameId);
    expect(firstGame.participants).toHaveLength(10);
    expect(firstGame.participantIdentities).toHaveLength(10);

    const queues = await lcuClient.getGameQueues();
    expect(queues.some((q) => q.id === 420 && q.name.includes("Ranked"))).toBe(true);
    expect(queues.some((q) => q.id === 450 && q.gameMode === "ARAM")).toBe(true);

    // 4. Create lobby -> WAMP pushes gameflowPhase="Lobby" + /lol-lobby/v2/lobby
    const lobbyCreatedEvent = collector.waitForEvent(
      (e) => e.uri === "/lol-lobby/v2/lobby" && e.eventType === "Create"
    );
    const phaseLobbyEvent = collector.waitForEvent(
      (e) => e.uri === "/lol-gameflow/v1/gameflow-phase" && e.data === "Lobby"
    );

    const lobby = await lcuClient.createLobby(420);
    expect(lobby.gameConfig.queueId).toBe(420);
    expect(((await lobbyCreatedEvent).data as LobbyState).gameConfig.queueId).toBe(420);
    expect((await phaseLobbyEvent).data).toBe("Lobby");

    // 5. Change lane preferences -> WAMP pushes /lol-lobby/v2/lobby Update
    const posUpdatedEvent = collector.waitForEvent(
      (e) =>
        e.uri === "/lol-lobby/v2/lobby" &&
        e.eventType === "Update" &&
        (e.data as LobbyState).localMember.firstPositionPreference === "JUNGLE"
    );
    await lcuClient.setPositionPreferences("JUNGLE", "MIDDLE");
    const updatedLobby = (await posUpdatedEvent).data as LobbyState;
    expect(updatedLobby.localMember.firstPositionPreference).toBe("JUNGLE");
    expect(updatedLobby.localMember.secondPositionPreference).toBe("MIDDLE");

    // 6. Start matchmaking search -> WAMP pushes Matchmaking + search-state
    const searchEvent = collector.waitForEvent(
      (e) =>
        e.uri === "/lol-lobby/v2/lobby/matchmaking/search-state" &&
        (e.data as SearchState).searchState === "Searching"
    );
    const phaseMatchmakingEvent = collector.waitForEvent(
      (e) => e.uri === "/lol-gameflow/v1/gameflow-phase" && e.data === "Matchmaking"
    );
    await lcuClient.startMatchmakingSearch();
    expect(((await searchEvent).data as SearchState).isCurrentlyInQueue).toBe(true);
    expect((await phaseMatchmakingEvent).data).toBe("Matchmaking");

    // 7. Trigger ReadyCheck popup -> WAMP pushes ReadyCheck phase & ready-check state
    const readyCheckCreateEvent = collector.waitForEvent(
      (e) =>
        e.uri === "/lol-matchmaking/v1/ready-check" &&
        (e.data as ReadyCheckState).state === "InProgress"
    );
    const phaseReadyCheckEvent = collector.waitForEvent(
      (e) => e.uri === "/lol-gameflow/v1/gameflow-phase" && e.data === "ReadyCheck"
    );
    mockLcu.triggerReadyCheck();
    expect(((await readyCheckCreateEvent).data as ReadyCheckState).playerResponse).toBe(
      "None"
    );
    expect((await phaseReadyCheckEvent).data).toBe("ReadyCheck");

    // 8. Accept ReadyCheck -> transitions into ChampSelect via WAMP
    const csCreateEvent = collector.waitForEvent(
      (e) => e.uri === "/lol-champ-select/v1/session" && e.eventType === "Create"
    );
    const phaseCsEvent = collector.waitForEvent(
      (e) => e.uri === "/lol-gameflow/v1/gameflow-phase" && e.data === "ChampSelect"
    );
    await lcuClient.acceptReadyCheck();
    const csSession = (await csCreateEvent).data as ChampSelectSession;
    expect(csSession.localPlayerCellId).toBe(2);
    expect((await phaseCsEvent).data).toBe("ChampSelect");

    // 9. Hover & Ban (action 101) -> Pick & Lock (action 201) -> skins populated
    const hoverBanEvent = collector.waitForEvent(
      (e) =>
        e.uri === "/lol-champ-select/v1/session" &&
        (e.data as ChampSelectSession).actions
          .flat()
          .some((a) => a.id === 101 && a.championId === 777 && !a.completed)
    );
    await lcuClient.hoverChampion(101, 777);
    await hoverBanEvent;

    const banCompletedEvent = collector.waitForEvent(
      (e) =>
        e.uri === "/lol-champ-select/v1/session" &&
        (e.data as ChampSelectSession).bans.myTeamBans.includes(777)
    );
    await lcuClient.completeChampSelectAction(101);
    await banCompletedEvent;

    const pickHoverEvent = collector.waitForEvent(
      (e) =>
        e.uri === "/lol-champ-select/v1/session" &&
        (e.data as ChampSelectSession).actions
          .flat()
          .some((a) => a.id === 201 && a.championId === 103 && !a.completed)
    );
    await lcuClient.hoverChampion(201, 103);
    await pickHoverEvent;

    const pickLockedEvent = collector.waitForEvent(
      (e) =>
        e.uri === "/lol-champ-select/v1/session" &&
        (e.data as ChampSelectSession).timer.phase === "FINALIZATION"
    );
    await lcuClient.completeChampSelectAction(201, 103);
    const lockedSession = (await pickLockedEvent).data as ChampSelectSession;
    expect(
      lockedSession.myTeam.find((m) => m.cellId === lockedSession.localPlayerCellId)
        ?.championId
    ).toBe(103);

    const skins = await lcuClient.getSkinCarouselSkins();
    expect(skins.length).toBeGreaterThanOrEqual(2);
    expect(skins[0].championId).toBe(103);

    // 10. Update summoner spells, skin, and ward -> WAMP session update
    const selectionUpdatedEvent = collector.waitForEvent(
      (e) =>
        e.uri === "/lol-champ-select/v1/session" &&
        (e.data as ChampSelectSession).myTeam.some(
          (m) =>
            m.cellId === 2 &&
            m.spell1Id === 4 &&
            m.spell2Id === 12 &&
            m.selectedSkinId === 103001 &&
            m.wardSkinId === 194
        )
    );
    await lcuClient.updateMySelection({
      spell1Id: 4,
      spell2Id: 12,
      selectedSkinId: 103001,
      wardSkinId: 194,
    });
    await selectionUpdatedEvent;

    // 11. Save custom rune page -> WAMP /lol-perks/v1/pages & currentpage push
    const runeEvent = collector.waitForEvent(
      (e) =>
        e.uri === "/lol-perks/v1/currentpage" &&
        (e.data as RunePage).name === "Ahri Mobility Test"
    );
    const savedPage = await lcuClient.saveRunePage({
      name: "Ahri Mobility Test",
      primaryStyleId: 8100,
      subStyleId: 8200,
      selectedPerkIds: [8112, 8139, 8140, 8106, 8226, 8210, 5008, 5008, 5001],
      current: true,
    });
    expect(savedPage.id).toBeGreaterThan(0);
    expect(((await runeEvent).data as RunePage).id).toBe(savedPage.id);

    // 12. Send DM chat message -> WAMP message push (+ simulated friend auto-reply)
    const convId = "friend-shadowblade@na1.pvp.net";
    const dmSentEvent = collector.waitForEvent(
      (e) =>
        e.uri === `/lol-chat/v1/conversations/${convId}/messages` &&
        (e.data as ChatMessage).body === "Ready to duo?"
    );
    const dmReplyEvent = collector.waitForEvent(
      (e) =>
        e.uri === `/lol-chat/v1/conversations/${convId}/messages` &&
        (e.data as ChatMessage).fromId === convId
    );
    const sentMsg = await lcuClient.sendConversationMessage(convId, "Ready to duo?");
    expect(sentMsg.body).toBe("Ready to duo?");
    expect(((await dmSentEvent).data as ChatMessage).id).toBe(sentMsg.id);
    expect(((await dmReplyEvent).data as ChatMessage).fromName).toBe("ShadowBlade");
  });

  it("rejects unauthenticated HTTPS requests and WSS upgrades with 401", async () => {
    mockLcu = new MockLcuServer();
    const started = await mockLcu.start();

    // Missing Authorization header -> 401
    const noAuthRes = await httpsGetStatus(
      started.port,
      "/lol-summoner/v1/current-summoner"
    );
    expect(noAuthRes.statusCode).toBe(401);

    // Wrong password via LcuClient -> LcuHttpError(401)
    const badClient = new LcuClient({
      pid: started.pid,
      port: started.port,
      password: "wrong-password-123",
      protocol: "https",
    });
    try {
      await expect(badClient.getCurrentSummoner()).rejects.toSatisfy(
        (err: unknown) => err instanceof LcuHttpError && err.status === 401
      );
    } finally {
      badClient.disconnect();
    }

    // Unauthenticated WSS upgrade rejected with HTTP 401
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`wss://127.0.0.1:${started.port}/`, {
        rejectUnauthorized: false,
      });
      ws.once("unexpected-response", (_req, res) => {
        expect(res.statusCode).toBe(401);
        ws.terminate();
        resolve();
      });
      ws.once("open", () => {
        ws.terminate();
        reject(new Error("Unauthenticated WebSocket upgrade should not succeed"));
      });
      ws.once("error", () => {
        // Handled via unexpected-response or rejection
      });
    });
  });

  it("falls back to REST reachability when WebSocket handshake fails while REST is healthy", async () => {
    const restOnlyServer = http.createServer((req, res) => {
      if (req.url === "/lol-gameflow/v1/gameflow-phase") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify("None"));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    // Reject WebSocket upgrade requests
    restOnlyServer.on("upgrade", (_req, socket) => {
      socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
      socket.destroy();
    });

    await new Promise<void>((resolve) => restOnlyServer.listen(0, "127.0.0.1", resolve));
    const port = (restOnlyServer.address() as AddressInfo).port;

    const client = new LcuClient({
      pid: 9999,
      port,
      password: "rest-only-password",
      protocol: "http",
    });

    let connectedEvents = 0;
    client.on("connected", () => {
      connectedEvents += 1;
    });

    try {
      expect(await client.probeRestReachable()).toBe(true);
      await client.connect();
      expect(client.isConnected()).toBe(true);
      expect(client.isRestOnly()).toBe(true);
      expect(connectedEvents).toBe(1);
      expect(await client.getGameflowPhase()).toBe("None");
    } finally {
      client.disconnect();
      await new Promise<void>((resolve) => restOnlyServer.close(() => resolve()));
    }
  });

  it("treats authenticated 404/early-boot responses as REST-reachable while rejecting 401 unauthorized", async () => {
    const expectedAuth = `Basic ${Buffer.from("riot:boot-token").toString("base64")}`;
    const earlyBootServer = http.createServer((req, res) => {
      if (req.headers.authorization !== expectedAuth) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ errorCode: "RPC_ERROR", message: "Unauthorized" }));
        return;
      }
      // During early League startup, gameflow & summoner plugins are not loaded yet (404)
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ errorCode: "RPC_ERROR", message: "No route found" }));
    });

    await new Promise<void>((resolve) => earlyBootServer.listen(0, "127.0.0.1", resolve));
    const port = (earlyBootServer.address() as AddressInfo).port;

    const validClient = new LcuClient({
      pid: 4242,
      port,
      password: "boot-token",
      protocol: "http",
    });
    const wrongAuthClient = new LcuClient({
      pid: 4242,
      port,
      password: "wrong-token",
      protocol: "http",
    });

    try {
      expect(await validClient.probeRestReachable()).toBe(true);
      expect(await wrongAuthClient.probeRestReachable()).toBe(false);
    } finally {
      validClient.disconnect();
      wrongAuthClient.disconnect();
      await new Promise<void>((resolve) => earlyBootServer.close(() => resolve()));
    }
  });

  it("parses real-LCU LolPerksPerkUIRecommendedPage perk objects & resolves active turn group actions without isInProgress", async () => {
    const realLcuPayload = [
      {
        position: "TOP",
        isDefaultPosition: true,
        primaryPerkStyleId: 8000,
        secondaryPerkStyleId: 8400,
        primaryRecommendationAttribute: "Sustained Damage",
        summonerSpellIds: [4, 12],
        keystone: {
          id: 8010,
          name: "Conqueror",
          iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Precision/Conqueror/Conqueror.png",
        },
        perks: [
          { id: 8010, name: "Conqueror", iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Precision/Conqueror/Conqueror.png" },
          { id: 9111, name: "Triumph", iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Precision/Triumph.png" },
          { id: 9104, name: "Legend: Alacrity", iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Precision/LegendAlacrity/LegendAlacrity.png" },
          { id: 8299, name: "Last Stand", iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Sorcery/LastStand/LastStand.png" },
          { id: 8444, name: "Second Wind", iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Resolve/SecondWind/SecondWind.png" },
          { id: 8451, name: "Overgrowth", iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Resolve/Overgrowth/Overgrowth.png" },
          { id: 5005, name: "Attack Speed", iconPath: "/lol-game-data/assets/v1/perk-images/StatMods/StatModsAttackSpeedIcon.png" },
          { id: 5008, name: "Adaptive Force", iconPath: "/lol-game-data/assets/v1/perk-images/StatMods/StatModsAdaptiveForceIcon.png" },
          { id: 5011, name: "Health Scaling", iconPath: "/lol-game-data/assets/v1/perk-images/StatMods/StatModsHealthPlusIcon.png" },
        ],
      },
    ];

    const normalized = normalizeRecommendedRunePagesPayload(realLcuPayload, "top");
    expect(normalized).toHaveLength(1);
    expect(normalized[0].keystoneId).toBe(8010);
    expect(normalized[0].keystoneName).toBe("Conqueror");
    expect(normalized[0].title).toBe("Conqueror • Sustained Damage");
    expect(normalized[0].perks).toEqual([8010, 9111, 9104, 8299, 8444, 8451, 5005, 5008, 5011]);
    expect(normalized[0].perkDetails).toHaveLength(9);
    expect(normalized[0].summonerSpellIds).toEqual([4, 12]);

    // Verify active turn group resolution even when LCU omits isInProgress on a simultaneous pick
    const fakeSession = {
      localPlayerCellId: 3,
      timer: { phase: "BAN_PICK" },
      actions: [
        [
          { id: 1, actorCellId: 0, championId: 238, completed: true, isAllyAction: true, isInProgress: false, type: "ban" },
        ],
        [
          { id: 10, actorCellId: 2, championId: 64, completed: false, isAllyAction: true, isInProgress: true, type: "pick" },
          { id: 11, actorCellId: 3, championId: 875, completed: false, isAllyAction: true, isInProgress: false, type: "pick" },
        ],
      ],
    } as unknown as ChampSelectSession;

    const resolved = resolveLocalChampSelectAction(fakeSession);
    expect(resolved?.id).toBe(11);
    expect(resolved?.type).toBe("pick");
  });

  it("completes 0-indexed actions (action.id === 0) on strict LCU rejecting non-empty POST /complete body", async () => {
    mockLcu = new MockLcuServer({
      autoProgressTimers: false,
      rejectNonEmptyCompletePost: true,
    });
    const started = await mockLcu.start();
    mockLcu.enterChampSelect({ zeroIndexedActions: true });

    lcuClient = new LcuClient(started);
    await lcuClient.connect();

    // Hover & Ban on action.id === 0 (Cell 0)
    await lcuClient.hoverChampion(0, 84, "ban");
    const afterBan = await lcuClient.completeChampSelectAction(0, 84, "ban");
    expect(afterBan.actions.flat().find((a) => a.id === 0)?.completed).toBe(true);
    expect(afterBan.bans.myTeamBans).toContain(84);

    // Hover & Pick Lock-In on action.id === 10 (with real-LCU member.championId set immediately on hover)
    await lcuClient.hoverChampion(10, 103, "pick");
    const hoveredSession = await lcuClient.getChampSelectSession();
    expect(hoveredSession.myTeam.find((m) => m.cellId === 0)?.championId).toBe(103);
    expect(hoveredSession.actions.flat().find((a) => a.id === 10)?.completed).toBe(false);

    const afterPick = await lcuClient.completeChampSelectAction(10, 103, "pick");
    expect(afterPick.actions.flat().find((a) => a.id === 10)?.completed).toBe(true);
    expect(afterPick.timer.phase).toBe("FINALIZATION");
  });

  it("falls back to atomic PATCH and full-struct PATCH when POST /complete fails", async () => {
    // 1. Atomic PATCH fallback
    mockLcu = new MockLcuServer({
      autoProgressTimers: false,
      failCompletePostEndpoint: true,
    });
    let started = await mockLcu.start();
    mockLcu.enterChampSelect({ zeroIndexedActions: true });

    lcuClient = new LcuClient(started);
    await lcuClient.connect();
    const afterBan1 = await lcuClient.completeChampSelectAction(0, 99, "ban");
    expect(afterBan1.actions.flat().find((a) => a.id === 0)?.completed).toBe(true);

    lcuClient.disconnect();
    await mockLcu.stop();

    // 2. Full LolChampSelectChampSelectAction struct PATCH fallback
    mockLcu = new MockLcuServer({
      autoProgressTimers: false,
      failCompletePostEndpoint: true,
      requireFullActionStructOnPatch: true,
    });
    started = await mockLcu.start();
    mockLcu.enterChampSelect({ zeroIndexedActions: true });

    lcuClient = new LcuClient(started);
    await lcuClient.connect();
    const afterBan2 = await lcuClient.completeChampSelectAction(0, 84, "ban");
    expect(afterBan2.actions.flat().find((a) => a.id === 0)?.completed).toBe(true);
  });

  it("throws an explicit error instead of returning silently when LCU does not mark action completed", async () => {
    mockLcu = new MockLcuServer({
      autoProgressTimers: false,
      ignoreCompleteMutations: true,
    });
    const started = await mockLcu.start();
    mockLcu.enterChampSelect({ zeroIndexedActions: true });

    lcuClient = new LcuClient(started);
    await lcuClient.connect();

    await expect(
      lcuClient.completeChampSelectAction(0, 84, "ban")
    ).rejects.toThrow(/did not complete ban action #0/i);
  });

  it("serializes rapid concurrent hoverChampion + completeChampSelectAction calls in FIFO order", async () => {
    mockLcu = new MockLcuServer({
      autoProgressTimers: false,
      rejectNonEmptyCompletePost: true,
    });
    const started = await mockLcu.start();
    mockLcu.enterChampSelect({ zeroIndexedActions: true });

    lcuClient = new LcuClient(started);
    await lcuClient.connect();

    // Fire rapid back-to-back hovers and immediate lock-ban without awaiting between them
    const p1 = lcuClient.hoverChampion(0, 99, "ban");
    const p2 = lcuClient.hoverChampion(0, 84, "ban");
    const p3 = lcuClient.completeChampSelectAction(0, 84, "ban");
    // Late stale hover arriving after completion should cleanly no-op instead of throwing
    const p4 = lcuClient.hoverChampion(0, 99, "ban");

    const [, , finalSession] = await Promise.all([p1, p2, p3, p4]);
    expect(finalSession.actions.flat().find((a) => a.id === 0)?.completed).toBe(true);
    expect(finalSession.bans.myTeamBans).toContain(84);
  });
});
