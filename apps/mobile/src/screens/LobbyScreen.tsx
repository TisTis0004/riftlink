import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ViewStyle,
} from "react-native";
import {
  Check,
  ChevronRight,
  Crown,
  Flame,
  Layers,
  Play,
  Plus,
  Search,
  Sparkles,
  Swords,
  Target,
  User,
  UserMinus,
  UserPlus,
  Users,
  X,
  Zap,
} from "lucide-react";
import {
  CUSTOM_GAME_QUEUE_ID,
  KNOWN_QUEUE_CATALOG,
  PRACTICE_TOOL_QUEUE_ID,
  filterAndNormalizeQueues,
  getCleanQueueDisplayName,
  type Friend,
  type GameModeAssetKey,
  type GameQueue,
  type LobbyInvitation,
  type LobbyMember,
  type LobbyState,
  type PositionPreference,
  type RankedStats,
  type ReceivedInvitation,
} from "@riftlink/shared";
import { FONTS, HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";
import { useRiftStore } from "../state/store";
import { useAssetsStore } from "../state/assets-store";
import { CdnImage } from "../components/CdnImage";
import { BottomSheet } from "../components/BottomSheet";
import { CustomGameLobbyView } from "../components/CustomGameLobbyView";

type PlayModeKey = "sr" | "aram" | "other" | "training";

interface DisplayQueueItem {
  id: number;
  title: string;
  subtitle: string;
  teamSizeLabel: string;
  isRanked: boolean;
  disabledOffline: boolean;
  iconKind: "play" | "draft" | "solo" | "flex" | "aram" | "featured" | "training" | "custom";
}

const FIVE_LANES: readonly PositionPreference[] = [
  "TOP",
  "JUNGLE",
  "MIDDLE",
  "BOTTOM",
  "UTILITY",
];

const SELECTABLE_POSITIONS: ReadonlyArray<{
  key: PositionPreference;
  label: string;
}> = [
  { key: "TOP", label: "Top" },
  { key: "JUNGLE", label: "Jungle" },
  { key: "MIDDLE", label: "Mid" },
  { key: "BOTTOM", label: "Bot" },
  { key: "UTILITY", label: "Support" },
  { key: "FILL", label: "Fill" },
];

const OFFLINE_SR_QUEUES: readonly DisplayQueueItem[] = [
  {
    id: 480,
    title: "Swiftplay",
    subtitle: "Swiftplay",
    teamSizeLabel: "5v5",
    isRanked: false,
    disabledOffline: true,
    iconKind: "play",
  },
  {
    id: 400,
    title: "Normal",
    subtitle: "Draft Pick",
    teamSizeLabel: "5v5",
    isRanked: false,
    disabledOffline: true,
    iconKind: "draft",
  },
  {
    id: 420,
    title: "Ranked Solo/Duo",
    subtitle: "Ranked Solo/Duo",
    teamSizeLabel: "5v5",
    isRanked: true,
    disabledOffline: true,
    iconKind: "solo",
  },
  {
    id: 440,
    title: "Ranked Flex",
    subtitle: "Ranked Flex 5v5",
    teamSizeLabel: "5v5",
    isRanked: true,
    disabledOffline: true,
    iconKind: "flex",
  },
];

const OFFLINE_ARAM_QUEUES: readonly DisplayQueueItem[] = [
  {
    id: 450,
    title: "ARAM",
    subtitle: "Howling Abyss — 5v5 All Random All Mid",
    teamSizeLabel: "5v5",
    isRanked: false,
    disabledOffline: true,
    iconKind: "aram",
  },
];

export interface LobbyQueueReadiness {
  canQueue: boolean;
  guidanceNote: string | null;
}

function canAssignAllFiveLanes(humans: readonly LobbyMember[]): boolean {
  const options = humans.map((m) => {
    const first = m.firstPositionPreference;
    const second = m.secondPositionPreference;
    if (first === "FILL" || second === "FILL") {
      return [...FIVE_LANES];
    }
    const allowed: PositionPreference[] = [];
    if (FIVE_LANES.includes(first)) allowed.push(first);
    if (FIVE_LANES.includes(second) && !allowed.includes(second)) {
      allowed.push(second);
    }
    return allowed;
  });

  const used = new Set<PositionPreference>();
  const dfs = (idx: number): boolean => {
    if (idx === options.length) return true;
    for (const lane of options[idx]) {
      if (used.has(lane)) continue;
      used.add(lane);
      if (dfs(idx + 1)) return true;
      used.delete(lane);
    }
    return false;
  };
  return dfs(0);
}

function translateLcuRestriction(code: string): string {
  if (/Position|Role/i.test(code)) {
    return "Adjust your party's lane selections so teammates cover enough different roles.";
  }
  if (/Rank|Tier|Division|Premade/i.test(code)) {
    return "Party size or rank difference isn't eligible for this ranked queue.";
  }
  if (/Penalty|Dodge|Leaver/i.test(code)) {
    return "A player in the lobby currently has a matchmaking cooldown timer.";
  }
  if (/Level/i.test(code)) {
    return "A player in the lobby doesn't meet the level requirement for this mode.";
  }
  return "Your party isn't ready to queue yet — check everyone's lane selections.";
}

/**
 * Evaluates whether the lobby can legally enter matchmaking, enforcing Riot's
 * solo & party lane variety rules and translating any LCU restrictions into
 * clear, non-technical guidance (never exposing raw LCU restriction codes).
 */
export function evaluateLobbyQueueReadiness(
  lobby: LobbyState | null,
  isSearching: boolean
): LobbyQueueReadiness {
  if (!lobby || isSearching) {
    return { canQueue: false, guidanceNote: null };
  }

  const localFirst = lobby.localMember.firstPositionPreference;
  const localSecond = lobby.localMember.secondPositionPreference;
  const localIsLeader = Boolean(lobby.localMember.isLeader);

  if (lobby.gameConfig.showPositionSelector) {
    const localIncomplete =
      !localFirst ||
      localFirst === "UNSELECTED" ||
      (localFirst !== "FILL" && (!localSecond || localSecond === "UNSELECTED"));
    if (localIncomplete) {
      return {
        canQueue: false,
        guidanceNote: localIsLeader
          ? "Select both a primary and secondary lane before finding a match."
          : "Select your primary and secondary lanes while waiting for the leader.",
      };
    }

    if (localFirst !== "FILL" && localFirst === localSecond) {
      return {
        canQueue: false,
        guidanceNote: "Your primary and secondary lanes must be different.",
      };
    }

    const humans = lobby.members.filter((m) => !m.isBot);
    for (const member of humans) {
      const f = member.firstPositionPreference;
      const s = member.secondPositionPreference;
      if (
        !f ||
        f === "UNSELECTED" ||
        (f !== "FILL" && (!s || s === "UNSELECTED")) ||
        (f !== "FILL" && f === s)
      ) {
        return {
          canQueue: false,
          guidanceNote:
            "Waiting for everyone in the lobby to pick two different lanes.",
        };
      }
    }

    // Party lane variety validation:
    // - For 2..4 players: every subset of size k >= 2 without FILL must cover at least k + 1 unique lanes
    //   (e.g., 2 players picking (Mid, Top) and (Top, Mid) only cover 2 lanes instead of 3).
    // - For 5 players: players must be assignable across all 5 distinct lanes.
    if (humans.length >= 2 && humans.length <= 4) {
      const totalMasks = 1 << humans.length;
      for (let mask = 1; mask < totalMasks; mask++) {
        const subset: LobbyMember[] = [];
        for (let i = 0; i < humans.length; i++) {
          if (mask & (1 << i)) subset.push(humans[i]);
        }
        if (subset.length < 2) continue;

        const hasFill = subset.some(
          (m) =>
            m.firstPositionPreference === "FILL" ||
            m.secondPositionPreference === "FILL"
        );
        if (hasFill) continue;

        const uniqueLanes = new Set<PositionPreference>();
        for (const m of subset) {
          if (FIVE_LANES.includes(m.firstPositionPreference)) {
            uniqueLanes.add(m.firstPositionPreference);
          }
          if (FIVE_LANES.includes(m.secondPositionPreference)) {
            uniqueLanes.add(m.secondPositionPreference);
          }
        }
        if (uniqueLanes.size < subset.length + 1) {
          return {
            canQueue: false,
            guidanceNote:
              "Your party needs more lane variety — teammates can't share the exact same lane pair (like Mid/Top and Top/Mid).",
          };
        }
      }
    } else if (humans.length === 5) {
      if (!canAssignAllFiveLanes(humans)) {
        return {
          canQueue: false,
          guidanceNote:
            "Your 5-player party needs to cover all 5 lanes before starting matchmaking.",
        };
      }
    }
  }

  if (!localIsLeader) {
    return {
      canQueue: false,
      guidanceNote: "Waiting for the lobby leader to start matchmaking.",
    };
  }

  if (lobby.restrictions && lobby.restrictions.length > 0) {
    return {
      canQueue: false,
      guidanceNote: translateLcuRestriction(
        lobby.restrictions[0].restrictionCode || ""
      ),
    };
  }

  if (lobby.canStartActivity === false) {
    return {
      canQueue: false,
      guidanceNote:
        "Your lobby isn't ready to start matchmaking yet — check everyone's selected lanes.",
    };
  }

  return { canQueue: true, guidanceNote: null };
}

function isCoopQueue(queue: GameQueue): boolean {
  const known = KNOWN_QUEUE_CATALOG[queue.id];
  if (known) return known.group === "coop";
  return (
    queue.category === "VersusAi" ||
    /co-?op|versus ai|\bai\b|intro bots|beginner bots|intermediate bots/i.test(
      `${queue.name} ${queue.shortName}`
    )
  );
}

function isAramQueue(queue: GameQueue): boolean {
  const known = KNOWN_QUEUE_CATALOG[queue.id];
  if (known) return known.group === "aram";
  return (
    !isCoopQueue(queue) &&
    (queue.id === 450 ||
      queue.mapId === 12 ||
      queue.gameMode.toUpperCase() === "ARAM")
  );
}

function isSummonersRiftPvpQueue(queue: GameQueue): boolean {
  const known = KNOWN_QUEUE_CATALOG[queue.id];
  if (known) return known.group === "sr";
  if (isCoopQueue(queue) || isAramQueue(queue)) return false;
  const mode = queue.gameMode.toUpperCase();
  return (
    queue.id === 480 ||
    queue.id === 490 ||
    queue.id === 430 ||
    queue.id === 400 ||
    queue.id === 420 ||
    queue.id === 440 ||
    (queue.mapId === 11 && (mode === "CLASSIC" || mode === "SWIFTPLAY"))
  );
}

function pickQueueIconKind(queue: GameQueue): DisplayQueueItem["iconKind"] {
  if (queue.id === 420) return "solo";
  if (queue.id === 440) return "flex";
  if (queue.id === 400) return "draft";
  if (queue.id === 480 || queue.id === 490 || queue.id === 430) return "play";
  if (isAramQueue(queue)) return "aram";
  return "featured";
}

function toDisplayQueue(queue: GameQueue): DisplayQueueItem {
  const known = KNOWN_QUEUE_CATALOG[queue.id];
  const title =
    known?.title ||
    queue.name ||
    queue.shortName ||
    getCleanQueueDisplayName(queue.id, queue);
  const rawDesc =
    known?.subtitle ||
    (queue.description && queue.description.trim() !== title.trim()
      ? queue.description.trim()
      : formatGameModeLabel(queue.gameMode));
  const teamSizeLabel =
    queue.numPlayersPerTeam > 0
      ? `${queue.numPlayersPerTeam}v${queue.numPlayersPerTeam}`
      : "5v5";
  const isRanked =
    Boolean(queue.isRanked || known?.isRanked) ||
    queue.id === 420 ||
    queue.id === 440 ||
    /ranked/i.test(title);

  return {
    id: queue.id,
    title,
    subtitle: rawDesc,
    teamSizeLabel,
    isRanked,
    disabledOffline: false,
    iconKind: pickQueueIconKind(queue),
  };
}

function formatTimer(totalSeconds: number): string {
  const clamped = Math.max(
    0,
    Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0)
  );
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function cleanLobbyMemberName(member: LobbyMember): string {
  if (member.gameName && member.gameName.trim().length > 0) {
    return member.gameName.trim();
  }
  const stripped = (member.summonerName || "").split("#")[0]?.trim();
  return stripped || "Summoner";
}

function formatInviterName(inv: ReceivedInvitation): string {
  if (inv.fromGameName && inv.fromGameName.trim().length > 0) {
    return inv.fromGameName.trim();
  }
  return (inv.fromSummonerName || "Summoner").split("#")[0].trim();
}

function formatFriendName(friend: Friend): string {
  if (friend.gameName && friend.gameName.trim().length > 0) {
    return friend.gameName.trim();
  }
  return (friend.name || "Summoner").split("#")[0].trim();
}

function formatGameModeLabel(mode: string): string {
  const upper = (mode || "").trim().toUpperCase();
  switch (upper) {
    case "CLASSIC":
      return "Summoner's Rift";
    case "ARAM":
      return "Howling Abyss";
    case "CHERRY":
      return "Arena";
    case "URF":
      return "URF";
    case "ULTBOOK":
      return "Ultimate Spellbook";
    case "SWIFTPLAY":
      return "Swiftplay";
    case "PRACTICETOOL":
      return "Practice Tool";
    default:
      return mode || "Special Mode";
  }
}

function getLocalRankSubtitle(
  ranked: RankedStats | null,
  level: number
): string {
  const solo = ranked?.queueMap?.["RANKED_SOLO_5x5"];
  const highest = solo && solo.tier !== "UNRANKED" ? solo : ranked?.highestRankedEntry;
  if (highest && highest.tier && highest.tier !== "UNRANKED") {
    const apex =
      highest.tier === "MASTER" ||
      highest.tier === "GRANDMASTER" ||
      highest.tier === "CHALLENGER";
    return apex || !highest.division
      ? highest.tier
      : `${highest.tier} ${highest.division}`;
  }
  return `LEVEL ${level || 1}`;
}

function getLobbyAssetKey(lobby: LobbyState): GameModeAssetKey {
  const mode = (lobby.gameConfig.gameMode || "").toUpperCase();
  if (mode === "PRACTICETOOL") return "training";
  if (lobby.gameConfig.isCustom) return "custom";
  if (lobby.gameConfig.mapId === 12 || mode === "ARAM") return "aram";
  if (
    mode === "CHERRY" ||
    mode === "URF" ||
    mode === "ONEFORALL" ||
    mode === "NEXUSBLITZ" ||
    mode === "ULTBOOK"
  ) {
    return "featured";
  }
  return "sr";
}

function getPresenceDotColor(availability: string): string {
  switch (availability) {
    case "chat":
    case "mobile":
      return HEXTECH.green;
    case "dnd":
      return HEXTECH.cyan;
    case "away":
      return HEXTECH.amber;
    default:
      return HEXTECH.textMuted;
  }
}

function renderQueueOptionIcon(kind: DisplayQueueItem["iconKind"]): React.JSX.Element {
  switch (kind) {
    case "play":
      return <Play size={18} color={HEXTECH.gold} fill={HEXTECH.gold} />;
    case "draft":
      return <Layers size={18} color={HEXTECH.gold} />;
    case "solo":
      return <Crown size={18} color={HEXTECH.gold} />;
    case "flex":
      return <Users size={18} color={HEXTECH.gold} />;
    case "aram":
      return <Swords size={18} color={HEXTECH.gold} />;
    case "training":
      return <Target size={18} color={HEXTECH.gold} />;
    case "custom":
      return <Swords size={18} color={HEXTECH.gold} />;
    case "featured":
    default:
      return <Flame size={18} color={HEXTECH.gold} />;
  }
}

export function LobbyScreen(): React.JSX.Element {
  const gameflowPhase = useRiftStore((s) => s.gameflowPhase);
  const ranked = useRiftStore((s) => s.ranked);
  const queues = useRiftStore((s) => s.queues);
  const lobby = useRiftStore((s) => s.lobby);
  const lcuConnected = useRiftStore((s) => s.lcuConnected);
  const searchState = useRiftStore((s) => s.searchState);
  const receivedInvitations = useRiftStore((s) => s.receivedInvitations);
  const friends = useRiftStore((s) => s.friends);
  const settings = useRiftStore((s) => s.settings);

  const createLobby = useRiftStore((s) => s.createLobby);
  const leaveLobby = useRiftStore((s) => s.leaveLobby);
  const setPositions = useRiftStore((s) => s.setPositions);
  const inviteToLobby = useRiftStore((s) => s.inviteToLobby);
  const kickLobbyMember = useRiftStore((s) => s.kickLobbyMember);
  const promoteLobbyMember = useRiftStore((s) => s.promoteLobbyMember);
  const respondPartyInvite = useRiftStore((s) => s.respondPartyInvite);
  const startSearch = useRiftStore((s) => s.startSearch);
  const stopSearch = useRiftStore((s) => s.stopSearch);
  const setAutoAccept = useRiftStore((s) => s.setAutoAccept);

  const service = useAssetsStore((s) => s.service);

  const [selectedMode, setSelectedMode] = useState<PlayModeKey>("sr");
  const [inviteSheetOpen, setInviteSheetOpen] = useState(false);
  const [rolePickerOpen, setRolePickerOpen] = useState(false);
  const [inviteSearch, setInviteSearch] = useState("");
  const [creatingQueueId, setCreatingQueueId] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);

  const isSearching = Boolean(
    searchState?.isCurrentlyInQueue ||
      searchState?.searchState === "Searching" ||
      gameflowPhase === "Matchmaking"
  );

  useEffect(() => {
    if (!isSearching) {
      setElapsedSeconds(0);
      return;
    }

    const initial =
      typeof searchState?.timeInQueue === "number" &&
      Number.isFinite(searchState.timeInQueue)
        ? Math.max(0, Math.floor(searchState.timeInQueue))
        : 0;
    setElapsedSeconds(initial);

    const timer = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);

    return () => clearInterval(timer);
  }, [isSearching, searchState?.timeInQueue]);

  const queueMap = useMemo(() => {
    const map = new Map<number, GameQueue>();
    for (const q of queues) {
      map.set(q.id, q);
    }
    return map;
  }, [queues]);

  const pendingReceivedInvitations = useMemo(
    () =>
      receivedInvitations.filter(
        (inv) => inv.state !== "Accepted" && inv.state !== "Declined"
      ),
    [receivedInvitations]
  );

  const availableQueues = useMemo(() => {
    return filterAndNormalizeQueues(queues);
  }, [queues]);

  const modeQueues = useMemo<DisplayQueueItem[]>(() => {
    if (selectedMode === "training") {
      return [
        {
          id: PRACTICE_TOOL_QUEUE_ID,
          title: "Practice Tool",
          subtitle: "Sandbox on Summoner's Rift — test champions, combos & bots",
          teamSizeLabel: "5v5",
          isRanked: false,
          disabledOffline: !lcuConnected,
          iconKind: "training",
        },
        {
          id: CUSTOM_GAME_QUEUE_ID,
          title: "Custom Game",
          subtitle: "5v5 custom teams — invite friends, switch sides & add bots",
          teamSizeLabel: "5v5",
          isRanked: false,
          disabledOffline: !lcuConnected,
          iconKind: "custom",
        },
      ];
    }

    if (selectedMode === "sr") {
      if (availableQueues.length === 0) {
        return [...OFFLINE_SR_QUEUES];
      }

      const srPool = availableQueues.filter(isSummonersRiftPvpQueue);
      if (srPool.length === 0) {
        return [...OFFLINE_SR_QUEUES];
      }

      return [...srPool]
        .sort((a, b) => {
          const orderA = KNOWN_QUEUE_CATALOG[a.id]?.order ?? 99;
          const orderB = KNOWN_QUEUE_CATALOG[b.id]?.order ?? 99;
          if (orderA !== orderB) return orderA - orderB;
          return a.name.localeCompare(b.name);
        })
        .map((q) => toDisplayQueue(q));
    }

    if (selectedMode === "aram") {
      const aramPool = availableQueues.filter(isAramQueue);
      if (aramPool.length === 0) {
        return availableQueues.length === 0 ? [...OFFLINE_ARAM_QUEUES] : [];
      }
      return [...aramPool]
        .sort((a, b) => {
          const orderA = KNOWN_QUEUE_CATALOG[a.id]?.order ?? 99;
          const orderB = KNOWN_QUEUE_CATALOG[b.id]?.order ?? 99;
          if (orderA !== orderB) return orderA - orderB;
          return a.name.localeCompare(b.name);
        })
        .map((q) => toDisplayQueue(q));
    }

    const otherPool = availableQueues.filter(
      (q) => !isSummonersRiftPvpQueue(q) && !isAramQueue(q)
    );
    return [...otherPool]
      .sort((a, b) => {
        const aCoop = isCoopQueue(a) ? 1 : 0;
        const bCoop = isCoopQueue(b) ? 1 : 0;
        if (aCoop !== bCoop) return aCoop - bCoop;
        const orderA = KNOWN_QUEUE_CATALOG[a.id]?.order ?? 99;
        const orderB = KNOWN_QUEUE_CATALOG[b.id]?.order ?? 99;
        if (orderA !== orderB) return orderA - orderB;
        return (a.name || a.shortName).localeCompare(b.name || b.shortName);
      })
      .map((q) => toDisplayQueue(q));
  }, [availableQueues, lcuConnected, selectedMode]);

  const activeQueue = useMemo(() => {
    if (!lobby) return null;
    return queueMap.get(lobby.gameConfig.queueId) ?? null;
  }, [lobby, queueMap]);

  const invitationBySummonerId = useMemo(() => {
    const map = new Map<number, LobbyInvitation>();
    if (!lobby) return map;
    for (const inv of lobby.invitations) {
      map.set(inv.toSummonerId, inv);
    }
    return map;
  }, [lobby]);

  const partyMemberIds = useMemo(() => {
    const ids = new Set<number>();
    if (!lobby) return ids;
    for (const m of lobby.members) {
      ids.add(m.summonerId);
    }
    return ids;
  }, [lobby]);

  const onlineFriendsForInvite = useMemo(() => {
    const query = inviteSearch.trim().toLowerCase();
    return friends
      .filter((f) => f.availability !== "offline")
      .filter((f) => {
        if (!query) return true;
        const haystack = `${f.gameName} #${f.gameTag} ${f.name}`.toLowerCase();
        return haystack.includes(query);
      })
      .sort((a, b) => {
        const rank = (avail: string) =>
          avail === "chat" ? 0 : avail === "mobile" ? 1 : avail === "away" ? 2 : 3;
        const diff = rank(a.availability) - rank(b.availability);
        if (diff !== 0) return diff;
        return formatFriendName(a).localeCompare(formatFriendName(b));
      });
  }, [friends, inviteSearch]);

  const sortedMembers = useMemo(() => {
    if (!lobby) return [];
    const localId = lobby.localMember.summonerId;
    return [...lobby.members].sort((a, b) => {
      if (a.isLeader !== b.isLeader) return a.isLeader ? -1 : 1;
      if (a.summonerId === localId) return -1;
      if (b.summonerId === localId) return 1;
      return cleanLobbyMemberName(a).localeCompare(cleanLobbyMemberName(b));
    });
  }, [lobby]);

  const queueReadiness = useMemo(
    () => evaluateLobbyQueueReadiness(lobby, isSearching),
    [lobby, isSearching]
  );

  const handleCreateLobby = useCallback(
    async (queueId: number) => {
      setCreatingQueueId(queueId);
      try {
        await Promise.resolve(createLobby(queueId));
      } finally {
        setCreatingQueueId(null);
      }
    },
    [createLobby]
  );

  const handleSelectPrimaryPosition = useCallback(
    (pos: PositionPreference) => {
      if (!lobby) return;
      const currentFirst = lobby.localMember.firstPositionPreference;
      const currentSecond = lobby.localMember.secondPositionPreference;

      if (pos === "FILL") {
        void setPositions("FILL", "UNSELECTED");
        return;
      }

      if (pos === currentSecond) {
        const nextSecond: PositionPreference =
          currentFirst !== "UNSELECTED" &&
          currentFirst !== pos &&
          currentFirst !== "FILL"
            ? currentFirst
            : "UNSELECTED";
        void setPositions(pos, nextSecond);
        return;
      }

      void setPositions(pos, currentSecond);
    },
    [lobby, setPositions]
  );

  const handleSelectSecondaryPosition = useCallback(
    (pos: PositionPreference) => {
      if (!lobby) return;
      const currentFirst = lobby.localMember.firstPositionPreference;
      const currentSecond = lobby.localMember.secondPositionPreference;

      if (pos === currentFirst && pos !== "FILL") {
        const nextFirst: PositionPreference =
          currentSecond !== "UNSELECTED" && currentSecond !== pos
            ? currentSecond
            : "UNSELECTED";
        void setPositions(nextFirst, pos);
        return;
      }

      void setPositions(currentFirst, pos);
    },
    [lobby, setPositions]
  );

  const resolveQueueName = useCallback(
    (queueId: number, fallbackMode?: string): string => {
      const found = queueMap.get(queueId) ?? null;
      return getCleanQueueDisplayName(queueId, found, fallbackMode);
    },
    [queueMap]
  );

  const localIsLeader = Boolean(lobby?.localMember?.isLeader);
  const isPracticeOrCustom = Boolean(
    lobby?.gameConfig?.isCustom ||
      lobby?.gameConfig?.gameMode?.toUpperCase() === "PRACTICETOOL" ||
      lobby?.gameConfig?.queueId === PRACTICE_TOOL_QUEUE_ID ||
      lobby?.gameConfig?.queueId === CUSTOM_GAME_QUEUE_ID
  );

  const renderInviteFriendsSheet = () => (
    <BottomSheet
      visible={inviteSheetOpen}
      onClose={() => setInviteSheetOpen(false)}
      title="Invite Friends"
      subtitle="Online friends available to join your lobby"
      testID="invite-friends-sheet"
    >
      <View style={styles.inviteSearchBox}>
        <Search size={16} color={HEXTECH.textMuted} />
        <TextInput
          value={inviteSearch}
          onChangeText={setInviteSearch}
          placeholder="Search online friends..."
          placeholderTextColor={HEXTECH.textMuted}
          style={styles.inviteSearchInput}
          autoCapitalize="none"
          autoCorrect={false}
          testID="invite-friends-search"
        />
        {inviteSearch.length > 0 ? (
          <Pressable
            onPress={() => setInviteSearch("")}
            style={styles.clearInputBtn}
            accessibilityLabel="Clear search"
          >
            <X size={15} color={HEXTECH.textSecondary} />
          </Pressable>
        ) : null}
      </View>

      {onlineFriendsForInvite.length === 0 ? (
        <View style={styles.emptyInviteBox}>
          <Users size={26} color={HEXTECH.textMuted} />
          <Text style={styles.emptyInviteText}>
            No online friends found to invite.
          </Text>
        </View>
      ) : (
        <View style={styles.inviteFriendsList}>
          {onlineFriendsForInvite.map((friend) => {
            const alreadyInParty = partyMemberIds.has(friend.summonerId);
            const existingInvite = invitationBySummonerId.get(friend.summonerId);
            const isPending = existingInvite?.state === "Pending";

            return (
              <View
                key={friend.id}
                style={styles.inviteFriendRow}
                testID={`invite-friend-row-${friend.summonerId}`}
              >
                <View style={styles.friendAvatarWrap}>
                  <CdnImage
                    source={service.getProfileIconUrl(friend.icon)}
                    size={38}
                    borderRadius={19}
                    alt={formatFriendName(friend)}
                  />
                  <View
                    style={[
                      styles.presenceDot,
                      {
                        backgroundColor: getPresenceDotColor(friend.availability),
                      },
                    ]}
                  />
                </View>

                <View style={styles.friendNameCol}>
                  <Text style={styles.friendNameText} numberOfLines={1}>
                    {formatFriendName(friend)}
                  </Text>
                  <Text style={styles.friendStatusText} numberOfLines={1}>
                    {friend.lol?.gameStatus === "inGame"
                      ? "In Game"
                      : friend.availability === "away"
                        ? "Away"
                        : "Online"}
                  </Text>
                </View>

                {alreadyInParty ? (
                  <View style={styles.inPartyTag}>
                    <Text style={styles.inPartyTagText}>In Party</Text>
                  </View>
                ) : isPending ? (
                  <View style={styles.pendingTag}>
                    <Text style={styles.pendingTagText}>Invited</Text>
                  </View>
                ) : (
                  <Pressable
                    onPress={() => void inviteToLobby(friend.summonerId)}
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.sendInviteBtn,
                      pressed && styles.pressed,
                    ]}
                    testID={`send-invite-${friend.summonerId}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Invite ${formatFriendName(friend)}`}
                  >
                    <UserPlus size={14} color={HEXTECH.bg} />
                    <Text style={styles.sendInviteBtnText}>Invite</Text>
                  </Pressable>
                )}
              </View>
            );
          })}
        </View>
      )}
    </BottomSheet>
  );

  // Dedicated Practice Tool & Custom Game Lobby Page
  if (lobby !== null && isPracticeOrCustom) {
    return (
      <View style={styles.container} testID="lobby-screen">
        <CustomGameLobbyView
          lobby={lobby}
          onOpenInviteSheet={() => setInviteSheetOpen(true)}
        />
        {renderInviteFriendsSheet()}
      </View>
    );
  }

  const cardGradientWeb: ViewStyle | undefined =
    Platform.OS === "web"
      ? ({
          backgroundImage:
            "linear-gradient(180deg, rgba(5, 13, 24, 0.14) 0%, rgba(5, 13, 24, 0.54) 56%, rgba(4, 10, 20, 0.94) 100%)",
        } as unknown as ViewStyle)
      : undefined;

  const lobbyBannerGradientWeb: ViewStyle | undefined =
    Platform.OS === "web"
      ? ({
          backgroundImage:
            "linear-gradient(135deg, rgba(16, 62, 54, 0.88) 0%, rgba(11, 44, 48, 0.9) 55%, rgba(8, 28, 38, 0.95) 100%)",
        } as unknown as ViewStyle)
      : undefined;

  const MODE_CARDS: ReadonlyArray<{
    key: PlayModeKey;
    assetKey: GameModeAssetKey;
    title: string;
    subtitle: string;
    testID: string;
  }> = [
    {
      key: "sr",
      assetKey: "sr",
      title: "Summoner's Rift",
      subtitle: "Classic 5v5 League of Legends gameplay",
      testID: "mode-card-sr",
    },
    {
      key: "aram",
      assetKey: "aram",
      title: "ARAM",
      subtitle: "All Mid — One lane, random champions",
      testID: "mode-card-aram",
    },
    {
      key: "other",
      assetKey: "featured",
      title: "Featured & AI",
      subtitle: "Rotating modes & Co-op vs. AI battles",
      testID: "mode-card-other",
    },
    {
      key: "training",
      assetKey: "training",
      title: "Training & Custom",
      subtitle: "Practice Tool sandbox & 5v5 Custom games",
      testID: "mode-card-training",
    },
  ];

  const openSpots = lobby
    ? Math.max(0, (lobby.gameConfig.maxLobbySize || 5) - lobby.members.length)
    : 0;
  const maxSlots = lobby ? Math.min(5, Math.max(1, lobby.gameConfig.maxLobbySize || 5)) : 5;
  const lobbyAssetKey: GameModeAssetKey = lobby ? getLobbyAssetKey(lobby) : "sr";

  return (
    <View style={styles.container} testID="lobby-screen">
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          lobby ? styles.scrollContentWithDock : null,
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Incoming Party Invitations */}
        {pendingReceivedInvitations.length > 0 ? (
          <View style={styles.sectionBlock} testID="incoming-invitations-section">
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <Sparkles size={15} color={HEXTECH.gold} />
                <Text style={styles.sectionEyebrow}>INCOMING INVITATIONS</Text>
              </View>
            </View>

            {pendingReceivedInvitations.map((inv) => {
              const queueLabel =
                inv.gameConfig.inviteGameType ||
                resolveQueueName(inv.gameConfig.queueId, inv.gameConfig.gameMode);

              return (
                <View
                  key={inv.invitationId}
                  style={styles.inviteBannerCard}
                  testID={`received-invite-${inv.invitationId}`}
                >
                  <View style={styles.inviteInfoCol}>
                    <Text style={styles.inviteFromText} numberOfLines={1}>
                      {formatInviterName(inv)}
                    </Text>
                    <Text style={styles.inviteQueueText} numberOfLines={1}>
                      Invited you to {queueLabel}
                    </Text>
                  </View>

                  <View style={styles.inviteActionsRow}>
                    <Pressable
                      onPress={() =>
                        void respondPartyInvite(inv.invitationId, true)
                      }
                      disabled={inv.canAcceptInvitation === false}
                      style={({ pressed }: { pressed: boolean }) => [
                        styles.inviteAcceptBtn,
                        inv.canAcceptInvitation === false && styles.btnDisabled,
                        pressed && styles.pressed,
                      ]}
                      testID={`accept-invite-${inv.invitationId}`}
                      accessibilityRole="button"
                    >
                      <Check size={15} color={HEXTECH.bg} />
                      <Text style={styles.inviteAcceptBtnText}>Accept</Text>
                    </Pressable>

                    <Pressable
                      onPress={() =>
                        void respondPartyInvite(inv.invitationId, false)
                      }
                      style={({ pressed }: { pressed: boolean }) => [
                        styles.inviteDeclineBtn,
                        pressed && styles.pressed,
                      ]}
                      testID={`decline-invite-${inv.invitationId}`}
                      accessibilityRole="button"
                    >
                      <X size={15} color={HEXTECH.crimson} />
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}

        {/* NO LOBBY: Image 5 Style Game Modes 2x2 Visual Cards + Queue Options List */}
        {lobby === null ? (
          <View style={styles.sectionBlock} testID="queue-picker-section">
            <Text style={styles.sectionEyebrow}>GAME MODES</Text>

            <View style={styles.modeGrid}>
              {MODE_CARDS.map((card) => {
                const isSelected = selectedMode === card.key;
                return (
                  <Pressable
                    key={card.key}
                    testID={card.testID}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => setSelectedMode(card.key)}
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.visualModeCard,
                      isSelected && styles.visualModeCardActive,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.modeArtLayer} pointerEvents="none">
                      <CdnImage
                        source={service.getGameModeCardArtUrl(card.assetKey)}
                        fillContainer
                        resizeMode="cover"
                        style={styles.modeArtImg}
                      />
                      <View
                        style={[styles.modeArtVignette, cardGradientWeb]}
                      />
                    </View>

                    <View style={styles.modeCardTopRow}>
                      <CdnImage
                        source={service.getGameModeCrestUrl(
                          card.assetKey,
                          isSelected
                        )}
                        size={36}
                        transparentBg
                        resizeMode="contain"
                        alt={`${card.title} crest`}
                      />
                      {isSelected ? (
                        <View style={styles.modeSelectedCheck}>
                          <Check size={14} color={HEXTECH.bg} strokeWidth={3} />
                        </View>
                      ) : null}
                    </View>

                    <View style={styles.modeCardTextBottom}>
                      <Text style={styles.visualModeTitle} numberOfLines={2}>
                        {card.title}
                      </Text>
                      <Text style={styles.visualModeSub} numberOfLines={2}>
                        {card.subtitle}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.sectionEyebrow, { marginTop: 8 }]}>
              QUEUE OPTIONS
            </Text>

            {modeQueues.length === 0 ? (
              <View style={styles.emptyQueueCard}>
                <Swords size={22} color={HEXTECH.textMuted} />
                <Text style={styles.emptyQueueText}>
                  No queues available in this category right now.
                </Text>
              </View>
            ) : (
              <View style={styles.queueOptionsList}>
                {modeQueues.map((item) => {
                  const isCreating = creatingQueueId === item.id;
                  const disabled = item.disabledOffline || isCreating;
                  return (
                    <Pressable
                      key={item.id}
                      testID={`create-lobby-${item.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Play ${item.title}`}
                      accessibilityState={{ disabled }}
                      disabled={disabled}
                      onPress={() => void handleCreateLobby(item.id)}
                      style={({ pressed }: { pressed: boolean }) => [
                        styles.queueOptionRow,
                        disabled && styles.btnDisabled,
                        pressed && !disabled && styles.queueOptionRowPressed,
                      ]}
                    >
                      <View style={styles.queueOptionIconBox}>
                        {renderQueueOptionIcon(item.iconKind)}
                      </View>
                      <View style={styles.queueOptionTextCol}>
                        <Text style={styles.queueOptionTitle} numberOfLines={1}>
                          {isCreating ? `Opening ${item.title}...` : item.title}
                        </Text>
                        <Text style={styles.queueOptionSub} numberOfLines={2}>
                          {item.subtitle}
                        </Text>
                      </View>
                      <ChevronRight size={18} color={HEXTECH.textSecondary} />
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        ) : (
          /* ACTIVE MATCHMADE LOBBY: Image 4 Clean League Layout */
          <View style={styles.sectionBlock} testID="active-lobby-section">
            {/* 1. Top Atmospheric Mode Banner */}
            <View style={[styles.lobbyBanner, lobbyBannerGradientWeb]}>
              <View style={styles.modeArtLayer} pointerEvents="none">
                <CdnImage
                  source={service.getGameModeCardArtUrl(lobbyAssetKey)}
                  fillContainer
                  resizeMode="cover"
                  style={styles.lobbyBannerArt}
                />
                <View style={styles.lobbyBannerOverlay} />
              </View>

              <View style={styles.lobbyBannerTopRow}>
                <Text style={styles.lobbyBannerTitle} numberOfLines={1}>
                  {getCleanQueueDisplayName(
                    lobby.gameConfig.queueId,
                    activeQueue,
                    lobby.gameConfig.gameMode
                  )}
                </Text>

                <View style={styles.lobbyBannerRightControls}>
                  <Pressable
                    onPress={() => void setAutoAccept(!settings.autoAccept)}
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.autoAcceptChip,
                      settings.autoAccept && styles.autoAcceptChipActive,
                      pressed && styles.pressed,
                    ]}
                    testID="auto-accept-quick-toggle"
                    accessibilityRole="switch"
                    accessibilityState={{ checked: settings.autoAccept }}
                  >
                    <Zap
                      size={12}
                      color={
                        settings.autoAccept
                          ? HEXTECH.cyan
                          : HEXTECH.textSecondary
                      }
                    />
                    <Text
                      style={[
                        styles.autoAcceptChipText,
                        settings.autoAccept && { color: HEXTECH.cyan },
                      ]}
                    >
                      Auto
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => void leaveLobby()}
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.bannerCloseBtn,
                      pressed && styles.pressed,
                    ]}
                    testID="leave-lobby-btn"
                    accessibilityRole="button"
                    accessibilityLabel="Leave Lobby"
                  >
                    <X size={20} color={HEXTECH.goldLight} />
                  </Pressable>
                </View>
              </View>

              <View style={styles.lobbyBannerBottomRow}>
                <CdnImage
                  source={service.getGameModeCrestUrl(lobbyAssetKey, true)}
                  size={46}
                  transparentBg
                  resizeMode="contain"
                  alt="Game mode crest"
                />

                <View style={styles.slotSilhouettesRow}>
                  {Array.from({ length: maxSlots }, (_, idx) => {
                    const filled = idx < lobby.members.length;
                    return (
                      <User
                        key={`slot-${idx}`}
                        size={20}
                        color={filled ? "#FFFFFF" : "rgba(255, 255, 255, 0.34)"}
                        fill={filled ? "#FFFFFF" : "rgba(255, 255, 255, 0.22)"}
                      />
                    );
                  })}
                </View>
              </View>
            </View>

            {/* 2. Clean Party Member Cards (Leader First, No #TAG or IDs) */}
            <View style={styles.partyList}>
              {sortedMembers.map((member) => {
                const isSelf = member.summonerId === lobby.localMember.summonerId;
                const displayName = cleanLobbyMemberName(member);
                const rankSubtitle = isSelf
                  ? getLocalRankSubtitle(ranked, member.summonerLevel)
                  : member.isLeader
                    ? "PARTY LEADER"
                    : "READY";
                const firstPref = member.firstPositionPreference;
                const secondPref = member.secondPositionPreference;

                return (
                  <View
                    key={member.summonerId}
                    testID={`party-member-${member.summonerId}`}
                    style={[
                      styles.playerCard,
                      member.isLeader && styles.playerCardLeader,
                    ]}
                  >
                    {member.isLeader ? (
                      <View style={styles.leaderRibbon} testID="leader-ribbon">
                        <Text style={styles.leaderRibbonText}>LEADER</Text>
                      </View>
                    ) : null}

                    <View style={styles.playerAvatarCol}>
                      <View style={styles.playerAvatarRing}>
                        <CdnImage
                          source={service.getProfileIconUrl(member.summonerIconId)}
                          size={50}
                          borderRadius={25}
                          alt={displayName}
                        />
                      </View>
                      <View style={styles.playerLevelPill}>
                        <Text style={styles.playerLevelText}>
                          {member.summonerLevel || 1}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.playerIdentityCol}>
                      <Text style={styles.playerNameText} numberOfLines={1}>
                        {displayName}
                      </Text>
                      <Text style={styles.playerRankText} numberOfLines={1}>
                        {rankSubtitle}
                      </Text>
                    </View>

                    {/* Role squares on right (tappable for self) */}
                    {lobby.gameConfig.showPositionSelector ? (
                      <View style={styles.playerRolesRow}>
                        <Pressable
                          disabled={!isSelf}
                          onPress={() => isSelf && setRolePickerOpen(true)}
                          style={[
                            styles.roleSquarePrimary,
                            (!firstPref || firstPref === "UNSELECTED") &&
                              styles.roleSquareEmpty,
                          ]}
                          accessibilityLabel={`Primary lane: ${firstPref}`}
                        >
                          {firstPref && firstPref !== "UNSELECTED" ? (
                            <CdnImage
                              source={service.getPositionIconUrl(firstPref)}
                              size={24}
                              resizeMode="contain"
                              alt={firstPref}
                            />
                          ) : (
                            <Plus size={16} color={HEXTECH.gold} />
                          )}
                        </Pressable>

                        <Pressable
                          disabled={!isSelf}
                          onPress={() => isSelf && setRolePickerOpen(true)}
                          style={[
                            styles.roleSquareSecondary,
                            (!secondPref || secondPref === "UNSELECTED") &&
                              styles.roleSquareEmpty,
                          ]}
                          accessibilityLabel={`Secondary lane: ${secondPref}`}
                        >
                          {secondPref && secondPref !== "UNSELECTED" ? (
                            <CdnImage
                              source={service.getPositionIconUrl(secondPref)}
                              size={22}
                              resizeMode="contain"
                              alt={secondPref}
                            />
                          ) : (
                            <Plus size={15} color={HEXTECH.textSecondary} />
                          )}
                        </Pressable>
                      </View>
                    ) : null}

                    {/* Leader Kick / Promote controls for teammates */}
                    {localIsLeader && !isSelf ? (
                      <View style={styles.teammateActionsCol}>
                        <Pressable
                          onPress={() =>
                            void promoteLobbyMember(member.summonerId)
                          }
                          style={({ pressed }: { pressed: boolean }) => [
                            styles.miniActionBtn,
                            pressed && styles.pressed,
                          ]}
                          testID={`promote-member-${member.summonerId}`}
                          accessibilityRole="button"
                          accessibilityLabel={`Promote ${displayName}`}
                        >
                          <Crown size={14} color={HEXTECH.gold} />
                        </Pressable>
                        <Pressable
                          onPress={() => void kickLobbyMember(member.summonerId)}
                          style={({ pressed }: { pressed: boolean }) => [
                            styles.miniActionBtnDanger,
                            pressed && styles.pressed,
                          ]}
                          testID={`kick-member-${member.summonerId}`}
                          accessibilityRole="button"
                          accessibilityLabel={`Kick ${displayName}`}
                        >
                          <UserMinus size={14} color={HEXTECH.crimson} />
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                );
              })}

              {/* 3. Clean "Invite Friend" Row (Image 4 Style) */}
              {openSpots > 0 ? (
                <Pressable
                  onPress={() => setInviteSheetOpen(true)}
                  testID="open-invite-friends-btn"
                  accessibilityRole="button"
                  accessibilityLabel="Invite Friend"
                  style={({ pressed }: { pressed: boolean }) => [
                    styles.inviteFriendCard,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.inviteCircleIcon}>
                    <UserPlus size={20} color={HEXTECH.gold} />
                  </View>
                  <View style={styles.inviteFriendTextCol}>
                    <Text style={styles.inviteFriendTitle}>Invite Friend</Text>
                    <Text style={styles.inviteFriendSub}>
                      {openSpots} open {openSpots === 1 ? "spot" : "spots"}
                    </Text>
                  </View>
                  <ChevronRight size={18} color={HEXTECH.textSecondary} />
                </Pressable>
              ) : null}
            </View>
          </View>
        )}
      </ScrollView>

      {/* 4. Floating Bottom Matchmaking Dock (Image 4 Style) */}
      {lobby !== null ? (
        <View style={styles.dockWrap} testID="matchmaking-dock">
          <View style={styles.dockPill}>
            {isSearching ? (
              <View style={styles.searchingDockRow}>
                <View style={styles.searchingTimerCol}>
                  <Text style={styles.searchingLabel}>FINDING MATCH</Text>
                  <Text style={styles.searchingTimerText}>
                    {formatTimer(elapsedSeconds)}
                    {searchState?.estimatedQueueTime
                      ? `  ·  Est. ${formatTimer(searchState.estimatedQueueTime)}`
                      : ""}
                  </Text>
                </View>

                <Pressable
                  onPress={() => void stopSearch()}
                  style={({ pressed }: { pressed: boolean }) => [
                    styles.cancelQueueBtn,
                    pressed && styles.pressed,
                  ]}
                  testID="cancel-queue-btn"
                  accessibilityRole="button"
                  accessibilityLabel="Cancel Queue"
                >
                  <X size={18} color="#FFFFFF" />
                  <Text style={styles.cancelQueueText}>CANCEL</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <View style={styles.dockActionRow}>
                  {lobby.gameConfig.showPositionSelector ? (
                    <>
                      <Pressable
                        testID="dock-primary-role-btn"
                        accessibilityRole="button"
                        accessibilityLabel="Choose primary lane"
                        onPress={() => setRolePickerOpen(true)}
                        style={({ pressed }: { pressed: boolean }) => [
                          styles.dockRolePrimary,
                          (!lobby.localMember.firstPositionPreference ||
                            lobby.localMember.firstPositionPreference ===
                              "UNSELECTED") &&
                            styles.dockRoleUnselected,
                          pressed && styles.pressed,
                        ]}
                      >
                        {lobby.localMember.firstPositionPreference &&
                        lobby.localMember.firstPositionPreference !==
                          "UNSELECTED" ? (
                          <CdnImage
                            source={service.getPositionIconUrl(
                              lobby.localMember.firstPositionPreference
                            )}
                            size={26}
                            resizeMode="contain"
                            alt={lobby.localMember.firstPositionPreference}
                          />
                        ) : (
                          <Plus size={18} color={HEXTECH.gold} />
                        )}
                      </Pressable>

                      <Pressable
                        testID="dock-secondary-role-btn"
                        accessibilityRole="button"
                        accessibilityLabel="Choose secondary lane"
                        onPress={() => setRolePickerOpen(true)}
                        style={({ pressed }: { pressed: boolean }) => [
                          styles.dockRoleSecondary,
                          (!lobby.localMember.secondPositionPreference ||
                            lobby.localMember.secondPositionPreference ===
                              "UNSELECTED") &&
                            styles.dockRoleUnselected,
                          pressed && styles.pressed,
                        ]}
                      >
                        {lobby.localMember.secondPositionPreference &&
                        lobby.localMember.secondPositionPreference !==
                          "UNSELECTED" ? (
                          <CdnImage
                            source={service.getPositionIconUrl(
                              lobby.localMember.secondPositionPreference
                            )}
                            size={24}
                            resizeMode="contain"
                            alt={lobby.localMember.secondPositionPreference}
                          />
                        ) : (
                          <Plus size={16} color={HEXTECH.textSecondary} />
                        )}
                      </Pressable>
                    </>
                  ) : null}

                  <Pressable
                    onPress={() => void startSearch()}
                    disabled={!queueReadiness.canQueue}
                    accessibilityState={{ disabled: !queueReadiness.canQueue }}
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.findMatchBtn,
                      !queueReadiness.canQueue && styles.findMatchBtnDisabled,
                      pressed && queueReadiness.canQueue && styles.pressed,
                    ]}
                    testID="find-match-btn"
                    accessibilityRole="button"
                    accessibilityLabel="Find Match"
                  >
                    <Text style={styles.findMatchText}>FIND MATCH</Text>
                  </Pressable>
                </View>

                {queueReadiness.guidanceNote ? (
                  <Text
                    testID="find-match-restriction-note"
                    style={styles.dockGuidanceNote}
                  >
                    {queueReadiness.guidanceNote}
                  </Text>
                ) : null}
              </>
            )}
          </View>
        </View>
      ) : null}

      {/* Role Picker Bottom Sheet */}
      {lobby !== null && lobby.gameConfig.showPositionSelector ? (
        <BottomSheet
          visible={rolePickerOpen}
          onClose={() => setRolePickerOpen(false)}
          title="Select Lanes"
          subtitle="Pick your primary and secondary positions"
          testID="position-selector-section"
        >
          <View style={styles.roleSheetBody}>
            <Text style={styles.roleSheetLabel}>PRIMARY LANE</Text>
            <View style={styles.roleGrid}>
              {SELECTABLE_POSITIONS.map((pos) => {
                const selected =
                  lobby.localMember.firstPositionPreference === pos.key;
                return (
                  <Pressable
                    key={`primary-${pos.key}`}
                    testID={`primary-pos-${pos.key}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => handleSelectPrimaryPosition(pos.key)}
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.roleOptionBtn,
                      selected && styles.roleOptionBtnPrimarySelected,
                      pressed && styles.pressed,
                    ]}
                  >
                    <CdnImage
                      source={service.getPositionIconUrl(pos.key)}
                      size={22}
                      resizeMode="contain"
                      alt={pos.label}
                    />
                    <Text
                      style={[
                        styles.roleOptionText,
                        selected && styles.roleOptionTextSelected,
                      ]}
                    >
                      {pos.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {lobby.localMember.firstPositionPreference !== "FILL" ? (
              <>
                <Text style={[styles.roleSheetLabel, { marginTop: 8 }]}>
                  SECONDARY LANE
                </Text>
                <View style={styles.roleGrid}>
                  {SELECTABLE_POSITIONS.map((pos) => {
                    const selected =
                      lobby.localMember.secondPositionPreference === pos.key;
                    const matchesPrimary =
                      pos.key !== "FILL" &&
                      pos.key === lobby.localMember.firstPositionPreference;
                    return (
                      <Pressable
                        key={`secondary-${pos.key}`}
                        testID={`secondary-pos-${pos.key}`}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => handleSelectSecondaryPosition(pos.key)}
                        style={({ pressed }: { pressed: boolean }) => [
                          styles.roleOptionBtn,
                          selected && styles.roleOptionBtnSecondarySelected,
                          matchesPrimary && styles.roleOptionBtnDimmed,
                          pressed && styles.pressed,
                        ]}
                      >
                        <CdnImage
                          source={service.getPositionIconUrl(pos.key)}
                          size={22}
                          resizeMode="contain"
                          alt={pos.label}
                        />
                        <Text
                          style={[
                            styles.roleOptionText,
                            selected && styles.roleOptionTextSelected,
                          ]}
                        >
                          {pos.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : null}

            <Pressable
              testID="role-picker-done-btn"
              accessibilityRole="button"
              onPress={() => setRolePickerOpen(false)}
              style={({ pressed }: { pressed: boolean }) => [
                styles.roleDoneBtn,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.roleDoneBtnText}>DONE</Text>
            </Pressable>
          </View>
        </BottomSheet>
      ) : null}

      {renderInviteFriendsSheet()}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "transparent",
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 32,
    gap: 14,
    maxWidth: 680,
    width: "100%",
    alignSelf: "center",
  },
  scrollContentWithDock: {
    paddingBottom: 128,
  },
  pressed: {
    opacity: 0.82,
  },
  btnDisabled: {
    opacity: 0.45,
  },
  sectionBlock: {
    gap: 12,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  sectionEyebrow: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.8,
  },

  // Incoming Invitations
  inviteBannerCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    backgroundColor: "rgba(11, 22, 38, 0.92)",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    padding: 12,
  },
  inviteInfoCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  inviteFromText: {
    color: HEXTECH.goldLight,
    fontSize: 14,
    fontWeight: "800",
  },
  inviteQueueText: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
  },
  inviteActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  inviteAcceptBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: HEXTECH.cyan,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  inviteAcceptBtnText: {
    color: HEXTECH.bg,
    fontSize: 12.5,
    fontWeight: "800",
  },
  inviteDeclineBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "rgba(232, 64, 87, 0.45)",
    backgroundColor: "rgba(232, 64, 87, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },

  // Image 5: 2x2 Visual Game Mode Cards
  modeGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 12,
  },
  visualModeCard: {
    width: "48%",
    minHeight: 176,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#1E2D45",
    backgroundColor: "#0A1526",
    overflow: "hidden",
    padding: 12,
    justifyContent: "space-between",
    position: "relative",
  },
  visualModeCardActive: {
    borderWidth: 1.8,
    borderColor: HEXTECH.gold,
  },
  modeArtLayer: {
    ...StyleSheet.absoluteFillObject,
  },
  modeArtImg: {
    width: "100%",
    height: "100%",
  },
  modeArtVignette: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(5, 13, 24, 0.34)",
  },
  modeCardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    zIndex: 1,
  },
  modeSelectedCheck: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: HEXTECH.gold,
    alignItems: "center",
    justifyContent: "center",
  },
  modeCardTextBottom: {
    zIndex: 1,
    gap: 4,
    marginTop: 42,
  },
  visualModeTitle: {
    color: "#FFFFFF",
    fontFamily: FONTS.display,
    fontSize: 16.5,
    fontWeight: "800",
    lineHeight: 20,
  },
  visualModeSub: {
    color: "#B4C2D4",
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: "500",
  },

  // Image 5: Queue Options List
  queueOptionsList: {
    gap: 10,
  },
  queueOptionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: "rgba(11, 22, 38, 0.92)",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#1B2A40",
    paddingVertical: 14,
    paddingHorizontal: 14,
    minHeight: 72,
  },
  queueOptionRowPressed: {
    borderColor: HEXTECH.gold,
    backgroundColor: "rgba(18, 34, 58, 0.96)",
  },
  queueOptionIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#152338",
    borderWidth: 1,
    borderColor: "rgba(200, 170, 110, 0.25)",
    alignItems: "center",
    justifyContent: "center",
  },
  queueOptionTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  queueOptionTitle: {
    color: "#FFFFFF",
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: "800",
  },
  queueOptionSub: {
    color: HEXTECH.textSecondary,
    fontSize: 12.5,
    fontWeight: "500",
  },
  emptyQueueCard: {
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    borderRadius: 14,
    backgroundColor: "rgba(11, 22, 38, 0.85)",
    borderWidth: 1,
    borderColor: HEXTECH.border,
    gap: 8,
  },
  emptyQueueText: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    textAlign: "center",
  },

  // Image 4: Active Matchmade Lobby
  lobbyBanner: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(200, 170, 110, 0.35)",
    minHeight: 124,
    padding: 14,
    justifyContent: "space-between",
    overflow: "hidden",
    backgroundColor: "#103532",
    position: "relative",
  },
  lobbyBannerArt: {
    width: "100%",
    height: "100%",
    opacity: 0.45,
  },
  lobbyBannerOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(12, 42, 40, 0.62)",
  },
  lobbyBannerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    zIndex: 1,
  },
  lobbyBannerTitle: {
    flex: 1,
    color: "#FFFFFF",
    fontFamily: FONTS.display,
    fontSize: 19,
    fontWeight: "800",
    letterSpacing: 0.4,
  },
  lobbyBannerRightControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  autoAcceptChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
    backgroundColor: "rgba(6, 15, 28, 0.65)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.18)",
  },
  autoAcceptChipActive: {
    borderColor: HEXTECH.cyan,
    backgroundColor: "rgba(10, 200, 185, 0.18)",
  },
  autoAcceptChipText: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "700",
  },
  bannerCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(6, 15, 28, 0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  lobbyBannerBottomRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    marginTop: 14,
    zIndex: 1,
  },
  slotSilhouettesRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },

  // Party Cards
  partyList: {
    gap: 10,
  },
  playerCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "rgba(11, 22, 38, 0.92)",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#1B2A40",
    paddingVertical: 14,
    paddingHorizontal: 14,
    position: "relative",
    overflow: "hidden",
  },
  playerCardLeader: {
    borderColor: "rgba(200, 170, 110, 0.42)",
  },
  leaderRibbon: {
    position: "absolute",
    top: 0,
    left: 0,
    backgroundColor: HEXTECH.gold,
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderBottomRightRadius: 8,
    zIndex: 2,
  },
  leaderRibbonText: {
    color: HEXTECH.bg,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.9,
  },
  playerAvatarCol: {
    position: "relative",
    alignItems: "center",
    paddingBottom: 6,
    marginTop: 4,
  },
  playerAvatarRing: {
    padding: 2,
    borderRadius: 28,
    borderWidth: 1.8,
    borderColor: HEXTECH.gold,
    backgroundColor: HEXTECH.bg,
  },
  playerLevelPill: {
    position: "absolute",
    bottom: 0,
    backgroundColor: HEXTECH.bg,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 7,
    paddingVertical: 1,
  },
  playerLevelText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "800",
  },
  playerIdentityCol: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  playerNameText: {
    color: "#FFFFFF",
    fontSize: 16.5,
    fontWeight: "800",
  },
  playerRankText: {
    color: HEXTECH.gold,
    fontFamily: FONTS.display,
    fontSize: 11.5,
    fontWeight: "700",
    letterSpacing: 0.7,
  },
  playerRolesRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  roleSquarePrimary: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: HEXTECH.gold,
    alignItems: "center",
    justifyContent: "center",
  },
  roleSquareSecondary: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: "#162438",
    borderWidth: 1,
    borderColor: "#253752",
    alignItems: "center",
    justifyContent: "center",
  },
  roleSquareEmpty: {
    backgroundColor: "#111F33",
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: HEXTECH.borderGold,
  },
  teammateActionsCol: {
    flexDirection: "row",
    gap: 6,
  },
  miniActionBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: "rgba(200, 170, 110, 0.14)",
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    alignItems: "center",
    justifyContent: "center",
  },
  miniActionBtnDanger: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: "rgba(232, 64, 87, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(232, 64, 87, 0.4)",
    alignItems: "center",
    justifyContent: "center",
  },

  // Image 4: Invite Friend Row
  inviteFriendCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: "rgba(11, 22, 38, 0.88)",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#1B2A40",
    paddingVertical: 14,
    paddingHorizontal: 14,
  },
  inviteCircleIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "#182538",
    alignItems: "center",
    justifyContent: "center",
  },
  inviteFriendTextCol: {
    flex: 1,
    gap: 2,
  },
  inviteFriendTitle: {
    color: HEXTECH.gold,
    fontFamily: FONTS.display,
    fontSize: 15.5,
    fontWeight: "700",
  },
  inviteFriendSub: {
    color: HEXTECH.textSecondary,
    fontSize: 12.5,
    fontWeight: "500",
  },

  // Image 4: Floating Bottom Matchmaking Dock
  dockWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 14,
    paddingBottom: 12,
    paddingTop: 6,
  },
  dockPill: {
    maxWidth: 680,
    width: "100%",
    alignSelf: "center",
    backgroundColor: "rgba(11, 23, 40, 0.97)",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#1E304A",
    padding: 10,
    gap: 8,
  },
  dockActionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  dockRolePrimary: {
    width: 50,
    height: 50,
    borderRadius: 12,
    backgroundColor: HEXTECH.gold,
    alignItems: "center",
    justifyContent: "center",
  },
  dockRoleSecondary: {
    width: 50,
    height: 50,
    borderRadius: 12,
    backgroundColor: "#16263B",
    borderWidth: 1,
    borderColor: "#263B58",
    alignItems: "center",
    justifyContent: "center",
  },
  dockRoleUnselected: {
    backgroundColor: "#111E31",
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: HEXTECH.gold,
  },
  findMatchBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: HEXTECH.cyan,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  findMatchBtnDisabled: {
    backgroundColor: "#1B2B40",
    opacity: 0.62,
  },
  findMatchText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: 1.2,
  },
  dockGuidanceNote: {
    color: HEXTECH.goldLight,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "600",
    textAlign: "center",
    paddingHorizontal: 6,
  },
  searchingDockRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 4,
  },
  searchingTimerCol: {
    flex: 1,
    gap: 2,
  },
  searchingLabel: {
    color: HEXTECH.cyan,
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 1.1,
  },
  searchingTimerText: {
    color: "#FFFFFF",
    fontSize: 17,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  cancelQueueBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: HEXTECH.crimson,
    borderRadius: 12,
    minHeight: 46,
    paddingHorizontal: 18,
  },
  cancelQueueText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontWeight: "900",
    letterSpacing: 0.8,
  },

  // Role Picker Bottom Sheet
  roleSheetBody: {
    gap: 10,
    paddingBottom: 10,
  },
  roleSheetLabel: {
    color: HEXTECH.gold,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
  roleGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  roleOptionBtn: {
    width: "31%",
    minHeight: TOUCH_TARGET.min,
    borderRadius: 11,
    backgroundColor: "rgba(15, 29, 50, 0.9)",
    borderWidth: 1,
    borderColor: HEXTECH.border,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 8,
  },
  roleOptionBtnPrimarySelected: {
    borderColor: HEXTECH.gold,
    backgroundColor: "rgba(200, 170, 110, 0.22)",
  },
  roleOptionBtnSecondarySelected: {
    borderColor: HEXTECH.cyan,
    backgroundColor: "rgba(10, 200, 185, 0.2)",
  },
  roleOptionBtnDimmed: {
    opacity: 0.45,
  },
  roleOptionText: {
    color: HEXTECH.textSecondary,
    fontSize: 12.5,
    fontWeight: "700",
  },
  roleOptionTextSelected: {
    color: HEXTECH.goldLight,
    fontWeight: "800",
  },
  roleDoneBtn: {
    marginTop: 6,
    minHeight: TOUCH_TARGET.min,
    borderRadius: 12,
    backgroundColor: HEXTECH.cyan,
    alignItems: "center",
    justifyContent: "center",
  },
  roleDoneBtnText: {
    color: HEXTECH.bg,
    fontSize: 14,
    fontWeight: "900",
    letterSpacing: 1,
  },

  // Invite Friends Sheet
  inviteSearchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(5, 16, 31, 0.9)",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    paddingHorizontal: 10,
    minHeight: 42,
    marginBottom: 10,
  },
  inviteSearchInput: {
    flex: 1,
    color: HEXTECH.text,
    fontSize: 14,
  },
  clearInputBtn: {
    padding: 4,
  },
  emptyInviteBox: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 28,
    gap: 8,
  },
  emptyInviteText: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
  },
  inviteFriendsList: {
    gap: 8,
  },
  inviteFriendRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(15, 29, 50, 0.85)",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    padding: 10,
  },
  friendAvatarWrap: {
    position: "relative",
  },
  presenceDot: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: HEXTECH.surface,
  },
  friendNameCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  friendNameText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
  friendStatusText: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
  },
  inPartyTag: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
    backgroundColor: "rgba(34, 197, 94, 0.16)",
  },
  inPartyTagText: {
    color: HEXTECH.green,
    fontSize: 11.5,
    fontWeight: "700",
  },
  pendingTag: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
    backgroundColor: "rgba(200, 170, 110, 0.16)",
  },
  pendingTagText: {
    color: HEXTECH.gold,
    fontSize: 11.5,
    fontWeight: "700",
  },
  sendInviteBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: HEXTECH.gold,
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  sendInviteBtnText: {
    color: HEXTECH.bg,
    fontSize: 12.5,
    fontWeight: "800",
  },
});

export default LobbyScreen;
