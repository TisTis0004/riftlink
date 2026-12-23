import net from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import NodeWebSocket from "ws";
import { DesktopBridge } from "@riftlink/desktop-bridge";
import { createRelayServer, type RelayServerInstance } from "@riftlink/relay";
import type { FullStateSnapshot, PairingPayload } from "@riftlink/shared";
import {
  RiftLinkConnection,
  type ConnectionMode,
  type WebSocketConstructorLike,
  type WebSocketLike,
} from "../src/transport/connection";

async function getGuaranteedClosedPort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close();
        reject(new Error("Failed to acquire ephemeral port"));
        return;
      }
      const { port } = addr;
      srv.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

async function waitForCondition(
  predicate: () => boolean,
  timeoutMs = 5000,
  intervalMs = 25
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Condition not met within ${timeoutMs}ms`);
}

describe("connection-resync: LAN-first, Relay failover, reconnect & visibilitychange resync", () => {
  let relay: RelayServerInstance;
  let bridge: DesktopBridge;
  const openConnections: RiftLinkConnection[] = [];

  beforeAll(async () => {
    relay = await createRelayServer({
      host: "127.0.0.1",
      port: 0,
    });

    bridge = new DesktopBridge({
      bridgeName: "QA-Desktop-Bridge",
      lanPort: 0,
      relayUrl: relay.wsUrl,
      mockLcu: true,
      disableConfigPersistence: true,
    });

    await bridge.start();

    // Ensure the bridge has registered its room on the local Relay
    await waitForCondition(() => bridge.getStatus().relayConnected, 5000);
  }, 15_000);

  afterEach(() => {
    for (const conn of openConnections.splice(0)) {
      conn.disconnect();
    }
    bridge.getMockLcu()?.resetToNone();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    for (const conn of openConnections.splice(0)) {
      conn.disconnect();
    }
    if (bridge) {
      await bridge.stop();
    }
    if (relay) {
      await relay.close();
    }
  });

  function buildLoopbackPairingPayload(
    overrides: Partial<PairingPayload> = {}
  ): PairingPayload {
    const base = bridge.getPairingPayload();
    return {
      ...base,
      lanUrls: [`ws://127.0.0.1:${bridge.getLanPort()}/ws`],
      relayUrl: relay.wsUrl,
      ...overrides,
    };
  }

  it("connects LAN-first when LAN endpoint is reachable, hydrates FullStateSnapshot, and measures live RTT latencyMs", async () => {
    const modes: ConnectionMode[] = [];
    const snapshots: FullStateSnapshot[] = [];
    const latencies: number[] = [];

    const conn = new RiftLinkConnection(
      {
        onStateChange: (mode) => modes.push(mode),
        onSnapshot: (snap) => snapshots.push(snap),
        onWampEvent: () => {},
        onBridgeStatus: () => {},
        onRevoked: () => {},
        onLatency: (ms) => latencies.push(ms),
      },
      {
        WebSocketCtor: NodeWebSocket as unknown as WebSocketConstructorLike,
        pingIntervalMs: 500,
        lanProbeTimeoutMs: 1500,
      }
    );
    openConnections.push(conn);

    await conn.connect(buildLoopbackPairingPayload(), "qa-device-lan-1");

    expect(conn.getMode()).toBe("lan");
    expect(conn.isConnected()).toBe(true);
    expect(modes).toContain("lan");

    expect(snapshots.length).toBeGreaterThanOrEqual(1);
    const snap = snapshots[0];
    expect(snap.lcuConnected).toBe(true);
    expect(snap.isMockLcu).toBe(true);
    expect(snap.summoner?.gameName).toBe("HextechPilot");
    expect(snap.bridgeName).toBe("QA-Desktop-Bridge");

    // Wait for first ping/pong RTT measurement
    await waitForCondition(() => latencies.length >= 1, 3000);
    expect(latencies[0]).toBeGreaterThanOrEqual(0);
    expect(latencies[0]).toBeLessThan(2000);

    // Verify encrypted RPC round-trip over LAN
    const synced = await conn.sendRpc("sync.fullState");
    expect(synced.summoner?.gameName).toBe("HextechPilot");
  });

  it("automatically fails over to Cloud Relay when LAN endpoint is unreachable", async () => {
    const closedPort = await getGuaranteedClosedPort();
    const modes: ConnectionMode[] = [];
    const snapshots: FullStateSnapshot[] = [];

    const conn = new RiftLinkConnection(
      {
        onStateChange: (mode) => modes.push(mode),
        onSnapshot: (snap) => snapshots.push(snap),
        onWampEvent: () => {},
        onBridgeStatus: () => {},
        onRevoked: () => {},
      },
      {
        WebSocketCtor: NodeWebSocket as unknown as WebSocketConstructorLike,
        lanProbeTimeoutMs: 350,
        relayHandshakeTimeoutMs: 4000,
      }
    );
    openConnections.push(conn);

    const payload = buildLoopbackPairingPayload({
      lanUrls: [`ws://127.0.0.1:${closedPort}/ws`],
      relayUrl: relay.wsUrl,
    });

    await conn.connect(payload, "qa-device-relay-1");

    expect(conn.getMode()).toBe("relay");
    expect(conn.isConnected()).toBe(true);
    expect(modes).toContain("relay");
    expect(snapshots.length).toBeGreaterThanOrEqual(1);
    expect(snapshots[0].summoner?.gameName).toBe("HextechPilot");

    // Execute a real E2EE RPC over the Zero-Knowledge Relay
    const updated = await conn.sendRpc("settings.setAutoAccept", {
      enabled: true,
      delayMs: 500,
    });
    expect(updated.autoAccept).toBe(true);
    expect(updated.autoAcceptDelayMs).toBe(500);
    expect(bridge.getStatus().settings.autoAccept).toBe(true);

    // Reset auto-accept back to false for subsequent tests
    await conn.sendRpc("settings.setAutoAccept", {
      enabled: false,
      delayMs: 1500,
    });
  });

  it("automatically reconnects with exponential backoff after socket drop and rehydrates full state on foreground visibilitychange", async () => {
    const createdSockets: NodeWebSocket[] = [];
    class TrackedWebSocket extends NodeWebSocket {
      constructor(url: string) {
        super(url);
        createdSockets.push(this);
      }
    }

    const modes: ConnectionMode[] = [];
    const snapshots: FullStateSnapshot[] = [];

    const conn = new RiftLinkConnection(
      {
        onStateChange: (mode) => modes.push(mode),
        onSnapshot: (snap) => snapshots.push(snap),
        onWampEvent: () => {},
        onBridgeStatus: () => {},
        onRevoked: () => {},
      },
      {
        WebSocketCtor: TrackedWebSocket as unknown as WebSocketConstructorLike,
        baseBackoffMs: 80,
        maxBackoffMs: 400,
        lanProbeTimeoutMs: 1500,
      }
    );
    openConnections.push(conn);

    await conn.connect(buildLoopbackPairingPayload(), "qa-device-reconnect-1");
    expect(conn.getMode()).toBe("lan");
    expect(snapshots).toHaveLength(1);
    expect(createdSockets.length).toBeGreaterThanOrEqual(1);

    // 1. Force-close the active underlying socket to simulate mobile network drop
    const initialSocket = createdSockets[createdSockets.length - 1];
    initialSocket.terminate();

    // Expect transition to "reconnecting", then automatic recovery back to "lan" with fresh snapshot
    await waitForCondition(() => modes.includes("reconnecting"), 3000);
    await waitForCondition(
      () => conn.getMode() === "lan" && snapshots.length >= 2,
      5000
    );

    expect(conn.isConnected()).toBe(true);
    expect(snapshots.length).toBeGreaterThanOrEqual(2);
    expect(snapshots[snapshots.length - 1].summoner?.gameName).toBe(
      "HextechPilot"
    );

    // 2. Simulate app returning to foreground (document visibilitychange -> "visible")
    const sendRpcSpy = vi.spyOn(conn, "sendRpc");
    const countBeforeResume = snapshots.length;

    // Trigger a live state mutation on Mock LCU before foregrounding
    bridge.getMockLcu()?.triggerIncomingPartyInvite("ShadowBlade", 420);

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
    document.dispatchEvent(new Event("visibilitychange"));

    await waitForCondition(
      () => snapshots.length > countBeforeResume,
      4000
    );

    expect(sendRpcSpy).toHaveBeenCalledWith("sync.fullState");
    const latestSnapshot = snapshots[snapshots.length - 1];
    expect(latestSnapshot.receivedInvitations.length).toBeGreaterThanOrEqual(1);
    expect(latestSnapshot.receivedInvitations[0].fromSummonerName).toBe(
      "ShadowBlade"
    );
  });
});
