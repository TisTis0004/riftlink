import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  decodeSecretKey,
  encodeBase64Url,
  encryptEnvelope,
  type BridgeWireMessage,
  type FullStateSnapshot,
  type MatchHistoryGame,
  type PairingPayload,
  type RankedStats,
  type RankedTier,
  type SummonerProfile,
} from "@riftlink/shared";
import {
  extractInitialPairingUrlFromWindow,
  storage,
} from "../src/platform/adapters";
import {
  RiftLinkConnection,
  type RiftLinkConnectionCallbacks,
  type WebSocketConstructorLike,
  type WebSocketLike,
} from "../src/transport/connection";
import {
  isConnectivityErrorMessage,
  setConnectionFactory,
  useRiftStore,
  type ConnectionLike,
} from "../src/state/store";
import { ErrorBoundary } from "../src/components/ErrorBoundary";
import { ConnectionBar } from "../src/components/ConnectionBar";

const CACHED_PROFILE_KEY = "riftlink.cachedProfile.v1";

function createTestSecretKey(): string {
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    bytes[i] = (i * 7 + 3) & 0xff;
  }
  return encodeBase64Url(bytes);
}

function createSampleSummoner(
  overrides: Partial<SummonerProfile> = {}
): SummonerProfile {
  return {
    summonerId: 1001,
    accountId: 2001,
    puuid: "puuid-cached-1",
    gameName: "HextechPilot",
    tagLine: "NA1",
    displayName: "HextechPilot",
    profileIconId: 4568,
    summonerLevel: 284,
    percentCompleteForNextLevel: 62,
    xpSinceLastLevel: 1860,
    xpUntilNextLevel: 3000,
    ...overrides,
  };
}

function createSampleRanked(
  tier: RankedTier = "DIAMOND",
  division = "II"
): RankedStats {
  return {
    queues: [
      {
        queueType: "RANKED_SOLO_5x5",
        tier,
        division,
        leaguePoints: 64,
        wins: 82,
        losses: 68,
      },
      {
        queueType: "RANKED_FLEX_SR",
        tier: "EMERALD",
        division: "IV",
        leaguePoints: 22,
        wins: 18,
        losses: 14,
      },
    ],
    queueMap: {
      RANKED_SOLO_5x5: {
        queueType: "RANKED_SOLO_5x5",
        tier,
        division,
        leaguePoints: 64,
        wins: 82,
        losses: 68,
      },
      RANKED_FLEX_SR: {
        queueType: "RANKED_FLEX_SR",
        tier: "EMERALD",
        division: "IV",
        leaguePoints: 22,
        wins: 18,
        losses: 14,
      },
    },
  };
}

function createSampleMatchHistory(): MatchHistoryGame[] {
  return [
    {
      gameId: 777001,
      gameCreation: Date.now() - 3600_000,
      gameDuration: 1840,
      gameMode: "CLASSIC",
      gameType: "MATCHED_GAME",
      queueId: 420,
      mapId: 11,
      participantIdentities: [],
      participants: [
        {
          participantId: 1,
          teamId: 100,
          championId: 103,
          summonerName: "HextechPilot",
          spell1Id: 4,
          spell2Id: 14,
          stats: {
            win: true,
            kills: 11,
            deaths: 2,
            assists: 9,
            totalMinionsKilled: 205,
            neutralMinionsKilled: 12,
            goldEarned: 14200,
            totalDamageDealtToChampions: 29500,
            visionScore: 28,
            champLevel: 16,
            item0: 6655,
            item1: 3020,
            item2: 3157,
            item3: 3089,
            item4: 3135,
            item5: 0,
            item6: 3364,
            perk0: 8112,
            perkPrimaryStyle: 8100,
            perkSubStyle: 8200,
          },
        },
      ],
    },
  ];
}

function createSnapshot(
  overrides: Partial<FullStateSnapshot> = {}
): FullStateSnapshot {
  return {
    stateSeq: 1,
    bridgeName: "Gaming-Rig",
    lcuConnected: true,
    isMockLcu: false,
    lcuDiscoverySource: "lockfile",
    gameflowPhase: "None",
    summoner: createSampleSummoner(),
    ranked: createSampleRanked(),
    matchHistory: createSampleMatchHistory(),
    queues: [
      {
        id: 420,
        name: "Ranked Solo/Duo",
        shortName: "Ranked Solo",
        description: "5v5 Ranked",
        detailedDescription: "",
        category: "PvP",
        gameMode: "CLASSIC",
        mapId: 11,
        numPlayersPerTeam: 5,
        queueAvailability: "Available",
        showPositionSelector: true,
        isRanked: true,
        areFreeChampionsAllowed: false,
      },
    ],
    lobby: null,
    searchState: null,
    receivedInvitations: [],
    readyCheck: null,
    champSelect: null,
    pickableChampionIds: [],
    bannableChampionIds: [],
    skinCarousel: [],
    runePages: [],
    currentRunePageId: null,
    recommendedRunePages: [],
    friends: [],
    friendRequests: [],
    blockedPlayers: [],
    conversations: [],
    messagesByConversation: {},
    ownedWardSkins: [],
    ownedEmotes: [],
    equippedWardSkinId: 0,
    emoteWheel: {
      CENTER: null,
      TOP: null,
      TOP_RIGHT: null,
      RIGHT: null,
      BOTTOM_RIGHT: null,
      BOTTOM: null,
      BOTTOM_LEFT: null,
      LEFT: null,
      TOP_LEFT: null,
      START: null,
      FIRST_BLOOD: null,
      ACE: null,
      VICTORY: null,
    },
    settings: {
      autoAccept: false,
      autoAcceptDelayMs: 1500,
    },
    ...overrides,
  };
}

function createPairingPayload(
  overrides: Partial<PairingPayload> = {}
): PairingPayload {
  return {
    lanUrls: ["ws://127.0.0.1:47820/ws"],
    roomId: "room-cache-test",
    pairingCode: "HEX420",
    secretKeyBase64Url: createTestSecretKey(),
    bridgeName: "Gaming-Rig",
    ...overrides,
  };
}

describe("Offline profile caching, pushed state.snapshot, LCU auto-resync & toast hygiene", () => {
  const originalLocation = window.location;

  beforeEach(() => {
    useRiftStore.getState().disconnectAndUnpair();
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.clear();
    }
    storage.removeItem(CACHED_PROFILE_KEY);
    useRiftStore.setState({ toasts: [] });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    useRiftStore.getState().disconnectAndUnpair();
    setConnectionFactory(null);
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
    vi.restoreAllMocks();
  });

  it("saves profile, ranks, match history & queues to storage on live snapshot and preserves them when LCU is closed", () => {
    const liveSnapshot = createSnapshot({ stateSeq: 5 });
    useRiftStore.getState().applySnapshot(liveSnapshot);

    const afterLive = useRiftStore.getState();
    expect(afterLive.summoner?.gameName).toBe("HextechPilot");
    expect(afterLive.ranked?.queueMap["RANKED_SOLO_5x5"]?.tier).toBe("DIAMOND");
    expect(afterLive.ranked?.queueMap["RANKED_FLEX_SR"]?.tier).toBe("EMERALD");
    expect(afterLive.matchHistory).toHaveLength(1);
    expect(afterLive.queues).toHaveLength(1);
    expect(afterLive.lastSyncedAt).toEqual(expect.any(Number));

    const persistedRaw = storage.getItem(CACHED_PROFILE_KEY);
    expect(persistedRaw).not.toBeNull();

    // Now PC bridge reports League client is closed (lcuConnected: false, summoner: null)
    useRiftStore.getState().applySnapshot(
      createSnapshot({
        stateSeq: 6,
        lcuConnected: false,
        summoner: null,
        ranked: null,
        matchHistory: [],
        queues: [],
      })
    );

    const afterOfflineSnap = useRiftStore.getState();
    expect(afterOfflineSnap.lcuConnected).toBe(false);
    expect(afterOfflineSnap.summoner?.gameName).toBe("HextechPilot");
    expect(afterOfflineSnap.ranked?.queueMap["RANKED_SOLO_5x5"]?.tier).toBe(
      "DIAMOND"
    );
    expect(afterOfflineSnap.matchHistory).toHaveLength(1);
    expect(afterOfflineSnap.queues).toHaveLength(1);
    expect(afterOfflineSnap.lastSyncedAt).toBe(afterLive.lastSyncedAt);
  });

  it("hydrates cached profile on simulated app reload / restoreSavedSession and clears cache on disconnectAndUnpair", async () => {
    useRiftStore.getState().applySnapshot(createSnapshot({ stateSeq: 12 }));
    const savedSyncedAt = useRiftStore.getState().lastSyncedAt;
    expect(savedSyncedAt).not.toBeNull();

    // Update ranked via WAMP and verify cache reflects updated tier
    useRiftStore.getState().applyWampEvent(
      {
        uri: "/lol-ranked/v1/current-ranked-stats",
        eventType: "Update",
        data: createSampleRanked("MASTER", "I"),
      },
      13
    );

    // Simulate fresh cold start in memory (without calling disconnectAndUnpair)
    useRiftStore.setState({
      summoner: null,
      ranked: null,
      matchHistory: [],
      queues: [],
      lastSyncedAt: null,
      connectionMode: "disconnected",
    });

    // Hydrate directly via hydrateCachedProfile
    expect(useRiftStore.getState().hydrateCachedProfile()).toBe(true);
    expect(useRiftStore.getState().summoner?.gameName).toBe("HextechPilot");
    expect(useRiftStore.getState().ranked?.queueMap["RANKED_SOLO_5x5"]?.tier).toBe(
      "MASTER"
    );
    expect(useRiftStore.getState().matchHistory).toHaveLength(1);
    expect(useRiftStore.getState().queues).toHaveLength(1);
    expect(useRiftStore.getState().lastSyncedAt).toEqual(expect.any(Number));

    // Also verify restoreSavedSession hydrates cached profile even with no saved pairing payload
    useRiftStore.setState({
      summoner: null,
      ranked: null,
      matchHistory: [],
      queues: [],
      lastSyncedAt: null,
    });
    const restored = await useRiftStore.getState().restoreSavedSession();
    expect(restored).toBe(false);
    expect(useRiftStore.getState().summoner?.gameName).toBe("HextechPilot");
    expect(useRiftStore.getState().matchHistory).toHaveLength(1);

    // Explicit unpair clears both storage and in-memory profile
    useRiftStore.getState().disconnectAndUnpair();
    expect(storage.getItem(CACHED_PROFILE_KEY)).toBeNull();
    expect(useRiftStore.getState().summoner).toBeNull();
    expect(useRiftStore.getState().ranked).toBeNull();
    expect(useRiftStore.getState().matchHistory).toEqual([]);
    expect(useRiftStore.getState().lastSyncedAt).toBeNull();
  });

  it("handles pushed state.snapshot wire messages in RiftLinkConnection and populates store immediately", async () => {
    const payload = createPairingPayload();
    const secretKey = decodeSecretKey(payload.secretKeyBase64Url);

    let activeSocket!: MockLanWebSocket;
    let serverSeq = 1;

    class MockLanWebSocket implements WebSocketLike {
      readyState = 1;
      onopen: ((event: unknown) => void) | null = null;
      onmessage: ((event: { data: unknown }) => void) | null = null;
      onclose: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;

      constructor(_url: string) {
        activeSocket = this;
        queueMicrotask(() => {
          this.onopen?.({});
        });
      }

      send(_data: string): void {
        // Respond to auth.hello with an initial empty/LCU-closed snapshot
        if (serverSeq === 1) {
          const authOk: BridgeWireMessage = {
            kind: "auth.ok",
            deviceToken: "tok-pushed-1",
            bridgeName: "Gaming-Rig",
            snapshot: createSnapshot({
              stateSeq: 1,
              lcuConnected: false,
              summoner: null,
              ranked: null,
              matchHistory: [],
            }),
          };
          const env = encryptEnvelope(secretKey, serverSeq++, authOk, "bridge");
          queueMicrotask(() => {
            this.onmessage?.({ data: JSON.stringify(env) });
          });
        }
      }

      close(): void {
        this.readyState = 3;
      }

      pushFromBridge(msg: BridgeWireMessage): void {
        const env = encryptEnvelope(secretKey, serverSeq++, msg, "bridge");
        this.onmessage?.({ data: JSON.stringify(env) });
      }
    }

    setConnectionFactory(
      (callbacks) =>
        new RiftLinkConnection(callbacks, {
          WebSocketCtor: MockLanWebSocket as unknown as WebSocketConstructorLike,
          pingIntervalMs: 60_000,
        })
    );

    const ok = await useRiftStore.getState().connectWithPairingPayload(payload);
    expect(ok).toBe(true);
    expect(useRiftStore.getState().lcuConnected).toBe(false);
    expect(useRiftStore.getState().summoner).toBeNull();

    // Bridge now pushes a live state.snapshot once League starts!
    activeSocket.pushFromBridge({
      kind: "state.snapshot",
      snapshot: createSnapshot({
        stateSeq: 2,
        lcuConnected: true,
        summoner: createSampleSummoner({ gameName: "PushedSummoner" }),
        ranked: createSampleRanked("GRANDMASTER", "I"),
        matchHistory: createSampleMatchHistory(),
      }),
    });

    const state = useRiftStore.getState();
    expect(state.lcuConnected).toBe(true);
    expect(state.summoner?.gameName).toBe("PushedSummoner");
    expect(state.ranked?.queueMap["RANKED_SOLO_5x5"]?.tier).toBe(
      "GRANDMASTER"
    );
    expect(state.matchHistory).toHaveLength(1);
    expect(state.lastSyncedAt).toEqual(expect.any(Number));
  });

  it("triggers automatic sync.fullState resync when bridge.status transitions lcuConnected false -> true", async () => {
    let capturedCallbacks!: RiftLinkConnectionCallbacks;
    const sendRpcSpy = vi.fn(async (method: string) => {
      if (method === "sync.fullState") {
        return createSnapshot({
          stateSeq: 15,
          lcuConnected: true,
          summoner: createSampleSummoner({ gameName: "AutoResynced" }),
        });
      }
      return { ok: true };
    });

    setConnectionFactory((callbacks): ConnectionLike => {
      capturedCallbacks = callbacks;
      return {
        connect: async () => {
          callbacks.onStateChange("lan");
          callbacks.onSnapshot(
            createSnapshot({
              stateSeq: 10,
              lcuConnected: false,
              summoner: null,
              ranked: null,
              matchHistory: [],
            }),
            "tok-resync-1",
            "Gaming-Rig"
          );
        },
        sendRpc: sendRpcSpy as unknown as ConnectionLike["sendRpc"],
        disconnect: () => {
          callbacks.onStateChange("disconnected");
        },
      };
    });

    await useRiftStore
      .getState()
      .connectWithPairingPayload(createPairingPayload());
    expect(useRiftStore.getState().lcuConnected).toBe(false);
    expect(sendRpcSpy).not.toHaveBeenCalled();

    // LCU comes online via bridge.status
    capturedCallbacks.onBridgeStatus({
      stateSeq: 11,
      lcuConnected: true,
      isMockLcu: false,
      settings: { autoAccept: false, autoAcceptDelayMs: 1500 },
    });

    await vi.waitFor(() => {
      expect(sendRpcSpy).toHaveBeenCalledWith("sync.fullState", undefined);
      expect(useRiftStore.getState().summoner?.gameName).toBe("AutoResynced");
    });
  });

  it("suppresses offline/connectivity error toasts while still surfacing deduplicated, capped genuine LCU errors", async () => {
    vi.useFakeTimers();

    // Verify connectivity error classifier
    expect(
      isConnectivityErrorMessage("Not connected to PC bridge (RPC 'lobby.create')")
    ).toBe(true);
    expect(
      isConnectivityErrorMessage("RPC 'lobby.create' timed out after 5000ms")
    ).toBe(true);
    expect(
      isConnectivityErrorMessage("League of Legends client is not connected")
    ).toBe(true);
    expect(isConnectivityErrorMessage("Champion already banned")).toBe(false);

    // 1. Connection failure produces zero toasts
    setConnectionFactory((): ConnectionLike => ({
      connect: async () => {
        throw new Error("Unable to reach PC bridge: LAN probe timed out after 1200ms");
      },
      sendRpc: vi.fn(),
      disconnect: vi.fn(),
    }));

    const connected = await useRiftStore
      .getState()
      .connectWithPairingPayload(createPairingPayload());
    expect(connected).toBe(false);
    expect(useRiftStore.getState().connectionMode).toBe("disconnected");
    expect(useRiftStore.getState().connectionError).toContain("Can't reach your PC");
    expect(useRiftStore.getState().connectionError).not.toContain("ws://");
    expect(useRiftStore.getState().toasts).toHaveLength(0);

    // 2. Optimistic action & match details while disconnected produce zero toasts
    await useRiftStore.getState().setAutoAccept(true);
    await useRiftStore.getState().loadMatchDetails(777001);
    expect(useRiftStore.getState().toasts).toHaveLength(0);

    // 3. Connected with lcuConnected: true -> resync failure & connectivity RPC errors still produce zero toasts
    let rpcErrorToThrow: Error | null = null;
    setConnectionFactory((callbacks): ConnectionLike => ({
      connect: async () => {
        callbacks.onStateChange("lan");
        callbacks.onSnapshot(createSnapshot({ stateSeq: 20, lcuConnected: true }));
      },
      sendRpc: vi.fn(async () => {
        if (rpcErrorToThrow) throw rpcErrorToThrow;
        return { ok: true };
      }) as unknown as ConnectionLike["sendRpc"],
      disconnect: vi.fn(),
    }));

    await useRiftStore
      .getState()
      .connectWithPairingPayload(createPairingPayload());

    rpcErrorToThrow = new Error("RPC 'sync.fullState' timed out after 5000ms");
    await useRiftStore.getState().resyncFullState();
    expect(useRiftStore.getState().toasts).toHaveLength(0);

    rpcErrorToThrow = new Error("League of Legends client is not connected");
    await useRiftStore.getState().setAutoAccept(true);
    expect(useRiftStore.getState().settings.autoAccept).toBe(false); // rolled back!
    expect(useRiftStore.getState().toasts).toHaveLength(0);

    // 4. Genuine LCU error pushes a single clean toast with (RPC '...') stripped
    rpcErrorToThrow = new Error("Champion already banned (RPC 'champSelect.lock')");
    await useRiftStore.getState().hoverChampion(101, 103);
    expect(useRiftStore.getState().toasts).toHaveLength(1);
    expect(useRiftStore.getState().toasts[0].title).toBe(
      "Failed to hover champion"
    );
    expect(useRiftStore.getState().toasts[0].body).toBe(
      "Champion already banned"
    );

    // 5. Duplicate toast within 8s updates in place (stays max 1) and does not re-appear if dismissed within 8s
    const firstId = useRiftStore.getState().toasts[0].id;
    useRiftStore.getState().pushToast({
      type: "error",
      title: "Failed to hover champion",
      body: "Updated body (RPC 'champSelect.hover')",
    });
    expect(useRiftStore.getState().toasts).toHaveLength(1);
    expect(useRiftStore.getState().toasts[0].id).toBe(firstId);
    expect(useRiftStore.getState().toasts[0].body).toBe("Updated body");

    // Auto-dismisses after 3200ms
    vi.advanceTimersByTime(3250);
    expect(useRiftStore.getState().toasts).toHaveLength(0);

    // Pushing same toast again within 8000ms is suppressed
    useRiftStore.getState().pushToast({
      type: "error",
      title: "Failed to hover champion",
      body: "Should be suppressed",
    });
    expect(useRiftStore.getState().toasts).toHaveLength(0);

    // After 8000ms window passes, same toast is allowed again
    vi.advanceTimersByTime(5000);
    useRiftStore.getState().pushToast({
      type: "error",
      title: "Failed to hover champion",
      body: "Allowed after 8s",
    });
    expect(useRiftStore.getState().toasts).toHaveLength(1);
    expect(useRiftStore.getState().toasts[0].body).toBe("Allowed after 8s");

    // Pushing a different toast replaces visible toast (max cap = 1)
    useRiftStore.getState().pushToast({
      type: "success",
      title: "Rune Page Saved",
    });
    expect(useRiftStore.getState().toasts).toHaveLength(1);
    expect(useRiftStore.getState().toasts[0].title).toBe("Rune Page Saved");
  });

  it("extractInitialPairingUrlFromWindow detects compact v2 pairing URLs (#k=, ?t=, ?l=, ?c=)", () => {
    const replaceStateSpy = vi
      .spyOn(window.history, "replaceState")
      .mockImplementation(() => {});

    const compactHref =
      "https://tistis0004.github.io/riftlink/?t=demo-tunnel&l=192.168.1.50&c=HEX420#k=secretkey123";
    const parsed = new URL(compactHref);
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        href: parsed.href,
        pathname: parsed.pathname,
        search: parsed.search,
        hash: parsed.hash,
        protocol: parsed.protocol,
        hostname: parsed.hostname,
      },
    });

    const extracted = extractInitialPairingUrlFromWindow();
    expect(extracted).toBe(compactHref);
    expect(replaceStateSpy).toHaveBeenCalledWith(null, "", "/riftlink/");
  });

  it("ErrorBoundary catches render errors and recovers via Reload View button", () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const onReset = vi.fn();

    let shouldThrow = true;
    const FlakyChild: React.FC = () => {
      if (shouldThrow) {
        throw new Error("Simulated render crash");
      }
      return React.createElement("div", { "data-testid": "recovered-child" }, "Healthy");
    };

    render(
      React.createElement(ErrorBoundary, {
        fallbackTitle: "View Unavailable",
        onReset,
        children: React.createElement(FlakyChild),
      })
    );

    expect(screen.getByTestId("error-boundary-fallback").textContent).toContain(
      "View Unavailable"
    );
    expect(screen.getByTestId("error-boundary-retry")).toBeTruthy();

    shouldThrow = false;
    fireEvent.click(screen.getByTestId("error-boundary-retry"));

    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("recovered-child").textContent).toBe("Healthy");
    consoleErrorSpy.mockRestore();
  });

  it("ConnectionBar displays clean consumer-friendly status labels without dual-hop jargon", () => {
    useRiftStore.setState({
      connectionMode: "disconnected",
      lcuConnected: false,
      isMockLcu: false,
      gameflowPhase: "None",
    });
    const { rerender } = render(
      React.createElement(ConnectionBar, { onPressSettings: vi.fn() })
    );

    const bar = screen.getByTestId("connection-bar");
    expect(bar.textContent).toContain("Offline");
    expect(bar.textContent).not.toContain("Phone↔PC");
    expect(bar.textContent).not.toContain("PC↔LoL");
    expect(screen.queryByTestId("connection-bar-resync-btn")).toBeNull();

    act(() => {
      useRiftStore.setState({
        connectionMode: "lan",
        lcuConnected: false,
        isMockLcu: false,
        gameflowPhase: "None",
      });
    });
    rerender(React.createElement(ConnectionBar, { onPressSettings: vi.fn() }));
    expect(screen.getByTestId("connection-bar").textContent).toContain(
      "PC Connected · Open League"
    );
    expect(screen.getByTestId("connection-bar-resync-btn")).toBeTruthy();

    act(() => {
      useRiftStore.setState({
        connectionMode: "lan",
        lcuConnected: true,
        isMockLcu: false,
        gameflowPhase: "None",
      });
    });
    rerender(React.createElement(ConnectionBar, { onPressSettings: vi.fn() }));
    expect(screen.getByTestId("connection-bar").textContent).toContain(
      "League Ready"
    );

    act(() => {
      useRiftStore.setState({
        connectionMode: "lan",
        lcuConnected: true,
        isMockLcu: false,
        gameflowPhase: "ChampSelect",
      });
    });
    rerender(React.createElement(ConnectionBar, { onPressSettings: vi.fn() }));
    expect(screen.getByTestId("connection-bar").textContent).toContain(
      "Champion Select"
    );
  });
});
