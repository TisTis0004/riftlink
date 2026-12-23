import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ChampSelectSession,
  ChatMessage,
  Friend,
  FullStateSnapshot,
  LobbyState,
  PairingPayload,
  ReadyCheckState,
  ReceivedInvitation,
  RunePage,
  SkinCarouselItem,
} from "@riftlink/shared";
import {
  setConnectionFactory,
  useRiftStore,
  type ConnectionLike,
} from "../src/state/store";
import type { RiftLinkConnectionCallbacks } from "../src/transport/connection";

function createTestPairingPayload(): PairingPayload {
  return {
    lanUrls: ["ws://127.0.0.1:47820/ws"],
    roomId: "test-room-1",
    pairingCode: "ABC123",
    secretKeyBase64Url: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    bridgeName: "Test-PC",
  };
}

function createSampleChampSelect(): ChampSelectSession {
  return {
    gameId: 9001,
    localPlayerCellId: 2,
    timer: {
      adjustedTimeLeftInPhase: 25_000,
      internalNowInEpochMs: Date.now(),
      isInfinite: false,
      phase: "BAN_PICK",
      totalTimeInPhase: 30_000,
    },
    actions: [
      [
        {
          id: 101,
          actorCellId: 2,
          championId: 0,
          completed: false,
          isAllyAction: true,
          isInProgress: true,
          type: "pick",
        },
      ],
    ],
    myTeam: [
      {
        cellId: 2,
        team: 1,
        summonerId: 1001,
        puuid: "puuid-self",
        gameName: "HextechPilot",
        tagLine: "NA1",
        displayName: "HextechPilot",
        assignedPosition: "middle",
        championId: 0,
        championPickIntent: 0,
        selectedSkinId: 0,
        spell1Id: 4,
        spell2Id: 14,
        wardSkinId: 68,
      },
    ],
    theirTeam: [],
    bans: { myTeamBans: [], theirTeamBans: [], numBans: 10 },
    chatDetails: { multiUserChatId: "cs-9001@champ-select.na1.pvp.net" },
    trades: [],
    pickOrderSwaps: [],
    positionSwaps: [],
    benchEnabled: false,
    benchChampions: [],
    rerollsRemaining: 0,
    allowSkinSelection: true,
    allowRerolling: false,
    hasSimultaneousBans: true,
    hasSimultaneousPicks: false,
  };
}

function createSampleSnapshot(
  overrides: Partial<FullStateSnapshot> = {}
): FullStateSnapshot {
  return {
    stateSeq: 10,
    bridgeName: "Gaming-Rig",
    lcuConnected: true,
    isMockLcu: true,
    lcuDiscoverySource: "mock",
    gameflowPhase: "Lobby",
    summoner: {
      summonerId: 1001,
      accountId: 2001,
      puuid: "puuid-self",
      gameName: "HextechPilot",
      tagLine: "NA1",
      displayName: "HextechPilot",
      profileIconId: 4568,
      summonerLevel: 284,
      percentCompleteForNextLevel: 62,
      xpSinceLastLevel: 1860,
      xpUntilNextLevel: 3000,
    },
    ranked: {
      queues: [
        {
          queueType: "RANKED_SOLO_5x5",
          tier: "DIAMOND",
          division: "II",
          leaguePoints: 64,
          wins: 82,
          losses: 68,
        },
      ],
      queueMap: {
        RANKED_SOLO_5x5: {
          queueType: "RANKED_SOLO_5x5",
          tier: "DIAMOND",
          division: "II",
          leaguePoints: 64,
          wins: 82,
          losses: 68,
        },
      },
    },
    matchHistory: [],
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
    pickableChampionIds: [103, 157, 238],
    bannableChampionIds: [103, 157, 238],
    skinCarousel: [],
    runePages: [
      {
        id: 101,
        name: "Ahri Burst",
        primaryStyleId: 8100,
        subStyleId: 8200,
        selectedPerkIds: [8112, 8139, 8140, 8106, 8226, 8210, 5008, 5008, 5001],
        current: true,
        isActive: true,
        isDeletable: true,
        isEditable: true,
        isValid: true,
        order: 0,
      },
      {
        id: 102,
        name: "Conqueror",
        primaryStyleId: 8000,
        subStyleId: 8400,
        selectedPerkIds: [8010, 9111, 9104, 8299, 8473, 8451, 5005, 5008, 5001],
        current: false,
        isActive: true,
        isDeletable: true,
        isEditable: true,
        isValid: true,
        order: 1,
      },
    ],
    currentRunePageId: 101,
    recommendedRunePages: [],
    friends: [
      {
        id: "friend-1@na1.pvp.net",
        puuid: "puuid-friend-1",
        summonerId: 3001,
        gameName: "ShadowBlade",
        gameTag: "KR1",
        name: "ShadowBlade",
        icon: 4570,
        availability: "chat",
        statusMessage: "Ready",
        groupId: 1,
        groupName: "General",
        lol: { gameStatus: "outOfGame" },
      },
    ],
    friendRequests: [],
    blockedPlayers: [],
    conversations: [
      {
        id: "friend-1@na1.pvp.net",
        name: "ShadowBlade",
        type: "chat",
        unreadMessageCount: 0,
      },
    ],
    messagesByConversation: {
      "friend-1@na1.pvp.net": [
        {
          id: "msg-1",
          body: "Hey!",
          fromId: "friend-1@na1.pvp.net",
          fromSummonerId: 3001,
          fromName: "ShadowBlade",
          timestamp: "2026-01-01T00:00:00.000Z",
          type: "chat",
        },
      ],
    },
    ownedWardSkins: [
      {
        id: 68,
        name: "Hextech Ward",
        description: "Hextech",
        wardImagePath: "/ward/68.png",
        ownership: { owned: true },
      },
    ],
    ownedEmotes: [
      {
        id: 3001,
        name: "Thumbs Up",
        inventoryIcon: "/emote/3001.png",
        owned: true,
      },
    ],
    equippedWardSkinId: 68,
    emoteWheel: {
      CENTER: 3001,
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

async function connectWithMockRpc(
  sendRpcImpl: (method: string, params?: Record<string, unknown>) => Promise<unknown>,
  initialSnapshot: FullStateSnapshot = createSampleSnapshot()
): Promise<{
  callbacks: RiftLinkConnectionCallbacks;
  sendRpcSpy: ReturnType<typeof vi.fn>;
}> {
  let capturedCallbacks!: RiftLinkConnectionCallbacks;
  const sendRpcSpy = vi.fn(sendRpcImpl);

  setConnectionFactory((callbacks): ConnectionLike => {
    capturedCallbacks = callbacks;
    return {
      connect: async () => {
        callbacks.onStateChange("lan");
        callbacks.onSnapshot(
          initialSnapshot,
          "dev-token-123",
          initialSnapshot.bridgeName
        );
      },
      sendRpc: sendRpcSpy as unknown as ConnectionLike["sendRpc"],
      disconnect: () => {
        callbacks.onStateChange("disconnected");
      },
    };
  });

  const ok = await useRiftStore
    .getState()
    .connectWithPairingPayload(createTestPairingPayload());
  expect(ok).toBe(true);
  return { callbacks: capturedCallbacks, sendRpcSpy };
}

describe("store-reducer: snapshot hydration, WAMP routing, gap resync & optimistic rollback", () => {
  beforeEach(() => {
    useRiftStore.getState().disconnectAndUnpair();
    useRiftStore.setState({ toasts: [] });
  });

  afterEach(() => {
    useRiftStore.getState().disconnectAndUnpair();
    setConnectionFactory(null);
    vi.restoreAllMocks();
  });

  it("hydrates all domain slices cleanly via applySnapshot", () => {
    const snapshot = createSampleSnapshot({
      stateSeq: 42,
      gameflowPhase: "ChampSelect",
      champSelect: createSampleChampSelect(),
      settings: { autoAccept: true, autoAcceptDelayMs: 500 },
    });

    useRiftStore.getState().applySnapshot(snapshot);

    const state = useRiftStore.getState();
    expect(state.lastStateSeq).toBe(42);
    expect(state.bridgeName).toBe("Gaming-Rig");
    expect(state.lcuConnected).toBe(true);
    expect(state.isMockLcu).toBe(true);
    expect(state.gameflowPhase).toBe("ChampSelect");
    expect(state.summoner?.gameName).toBe("HextechPilot");
    expect(state.ranked?.queueMap["RANKED_SOLO_5x5"]?.tier).toBe("DIAMOND");
    expect(state.queues).toHaveLength(1);
    expect(state.champSelect?.gameId).toBe(9001);
    expect(state.pickableChampionIds).toEqual([103, 157, 238]);
    expect(state.runePages).toHaveLength(2);
    expect(state.currentRunePageId).toBe(101);
    expect(state.friends).toHaveLength(1);
    expect(state.equippedWardSkinId).toBe(68);
    expect(state.emoteWheel.CENTER).toBe(3001);
    expect(state.settings).toEqual({ autoAccept: true, autoAcceptDelayMs: 500 });
  });

  it("routes WAMP events accurately across all major LCU URIs and deduplicates chat messages", () => {
    const store = useRiftStore.getState();
    store.applySnapshot(createSampleSnapshot({ stateSeq: 10 }));

    // 1. /lol-gameflow/v1/gameflow-phase
    store.applyWampEvent(
      {
        uri: "/lol-gameflow/v1/gameflow-phase",
        eventType: "Update",
        data: "ReadyCheck",
      },
      11
    );
    expect(useRiftStore.getState().gameflowPhase).toBe("ReadyCheck");
    expect(useRiftStore.getState().lastStateSeq).toBe(11);

    // 2. /lol-matchmaking/v1/ready-check
    const rc: ReadyCheckState = {
      state: "InProgress",
      playerResponse: "None",
      timer: 12,
      dodgeWarning: "None",
      declinerIds: [],
    };
    store.applyWampEvent(
      {
        uri: "/lol-matchmaking/v1/ready-check",
        eventType: "Create",
        data: rc,
      },
      12
    );
    expect(useRiftStore.getState().readyCheck).toEqual(rc);

    // Leaving ReadyCheck clears active readyCheck
    store.applyWampEvent(
      {
        uri: "/lol-gameflow/v1/gameflow-phase",
        eventType: "Update",
        data: "Lobby",
      },
      13
    );
    expect(useRiftStore.getState().gameflowPhase).toBe("Lobby");
    expect(useRiftStore.getState().readyCheck).toBeNull();

    // 3. /lol-lobby/v2/lobby (Update & Delete)
    const lobby: LobbyState = {
      partyId: "party-1",
      canStartActivity: true,
      gameConfig: {
        queueId: 420,
        mapId: 11,
        gameMode: "CLASSIC",
        isCustom: false,
        maxLobbySize: 2,
        showPositionSelector: true,
      },
      localMember: {
        summonerId: 1001,
        puuid: "puuid-self",
        summonerName: "HextechPilot",
        gameName: "HextechPilot",
        tagLine: "NA1",
        summonerIconId: 4568,
        summonerLevel: 284,
        isLeader: true,
        ready: true,
        allowedInviteOthers: true,
        allowedKickOthers: true,
        allowedStartActivity: true,
        firstPositionPreference: "MIDDLE",
        secondPositionPreference: "TOP",
      },
      members: [],
      invitations: [],
    };
    store.applyWampEvent(
      { uri: "/lol-lobby/v2/lobby", eventType: "Update", data: lobby },
      14
    );
    expect(useRiftStore.getState().lobby?.partyId).toBe("party-1");

    store.applyWampEvent(
      { uri: "/lol-lobby/v2/lobby", eventType: "Delete", data: null },
      15
    );
    expect(useRiftStore.getState().lobby).toBeNull();

    // 4. /lol-lobby/v2/received-invitations
    const invites: ReceivedInvitation[] = [
      {
        invitationId: "inv-77",
        fromSummonerId: 3001,
        fromSummonerName: "ShadowBlade",
        fromGameName: "ShadowBlade",
        fromTagLine: "KR1",
        state: "Pending",
        timestamp: new Date().toISOString(),
        canAcceptInvitation: true,
        gameConfig: { queueId: 420, mapId: 11, gameMode: "CLASSIC" },
      },
    ];
    store.applyWampEvent(
      {
        uri: "/lol-lobby/v2/received-invitations",
        eventType: "Update",
        data: invites,
      },
      16
    );
    expect(useRiftStore.getState().receivedInvitations).toHaveLength(1);
    expect(useRiftStore.getState().receivedInvitations[0].invitationId).toBe(
      "inv-77"
    );

    // 5. /lol-champ-select/v1/session
    const cs = createSampleChampSelect();
    store.applyWampEvent(
      { uri: "/lol-champ-select/v1/session", eventType: "Create", data: cs },
      17
    );
    expect(useRiftStore.getState().champSelect?.gameId).toBe(9001);

    // 6. /lol-champ-select/v1/skin-carousel-skins
    const skins: SkinCarouselItem[] = [
      {
        id: 103001,
        championId: 103,
        name: "Spirit Blossom Ahri",
        splashPath: "/splash/103001.jpg",
        isBase: false,
        unlocked: true,
        ownership: { owned: true },
        childSkins: [],
      },
    ];
    store.applyWampEvent(
      {
        uri: "/lol-champ-select/v1/skin-carousel-skins",
        eventType: "Update",
        data: skins,
      },
      18
    );
    expect(useRiftStore.getState().skinCarousel).toHaveLength(1);
    expect(useRiftStore.getState().skinCarousel[0].id).toBe(103001);

    // 7. /lol-perks/v1/pages and /lol-perks/v1/currentpage
    const updatedPages: RunePage[] = [
      {
        id: 201,
        name: "Sorcery Comet",
        primaryStyleId: 8200,
        subStyleId: 8300,
        selectedPerkIds: [8229, 8226, 8210, 8237, 8345, 8347, 5008, 5008, 5001],
        current: true,
        isActive: true,
        isDeletable: true,
        isEditable: true,
        isValid: true,
        order: 0,
      },
      {
        id: 202,
        name: "Precision Lethal",
        primaryStyleId: 8000,
        subStyleId: 8400,
        selectedPerkIds: [8008, 9111, 9104, 8014, 8444, 8451, 5005, 5008, 5001],
        current: false,
        isActive: true,
        isDeletable: true,
        isEditable: true,
        isValid: true,
        order: 1,
      },
    ];
    store.applyWampEvent(
      { uri: "/lol-perks/v1/pages", eventType: "Update", data: updatedPages },
      19
    );
    expect(useRiftStore.getState().runePages).toHaveLength(2);
    expect(useRiftStore.getState().currentRunePageId).toBe(201);

    store.applyWampEvent(
      { uri: "/lol-perks/v1/currentpage", eventType: "Update", data: 202 },
      20
    );
    expect(useRiftStore.getState().currentRunePageId).toBe(202);
    expect(
      useRiftStore.getState().runePages.find((p) => p.id === 202)?.current
    ).toBe(true);
    expect(
      useRiftStore.getState().runePages.find((p) => p.id === 201)?.current
    ).toBe(false);

    // 8. /lol-chat/v1/friends
    const nextFriends: Friend[] = [
      ...useRiftStore.getState().friends,
      {
        id: "friend-2@na1.pvp.net",
        puuid: "puuid-friend-2",
        summonerId: 3002,
        gameName: "StarlightLux",
        gameTag: "NA1",
        name: "StarlightLux",
        icon: 4571,
        availability: "dnd",
        statusMessage: "In Game",
        groupId: 1,
        groupName: "General",
        lol: { gameStatus: "inGame", championId: "99" },
      },
    ];
    store.applyWampEvent(
      { uri: "/lol-chat/v1/friends", eventType: "Update", data: nextFriends },
      21
    );
    expect(useRiftStore.getState().friends).toHaveLength(2);

    // 9. /lol-chat/v1/conversations/{id}/messages deduplication
    const incomingMsg: ChatMessage = {
      id: "msg-2",
      body: "Queue up?",
      fromId: "friend-1@na1.pvp.net",
      fromSummonerId: 3001,
      fromName: "ShadowBlade",
      timestamp: "2026-01-01T00:01:00.000Z",
      type: "chat",
    };
    const cid = encodeURIComponent("friend-1@na1.pvp.net");

    store.applyWampEvent(
      {
        uri: `/lol-chat/v1/conversations/${cid}/messages`,
        eventType: "Create",
        data: incomingMsg,
      },
      22
    );
    // Re-deliver same message ID with next stateSeq -> must deduplicate & not double-count unread
    store.applyWampEvent(
      {
        uri: `/lol-chat/v1/conversations/${cid}/messages`,
        eventType: "Create",
        data: incomingMsg,
      },
      23
    );

    const msgs =
      useRiftStore.getState().messagesByConversation["friend-1@na1.pvp.net"];
    expect(msgs.map((m) => m.id)).toEqual(["msg-1", "msg-2"]);
    expect(
      useRiftStore
        .getState()
        .conversations.find((c) => c.id === "friend-1@na1.pvp.net")
        ?.unreadMessageCount
    ).toBe(1);

    // Stale/out-of-order stateSeq <= lastStateSeq must be ignored
    store.applyWampEvent(
      {
        uri: "/lol-gameflow/v1/gameflow-phase",
        eventType: "Update",
        data: "InProgress",
      },
      20
    );
    expect(useRiftStore.getState().gameflowPhase).toBe("Lobby");
  });

  it("detects sequence gaps (stateSeq > lastStateSeq + 1) and triggers sync.fullState resync", async () => {
    const resyncedSnapshot = createSampleSnapshot({
      stateSeq: 20,
      gameflowPhase: "Matchmaking",
      settings: { autoAccept: true, autoAcceptDelayMs: 500 },
    });

    const { sendRpcSpy } = await connectWithMockRpc(async (method) => {
      if (method === "sync.fullState") {
        return resyncedSnapshot;
      }
      return { ok: true };
    }, createSampleSnapshot({ stateSeq: 10 }));

    expect(useRiftStore.getState().lastStateSeq).toBe(10);

    // Jump directly from seq 10 -> seq 14 (gap of 3 events)
    useRiftStore.getState().applyWampEvent(
      {
        uri: "/lol-gameflow/v1/gameflow-phase",
        eventType: "Update",
        data: "Lobby",
      },
      14
    );

    // Allow microtask resync promise to settle
    await vi.waitFor(() => {
      expect(sendRpcSpy).toHaveBeenCalledWith("sync.fullState", undefined);
      expect(useRiftStore.getState().lastStateSeq).toBe(20);
      expect(useRiftStore.getState().gameflowPhase).toBe("Matchmaking");
      expect(useRiftStore.getState().settings.autoAccept).toBe(true);
    });
  });

  it("applies optimistic UI mutations immediately, rolls back on RPC failure, and surfaces an error toast", async () => {
    let rejectHover!: (err: Error) => void;
    let rejectAutoAccept!: (err: Error) => void;
    let rejectSpells!: (err: Error) => void;

    await connectWithMockRpc(
      (method) => {
        if (method === "champSelect.hover") {
          return new Promise((_, reject) => {
            rejectHover = reject;
          });
        }
        if (method === "settings.setAutoAccept") {
          return new Promise((_, reject) => {
            rejectAutoAccept = reject;
          });
        }
        if (method === "champSelect.setSpells") {
          return new Promise((_, reject) => {
            rejectSpells = reject;
          });
        }
        return Promise.resolve({ ok: true });
      },
      createSampleSnapshot({
        stateSeq: 10,
        gameflowPhase: "ChampSelect",
        champSelect: createSampleChampSelect(),
        settings: { autoAccept: false, autoAcceptDelayMs: 1500 },
      })
    );

    // 1. Optimistic champion hover -> fails -> rolls back to championId 0 + toast
    const hoverPromise = useRiftStore.getState().hoverChampion(101, 103);
    expect(
      useRiftStore.getState().champSelect?.actions[0][0].championId
    ).toBe(103);

    rejectHover(new Error("Champion banned by enemy"));
    const hoverResult = await hoverPromise;
    expect(hoverResult).toBeNull();
    expect(
      useRiftStore.getState().champSelect?.actions[0][0].championId
    ).toBe(0);
    expect(useRiftStore.getState().toasts[0]).toMatchObject({
      type: "error",
      title: "Failed to hover champion",
      body: "Champion banned by enemy",
    });

    // 2. Optimistic Auto-Accept toggle -> fails -> rolls back to false + toast
    const autoAcceptPromise = useRiftStore.getState().setAutoAccept(true, 500);
    expect(useRiftStore.getState().settings).toEqual({
      autoAccept: true,
      autoAcceptDelayMs: 500,
    });

    rejectAutoAccept(new Error("Bridge settings locked"));
    const aaResult = await autoAcceptPromise;
    expect(aaResult).toBeNull();
    expect(useRiftStore.getState().settings).toEqual({
      autoAccept: false,
      autoAcceptDelayMs: 1500,
    });
    expect(useRiftStore.getState().toasts[0]).toMatchObject({
      type: "error",
      title: "Failed to update Auto-Accept setting",
      body: "Bridge settings locked",
    });

    // 3. Optimistic spell swap -> fails -> rolls back to (4, 14) + toast
    const spellPromise = useRiftStore
      .getState()
      .updateMySelection({ spell1Id: 14, spell2Id: 4 });
    expect(useRiftStore.getState().champSelect?.myTeam[0].spell1Id).toBe(14);
    expect(useRiftStore.getState().champSelect?.myTeam[0].spell2Id).toBe(4);

    rejectSpells(new Error("LCU rejected spell update"));
    const spellResult = await spellPromise;
    expect(spellResult).toBeNull();
    expect(useRiftStore.getState().champSelect?.myTeam[0].spell1Id).toBe(4);
    expect(useRiftStore.getState().champSelect?.myTeam[0].spell2Id).toBe(14);
    expect(useRiftStore.getState().toasts[0]).toMatchObject({
      type: "error",
      title: "Failed to update Champion Select loadout",
      body: "LCU rejected spell update",
    });
  });

  it("does NOT overwrite newer authoritative WAMP state when a stale optimistic RPC rejects late", async () => {
    let rejectLateHover!: (err: Error) => void;

    await connectWithMockRpc(
      (method) => {
        if (method === "champSelect.hover") {
          return new Promise((_, reject) => {
            rejectLateHover = reject;
          });
        }
        return Promise.resolve({ ok: true });
      },
      createSampleSnapshot({
        stateSeq: 10,
        gameflowPhase: "ChampSelect",
        champSelect: createSampleChampSelect(),
      })
    );

    // Start optimistic hover of Ahri (103) at seq=10
    const hoverPromise = useRiftStore.getState().hoverChampion(101, 103);
    expect(
      useRiftStore.getState().champSelect?.actions[0][0].championId
    ).toBe(103);

    // Before the RPC rejects, an authoritative WAMP event arrives at seq=11 with Akali (84) locked in
    const authoritativeSession = createSampleChampSelect();
    authoritativeSession.actions[0][0].championId = 84;
    authoritativeSession.actions[0][0].completed = true;
    authoritativeSession.myTeam[0].championId = 84;

    useRiftStore.getState().applyWampEvent(
      {
        uri: "/lol-champ-select/v1/session",
        eventType: "Update",
        data: authoritativeSession,
      },
      11
    );

    expect(useRiftStore.getState().lastStateSeq).toBe(11);
    expect(useRiftStore.getState().champSelect?.myTeam[0].championId).toBe(84);

    // Now the stale RPC fails late
    rejectLateHover(new Error("Timed out"));
    await hoverPromise;

    // Newer authoritative state (84, completed) must remain intact!
    const finalState = useRiftStore.getState();
    expect(finalState.champSelect?.actions[0][0].championId).toBe(84);
    expect(finalState.champSelect?.actions[0][0].completed).toBe(true);
    expect(finalState.champSelect?.myTeam[0].championId).toBe(84);
    // Error toast still surfaced so user knows the old RPC failed
    expect(finalState.toasts[0]).toMatchObject({
      type: "error",
      title: "Failed to hover champion",
    });
  });
});
