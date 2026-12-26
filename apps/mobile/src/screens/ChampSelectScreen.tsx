import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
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
  AlertTriangle,
  ArrowLeftRight,
  Ban,
  Check,
  Dices,
  Flag,
  LayoutGrid,
  Lock,
  MessageSquare,
  Search,
  Send,
  Sparkles,
  Swords,
  X,
} from "lucide-react";
import type {
  ChampionMetadata,
  ChampionRole,
  ChampSelectAction,
  ChampSelectSwap,
  ChampSelectTeamMember,
  ChampSelectTimer,
  ChatMessage,
} from "@riftlink/shared";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";
import { useRiftStore } from "../state/store";
import { useAssetsStore } from "../state/assets-store";
import { acquireChampSelectWakeLock } from "../platform/adapters";
import { CdnImage } from "../components/CdnImage";
import { BottomSheet } from "../components/BottomSheet";
import { SpellsSheet } from "./sheets/SpellsSheet";
import { RunesSheet } from "./sheets/RunesSheet";
import { SkinsSheet } from "./sheets/SkinsSheet";
import { CosmeticsSheet } from "./sheets/CosmeticsSheet";

export interface ChampSelectScreenProps {
  onPeekTabs?: () => void;
}

type RoleFilter = "ALL" | ChampionRole;

const CHAMP_SELECT_CSS_ID = "riftlink-champ-select-fx-css";

function ensureChampSelectFxStyles(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(CHAMP_SELECT_CSS_ID)) return;

  const styleEl = document.createElement("style");
  styleEl.id = CHAMP_SELECT_CSS_ID;
  styleEl.textContent = `
@keyframes riftlinkTurnSpin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

@keyframes riftlinkTurnGlow {
  0%, 100% {
    opacity: 0.78;
    transform: scale(0.98);
  }
  50% {
    opacity: 1;
    transform: scale(1.06);
  }
}

@keyframes riftlinkPhaseTransition {
  from {
    opacity: 0;
    transform: translate3d(0, -4px, 0);
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}

.riftlink-turn-spin {
  animation: riftlinkTurnSpin 2.6s linear infinite;
  will-change: transform;
}

.riftlink-turn-glow {
  animation: riftlinkTurnGlow 1.7s ease-in-out infinite;
  will-change: transform, opacity;
}

@media (prefers-reduced-motion: reduce) {
  .riftlink-turn-spin,
  .riftlink-turn-glow {
    animation: none !important;
  }
}
`;
  document.head.appendChild(styleEl);
}

const WEB_PHASE_TRANSITION_STYLE: ViewStyle | undefined =
  Platform.OS === "web"
    ? ({
        animationName: "riftlinkPhaseTransition",
        animationDuration: "200ms",
        animationTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
        animationFillMode: "both",
      } as unknown as ViewStyle)
    : undefined;

const ROLE_TABS: ReadonlyArray<{ key: RoleFilter; label: string }> = [
  { key: "ALL", label: "All" },
  { key: "TOP", label: "Top" },
  { key: "JUNGLE", label: "Jgl" },
  { key: "MIDDLE", label: "Mid" },
  { key: "BOTTOM", label: "Bot" },
  { key: "UTILITY", label: "Sup" },
];

const REPORT_CATEGORIES: ReadonlyArray<{
  code: string;
  label: string;
  description: string;
}> = [
  {
    code: "NEGATIVE_ATTITUDE",
    label: "Negative Attitude",
    description: "Griefing, giving up, or trolling in champion select",
  },
  {
    code: "VERBAL_ABUSE",
    label: "Verbal Abuse",
    description: "Harassment, insults, or offensive language in chat",
  },
  {
    code: "HATE_SPEECH",
    label: "Hate Speech",
    description: "Discrimination, slurs, or severe targeted abuse",
  },
  {
    code: "ASSISTING_ENEMY",
    label: "Assisting Enemy",
    description: "Threatening to intentionally feed or sabotage draft",
  },
  {
    code: "LEAVING_GAME_OR_AFK",
    label: "Leaving / AFK",
    description: "Holding lobby hostage or refusing to participate",
  },
];

const TINT = {
  cardGlass: "rgba(9, 20, 40, 0.86)",
  elevatedGlass: "rgba(14, 28, 52, 0.84)",
  dockGlass: "rgba(9, 20, 40, 0.94)",
  allyBlue: "#3B82F6",
  allyBlueLight: "#60A5FA",
  allyBlueSoft: "rgba(59, 130, 246, 0.14)",
  allyBlueBorder: "rgba(96, 165, 250, 0.42)",
  enemyRose: "#F87171",
  enemyRoseSoft: "rgba(248, 113, 113, 0.1)",
  enemySlateBorder: "rgba(148, 163, 184, 0.24)",
  banBtnBg: "#9F2B3E",
  cyanSoft: "rgba(10, 200, 185, 0.14)",
  goldSoft: "rgba(200, 170, 110, 0.16)",
  crimsonSoft: "rgba(232, 64, 87, 0.14)",
  amberSoft: "rgba(245, 158, 11, 0.16)",
  bgSlot: "rgba(6, 15, 29, 0.9)",
} as const;

type SwapKind = "pickOrder" | "position" | "trade";

interface SwapOffer {
  kind: SwapKind;
  swap: ChampSelectSwap;
}

function getSwapTypeLabel(kind: SwapKind): string {
  switch (kind) {
    case "pickOrder":
      return "Pick Order Swap";
    case "position":
      return "Lane Swap";
    case "trade":
      return "Champion Trade";
  }
}

function getSwapShortLabel(kind: SwapKind): string {
  switch (kind) {
    case "pickOrder":
      return "Order";
    case "position":
      return "Lane";
    case "trade":
      return "Trade";
  }
}

function formatChatTimestamp(raw: string): string {
  if (!raw) return "";
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) return "";
  const date = new Date(parsed);
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

interface PhaseTimerBannerProps {
  timer: ChampSelectTimer;
  bannerTitle: string;
  accentColor: string;
  isMyTurn: boolean;
  onPeekTabs?: () => void;
}

const PhaseTimerBanner: React.FC<PhaseTimerBannerProps> = React.memo(
  ({ timer, bannerTitle, accentColor, isMyTurn, onPeekTabs }) => {
    const baseLeftMs = Math.max(0, timer.adjustedTimeLeftInPhase || 0);
    const totalMs = Math.max(1000, timer.totalTimeInPhase || baseLeftMs || 30000);
    const [remainingMs, setRemainingMs] = useState<number>(baseLeftMs);

    useEffect(() => {
      const initialLeft = Math.max(0, timer.adjustedTimeLeftInPhase || 0);
      setRemainingMs(initialLeft);

      if (timer.isInfinite || initialLeft <= 0) {
        return;
      }

      const anchorLocalMs = Date.now();
      let rafId: number | null = null;
      let intervalId: ReturnType<typeof setInterval> | null = null;
      let stopped = false;

      const tick = () => {
        if (stopped) return;
        const elapsed = Date.now() - anchorLocalMs;
        const nextLeft = Math.max(0, initialLeft - elapsed);
        setRemainingMs(nextLeft);
        if (nextLeft > 0 && typeof requestAnimationFrame === "function") {
          rafId = requestAnimationFrame(tick);
        }
      };

      if (typeof requestAnimationFrame === "function") {
        rafId = requestAnimationFrame(tick);
      } else {
        intervalId = setInterval(tick, 100);
      }

      return () => {
        stopped = true;
        if (rafId !== null && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(rafId);
        }
        if (intervalId !== null) {
          clearInterval(intervalId);
        }
      };
    }, [
      timer.adjustedTimeLeftInPhase,
      timer.internalNowInEpochMs,
      timer.phase,
      timer.totalTimeInPhase,
      timer.isInfinite,
    ]);

    const secondsDisplay = timer.isInfinite
      ? "∞"
      : `${Math.ceil(remainingMs / 1000)}s`;
    const progressRatio = timer.isInfinite
      ? 1
      : Math.max(0, Math.min(1, remainingMs / totalMs));
    const isUrgent = !timer.isInfinite && remainingMs > 0 && remainingMs <= 5000;
    const barColor = isUrgent ? HEXTECH.crimson : accentColor;

    return (
      <View
        testID="champ-select-phase-banner"
        style={[
          styles.phaseBanner,
          isMyTurn && { borderBottomColor: accentColor },
        ]}
      >
        <View style={styles.phaseBannerRow}>
          <View
            key={`${timer.phase}-${bannerTitle}`}
            style={[styles.phaseTitleWrap, WEB_PHASE_TRANSITION_STYLE]}
          >
            <View
              style={[
                styles.phaseIndicatorDot,
                { backgroundColor: barColor },
              ]}
            />
            <Text
              testID="champ-select-phase-title"
              style={[styles.phaseTitleText, { color: accentColor }]}
              numberOfLines={1}
            >
              {bannerTitle}
            </Text>
          </View>

          <View style={styles.phaseRightControls}>
            <View
              style={[
                styles.timerPill,
                {
                  borderColor: barColor,
                  backgroundColor: isUrgent
                    ? TINT.crimsonSoft
                    : HEXTECH.surfaceElevated,
                },
              ]}
            >
              <Text
                testID="champ-select-timer"
                style={[styles.timerText, { color: barColor }]}
              >
                {secondsDisplay}
              </Text>
            </View>

            {onPeekTabs ? (
              <Pressable
                testID="champ-select-peek-tabs-btn"
                accessibilityRole="button"
                accessibilityLabel="Browse app tabs"
                onPress={onPeekTabs}
                style={({ pressed }: { pressed: boolean }) => [
                  styles.peekTabsBtn,
                  pressed && styles.peekTabsBtnPressed,
                ]}
              >
                <LayoutGrid size={14} color={HEXTECH.goldLight} />
                <Text style={styles.peekTabsText}>Tabs</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={styles.timerTrack}>
          <View
            testID="champ-select-timer-bar"
            style={[
              styles.timerFill,
              {
                width: `${(progressRatio * 100).toFixed(2)}%`,
                backgroundColor: barColor,
              },
            ]}
          />
        </View>
      </View>
    );
  }
);

PhaseTimerBanner.displayName = "PhaseTimerBanner";

export function ChampSelectScreen({
  onPeekTabs,
}: ChampSelectScreenProps = {}): React.JSX.Element {
  const champSelect = useRiftStore((s) => s.champSelect);
  const lobby = useRiftStore((s) => s.lobby);
  const pickableChampionIds = useRiftStore((s) => s.pickableChampionIds);
  const bannableChampionIds = useRiftStore((s) => s.bannableChampionIds);
  const skinCarousel = useRiftStore((s) => s.skinCarousel);
  const runePages = useRiftStore((s) => s.runePages);
  const currentRunePageId = useRiftStore((s) => s.currentRunePageId);
  const equippedWardSkinId = useRiftStore((s) => s.equippedWardSkinId);
  const conversations = useRiftStore((s) => s.conversations);
  const messagesByConversation = useRiftStore((s) => s.messagesByConversation);
  const summoner = useRiftStore((s) => s.summoner);

  const hoverChampion = useRiftStore((s) => s.hoverChampion);
  const completeChampSelectAction = useRiftStore(
    (s) => s.completeChampSelectAction
  );
  const benchSwap = useRiftStore((s) => s.benchSwap);
  const rerollChampSelect = useRiftStore((s) => s.rerollChampSelect);
  const handleChampSelectSwap = useRiftStore((s) => s.handleChampSelectSwap);
  const reportChampSelectPlayer = useRiftStore(
    (s) => s.reportChampSelectPlayer
  );
  const sendChampSelectChat = useRiftStore((s) => s.sendChampSelectChat);

  const service = useAssetsStore((s) => s.service);
  const assetsVersion = useAssetsStore((s) => s.version);

  // Local UI state
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedRole, setSelectedRole] = useState<RoleFilter>("ALL");
  const [localSelectedChampId, setLocalSelectedChampId] = useState<number>(0);
  const [submittingCta, setSubmittingCta] = useState(false);

  // Loadout & Utility Bottom Sheet visibility
  const [spellsOpen, setSpellsOpen] = useState(false);
  const [runesOpen, setRunesOpen] = useState(false);
  const [skinsOpen, setSkinsOpen] = useState(false);
  const [cosmeticsOpen, setCosmeticsOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatDraft, setChatDraft] = useState("");
  const [sendingChat, setSendingChat] = useState(false);
  const [seenChatCount, setSeenChatCount] = useState(0);

  // Report Player & Teammate Actions sheet state
  const [allyActionsTarget, setAllyActionsTarget] =
    useState<ChampSelectTeamMember | null>(null);
  const [reportTarget, setReportTarget] =
    useState<ChampSelectTeamMember | null>(null);
  const [reportCategories, setReportCategories] = useState<string[]>([]);
  const [reportComment, setReportComment] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);
  const prevActionKeyRef = useRef<string>("none");

  // Inject GPU CSS keyframes once on web
  useEffect(() => {
    ensureChampSelectFxStyles();
  }, []);

  // Screen Wake-Lock while in Champion Select
  useEffect(() => {
    let cancelled = false;
    let releaseWakeLock: (() => Promise<void>) | null = null;

    void acquireChampSelectWakeLock().then((release) => {
      if (cancelled) {
        void release();
      } else {
        releaseWakeLock = release;
      }
    });

    return () => {
      cancelled = true;
      if (releaseWakeLock) {
        void releaseWakeLock();
      }
    };
  }, []);

  // Flatten all actions safely
  const actions2d = useMemo<ChampSelectAction[][]>(
    () => (champSelect && Array.isArray(champSelect.actions) ? champSelect.actions : []),
    [champSelect]
  );

  const allActions = useMemo<ChampSelectAction[]>(
    () => actions2d.flat(),
    [actions2d]
  );

  // Robust localCellId resolution across numeric/string cellId & summoner fallback
  const localCellId = useMemo<number>(() => {
    if (!champSelect) return -1;
    const rawCell = Number(champSelect.localPlayerCellId);
    if (
      Number.isFinite(rawCell) &&
      champSelect.myTeam.some((m) => Number(m.cellId) === rawCell)
    ) {
      return rawCell;
    }
    if (summoner) {
      const matched = champSelect.myTeam.find(
        (m) =>
          (summoner.puuid && m.puuid === summoner.puuid) ||
          (summoner.summonerId && Number(m.summonerId) === Number(summoner.summonerId))
      );
      if (matched) return Number(matched.cellId);
    }
    return Number.isFinite(rawCell) ? rawCell : -1;
  }, [champSelect, summoner]);

  const localMember = useMemo(
    () =>
      champSelect?.myTeam.find((m) => Number(m.cellId) === localCellId) ??
      champSelect?.myTeam[0] ??
      null,
    [champSelect, localCellId]
  );

  const isPlanning = champSelect?.timer.phase === "PLANNING";
  const isFinalization =
    champSelect?.timer.phase === "FINALIZATION" ||
    champSelect?.timer.phase === "GAME_STARTING";
  const localChampionLocked = Boolean(
    localMember && localMember.championId > 0
  );

  // Active turn group: first uncompleted group in 2D actions array
  const firstUncompletedGroup = useMemo<ChampSelectAction[] | null>(() => {
    if (isPlanning || isFinalization) return null;
    return (
      actions2d.find(
        (group) =>
          Array.isArray(group) &&
          group.some((a) => !a.completed && a.type !== "ten_bans_reveal")
      ) ?? null
    );
  }, [actions2d, isPlanning, isFinalization]);

  const activeLocalAction = useMemo<ChampSelectAction | null>(() => {
    if (!champSelect) return null;
    // 1. Explicit in-progress action owned by local player
    const explicit = allActions.find(
      (a) =>
        Number(a.actorCellId) === localCellId &&
        Boolean(a.isInProgress) &&
        !a.completed &&
        (a.type === "ban" || a.type === "pick")
    );
    if (explicit) return explicit;

    // 2. Active turn group fallback (handles simultaneous pick pairs where LCU omits isInProgress)
    if (firstUncompletedGroup) {
      const inGroup = firstUncompletedGroup.find(
        (a) =>
          Number(a.actorCellId) === localCellId &&
          !a.completed &&
          (a.type === "ban" || a.type === "pick")
      );
      if (inGroup) return inGroup;
    }

    // 3. Blind Pick / Custom simultaneous picks when session.actions is empty
    if (allActions.length === 0 && !localChampionLocked && !isFinalization) {
      return {
        id: 0,
        actorCellId: localCellId,
        championId: localMember?.championId ?? 0,
        completed: false,
        isAllyAction: true,
        isInProgress: true,
        type: "pick",
      };
    }

    return null;
  }, [
    champSelect,
    allActions,
    localCellId,
    firstUncompletedGroup,
    localChampionLocked,
    isFinalization,
    localMember?.championId,
  ]);

  const planningPickAction = useMemo(
    () =>
      allActions.find(
        (a) =>
          Number(a.actorCellId) === localCellId &&
          !a.completed &&
          a.type === "pick"
      ) ?? null,
    [allActions, localCellId]
  );

  // Sync local selection ONLY when switching to a new action turn (never wipe user's tap back to 0!)
  const activeActionKey = activeLocalAction
    ? `${activeLocalAction.id}:${activeLocalAction.type}`
    : isPlanning
      ? "planning"
      : "none";
  useEffect(() => {
    const keyChanged = prevActionKeyRef.current !== activeActionKey;
    prevActionKeyRef.current = activeActionKey;

    if (keyChanged) {
      setSubmittingCta(false);
      if (activeLocalAction) {
        setLocalSelectedChampId(activeLocalAction.championId || 0);
      } else if (isPlanning && localMember) {
        setLocalSelectedChampId(localMember.championPickIntent || 0);
      } else {
        setLocalSelectedChampId(0);
      }
      return;
    }

    // Same action turn: adopt non-zero server championId if user hasn't picked one yet
    if (activeLocalAction && activeLocalAction.championId > 0) {
      setLocalSelectedChampId((prev) =>
        prev > 0 ? prev : activeLocalAction.championId
      );
    } else if (isPlanning && localMember && localMember.championPickIntent > 0) {
      setLocalSelectedChampId((prev) =>
        prev > 0 ? prev : localMember.championPickIntent
      );
    }
  }, [
    activeActionKey,
    activeLocalAction,
    isPlanning,
    localMember,
  ]);

  // Active actor cell IDs for subtle turn ring
  const activeActionByCell = useMemo(() => {
    const map = new Map<number, ChampSelectAction>();
    for (const action of allActions) {
      if (action.isInProgress && !action.completed) {
        map.set(Number(action.actorCellId), action);
      }
    }
    if (firstUncompletedGroup) {
      for (const action of firstUncompletedGroup) {
        if (!action.completed && (action.type === "ban" || action.type === "pick")) {
          if (!map.has(Number(action.actorCellId))) {
            map.set(Number(action.actorCellId), action);
          }
        }
      }
    }
    return map;
  }, [allActions, firstUncompletedGroup]);

  const isSimultaneousBanWave = useMemo(() => {
    let activeBans = 0;
    for (const action of activeActionByCell.values()) {
      if (action.type === "ban") activeBans++;
    }
    return activeBans > 2;
  }, [activeActionByCell]);

  // Bans (5 Ally + 5 Enemy) with player attribution so users clearly see who banned whom
  const { allyBanSlots, enemyBanSlots, bannedIds } = useMemo(() => {
    interface AttributedBanSlot {
      slotIndex: number;
      championId: number;
      actorCellId: number | null;
      bannerLabel: string;
      isInProgress: boolean;
    }

    const formatShortPosition = (pos?: string): string => {
      switch ((pos || "").toUpperCase()) {
        case "TOP":
          return "Top";
        case "JUNGLE":
          return "Jgl";
        case "MIDDLE":
        case "MID":
          return "Mid";
        case "BOTTOM":
        case "BOT":
          return "Bot";
        case "UTILITY":
        case "SUPPORT":
          return "Sup";
        default:
          return "";
      }
    };

    const bannedSet = new Set<number>();

    const buildTeamBanSlots = (
      team: ChampSelectTeamMember[],
      rawTeamBans: number[],
      isAlly: boolean
    ): AttributedBanSlot[] => {
      const slots: AttributedBanSlot[] = Array.from({ length: 5 }, (_, idx) => {
        const member = team[idx];
        const isMe = isAlly && member?.cellId === localCellId;
        const posLabel = formatShortPosition(member?.assignedPosition);
        const rawName = (member?.gameName || member?.displayName || "").split("#")[0].trim();
        const bannerLabel = isMe
          ? "YOU"
          : isAlly
            ? rawName || posLabel || `Ally ${idx + 1}`
            : posLabel || (rawName && !/^enemy/i.test(rawName) ? rawName : `P${idx + 1}`);
        return {
          slotIndex: idx,
          championId: 0,
          actorCellId: member?.cellId ?? null,
          bannerLabel,
          isInProgress: false,
        };
      });

      const placedChampIds = new Set<number>();

      // 1. Attribute bans directly via actorCellId from actions
      for (const action of allActions) {
        if (action.type !== "ban") continue;
        if (action.isAllyAction !== isAlly) continue;
        const slot = slots.find((s) => s.actorCellId === action.actorCellId);
        if (action.completed && action.championId > 0) {
          bannedSet.add(action.championId);
          if (slot && slot.championId === 0) {
            slot.championId = action.championId;
            placedChampIds.add(action.championId);
          } else {
            const open = slots.find((s) => s.championId === 0);
            if (open) {
              open.championId = action.championId;
              placedChampIds.add(action.championId);
            }
          }
        } else if (action.isInProgress && !action.completed && slot) {
          slot.isInProgress = true;
        }
      }

      // 2. Fill any remaining unattributed bans from session.bans arrays
      for (const id of rawTeamBans) {
        if (id <= 0) continue;
        bannedSet.add(id);
        if (placedChampIds.has(id)) continue;
        const open = slots.find((s) => s.championId === 0);
        if (open) {
          open.championId = id;
          placedChampIds.add(id);
        }
      }

      return slots;
    };

    const allySlots = buildTeamBanSlots(
      champSelect?.myTeam ?? [],
      champSelect?.bans?.myTeamBans ?? [],
      true
    );
    const enemySlots = buildTeamBanSlots(
      champSelect?.theirTeam ?? [],
      champSelect?.bans?.theirTeamBans ?? [],
      false
    );

    return {
      allyBanSlots: allySlots,
      enemyBanSlots: enemySlots,
      bannedIds: bannedSet,
    };
  }, [champSelect, allActions, localCellId]);

// Already picked champions & ally hover intentions
  const { pickedIds, allyHoverIds } = useMemo(() => {
    const picked = new Set<number>();
    const hovers = new Set<number>();

    if (champSelect) {
      for (const member of [...champSelect.myTeam, ...champSelect.theirTeam]) {
        const isLocalUncompleted =
          Number(member.cellId) === localCellId &&
          activeLocalAction !== null &&
          !activeLocalAction.completed;
        if (member.championId > 0 && !isLocalUncompleted) {
          picked.add(member.championId);
        }
      }
      for (const action of allActions) {
        if (action.type === "pick" && action.completed && action.championId > 0) {
          picked.add(action.championId);
        }
      }
      for (const member of champSelect.myTeam) {
        if (member.cellId === localCellId) continue;
        if (member.championPickIntent > 0) {
          hovers.add(member.championPickIntent);
        }
      }
      for (const action of allActions) {
        if (
          action.isAllyAction &&
          action.actorCellId !== localCellId &&
          action.type === "pick" &&
          !action.completed &&
          action.championId > 0
        ) {
          hovers.add(action.championId);
        }
      }
    }

    return { pickedIds: picked, allyHoverIds: hovers };
  }, [champSelect, allActions, localCellId, activeLocalAction]);

  // Incoming swap request (state === "RECEIVED")
  const incomingSwap = useMemo<SwapOffer | null>(() => {
    if (!champSelect) return null;
    const pickOrder = (champSelect.pickOrderSwaps ?? []).find(
      (s) => s.state === "RECEIVED"
    );
    if (pickOrder) return { kind: "pickOrder", swap: pickOrder };

    const position = (champSelect.positionSwaps ?? []).find(
      (s) => s.state === "RECEIVED"
    );
    if (position) return { kind: "position", swap: position };

    const trade = (champSelect.trades ?? []).find((s) => s.state === "RECEIVED");
    if (trade) return { kind: "trade", swap: trade };

    return null;
  }, [champSelect]);

  // Per-ally available or sent swaps map
  const swapsByCell = useMemo(() => {
    const map = new Map<number, SwapOffer[]>();
    if (!champSelect) return map;

    const pushSwap = (kind: SwapKind, swap: ChampSelectSwap) => {
      if (swap.state !== "AVAILABLE" && swap.state !== "SENT") return;
      const list = map.get(swap.cellId) ?? [];
      list.push({ kind, swap });
      map.set(swap.cellId, list);
    };

    for (const s of champSelect.pickOrderSwaps ?? []) pushSwap("pickOrder", s);
    for (const s of champSelect.positionSwaps ?? []) pushSwap("position", s);
    for (const s of champSelect.trades ?? []) pushSwap("trade", s);

    return map;
  }, [champSelect]);

  const isBanTurn = activeLocalAction?.type === "ban";
  const isPickTurn = activeLocalAction?.type === "pick";

  // Phase banner metadata (calm League Blue for allies & your pick, soft rose for enemy)
  const phaseBannerInfo = useMemo(() => {
    if (isBanTurn) {
      return {
        title: "YOUR TURN TO BAN",
        accent: TINT.enemyRose,
        isMyTurn: true,
      };
    }
    if (isPickTurn) {
      return {
        title: "YOUR TURN TO PICK",
        accent: TINT.allyBlueLight,
        isMyTurn: true,
      };
    }
    if (isPlanning) {
      return {
        title: "DECLARE YOUR CHAMPION",
        accent: HEXTECH.gold,
        isMyTurn: false,
      };
    }
    if (isFinalization) {
      return {
        title: "LOCKED IN — CUSTOMIZE LOADOUT",
        accent: HEXTECH.cyan,
        isMyTurn: false,
      };
    }
    const anyAllyActive = Array.from(activeActionByCell.values()).some(
      (a) => a.isAllyAction
    );
    if (anyAllyActive) {
      return {
        title: "ALLY PICKING...",
        accent: TINT.allyBlueLight,
        isMyTurn: false,
      };
    }
    const anyEnemyActive = Array.from(activeActionByCell.values()).some(
      (a) => !a.isAllyAction
    );
    if (anyEnemyActive) {
      return {
        title: "ENEMY PICKING...",
        accent: TINT.enemyRose,
        isMyTurn: false,
      };
    }
    return {
      title: "CHAMPION SELECT",
      accent: HEXTECH.gold,
      isMyTurn: false,
    };
  }, [isBanTurn, isPickTurn, isPlanning, isFinalization, activeActionByCell]);

  // Searchable, role-filtered champion list prioritizing bannable/pickable pools
  const filteredChampions = useMemo<ChampionMetadata[]>(() => {
    const roleList = service.getChampionsByRole(selectedRole);
    const activePool = isBanTurn ? bannableChampionIds : pickableChampionIds;
    const poolSet = new Set<number>(activePool);

    const byId = new Map<number, ChampionMetadata>();
    for (const champ of roleList) {
      byId.set(champ.id, champ);
    }

    if (selectedRole === "ALL") {
      for (const id of activePool) {
        if (id > 0 && !byId.has(id)) {
          const catalogChamp = service.getChampion(id);
          byId.set(
            id,
            catalogChamp ?? {
              id,
              key: String(id),
              name: `Champion #${id}`,
              title: "",
              roles: [],
              tags: [],
            }
          );
        }
      }
    }

    const q = searchQuery.trim().toLowerCase();
    const list = Array.from(byId.values()).filter((champ) => {
      if (!q) return true;
      return (
        champ.name.toLowerCase().includes(q) ||
        champ.title.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (poolSet.size > 0) {
        const aInPool = poolSet.has(a.id) ? 0 : 1;
        const bInPool = poolSet.has(b.id) ? 0 : 1;
        if (aInPool !== bInPool) return aInPool - bInPool;
      }
      return a.name.localeCompare(b.name);
    });

    return list;
  }, [
    service,
    assetsVersion,
    selectedRole,
    isBanTurn,
    bannableChampionIds,
    pickableChampionIds,
    searchQuery,
  ]);

  // Effective selected champion for CTA
  const effectiveSelectedChampId =
    localSelectedChampId ||
    activeLocalAction?.championId ||
    (isPlanning ? localMember?.championPickIntent ?? 0 : 0);

  const effectiveSelectedChamp =
    effectiveSelectedChampId > 0
      ? service.getChampion(effectiveSelectedChampId)
      : undefined;

  const effectiveSelectedChampName =
    effectiveSelectedChamp?.name ??
    (effectiveSelectedChampId > 0
      ? `Champion #${effectiveSelectedChampId}`
      : "");

  // Active Rune Page for Loadout Dock
  const activeRunePage = useMemo(() => {
    if (currentRunePageId !== null) {
      const found = runePages.find((p) => p.id === currentRunePageId);
      if (found) return found;
    }
    return runePages.find((p) => p.current || p.isActive) ?? runePages[0] ?? null;
  }, [runePages, currentRunePageId]);

  // Team Chat state & unread tracking
  const chatId = champSelect?.chatDetails?.multiUserChatId ?? "";
  const chatMessages = useMemo<ChatMessage[]>(
    () => (chatId ? (messagesByConversation[chatId] ?? []) : []),
    [chatId, messagesByConversation]
  );

  useEffect(() => {
    if (chatOpen) {
      setSeenChatCount(chatMessages.length);
    }
  }, [chatOpen, chatMessages.length]);

  const chatConversation = useMemo(
    () => conversations.find((c) => c.id === chatId) ?? null,
    [conversations, chatId]
  );

  const unreadChatCount = chatOpen
    ? 0
    : Math.max(
        0,
        chatMessages.length - seenChatCount,
        chatConversation?.unreadMessageCount ?? 0
      );

  // Handlers
  const handleSelectChampion = useCallback(
    (champId: number) => {
      if (bannedIds.has(champId) || pickedIds.has(champId)) return;
      setLocalSelectedChampId(champId);

      const targetAction = activeLocalAction ?? planningPickAction;
      if (targetAction) {
        void hoverChampion(targetAction.id, champId);
      }
    },
    [bannedIds, pickedIds, activeLocalAction, planningPickAction, hoverChampion]
  );

  const handlePrimaryCta = useCallback(async () => {
    if (!activeLocalAction || effectiveSelectedChampId <= 0 || submittingCta) {
      return;
    }
    setSubmittingCta(true);
    try {
      await completeChampSelectAction(
        activeLocalAction.id,
        effectiveSelectedChampId
      );
    } finally {
      setSubmittingCta(false);
    }
  }, [
    activeLocalAction,
    effectiveSelectedChampId,
    submittingCta,
    completeChampSelectAction,
  ]);

  const handleSendChat = useCallback(async () => {
    const trimmed = chatDraft.trim();
    if (!trimmed || sendingChat) return;
    setSendingChat(true);
    try {
      const sent = await sendChampSelectChat(trimmed);
      if (sent) {
        setChatDraft("");
      }
    } finally {
      setSendingChat(false);
    }
  }, [chatDraft, sendingChat, sendChampSelectChat]);

  const toggleReportCategory = useCallback((code: string) => {
    setReportCategories((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  }, []);

  const handleOpenReport = useCallback((member: ChampSelectTeamMember) => {
    setReportTarget(member);
    setReportCategories([]);
    setReportComment("");
  }, []);

  const handleSubmitReport = useCallback(async () => {
    if (!reportTarget || !champSelect || reportCategories.length === 0) return;
    setSubmittingReport(true);
    try {
      const res = await reportChampSelectPlayer({
        offendedPuuid: reportTarget.puuid,
        offendedSummonerId: reportTarget.summonerId,
        categories: reportCategories,
        comment: reportComment.trim() || undefined,
        gameId: champSelect.gameId,
      });
      if (res) {
        setReportTarget(null);
        setReportCategories([]);
        setReportComment("");
      }
    } finally {
      setSubmittingReport(false);
    }
  }, [
    reportTarget,
    champSelect,
    reportCategories,
    reportComment,
    reportChampSelectPlayer,
  ]);

  if (!champSelect) {
    return (
      <View testID="champ-select-empty" style={styles.emptyContainer}>
        <Swords size={36} color={HEXTECH.gold} />
        <Text style={styles.emptyTitle}>Champion Select</Text>
        <Text style={styles.emptySubtitle}>
          Waiting for Champion Select session from League Client...
        </Text>
      </View>
    );
  }

  const resolvedGameMode =
    lobby?.gameConfig.gameMode ??
    (champSelect.benchEnabled ? "ARAM" : "CLASSIC");
  const resolvedMapId =
    lobby?.gameConfig.mapId ?? (champSelect.benchEnabled ? 12 : 11);
  // Resolve the champion the user is PICKING or LOCKED IN (never the champion they're banning)
  const currentChampionId =
    (localMember?.championId ?? 0) > 0
      ? (localMember?.championId ?? 0)
      : !isBanTurn && localSelectedChampId > 0
        ? localSelectedChampId
        : (planningPickAction?.championId ?? 0) > 0
          ? (planningPickAction?.championId ?? 0)
          : (localMember?.championPickIntent ?? 0) > 0
            ? (localMember?.championPickIntent ?? 0)
            : !isBanTurn
              ? effectiveSelectedChampId
              : 0;
  const currentWardSkinId =
    localMember && localMember.wardSkinId > 0
      ? localMember.wardSkinId
      : equippedWardSkinId;

  const incomingSwapTeammate = incomingSwap
    ? champSelect.myTeam.find((m) => m.cellId === incomingSwap.swap.cellId)
    : null;
  const incomingSwapTeammateName =
    incomingSwapTeammate?.gameName ||
    incomingSwapTeammate?.displayName ||
    (incomingSwap ? `Ally #${incomingSwap.swap.cellId + 1}` : "Teammate");

  const ctaCanSubmit = Boolean(
    activeLocalAction &&
      effectiveSelectedChampId > 0 &&
      !bannedIds.has(effectiveSelectedChampId) &&
      (isBanTurn || !pickedIds.has(effectiveSelectedChampId)) &&
      !submittingCta
  );

  const ctaLabel = isBanTurn
    ? effectiveSelectedChampName
      ? `BAN ${effectiveSelectedChampName.toUpperCase()}`
      : "SELECT A CHAMPION TO BAN"
    : isPickTurn
      ? effectiveSelectedChampName
        ? `LOCK IN ${effectiveSelectedChampName.toUpperCase()}`
        : "SELECT A CHAMPION TO LOCK IN"
      : isFinalization || localChampionLocked
        ? "Locked In — Customize Your Loadout"
        : isPlanning
          ? "Declare Your Champion Intent"
          : "Waiting for your turn...";

  const renderTeamCard = (
    member: ChampSelectTeamMember,
    index: number,
    isAlly: boolean
  ) => {
    const isMe = isAlly && Number(member.cellId) === localCellId;
    const cellActiveAction = activeActionByCell.get(Number(member.cellId));
    const isCellActive = Boolean(cellActiveAction);
    const isBanningCell = cellActiveAction?.type === "ban";
    // During simultaneous 10-ban phase, only highlight YOU subtly so 10 circles never glare at once
    const showTurnRing = isCellActive && (!isSimultaneousBanWave || isMe);

    const lockedChampId = member.championId > 0 ? member.championId : 0;
    const hoveredChampId =
      lockedChampId === 0
        ? member.championPickIntent > 0
          ? member.championPickIntent
          : cellActiveAction?.type === "pick" && cellActiveAction.championId > 0
            ? cellActiveAction.championId
            : 0
        : 0;
    const displayChampId = lockedChampId || hoveredChampId;
    const champMeta =
      displayChampId > 0 ? service.getChampion(displayChampId) : undefined;

    const baseName =
      member.gameName ||
      member.displayName ||
      (isAlly ? `Ally ${index + 1}` : `Enemy ${index + 1}`);
    const cellSwaps = isAlly && !isMe ? (swapsByCell.get(member.cellId) ?? []) : [];

    // Calm League Blue for Allies, gentle neutral/gold for self, subtle slate-rose for Enemy
    const activeAccentColor = isAlly
      ? isMe
        ? HEXTECH.gold
        : TINT.allyBlueLight
      : TINT.enemyRose;

    const avatarNode = (
      <View style={styles.avatarRingStage}>
        {showTurnRing ? (
          <View
            testID={`active-turn-ring-${member.cellId}`}
            pointerEvents="none"
            style={[
              styles.activeTurnRingWrap,
              isAlly
                ? styles.activeTurnRingAllySubtle
                : styles.activeTurnRingEnemySubtle,
            ]}
          />
        ) : null}

        <View
          style={[
            styles.portraitCircle,
            isAlly && styles.portraitCircleAlly,
            isMe && styles.portraitCircleSelf,
          ]}
        >
          {displayChampId > 0 ? (
            <CdnImage
              source={service.getChampionIconUrl(displayChampId)}
              size={34}
              borderRadius={17}
              alt={champMeta?.name ?? `Champion ${displayChampId}`}
            />
          ) : (
            <View style={styles.emptyPortraitCircle}>
              <Swords size={13} color={HEXTECH.textMuted} />
            </View>
          )}
        </View>
      </View>
    );

    const infoNode = (
      <View
        style={[
          styles.teamCardInfo,
          !isAlly && styles.teamCardInfoEnemy,
        ]}
      >
        <View
          style={[
            styles.teamNameRow,
            !isAlly && styles.teamNameRowEnemy,
          ]}
        >
          {member.assignedPosition ? (
            <CdnImage
              source={service.getPositionIconUrl(member.assignedPosition)}
              size={12}
              transparentBg
              resizeMode="contain"
              alt={member.assignedPosition}
            />
          ) : null}
          <Text
            style={[
              styles.teamPlayerName,
              isMe && styles.teamPlayerNameSelf,
              !isAlly && styles.teamTextRight,
            ]}
            numberOfLines={1}
          >
            {baseName}
            {isMe ? " (YOU)" : ""}
          </Text>
        </View>

        <View
          style={[
            styles.teamMetaRow,
            !isAlly && styles.teamMetaRowEnemy,
          ]}
        >
          <Text
            style={[
              styles.teamChampSubtitle,
              !isAlly && styles.teamTextRight,
              showTurnRing && { color: activeAccentColor, fontWeight: "700" },
            ]}
            numberOfLines={1}
          >
            {isCellActive
              ? isBanningCell
                ? isMe
                  ? "Choose a ban"
                  : "Banning"
                : "Picking..."
              : champMeta?.name ??
                (lockedChampId > 0 ? `#${lockedChampId}` : "Pending")}
          </Text>

          {isAlly ? (
            <View style={styles.miniSpellsRow}>
              <CdnImage
                source={service.getSummonerSpellIconUrl(member.spell1Id)}
                size={13}
                borderRadius={3}
                alt="Spell 1"
              />
              <CdnImage
                source={service.getSummonerSpellIconUrl(member.spell2Id)}
                size={13}
                borderRadius={3}
                alt="Spell 2"
              />
            </View>
          ) : null}
        </View>
      </View>
    );

    return (
      <View
        key={`${isAlly ? "ally" : "enemy"}-${member.cellId}`}
        testID={`draft-cell-${isAlly ? "ally" : "enemy"}-${member.cellId}`}
        style={[
          styles.teamCard,
          isAlly && styles.teamCardAlly,
          isMe && styles.teamCardSelf,
          showTurnRing &&
            !isMe && {
              borderColor: isAlly
                ? TINT.allyBlueBorder
                : "rgba(248, 113, 113, 0.45)",
            },
        ]}
      >
        <View style={styles.teamCardMainRow}>
          {isAlly ? (
            <>
              {avatarNode}
              {infoNode}
              {!isMe ? (
                <Pressable
                  testID={`ally-actions-btn-${member.cellId}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Swap or report ${baseName}`}
                  onPress={() => setAllyActionsTarget(member)}
                  style={({ pressed }: { pressed: boolean }) => [
                    styles.compactAllyActionBtn,
                    cellSwaps.some((s) => s.swap.state === "SENT") &&
                      styles.compactAllyActionBtnSent,
                    pressed && styles.quickSwapBtnPressed,
                  ]}
                >
                  <ArrowLeftRight
                    size={12}
                    color={
                      cellSwaps.some((s) => s.swap.state === "SENT")
                        ? HEXTECH.amber
                        : TINT.allyBlueLight
                    }
                  />
                </Pressable>
              ) : null}
            </>
          ) : (
            <>
              {infoNode}
              {avatarNode}
            </>
          )}
        </View>
      </View>
    );
  };

  return (
    <View testID="champ-select-screen" style={styles.root}>
      {/* 1. Smooth Phase Countdown Timer & Turn Banner */}
      <PhaseTimerBanner
        timer={champSelect.timer}
        bannerTitle={phaseBannerInfo.title}
        accentColor={phaseBannerInfo.accent}
        isMyTurn={phaseBannerInfo.isMyTurn}
        onPeekTabs={onPeekTabs}
      />

      {/* 2. Scrollable Draft Arena */}
      <ScrollView
        style={styles.arenaScroll}
        contentContainerStyle={styles.arenaScrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {/* Compact, Clear & Attributed 5v5 Bans Strip */}
        <View testID="champ-select-bans-strip" style={styles.bansStrip}>
          <View style={styles.bansSide}>
            <Text style={styles.bansLabelAlly}>ALLY BANS</Text>
            <View style={styles.bansSlotsRow}>
              {allyBanSlots.map((slot) => {
                const bannedChamp =
                  slot.championId > 0 ? service.getChampion(slot.championId) : undefined;
                return (
                  <View
                    key={`ally-ban-${slot.slotIndex}`}
                    testID={`ally-ban-slot-${slot.slotIndex}`}
                    accessibilityLabel={
                      bannedChamp
                        ? `${slot.bannerLabel} banned ${bannedChamp.name}`
                        : `${slot.bannerLabel} ban slot`
                    }
                    style={styles.banSlotCol}
                  >
                    <View
                      style={[
                        styles.banSquare,
                        slot.championId > 0 && styles.banSquareFilledAlly,
                      ]}
                    >
                      {slot.championId > 0 ? (
                        <>
                          <CdnImage
                            source={service.getChampionIconUrl(slot.championId)}
                            size={28}
                            borderRadius={5}
                            alt={bannedChamp?.name ?? `Ban ${slot.championId}`}
                          />
                          <View pointerEvents="none" style={styles.banCornerBadge}>
                            <Ban size={7} color="#FFFFFF" />
                          </View>
                        </>
                      ) : null}
                    </View>
                    <Text
                      style={[
                        styles.banBannerLabel,
                        slot.bannerLabel === "YOU" && styles.banBannerLabelSelf,
                      ]}
                      numberOfLines={1}
                    >
                      {slot.bannerLabel}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>

          <View style={styles.bansCenterDivider} />

          <View style={[styles.bansSide, styles.bansSideRight]}>
            <Text style={styles.bansLabelEnemy}>ENEMY BANS</Text>
            <View style={styles.bansSlotsRow}>
              {enemyBanSlots.map((slot) => {
                const bannedChamp =
                  slot.championId > 0 ? service.getChampion(slot.championId) : undefined;
                return (
                  <View
                    key={`enemy-ban-${slot.slotIndex}`}
                    testID={`enemy-ban-slot-${slot.slotIndex}`}
                    accessibilityLabel={
                      bannedChamp
                        ? `${slot.bannerLabel} banned ${bannedChamp.name}`
                        : `${slot.bannerLabel} ban slot`
                    }
                    style={styles.banSlotCol}
                  >
                    <View
                      style={[
                        styles.banSquare,
                        slot.championId > 0 && styles.banSquareFilled,
                      ]}
                    >
                      {slot.championId > 0 ? (
                        <>
                          <CdnImage
                            source={service.getChampionIconUrl(slot.championId)}
                            size={28}
                            borderRadius={5}
                            alt={bannedChamp?.name ?? `Ban ${slot.championId}`}
                          />
                          <View pointerEvents="none" style={styles.banCornerBadge}>
                            <Ban size={7} color="#FFFFFF" />
                          </View>
                        </>
                      ) : null}
                    </View>
                    <Text style={styles.banBannerLabel} numberOfLines={1}>
                      {slot.bannerLabel}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        </View>

        {/* Facing-Each-Other 5v5 Draft Board */}
        <View testID="champ-select-draft-board" style={styles.draftBoard}>
          <View style={[styles.teamColumn, styles.allyColumn]}>
            <Text style={styles.allyColumnHeader}>YOUR TEAM</Text>
            {champSelect.myTeam.map((m, idx) => renderTeamCard(m, idx, true))}
          </View>

          <View style={styles.centerVsDivider}>
            <View style={styles.centerDividerLine} />
            <View style={styles.centerVsPill}>
              <Text style={styles.centerVsText}>VS</Text>
            </View>
            <View style={styles.centerDividerLine} />
          </View>

          <View style={[styles.teamColumn, styles.enemyColumn]}>
            <Text style={styles.enemyColumnHeader}>ENEMY TEAM</Text>
            {champSelect.theirTeam.map((m, idx) =>
              renderTeamCard(m, idx, false)
            )}
          </View>
        </View>

        {/* Incoming Swap Request Toast Banner */}
        {incomingSwap ? (
          <View testID="incoming-swap-banner" style={styles.incomingSwapCard}>
            <View style={styles.incomingSwapInfo}>
              <ArrowLeftRight size={18} color={HEXTECH.gold} />
              <View style={styles.incomingSwapTextWrap}>
                <Text style={styles.incomingSwapEyebrow}>
                  {getSwapTypeLabel(incomingSwap.kind).toUpperCase()}
                </Text>
                <Text style={styles.incomingSwapSubtitle} numberOfLines={1}>
                  {incomingSwapTeammateName} wants to swap
                </Text>
              </View>
            </View>

            <View style={styles.incomingSwapActions}>
              <Pressable
                testID="swap-decline-btn"
                accessibilityRole="button"
                accessibilityLabel="Decline swap request"
                onPress={() => {
                  void handleChampSelectSwap(
                    incomingSwap.kind,
                    incomingSwap.swap.id,
                    "decline"
                  );
                }}
                style={({ pressed }: { pressed: boolean }) => [
                  styles.swapDeclineBtn,
                  pressed && styles.swapDeclineBtnPressed,
                ]}
              >
                <X size={15} color={HEXTECH.crimson} />
                <Text style={styles.swapDeclineText}>Decline</Text>
              </Pressable>

              <Pressable
                testID="swap-accept-btn"
                accessibilityRole="button"
                accessibilityLabel="Accept swap request"
                onPress={() => {
                  void handleChampSelectSwap(
                    incomingSwap.kind,
                    incomingSwap.swap.id,
                    "accept"
                  );
                }}
                style={({ pressed }: { pressed: boolean }) => [
                  styles.swapAcceptBtn,
                  pressed && styles.swapAcceptBtnPressed,
                ]}
              >
                <Check size={15} color={HEXTECH.bg} />
                <Text style={styles.swapAcceptText}>Accept</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* ARAM Bench & Reroll Bar */}
        {champSelect.benchEnabled ? (
          <View testID="aram-bench-bar" style={styles.aramBar}>
            <View style={styles.aramHeaderRow}>
              <Text style={styles.aramTitle}>ARAM BENCH</Text>
              <Pressable
                testID="aram-reroll-btn"
                accessibilityRole="button"
                accessibilityLabel={`Reroll champion (${champSelect.rerollsRemaining} remaining)`}
                disabled={
                  champSelect.rerollsRemaining <= 0 ||
                  !champSelect.allowRerolling
                }
                onPress={() => {
                  void rerollChampSelect();
                }}
                style={({ pressed }: { pressed: boolean }) => [
                  styles.rerollBtn,
                  (champSelect.rerollsRemaining <= 0 ||
                    !champSelect.allowRerolling) &&
                    styles.rerollBtnDisabled,
                  pressed && styles.rerollBtnPressed,
                ]}
              >
                <Dices size={14} color={HEXTECH.goldLight} />
                <Text style={styles.rerollBtnText}>
                  Reroll ({champSelect.rerollsRemaining})
                </Text>
              </Pressable>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.benchList}
            >
              {champSelect.benchChampions.length === 0 ? (
                <Text style={styles.benchEmptyText}>
                  No champions on bench yet
                </Text>
              ) : (
                champSelect.benchChampions.map((entry) => {
                  const benchChamp = service.getChampion(entry.championId);
                  return (
                    <Pressable
                      key={`bench-${entry.championId}`}
                      testID={`bench-champ-${entry.championId}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Swap to ${benchChamp?.name ?? entry.championId}`}
                      onPress={() => {
                        void benchSwap(entry.championId);
                      }}
                      style={({ pressed }: { pressed: boolean }) => [
                        styles.benchItem,
                        pressed && styles.benchItemPressed,
                      ]}
                    >
                      <CdnImage
                        source={service.getChampionIconUrl(entry.championId)}
                        size={38}
                        borderRadius={6}
                      />
                      <Text style={styles.benchItemName} numberOfLines={1}>
                        {benchChamp?.name ?? `#${entry.championId}`}
                      </Text>
                    </Pressable>
                  );
                })
              )}
            </ScrollView>
          </View>
        ) : null}

        {/* Searchable, Role-Filtered Champion Grid */}
        <View style={styles.gridSection}>
          {/* Search Bar */}
          <View style={styles.searchBarWrap}>
            <Search size={16} color={HEXTECH.textMuted} />
            <TextInput
              testID="champ-search-input"
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search champion..."
              placeholderTextColor={HEXTECH.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.searchInput}
            />
            {searchQuery.length > 0 ? (
              <Pressable
                testID="champ-search-clear"
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                onPress={() => setSearchQuery("")}
                style={styles.searchClearBtn}
              >
                <X size={15} color={HEXTECH.textSecondary} />
              </Pressable>
            ) : null}
          </View>

          {/* 6 Role Filter Tabs */}
          <View style={styles.roleTabsRow}>
            {ROLE_TABS.map((tab) => {
              const isSelected = selectedRole === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  testID={`role-tab-${tab.key}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Filter by ${tab.label}`}
                  onPress={() => setSelectedRole(tab.key)}
                  style={[
                    styles.roleTab,
                    isSelected && styles.roleTabActive,
                  ]}
                >
                  {tab.key === "ALL" ? (
                    <LayoutGrid
                      size={14}
                      color={isSelected ? HEXTECH.goldLight : HEXTECH.textSecondary}
                    />
                  ) : (
                    <CdnImage
                      source={service.getPositionIconUrl(tab.key)}
                      size={15}
                      resizeMode="contain"
                      alt={tab.label}
                    />
                  )}
                  <Text
                    style={[
                      styles.roleTabText,
                      isSelected && styles.roleTabTextActive,
                    ]}
                    numberOfLines={1}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Champion Cells Grid */}
          <View testID="champ-grid" style={styles.champGrid}>
            {filteredChampions.length === 0 ? (
              <View style={styles.noChampionsBox}>
                <Text style={styles.noChampionsText}>
                  No champions match &ldquo;{searchQuery}&rdquo;
                </Text>
              </View>
            ) : (
              filteredChampions.map((champ) => {
                const isBanned = bannedIds.has(champ.id);
                const isPicked = !isBanned && pickedIds.has(champ.id);
                const isDisabled = isBanned || isPicked;
                const isAllyHoverWarning =
                  !isDisabled && isBanTurn && allyHoverIds.has(champ.id);
                const isSelected =
                  !isDisabled && effectiveSelectedChampId === champ.id;

                return (
                  <Pressable
                    key={champ.id}
                    testID={`champ-cell-${champ.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={champ.name}
                    accessibilityState={{ disabled: isDisabled, selected: isSelected }}
                    disabled={isDisabled}
                    onPress={() => handleSelectChampion(champ.id)}
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.champCell,
                      isAllyHoverWarning && styles.champCellAllyWarning,
                      isSelected &&
                        (isBanTurn
                          ? styles.champCellSelectedBan
                          : styles.champCellSelectedPick),
                      isBanned && styles.champCellBanned,
                      isPicked && styles.champCellPicked,
                      pressed && !isDisabled && styles.champCellPressed,
                    ]}
                  >
                    <View style={styles.champCellImageBox}>
                      <CdnImage
                        source={service.getChampionIconUrl(champ.id)}
                        size={52}
                        borderRadius={6}
                        alt={champ.name}
                      />

                      {isBanned ? (
                        <View
                          pointerEvents="none"
                          style={styles.champBannedOverlay}
                        >
                          <X size={24} color={HEXTECH.crimson} />
                          <Text style={styles.champBannedLabel}>BANNED</Text>
                        </View>
                      ) : null}

                      {isPicked ? (
                        <View
                          pointerEvents="none"
                          style={styles.champPickedBadge}
                        >
                          <Text style={styles.champPickedLabel}>PICKED</Text>
                        </View>
                      ) : null}

                      {isAllyHoverWarning ? (
                        <View
                          pointerEvents="none"
                          style={styles.champAllyWarnBadge}
                        >
                          <Text style={styles.champAllyWarnLabel}>ALLY</Text>
                        </View>
                      ) : null}
                    </View>

                    <Text
                      style={[
                        styles.champCellName,
                        isSelected && styles.champCellNameSelected,
                      ]}
                      numberOfLines={1}
                    >
                      {champ.name}
                    </Text>
                  </Pressable>
                );
              })
            )}
          </View>
        </View>
      </ScrollView>

      {/* 3. Thumb-Zone Loadout Dock & Giant Primary CTA Bar */}
      <View testID="champ-select-loadout-dock" style={styles.dockContainer}>
        <View style={styles.loadoutRow}>
          {/* Spells (D/F) */}
          <Pressable
            testID="open-spells-sheet"
            accessibilityRole="button"
            accessibilityLabel="Change Summoner Spells"
            onPress={() => setSpellsOpen(true)}
            style={({ pressed }: { pressed: boolean }) => [
              styles.loadoutTile,
              pressed && styles.loadoutTilePressed,
            ]}
          >
            <View style={styles.loadoutSpellsIcons}>
              <CdnImage
                source={service.getSummonerSpellIconUrl(
                  localMember?.spell1Id ?? 4
                )}
                size={20}
                borderRadius={4}
                alt="D Spell"
              />
              <CdnImage
                source={service.getSummonerSpellIconUrl(
                  localMember?.spell2Id ?? 14
                )}
                size={20}
                borderRadius={4}
                alt="F Spell"
              />
            </View>
            <Text style={styles.loadoutTileLabel} numberOfLines={1}>
              Spells
            </Text>
          </Pressable>

          {/* Runes */}
          <Pressable
            testID="open-runes-sheet"
            accessibilityRole="button"
            accessibilityLabel="Edit Runes"
            onPress={() => setRunesOpen(true)}
            style={({ pressed }: { pressed: boolean }) => [
              styles.loadoutTile,
              pressed && styles.loadoutTilePressed,
            ]}
          >
            <CdnImage
              source={service.getRuneIconUrl(
                activeRunePage?.selectedPerkIds?.[0] ||
                  activeRunePage?.primaryStyleId ||
                  8000
              )}
              size={22}
              borderRadius={11}
              resizeMode="contain"
              alt="Keystone Rune"
            />
            <Text style={styles.loadoutTileLabel} numberOfLines={1}>
              {activeRunePage?.name || "Runes"}
            </Text>
          </Pressable>

          {/* Skins */}
          <Pressable
            testID="open-skins-sheet"
            accessibilityRole="button"
            accessibilityLabel="Select Champion Skin"
            onPress={() => setSkinsOpen(true)}
            style={({ pressed }: { pressed: boolean }) => [
              styles.loadoutTile,
              localChampionLocked && styles.loadoutTileGoldHighlight,
              pressed && styles.loadoutTilePressed,
            ]}
          >
            <View style={styles.loadoutIconWithBadge}>
              <Sparkles
                size={18}
                color={localChampionLocked ? HEXTECH.gold : HEXTECH.textSecondary}
              />
              {skinCarousel.length > 0 ? (
                <View
                  style={[
                    styles.miniCountBadge,
                    localChampionLocked && styles.miniCountBadgeGold,
                  ]}
                >
                  <Text
                    style={[
                      styles.miniCountBadgeText,
                      localChampionLocked && { color: HEXTECH.bg },
                    ]}
                  >
                    {skinCarousel.length}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text
              style={[
                styles.loadoutTileLabel,
                localChampionLocked && { color: HEXTECH.goldLight },
              ]}
              numberOfLines={1}
            >
              Skins
            </Text>
          </Pressable>

          {/* Wards & Emotes */}
          <Pressable
            testID="open-cosmetics-sheet"
            accessibilityRole="button"
            accessibilityLabel="Wards and Emotes"
            onPress={() => setCosmeticsOpen(true)}
            style={({ pressed }: { pressed: boolean }) => [
              styles.loadoutTile,
              pressed && styles.loadoutTilePressed,
            ]}
          >
            <CdnImage
              source={service.getWardSkinIconUrl(currentWardSkinId)}
              size={22}
              borderRadius={4}
              resizeMode="contain"
              alt="Ward Skin"
            />
            <Text style={styles.loadoutTileLabel} numberOfLines={1}>
              Wards
            </Text>
          </Pressable>

          {/* Team Chat */}
          <Pressable
            testID="open-team-chat-sheet"
            accessibilityRole="button"
            accessibilityLabel="Open Team Chat"
            onPress={() => setChatOpen(true)}
            style={({ pressed }: { pressed: boolean }) => [
              styles.loadoutTile,
              unreadChatCount > 0 && styles.loadoutTileCyanHighlight,
              pressed && styles.loadoutTilePressed,
            ]}
          >
            <View style={styles.loadoutIconWithBadge}>
              <MessageSquare
                size={18}
                color={unreadChatCount > 0 ? HEXTECH.cyan : HEXTECH.textSecondary}
              />
              {unreadChatCount > 0 ? (
                <View
                  testID="team-chat-unread-badge"
                  style={styles.unreadBadge}
                >
                  <Text style={styles.unreadBadgeText}>
                    {unreadChatCount > 99 ? "99+" : unreadChatCount}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.loadoutTileLabel} numberOfLines={1}>
              Chat
            </Text>
          </Pressable>
        </View>

        {/* Giant Thumb-Zone Primary CTA */}
        <Pressable
          testID="champ-select-primary-cta"
          accessibilityRole="button"
          accessibilityLabel={ctaLabel}
          disabled={!ctaCanSubmit}
          onPress={() => {
            void handlePrimaryCta();
          }}
          style={({ pressed }: { pressed: boolean }) => [
            styles.primaryCta,
            isBanTurn && styles.primaryCtaBan,
            isPickTurn && styles.primaryCtaPick,
            !isBanTurn && !isPickTurn && styles.primaryCtaWaiting,
            !ctaCanSubmit && styles.primaryCtaDisabled,
            pressed && ctaCanSubmit && styles.primaryCtaPressed,
          ]}
        >
          {submittingCta ? (
            <ActivityIndicator
              size="small"
              color={HEXTECH.goldLight}
            />
          ) : isBanTurn ? (
            <Ban size={20} color={HEXTECH.goldLight} />
          ) : isPickTurn ? (
            <Lock size={20} color="#FFFFFF" />
          ) : (
            <Sparkles size={18} color={HEXTECH.gold} />
          )}
          <Text
            style={[
              styles.primaryCtaText,
              isPickTurn && styles.primaryCtaTextBright,
              !isBanTurn && !isPickTurn && styles.primaryCtaTextMuted,
            ]}
            numberOfLines={1}
          >
            {ctaLabel}
          </Text>
        </Pressable>
      </View>

      {/* 4. Loadout Slide-Up Bottom Sheets */}
      <SpellsSheet
        visible={spellsOpen}
        onClose={() => setSpellsOpen(false)}
        currentSpell1Id={localMember?.spell1Id ?? 4}
        currentSpell2Id={localMember?.spell2Id ?? 14}
        gameMode={resolvedGameMode}
      />

      <RunesSheet
        visible={runesOpen}
        onClose={() => setRunesOpen(false)}
        championId={currentChampionId > 0 ? currentChampionId : undefined}
        assignedPosition={localMember?.assignedPosition || undefined}
        mapId={resolvedMapId}
      />

      <SkinsSheet
        visible={skinsOpen}
        onClose={() => setSkinsOpen(false)}
        currentSkinId={localMember?.selectedSkinId ?? 0}
        championId={currentChampionId > 0 ? currentChampionId : undefined}
      />

      <CosmeticsSheet
        visible={cosmeticsOpen}
        onClose={() => setCosmeticsOpen(false)}
        currentWardSkinId={currentWardSkinId}
      />

      {/* 5. Team Chat Bottom Sheet */}
      <BottomSheet
        visible={chatOpen}
        onClose={() => setChatOpen(false)}
        title="Team Chat"
        subtitle={
          chatId ? "Champion Select Lobby" : "Waiting for chat room connection..."
        }
        testID="team-chat-sheet"
      >
        <View style={styles.chatContainer}>
          <View style={styles.chatMessagesList}>
            {chatMessages.length === 0 ? (
              <Text style={styles.chatEmptyText}>
                No messages yet. Coordinate bans, swaps, or lane matchups with your team.
              </Text>
            ) : (
              chatMessages.map((msg) => {
                const isSelf =
                  (summoner && msg.fromSummonerId === summoner.summonerId) ||
                  msg.fromId === summoner?.puuid;
                const senderLabel =
                  msg.fromName ||
                  (isSelf ? summoner?.gameName || "You" : "Teammate");
                return (
                  <View
                    key={msg.id}
                    style={[
                      styles.chatBubble,
                      isSelf && styles.chatBubbleSelf,
                    ]}
                  >
                    <View style={styles.chatBubbleMeta}>
                      <Text
                        style={[
                          styles.chatSender,
                          isSelf && { color: HEXTECH.cyan },
                        ]}
                      >
                        {senderLabel}
                      </Text>
                      <Text style={styles.chatTime}>
                        {formatChatTimestamp(msg.timestamp)}
                      </Text>
                    </View>
                    <Text style={styles.chatBody}>{msg.body}</Text>
                  </View>
                );
              })
            )}
          </View>

          <View style={styles.chatComposerRow}>
            <TextInput
              testID="champ-select-chat-input"
              value={chatDraft}
              onChangeText={setChatDraft}
              onSubmitEditing={() => {
                void handleSendChat();
              }}
              placeholder="Message your team..."
              placeholderTextColor={HEXTECH.textMuted}
              returnKeyType="send"
              style={styles.chatInput}
            />
            <Pressable
              testID="champ-select-chat-send"
              accessibilityRole="button"
              accessibilityLabel="Send team chat message"
              disabled={chatDraft.trim().length === 0 || sendingChat}
              onPress={() => {
                void handleSendChat();
              }}
              style={({ pressed }: { pressed: boolean }) => [
                styles.chatSendBtn,
                (chatDraft.trim().length === 0 || sendingChat) &&
                  styles.chatSendBtnDisabled,
                pressed && styles.chatSendBtnPressed,
              ]}
            >
              <Send size={18} color={HEXTECH.bg} />
            </Pressable>
          </View>
        </View>
      </BottomSheet>

      {/* 5.5 Teammate Quick Actions Sheet (Swaps & Report) */}
      <BottomSheet
        visible={allyActionsTarget !== null}
        onClose={() => setAllyActionsTarget(null)}
        title={
          allyActionsTarget
            ? allyActionsTarget.gameName ||
              allyActionsTarget.displayName ||
              `Ally #${allyActionsTarget.cellId + 1}`
            : "Teammate"
        }
        subtitle="Swap pick order, lane, champion, or report"
        testID="ally-actions-sheet"
      >
        {allyActionsTarget ? (
          <View style={styles.allyActionsSheetBody}>
            {(swapsByCell.get(allyActionsTarget.cellId) ?? []).map(
              ({ kind, swap }) => {
                const isSent = swap.state === "SENT";
                return (
                  <Pressable
                    key={`${kind}-${swap.id}`}
                    testID={`swap-${kind}-${swap.id}`}
                    accessibilityRole="button"
                    onPress={() => {
                      void handleChampSelectSwap(
                        kind,
                        swap.id,
                        isSent ? "cancel" : "request"
                      );
                      setAllyActionsTarget(null);
                    }}
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.allySheetBtn,
                      pressed && styles.quickSwapBtnPressed,
                    ]}
                  >
                    <ArrowLeftRight
                      size={16}
                      color={isSent ? HEXTECH.amber : TINT.allyBlueLight}
                    />
                    <Text style={styles.allySheetBtnText}>
                      {isSent
                        ? `Cancel ${getSwapTypeLabel(kind)}`
                        : `Request ${getSwapTypeLabel(kind)}`}
                    </Text>
                  </Pressable>
                );
              }
            )}

            <Pressable
              testID={`report-ally-${allyActionsTarget.cellId}`}
              accessibilityRole="button"
              onPress={() => {
                const target = allyActionsTarget;
                setAllyActionsTarget(null);
                handleOpenReport(target);
              }}
              style={({ pressed }: { pressed: boolean }) => [
                styles.allySheetBtnDanger,
                pressed && styles.quickSwapBtnPressed,
              ]}
            >
              <Flag size={15} color={TINT.enemyRose} />
              <Text style={styles.allySheetBtnDangerText}>
                Report Player
              </Text>
            </Pressable>
          </View>
        ) : null}
      </BottomSheet>

      {/* 6. Report Player Bottom Sheet */}
      <BottomSheet
        visible={reportTarget !== null}
        onClose={() => setReportTarget(null)}
        title="Report Player"
        subtitle={
          reportTarget
            ? `Report ${reportTarget.gameName || reportTarget.displayName || `Ally #${reportTarget.cellId + 1}`} to Riot`
            : undefined
        }
        testID="report-player-sheet"
      >
        <View style={styles.reportContainer}>
          <View style={styles.reportNotice}>
            <AlertTriangle size={15} color={HEXTECH.amber} />
            <Text style={styles.reportNoticeText}>
              Select one or more categories for this Champion Select report.
            </Text>
          </View>

          <View style={styles.reportCategoriesList}>
            {REPORT_CATEGORIES.map((cat) => {
              const selected = reportCategories.includes(cat.code);
              return (
                <Pressable
                  key={cat.code}
                  testID={`report-cat-${cat.code}`}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected }}
                  onPress={() => toggleReportCategory(cat.code)}
                  style={[
                    styles.reportCategoryRow,
                    selected && styles.reportCategoryRowSelected,
                  ]}
                >
                  <View
                    style={[
                      styles.reportCheckbox,
                      selected && styles.reportCheckboxSelected,
                    ]}
                  >
                    {selected ? <Check size={13} color={HEXTECH.bg} /> : null}
                  </View>
                  <View style={styles.reportCategoryTextWrap}>
                    <Text style={styles.reportCategoryTitle}>{cat.label}</Text>
                    <Text style={styles.reportCategoryDesc}>
                      {cat.description}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>

          <TextInput
            testID="report-comment-input"
            value={reportComment}
            onChangeText={setReportComment}
            placeholder="Optional details for Riot player support..."
            placeholderTextColor={HEXTECH.textMuted}
            multiline
            numberOfLines={3}
            style={styles.reportCommentInput}
          />

          <Pressable
            testID="report-submit-btn"
            accessibilityRole="button"
            accessibilityLabel="Submit Player Report"
            disabled={reportCategories.length === 0 || submittingReport}
            onPress={() => {
              void handleSubmitReport();
            }}
            style={({ pressed }: { pressed: boolean }) => [
              styles.reportSubmitBtn,
              (reportCategories.length === 0 || submittingReport) &&
                styles.reportSubmitBtnDisabled,
              pressed && styles.reportSubmitBtnPressed,
            ]}
          >
            {submittingReport ? (
              <ActivityIndicator size="small" color={HEXTECH.goldLight} />
            ) : (
              <Flag size={16} color={HEXTECH.goldLight} />
            )}
            <Text style={styles.reportSubmitText}>SUBMIT REPORT</Text>
          </Pressable>
        </View>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "transparent",
  },
  emptyContainer: {
    flex: 1,
    backgroundColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 10,
  },
  emptyTitle: {
    color: HEXTECH.goldLight,
    fontSize: 20,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
  emptySubtitle: {
    color: HEXTECH.textSecondary,
    fontSize: 14,
    textAlign: "center",
    maxWidth: 320,
  },

  // Phase Banner & Timer
  phaseBanner: {
    backgroundColor: TINT.dockGlass,
    borderBottomWidth: 1,
    borderBottomColor: HEXTECH.borderGold,
  },
  phaseBannerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  phaseTitleWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  phaseIndicatorDot: {
    width: 9,
    height: 9,
    borderRadius: RADIUS.pill,
  },
  phaseTitleText: {
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 1,
    flexShrink: 1,
  },
  phaseRightControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  timerPill: {
    minWidth: 46,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  timerText: {
    fontSize: 13,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
  peekTabsBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: RADIUS.sm,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
  },
  peekTabsBtnPressed: {
    backgroundColor: HEXTECH.surfaceHover,
    borderColor: HEXTECH.gold,
  },
  peekTabsText: {
    color: HEXTECH.goldLight,
    fontSize: 11,
    fontWeight: "700",
  },
  timerTrack: {
    height: 4,
    width: "100%",
    backgroundColor: HEXTECH.bg,
    overflow: "hidden",
  },
  timerFill: {
    height: "100%",
  },

  // Main Arena Scroll
  arenaScroll: {
    flex: 1,
  },
  arenaScrollContent: {
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 14,
    gap: 10,
  },

  // Compact 5v5 Bans Strip
  bansStrip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: TINT.cardGlass,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 6,
  },
  bansSide: {
    flex: 1,
    gap: 4,
  },
  bansSideRight: {
    alignItems: "flex-end",
  },
  bansCenterDivider: {
    width: 1,
    alignSelf: "stretch",
    backgroundColor: "rgba(148, 163, 184, 0.2)",
    marginVertical: 2,
  },
  bansLabelAlly: {
    color: TINT.allyBlueLight,
    fontSize: 8.5,
    fontWeight: "800",
    letterSpacing: 0.9,
  },
  bansLabelEnemy: {
    color: TINT.enemyRose,
    fontSize: 8.5,
    fontWeight: "800",
    letterSpacing: 0.9,
  },
  bansSlotsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 3,
    width: "100%",
  },
  banSlotCol: {
    flex: 1,
    alignItems: "center",
    gap: 2,
  },
  banSquare: {
    width: 30,
    height: 30,
    borderRadius: 5,
    backgroundColor: TINT.bgSlot,
    borderWidth: 1,
    borderColor: "#1B2A40",
    overflow: "hidden",
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  banSquareFilled: {
    borderColor: "rgba(248, 113, 113, 0.7)",
  },
  banSquareFilledAlly: {
    borderColor: TINT.allyBlueBorder,
  },
  banCornerBadge: {
    position: "absolute",
    bottom: 1,
    right: 1,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: TINT.banBtnBg,
    borderWidth: 1,
    borderColor: HEXTECH.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  banBannerLabel: {
    color: HEXTECH.textMuted,
    fontSize: 8.5,
    fontWeight: "600",
    maxWidth: 34,
    textAlign: "center",
  },
  banBannerLabelSelf: {
    color: HEXTECH.goldLight,
    fontWeight: "800",
  },

  // Facing-Each-Other 5v5 Live Draft Board
  draftBoard: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 5,
  },
  teamColumn: {
    flex: 1,
    backgroundColor: TINT.cardGlass,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    padding: 5,
    gap: 5,
  },
  allyColumn: {
    borderColor: TINT.allyBlueBorder,
  },
  enemyColumn: {
    borderColor: TINT.enemySlateBorder,
  },
  allyColumnHeader: {
    color: TINT.allyBlueLight,
    fontSize: 9.5,
    fontWeight: "800",
    letterSpacing: 1,
    paddingHorizontal: 3,
  },
  enemyColumnHeader: {
    color: TINT.enemyRose,
    fontSize: 9.5,
    fontWeight: "800",
    letterSpacing: 1,
    paddingHorizontal: 3,
    textAlign: "right",
  },
  centerVsDivider: {
    width: 18,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
  },
  centerDividerLine: {
    flex: 1,
    width: 1,
    backgroundColor: "rgba(148, 163, 184, 0.22)",
  },
  centerVsPill: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: TINT.cardGlass,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: 4,
  },
  centerVsText: {
    color: HEXTECH.textSecondary,
    fontSize: 7.5,
    fontWeight: "900",
  },
  teamCard: {
    backgroundColor: TINT.elevatedGlass,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#1B2A40",
    paddingHorizontal: 6,
    paddingVertical: 5,
    position: "relative",
  },
  teamCardAlly: {
    backgroundColor: "rgba(16, 33, 62, 0.86)",
    borderColor: "rgba(59, 130, 246, 0.24)",
  },
  teamCardSelf: {
    borderColor: HEXTECH.gold,
    backgroundColor: "rgba(23, 47, 86, 0.94)",
  },
  teamCardMainRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  avatarRingStage: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  activeTurnRingWrap: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 19,
  },
  activeTurnRingAllySubtle: {
    borderWidth: 2,
    borderColor: TINT.allyBlueLight,
  },
  activeTurnRingEnemySubtle: {
    borderWidth: 1.8,
    borderColor: TINT.enemyRose,
  },
  portraitCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    position: "relative",
    overflow: "hidden",
    backgroundColor: HEXTECH.bg,
    borderWidth: 1.2,
    borderColor: HEXTECH.border,
    alignItems: "center",
    justifyContent: "center",
  },
  portraitCircleAlly: {
    borderColor: "rgba(96, 165, 250, 0.45)",
  },
  portraitCircleSelf: {
    borderColor: HEXTECH.gold,
  },
  emptyPortraitCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: TINT.bgSlot,
    alignItems: "center",
    justifyContent: "center",
  },
  teamCardInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  teamCardInfoEnemy: {
    alignItems: "flex-end",
  },
  teamNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  teamNameRowEnemy: {
    flexDirection: "row-reverse",
  },
  teamMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  teamMetaRowEnemy: {
    flexDirection: "row-reverse",
  },
  teamPlayerName: {
    color: HEXTECH.text,
    fontSize: 10.5,
    fontWeight: "700",
    flexShrink: 1,
  },
  teamPlayerNameSelf: {
    color: HEXTECH.goldLight,
  },
  teamTextRight: {
    textAlign: "right",
  },
  teamChampSubtitle: {
    color: HEXTECH.textSecondary,
    fontSize: 9.5,
    fontWeight: "600",
    flexShrink: 1,
  },
  miniSpellsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  compactAllyActionBtn: {
    width: 24,
    height: 24,
    borderRadius: 6,
    backgroundColor: TINT.allyBlueSoft,
    borderWidth: 1,
    borderColor: "rgba(96, 165, 250, 0.3)",
    alignItems: "center",
    justifyContent: "center",
  },
  compactAllyActionBtnSent: {
    backgroundColor: TINT.amberSoft,
    borderColor: HEXTECH.amber,
  },
  allyActionsSheetBody: {
    gap: 8,
    paddingBottom: 10,
  },
  allySheetBtn: {
    minHeight: TOUCH_TARGET.min,
    borderRadius: 12,
    backgroundColor: "rgba(15, 31, 56, 0.9)",
    borderWidth: 1,
    borderColor: TINT.allyBlueBorder,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
  },
  allySheetBtnText: {
    color: HEXTECH.goldLight,
    fontSize: 14,
    fontWeight: "700",
  },
  allySheetBtnDanger: {
    minHeight: TOUCH_TARGET.min,
    borderRadius: 12,
    backgroundColor: TINT.enemyRoseSoft,
    borderWidth: 1,
    borderColor: "rgba(248, 113, 113, 0.35)",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    marginTop: 4,
  },
  allySheetBtnDangerText: {
    color: TINT.enemyRose,
    fontSize: 14,
    fontWeight: "700",
  },
  allyQuickActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    flexWrap: "wrap",
    gap: 4,
    paddingTop: 3,
    borderTopWidth: 1,
    borderTopColor: "rgba(30, 45, 69, 0.7)",
  },
  quickSwapBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: RADIUS.sm,
    backgroundColor: TINT.cyanSoft,
    borderWidth: 1,
    borderColor: "rgba(10, 200, 185, 0.45)",
  },
  quickSwapBtnSent: {
    backgroundColor: TINT.amberSoft,
    borderColor: HEXTECH.amber,
  },
  quickSwapBtnPressed: {
    opacity: 0.75,
  },
  quickSwapText: {
    color: HEXTECH.cyan,
    fontSize: 9,
    fontWeight: "800",
  },
  reportIconBtn: {
    width: 24,
    height: 22,
    borderRadius: RADIUS.sm,
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    alignItems: "center",
    justifyContent: "center",
  },
  reportIconBtnPressed: {
    borderColor: HEXTECH.crimson,
  },

  // Incoming Swap Request Toast Banner
  incomingSwapCard: {
    backgroundColor: TINT.elevatedGlass,
    borderRadius: RADIUS.md,
    borderWidth: 1.5,
    borderColor: HEXTECH.gold,
    padding: 10,
    gap: 8,
  },
  incomingSwapInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  incomingSwapTextWrap: {
    flex: 1,
  },
  incomingSwapEyebrow: {
    color: HEXTECH.gold,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1,
  },
  incomingSwapSubtitle: {
    color: HEXTECH.goldLight,
    fontSize: 13,
    fontWeight: "700",
    marginTop: 1,
  },
  incomingSwapActions: {
    flexDirection: "row",
    gap: 8,
  },
  swapDeclineBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: RADIUS.sm,
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.crimson,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  swapDeclineBtnPressed: {
    backgroundColor: TINT.crimsonSoft,
  },
  swapDeclineText: {
    color: HEXTECH.crimson,
    fontSize: 12,
    fontWeight: "800",
  },
  swapAcceptBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: RADIUS.sm,
    backgroundColor: HEXTECH.cyan,
    borderWidth: 1,
    borderColor: HEXTECH.gold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  swapAcceptBtnPressed: {
    backgroundColor: HEXTECH.gold,
  },
  swapAcceptText: {
    color: HEXTECH.bg,
    fontSize: 12,
    fontWeight: "900",
  },

  // ARAM Bench & Reroll Bar
  aramBar: {
    backgroundColor: TINT.cardGlass,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    padding: 10,
    gap: 8,
  },
  aramHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  aramTitle: {
    color: HEXTECH.gold,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1,
  },
  rerollBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.gold,
  },
  rerollBtnPressed: {
    backgroundColor: HEXTECH.surfaceHover,
  },
  rerollBtnDisabled: {
    opacity: 0.4,
    borderColor: HEXTECH.border,
  },
  rerollBtnText: {
    color: HEXTECH.goldLight,
    fontSize: 12,
    fontWeight: "800",
  },
  benchList: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  benchEmptyText: {
    color: HEXTECH.textMuted,
    fontSize: 12,
    fontStyle: "italic",
  },
  benchItem: {
    alignItems: "center",
    width: 56,
    padding: 4,
    borderRadius: RADIUS.sm,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    gap: 3,
  },
  benchItemPressed: {
    borderColor: HEXTECH.cyan,
  },
  benchItemName: {
    color: HEXTECH.text,
    fontSize: 10,
    fontWeight: "600",
  },

  // Champion Grid Section
  gridSection: {
    backgroundColor: TINT.cardGlass,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    padding: 10,
    gap: 8,
  },
  searchBarWrap: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: TINT.bgSlot,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    paddingHorizontal: 10,
    minHeight: 42,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    color: HEXTECH.text,
    fontSize: 14,
    paddingVertical: 8,
  },
  searchClearBtn: {
    padding: 4,
  },
  roleTabsRow: {
    flexDirection: "row",
    gap: 5,
  },
  roleTab: {
    flex: 1,
    minHeight: 36,
    borderRadius: RADIUS.sm,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 4,
  },
  roleTabActive: {
    borderColor: HEXTECH.gold,
    backgroundColor: TINT.goldSoft,
  },
  roleTabText: {
    color: HEXTECH.textSecondary,
    fontSize: 10,
    fontWeight: "700",
  },
  roleTabTextActive: {
    color: HEXTECH.goldLight,
  },
  champGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  noChampionsBox: {
    width: "100%",
    paddingVertical: 20,
    alignItems: "center",
  },
  noChampionsText: {
    color: HEXTECH.textMuted,
    fontSize: 13,
  },
  champCell: {
    width: "18.6%",
    minWidth: 62,
    flexGrow: 1,
    maxWidth: 88,
    alignItems: "center",
    padding: 4,
    borderRadius: RADIUS.sm,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1.5,
    borderColor: HEXTECH.border,
    gap: 4,
  },
  champCellPressed: {
    backgroundColor: HEXTECH.surfaceHover,
  },
  champCellSelectedPick: {
    borderColor: HEXTECH.cyan,
    backgroundColor: TINT.cyanSoft,
  },
  champCellSelectedBan: {
    borderColor: HEXTECH.crimson,
    backgroundColor: TINT.crimsonSoft,
  },
  champCellAllyWarning: {
    borderColor: HEXTECH.amber,
    backgroundColor: TINT.amberSoft,
  },
  champCellBanned: {
    opacity: 0.3,
    borderColor: HEXTECH.crimson,
  },
  champCellPicked: {
    opacity: 0.35,
  },
  champCellImageBox: {
    position: "relative",
    width: 52,
    height: 52,
    borderRadius: 6,
    overflow: "hidden",
  },
  champBannedOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(1, 10, 19, 0.72)",
    alignItems: "center",
    justifyContent: "center",
  },
  champBannedLabel: {
    color: HEXTECH.crimson,
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  champPickedBadge: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "rgba(1, 10, 19, 0.85)",
    paddingVertical: 2,
    alignItems: "center",
  },
  champPickedLabel: {
    color: HEXTECH.goldLight,
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  champAllyWarnBadge: {
    position: "absolute",
    top: 2,
    right: 2,
    backgroundColor: HEXTECH.amber,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 3,
  },
  champAllyWarnLabel: {
    color: HEXTECH.bg,
    fontSize: 8,
    fontWeight: "900",
  },
  champCellName: {
    color: HEXTECH.textSecondary,
    fontSize: 10,
    fontWeight: "700",
    textAlign: "center",
  },
  champCellNameSelected: {
    color: HEXTECH.goldLight,
  },

  // Bottom Thumb-Zone Loadout Dock & Primary CTA
  dockContainer: {
    backgroundColor: TINT.dockGlass,
    borderTopWidth: 1.5,
    borderTopColor: HEXTECH.borderGold,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 8,
  },
  loadoutRow: {
    flexDirection: "row",
    gap: 6,
  },
  loadoutTile: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.sm,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    paddingVertical: 5,
    gap: 3,
  },
  loadoutTilePressed: {
    backgroundColor: HEXTECH.surfaceHover,
    borderColor: HEXTECH.gold,
  },
  loadoutTileGoldHighlight: {
    borderColor: HEXTECH.gold,
    backgroundColor: TINT.goldSoft,
  },
  loadoutTileCyanHighlight: {
    borderColor: HEXTECH.cyan,
    backgroundColor: TINT.cyanSoft,
  },
  loadoutSpellsIcons: {
    flexDirection: "row",
    gap: 3,
  },
  loadoutIconWithBadge: {
    position: "relative",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  miniCountBadge: {
    marginLeft: 3,
    minWidth: 16,
    height: 16,
    borderRadius: RADIUS.pill,
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  miniCountBadgeGold: {
    backgroundColor: HEXTECH.gold,
    borderColor: HEXTECH.goldLight,
  },
  miniCountBadgeText: {
    color: HEXTECH.goldLight,
    fontSize: 9,
    fontWeight: "800",
  },
  unreadBadge: {
    marginLeft: 3,
    minWidth: 16,
    height: 16,
    borderRadius: RADIUS.pill,
    backgroundColor: HEXTECH.crimson,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadBadgeText: {
    color: "#FFFFFF",
    fontSize: 9,
    fontWeight: "900",
  },
  loadoutTileLabel: {
    color: HEXTECH.textSecondary,
    fontSize: 10,
    fontWeight: "700",
  },
  primaryCta: {
    minHeight: TOUCH_TARGET.cta,
    borderRadius: RADIUS.md,
    borderWidth: 1.5,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    gap: 10,
  },
  primaryCtaBan: {
    backgroundColor: TINT.banBtnBg,
    borderColor: "rgba(248, 113, 113, 0.45)",
  },
  primaryCtaPick: {
    backgroundColor: TINT.allyBlue,
    borderColor: TINT.allyBlueLight,
  },
  primaryCtaWaiting: {
    backgroundColor: HEXTECH.surfaceElevated,
    borderColor: HEXTECH.borderGold,
  },
  primaryCtaDisabled: {
    opacity: 0.55,
  },
  primaryCtaPressed: {
    opacity: 0.85,
  },
  primaryCtaText: {
    color: HEXTECH.goldLight,
    fontSize: 16,
    fontWeight: "900",
    letterSpacing: 1.2,
  },
  primaryCtaTextBright: {
    color: "#FFFFFF",
  },
  primaryCtaTextMuted: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.4,
  },

  // Team Chat Bottom Sheet
  chatContainer: {
    gap: 12,
  },
  chatMessagesList: {
    gap: 8,
    minHeight: 160,
  },
  chatEmptyText: {
    color: HEXTECH.textMuted,
    fontSize: 13,
    textAlign: "center",
    paddingVertical: 28,
  },
  chatBubble: {
    backgroundColor: HEXTECH.surfaceElevated,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    padding: 10,
    gap: 4,
  },
  chatBubbleSelf: {
    borderColor: "rgba(10, 200, 185, 0.5)",
    backgroundColor: "#0C2134",
  },
  chatBubbleMeta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  chatSender: {
    color: HEXTECH.gold,
    fontSize: 12,
    fontWeight: "800",
  },
  chatTime: {
    color: HEXTECH.textMuted,
    fontSize: 10,
  },
  chatBody: {
    color: HEXTECH.text,
    fontSize: 14,
    lineHeight: 19,
  },
  chatComposerRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  chatInput: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
    backgroundColor: HEXTECH.bg,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    paddingHorizontal: 12,
    color: HEXTECH.text,
    fontSize: 14,
  },
  chatSendBtn: {
    width: TOUCH_TARGET.min,
    height: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.cyan,
    borderWidth: 1,
    borderColor: HEXTECH.gold,
    alignItems: "center",
    justifyContent: "center",
  },
  chatSendBtnPressed: {
    backgroundColor: HEXTECH.gold,
  },
  chatSendBtnDisabled: {
    opacity: 0.4,
  },

  // Report Player Bottom Sheet
  reportContainer: {
    gap: 12,
  },
  reportNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: TINT.amberSoft,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: HEXTECH.amber,
    padding: 10,
  },
  reportNoticeText: {
    flex: 1,
    color: HEXTECH.goldLight,
    fontSize: 12,
    fontWeight: "600",
  },
  reportCategoriesList: {
    gap: 8,
  },
  reportCategoryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: HEXTECH.surfaceElevated,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    padding: 12,
    minHeight: TOUCH_TARGET.min,
  },
  reportCategoryRowSelected: {
    borderColor: HEXTECH.crimson,
    backgroundColor: TINT.crimsonSoft,
  },
  reportCheckbox: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: HEXTECH.textMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  reportCheckboxSelected: {
    backgroundColor: HEXTECH.crimson,
    borderColor: HEXTECH.crimson,
  },
  reportCategoryTextWrap: {
    flex: 1,
  },
  reportCategoryTitle: {
    color: HEXTECH.goldLight,
    fontSize: 14,
    fontWeight: "700",
  },
  reportCategoryDesc: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  reportCommentInput: {
    minHeight: 80,
    backgroundColor: HEXTECH.bg,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    padding: 12,
    color: HEXTECH.text,
    fontSize: 14,
    textAlignVertical: "top",
  },
  reportSubmitBtn: {
    minHeight: TOUCH_TARGET.cta,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.crimson,
    borderWidth: 1.5,
    borderColor: HEXTECH.gold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  reportSubmitBtnPressed: {
    opacity: 0.85,
  },
  reportSubmitBtnDisabled: {
    opacity: 0.45,
  },
  reportSubmitText: {
    color: HEXTECH.goldLight,
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: 1,
  },
});

export default ChampSelectScreen;
