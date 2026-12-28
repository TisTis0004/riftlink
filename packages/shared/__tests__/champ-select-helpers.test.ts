import { describe, expect, it } from "vitest";
import {
  computeDraftUnavailableChampions,
  isLocalChampionLocked,
  isMemberChampionLocked,
  resolveLocalActiveChampSelectAction,
  resolveLocalPlayerCellId,
  type ChampSelectSession,
} from "../src/index.js";

function makeBaseSession(
  overrides: Partial<ChampSelectSession> = {}
): ChampSelectSession {
  return {
    gameId: 9001,
    localPlayerCellId: 0,
    timer: {
      adjustedTimeLeftInPhase: 25_000,
      internalNowInEpochMs: Date.now(),
      isInfinite: false,
      phase: "BAN_PICK",
      totalTimeInPhase: 30_000,
    },
    actions: [],
    myTeam: [
      {
        cellId: 0,
        team: 1,
        summonerId: 1001,
        puuid: "local-puuid",
        gameName: "LocalPlayer",
        displayName: "LocalPlayer",
        assignedPosition: "middle",
        championId: 0,
        championPickIntent: 0,
        selectedSkinId: 0,
        spell1Id: 4,
        spell2Id: 14,
        wardSkinId: 0,
      },
      {
        cellId: 1,
        team: 1,
        summonerId: 1002,
        puuid: "ally-puuid",
        gameName: "AllyPlayer",
        displayName: "AllyPlayer",
        assignedPosition: "top",
        championId: 0,
        championPickIntent: 0,
        selectedSkinId: 0,
        spell1Id: 4,
        spell2Id: 12,
        wardSkinId: 0,
      },
    ],
    theirTeam: [
      {
        cellId: 5,
        team: 2,
        summonerId: 0,
        assignedPosition: "top",
        championId: 0,
        championPickIntent: 0,
        selectedSkinId: 0,
        spell1Id: 4,
        spell2Id: 12,
        wardSkinId: 0,
      },
    ],
    bans: { myTeamBans: [], theirTeamBans: [], numBans: 10 },
    chatDetails: { multiUserChatId: "test-muc" },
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
    ...overrides,
  };
}

describe("champ-select-helpers (real LCU parity)", () => {
  it("resolves 0-indexed action IDs (id === 0) for Draft Ban and Practice Tool Pick", () => {
    const draftBan = makeBaseSession({
      localPlayerCellId: 0,
      actions: [
        [
          {
            id: 0,
            actorCellId: 0,
            championId: 238,
            completed: false,
            isAllyAction: true,
            isInProgress: true,
            type: "ban",
          },
        ],
        [
          {
            id: 10,
            actorCellId: 0,
            championId: 0,
            completed: false,
            isAllyAction: true,
            isInProgress: false,
            type: "pick",
          },
        ],
      ],
    });

    const banAction = resolveLocalActiveChampSelectAction(draftBan, {
      preferredActionId: 0,
      expectedType: "ban",
    });
    expect(banAction?.id).toBe(0);
    expect(banAction?.type).toBe("ban");

    const practiceTool = makeBaseSession({
      localPlayerCellId: 0,
      theirTeam: [],
      hasSimultaneousPicks: true,
      actions: [
        [
          {
            id: 0,
            actorCellId: 0,
            championId: 103,
            completed: false,
            isAllyAction: true,
            isInProgress: true,
            type: "pick",
          },
        ],
      ],
    });
    const pickAction = resolveLocalActiveChampSelectAction(practiceTool, {
      preferredActionId: 0,
      expectedType: "pick",
    });
    expect(pickAction?.id).toBe(0);
    expect(pickAction?.type).toBe("pick");
  });

  it("never marks local player's hovered pick as pickedIds or locked when real LCU sets member.championId on hover", () => {
    const session = makeBaseSession({
      localPlayerCellId: 0,
      myTeam: [
        {
          cellId: 0,
          team: 1,
          summonerId: 1001,
          assignedPosition: "middle",
          championId: 103, // Real LCU populates championId immediately on hover!
          championPickIntent: 103,
          selectedSkinId: 0,
          spell1Id: 4,
          spell2Id: 14,
          wardSkinId: 0,
        },
        {
          cellId: 1,
          team: 1,
          summonerId: 1002,
          assignedPosition: "top",
          championId: 64,
          championPickIntent: 64,
          selectedSkinId: 64000,
          spell1Id: 4,
          spell2Id: 11,
          wardSkinId: 0,
        },
      ],
      actions: [
        [
          {
            id: 11,
            actorCellId: 1,
            championId: 64,
            completed: true,
            isAllyAction: true,
            isInProgress: false,
            type: "pick",
          },
        ],
        [
          {
            id: 12,
            actorCellId: 0,
            championId: 103,
            completed: false,
            isAllyAction: true,
            isInProgress: true,
            type: "pick",
          },
        ],
      ],
    });

    const active = resolveLocalActiveChampSelectAction(session);
    expect(active?.id).toBe(12);
    expect(isLocalChampionLocked(session, 0)).toBe(false);
    expect(isMemberChampionLocked(session, 1)).toBe(true);

    const { pickedIds } = computeDraftUnavailableChampions(session, 0, active);
    expect(pickedIds.has(103)).toBe(false);
    expect(pickedIds.has(64)).toBe(true);
  });

  it("treats simultaneous ally pick hover (member.championId > 0, completed=false) as allyHoverIds, NOT pickedIds", () => {
    const session = makeBaseSession({
      localPlayerCellId: 0,
      myTeam: [
        {
          cellId: 0,
          team: 1,
          summonerId: 1001,
          assignedPosition: "middle",
          championId: 103,
          championPickIntent: 103,
          selectedSkinId: 0,
          spell1Id: 4,
          spell2Id: 14,
          wardSkinId: 0,
        },
        {
          cellId: 1,
          team: 1,
          summonerId: 1002,
          assignedPosition: "top",
          championId: 157, // Ally hovered Yasuo in simultaneous pick pair (NOT locked yet)
          championPickIntent: 0,
          selectedSkinId: 0,
          spell1Id: 4,
          spell2Id: 12,
          wardSkinId: 0,
        },
      ],
      actions: [
        [
          {
            id: 12,
            actorCellId: 0,
            championId: 103,
            completed: false,
            isAllyAction: true,
            isInProgress: true,
            type: "pick",
          },
          {
            id: 13,
            actorCellId: 1,
            championId: 157,
            completed: false,
            isAllyAction: true,
            isInProgress: true,
            type: "pick",
          },
        ],
      ],
    });

    const active = resolveLocalActiveChampSelectAction(session);
    const { pickedIds, allyHoverIds } = computeDraftUnavailableChampions(
      session,
      0,
      active
    );
    expect(pickedIds.has(157)).toBe(false);
    expect(pickedIds.has(103)).toBe(false);
    expect(allyHoverIds.has(157)).toBe(true);
  });

  it("never self-blocks local player's active uncompleted ban hover even if echoed in session.bans", () => {
    const session = makeBaseSession({
      localPlayerCellId: 0,
      bans: { myTeamBans: [238, 84], theirTeamBans: [157], numBans: 10 },
      actions: [
        [
          {
            id: 0,
            actorCellId: 0,
            championId: 84, // Local player hovering Akali to ban (not completed yet)
            completed: false,
            isAllyAction: true,
            isInProgress: true,
            type: "ban",
          },
          {
            id: 1,
            actorCellId: 1,
            championId: 238, // Ally already locked ban Zed
            completed: true,
            isAllyAction: true,
            isInProgress: false,
            type: "ban",
          },
        ],
      ],
    });

    const active = resolveLocalActiveChampSelectAction(session);
    const { bannedIds } = computeDraftUnavailableChampions(session, 0, active);
    expect(bannedIds.has(84)).toBe(false);
    expect(bannedIds.has(238)).toBe(true);
    expect(bannedIds.has(157)).toBe(true);
  });

  it("resolves Red-side localPlayerCellId (5..9) ban & pick turns accurately", () => {
    const redSession = makeBaseSession({
      localPlayerCellId: 7,
      myTeam: [
        {
          cellId: 5,
          team: 2,
          summonerId: 2001,
          assignedPosition: "top",
          championId: 0,
          championPickIntent: 0,
          selectedSkinId: 0,
          spell1Id: 4,
          spell2Id: 12,
          wardSkinId: 0,
        },
        {
          cellId: 7,
          team: 2,
          summonerId: 1001,
          puuid: "local-puuid",
          assignedPosition: "middle",
          championId: 0,
          championPickIntent: 0,
          selectedSkinId: 0,
          spell1Id: 4,
          spell2Id: 14,
          wardSkinId: 0,
        },
      ],
      theirTeam: [
        {
          cellId: 0,
          team: 1,
          summonerId: 0,
          assignedPosition: "top",
          championId: 0,
          championPickIntent: 0,
          selectedSkinId: 0,
          spell1Id: 4,
          spell2Id: 12,
          wardSkinId: 0,
        },
      ],
      actions: [
        [
          {
            id: 7,
            actorCellId: 7,
            championId: 238,
            completed: false,
            isAllyAction: true,
            isInProgress: true,
            type: "ban",
          },
        ],
        [
          {
            id: 17,
            actorCellId: 7,
            championId: 0,
            completed: false,
            isAllyAction: true,
            isInProgress: false,
            type: "pick",
          },
        ],
      ],
    });

    expect(resolveLocalPlayerCellId(redSession)).toBe(7);
    const active = resolveLocalActiveChampSelectAction(redSession);
    expect(active?.id).toBe(7);
    expect(active?.type).toBe("ban");
  });

  it("prevents stale PLANNING pick preferredActionId from hijacking active BAN_PICK ban turn", () => {
    const session = makeBaseSession({
      localPlayerCellId: 0,
      actions: [
        [
          {
            id: 0,
            actorCellId: 0,
            championId: 0,
            completed: false,
            isAllyAction: true,
            isInProgress: true,
            type: "ban",
          },
        ],
        [
          {
            id: 14,
            actorCellId: 0,
            championId: 103,
            completed: false,
            isAllyAction: true,
            isInProgress: false,
            type: "pick",
          },
        ],
      ],
    });

    // Even if a stale planning pick actionId (14) is passed, active ban (0) MUST win!
    const resolved = resolveLocalActiveChampSelectAction(session, {
      preferredActionId: 14,
      allowPlanningPick: false,
    });
    expect(resolved?.id).toBe(0);
    expect(resolved?.type).toBe("ban");
  });
});
