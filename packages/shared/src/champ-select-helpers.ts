import type { ChampSelectAction, ChampSelectSession } from "./lcu-types.js";

export type ChampSelectActionKind = "ban" | "pick";

export interface ResolveLocalActionOptions {
  localCellId?: number;
  preferredActionId?: number;
  expectedType?: ChampSelectActionKind;
  allowPlanningPick?: boolean;
}

export interface DraftUnavailableChampions {
  bannedIds: Set<number>;
  pickedIds: Set<number>;
  allyHoverIds: Set<number>;
}

/**
 * Resolves the local player's numeric cellId in Champion Select across
 * numeric/string coercion differences and optional summoner fallback.
 */
export function resolveLocalPlayerCellId(
  session: ChampSelectSession,
  summoner?: { puuid?: string; summonerId?: number } | null
): number {
  const myTeam = Array.isArray(session.myTeam) ? session.myTeam : [];
  const rawCell = Number(session.localPlayerCellId);

  if (
    Number.isFinite(rawCell) &&
    (myTeam.length === 0 || myTeam.some((m) => Number(m.cellId) === rawCell))
  ) {
    return rawCell;
  }

  if (summoner) {
    const matched = myTeam.find(
      (m) =>
        (Boolean(summoner.puuid) && m.puuid === summoner.puuid) ||
        (summoner.summonerId !== undefined &&
          Number(summoner.summonerId) > 0 &&
          Number(m.summonerId) === Number(summoner.summonerId))
    );
    if (matched) {
      return Number(matched.cellId);
    }
  }

  return Number.isFinite(rawCell) ? rawCell : -1;
}

/**
 * Returns the first uncompleted turn group in the 2D `session.actions` matrix
 * (ignoring `ten_bans_reveal`), or `null` during PLANNING / FINALIZATION / GAME_STARTING.
 */
export function resolveActiveTurnGroup(
  session: ChampSelectSession
): ChampSelectAction[] | null {
  const phase = String(session.timer?.phase ?? "").toUpperCase();
  if (
    phase === "PLANNING" ||
    phase === "FINALIZATION" ||
    phase === "GAME_STARTING"
  ) {
    return null;
  }

  const actions2d = Array.isArray(session.actions) ? session.actions : [];
  return (
    actions2d.find(
      (group) =>
        Array.isArray(group) &&
        group.some((a) => !a.completed && a.type !== "ten_bans_reveal")
    ) ?? null
  );
}

/**
 * Authoritatively checks whether a member's champion pick is truly LOCKED IN.
 *
 * In real League of Legends LCU, hovering a champion during an active pick turn
 * immediately populates `member.championId > 0` while `pickAction.completed` is
 * still `false`. Therefore, when pick actions exist for `cellId`, the champion
 * is only locked once the pick action(s) are completed.
 */
export function isMemberChampionLocked(
  session: ChampSelectSession,
  cellId: number
): boolean {
  const targetCell = Number(cellId);
  const actions2d = Array.isArray(session.actions) ? session.actions : [];
  const allActions = actions2d.flat();

  const memberPickActions = allActions.filter(
    (a) => a.type === "pick" && Number(a.actorCellId) === targetCell
  );

  if (memberPickActions.length > 0) {
    return (
      memberPickActions.some((a) => a.completed && a.championId > 0) &&
      memberPickActions.every((a) => a.completed)
    );
  }

  const allMembers = [
    ...(Array.isArray(session.myTeam) ? session.myTeam : []),
    ...(Array.isArray(session.theirTeam) ? session.theirTeam : []),
  ];
  const member = allMembers.find((m) => Number(m.cellId) === targetCell);
  if (!member || !(member.championId > 0)) {
    return false;
  }

  const phase = String(session.timer?.phase ?? "").toUpperCase();
  return (
    phase === "FINALIZATION" ||
    phase === "GAME_STARTING" ||
    Boolean(session.benchEnabled) ||
    allActions.some((a) => a.type === "pick" || a.type === "ban")
  );
}

export function isLocalChampionLocked(
  session: ChampSelectSession,
  localCellId: number
): boolean {
  return isMemberChampionLocked(session, localCellId);
}

/**
 * Resolves the local player's active Champion Select action safely across all
 * real LCU modes (0-indexed action IDs, simultaneous 10-bans, simultaneous picks,
 * Red-side cell IDs 5..9, Practice Tool, and legacy actionless lobbies).
 *
 * Priority guarantees a stale PLANNING pick action ID can never hijack an active
 * BAN_PICK ban turn, and synthetic actionless fallbacks use `id: -1` so they
 * never collide with real 0-indexed LCU action ID `0`.
 */
export function resolveLocalActiveChampSelectAction(
  session: ChampSelectSession,
  options: ResolveLocalActionOptions = {}
): ChampSelectAction | null {
  const localCellId =
    options.localCellId !== undefined
      ? Number(options.localCellId)
      : resolveLocalPlayerCellId(session);
  const expectedType = options.expectedType;
  const rawPref = options.preferredActionId;
  const prefId =
    rawPref !== undefined &&
    Number.isFinite(Number(rawPref)) &&
    Number(rawPref) >= 0
      ? Number(rawPref)
      : undefined;

  const actions2d = Array.isArray(session.actions) ? session.actions : [];
  const allActions = actions2d.flat();
  const phase = String(session.timer?.phase ?? "").toUpperCase();

  const matchesCandidate = (a: ChampSelectAction): boolean =>
    Number(a.actorCellId) === localCellId &&
    !a.completed &&
    (expectedType ? a.type === expectedType : a.type === "ban" || a.type === "pick");

  // Priority 1: Explicitly in-progress actions owned by local player
  const inProgressMatches = allActions.filter(
    (a) => matchesCandidate(a) && Boolean(a.isInProgress)
  );
  if (inProgressMatches.length > 0) {
    if (prefId !== undefined) {
      const exact = inProgressMatches.find((a) => Number(a.id) === prefId);
      if (exact) return exact;
    }
    return inProgressMatches[0];
  }

  // Priority 2: First active uncompleted turn group (handles simultaneous pick/ban pairs
  // where LCU omits `isInProgress` or flips it slightly late)
  const activeGroup = resolveActiveTurnGroup(session);
  if (activeGroup) {
    const groupMatches = activeGroup.filter(matchesCandidate);
    if (groupMatches.length > 0) {
      if (prefId !== undefined) {
        const exact = groupMatches.find((a) => Number(a.id) === prefId);
        if (exact) return exact;
      }
      return groupMatches[0];
    }
  }

  // Priority 3: Planning phase / explicit hover intent allowance
  if (options.allowPlanningPick === true) {
    if (prefId !== undefined) {
      const exact = allActions.find(
        (a) => matchesCandidate(a) && Number(a.id) === prefId
      );
      if (exact) return exact;
    }
    if (phase === "PLANNING" && expectedType !== "ban") {
      return (
        allActions.find(
          (a) =>
            Number(a.actorCellId) === localCellId &&
            !a.completed &&
            a.type === "pick"
        ) ?? null
      );
    }
  }

  // Priority 4: Exact preferredActionId fallback only when phase is non-standard
  // and no earlier uncompleted turn group belongs to another turn
  if (
    prefId !== undefined &&
    phase !== "PLANNING" &&
    phase !== "FINALIZATION" &&
    phase !== "GAME_STARTING" &&
    !activeGroup
  ) {
    const exact = allActions.find(
      (a) => matchesCandidate(a) && Number(a.id) === prefId
    );
    if (exact) return exact;
  }

  // Priority 5: Actionless legacy simultaneous lobby (`actions` is empty)
  if (
    allActions.length === 0 &&
    expectedType !== "ban" &&
    phase !== "PLANNING" &&
    phase !== "FINALIZATION" &&
    phase !== "GAME_STARTING" &&
    !isLocalChampionLocked(session, localCellId)
  ) {
    const localMember = (session.myTeam ?? []).find(
      (m) => Number(m.cellId) === localCellId
    );
    return {
      id: -1,
      actorCellId: localCellId,
      championId: localMember?.championId ?? 0,
      completed: false,
      isAllyAction: true,
      isInProgress: true,
      type: "pick",
    };
  }

  return null;
}

/**
 * Computes unavailable champions (`bannedIds`, `pickedIds`) and teammate hover
 * intentions (`allyHoverIds`) without ever letting uncompleted real-LCU hovers
 * self-disable the local player's Ban or Lock-In button.
 */
export function computeDraftUnavailableChampions(
  session: ChampSelectSession,
  localCellId: number,
  activeLocalAction: ChampSelectAction | null
): DraftUnavailableChampions {
  const bannedIds = new Set<number>();
  const completedBanIds = new Set<number>();
  const pickedIds = new Set<number>();
  const allyHoverIds = new Set<number>();

  const actions2d = Array.isArray(session.actions) ? session.actions : [];
  const allActions = actions2d.flat();
  const phase = String(session.timer?.phase ?? "").toUpperCase();
  const myTeam = Array.isArray(session.myTeam) ? session.myTeam : [];
  const theirTeam = Array.isArray(session.theirTeam) ? session.theirTeam : [];

  // 1. Completed bans from actions
  for (const action of allActions) {
    if (action.type === "ban" && action.completed && action.championId > 0) {
      completedBanIds.add(action.championId);
      bannedIds.add(action.championId);
    }
  }

  // 2. Bans from session.bans arrays (never let an uncompleted local ban hover self-block)
  const rawBans = [
    ...(session.bans?.myTeamBans ?? []),
    ...(session.bans?.theirTeamBans ?? []),
  ];
  for (const id of rawBans) {
    if (!(id > 0)) continue;
    const isOnlyLocalHoveredBan =
      activeLocalAction?.type === "ban" &&
      !activeLocalAction.completed &&
      id === activeLocalAction.championId &&
      !completedBanIds.has(id);
    if (isOnlyLocalHoveredBan) continue;
    bannedIds.add(id);
  }

  // 3. Picks & Ally hovers
  const myTeamCells = new Set<number>(myTeam.map((m) => Number(m.cellId)));
  const cellsWithUncompletedPick = new Set<number>(
    allActions
      .filter((a) => a.type === "pick" && !a.completed)
      .map((a) => Number(a.actorCellId))
  );

  for (const action of allActions) {
    if (action.type !== "pick" || !(action.championId > 0)) continue;
    const actorCell = Number(action.actorCellId);
    const isAlly = Boolean(action.isAllyAction) || myTeamCells.has(actorCell);
    if (action.completed) {
      if (!session.hasSimultaneousPicks || isAlly) {
        pickedIds.add(action.championId);
      }
    } else if (isAlly && actorCell !== Number(localCellId)) {
      allyHoverIds.add(action.championId);
    }
  }

  const membersToInspect = session.hasSimultaneousPicks
    ? myTeam
    : [...myTeam, ...theirTeam];

  for (const member of membersToInspect) {
    const cell = Number(member.cellId);
    const isAlly = myTeamCells.has(cell);

    if (member.championId > 0) {
      const hasUncompletedPick = cellsWithUncompletedPick.has(cell);
      const canTreatAsLocked =
        !hasUncompletedPick &&
        (allActions.length > 0 ||
          phase === "FINALIZATION" ||
          phase === "GAME_STARTING" ||
          Boolean(session.benchEnabled));

      if (canTreatAsLocked) {
        pickedIds.add(member.championId);
      } else if (isAlly && cell !== Number(localCellId)) {
        allyHoverIds.add(member.championId);
      }
    }

    if (isAlly && cell !== Number(localCellId) && member.championPickIntent > 0) {
      allyHoverIds.add(member.championPickIntent);
    }
  }

  return { bannedIds, pickedIds, allyHoverIds };
}
