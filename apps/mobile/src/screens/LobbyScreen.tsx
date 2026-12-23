import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  LogOut,
  Play,
  Search,
  Shield,
  Sparkles,
  Swords,
  Trophy,
  UserMinus,
  UserPlus,
  Users,
  X,
  Zap,
} from "lucide-react";
import type {
  Friend,
  GameQueue,
  LobbyInvitation,
  LobbyMember,
  PositionPreference,
  ReceivedInvitation,
} from "@riftlink/shared";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";
import { useRiftStore } from "../state/store";
import { useAssetsStore } from "../state/assets-store";
import { CdnImage } from "../components/CdnImage";
import { BottomSheet } from "../components/BottomSheet";

const ACCENT_SOFT = {
  gold: "rgba(200, 170, 110, 0.16)",
  cyan: "rgba(10, 200, 185, 0.16)",
  crimson: "rgba(232, 64, 87, 0.16)",
  green: "rgba(34, 197, 94, 0.16)",
  amber: "rgba(245, 158, 11, 0.16)",
  inputBg: "#05101F",
} as const;

const COLORS = {
  bgDeep: HEXTECH.bg,
  bgSurface: HEXTECH.surface,
  bgElevated: HEXTECH.surfaceElevated,
  bgCard: HEXTECH.surface,
  bgInput: ACCENT_SOFT.inputBg,
  border: HEXTECH.border,
  borderGold: HEXTECH.borderGold,
  gold: HEXTECH.gold,
  goldBright: HEXTECH.goldLight,
  goldSoft: ACCENT_SOFT.gold,
  cyan: HEXTECH.cyan,
  cyanDark: HEXTECH.cyanDark,
  cyanSoft: ACCENT_SOFT.cyan,
  crimson: HEXTECH.crimson,
  crimsonDark: HEXTECH.crimson,
  crimsonSoft: ACCENT_SOFT.crimson,
  emerald: HEXTECH.green,
  emeraldSoft: ACCENT_SOFT.green,
  amber: HEXTECH.amber,
  amberSoft: ACCENT_SOFT.amber,
  textPrimary: HEXTECH.text,
  textSecondary: HEXTECH.textSecondary,
  textMuted: HEXTECH.textMuted,
} as const;

type QueueFilterTab = "All" | "Ranked" | "Summoner's Rift" | "ARAM & Modes" | "Co-op";

const QUEUE_FILTER_TABS: readonly QueueFilterTab[] = [
  "All",
  "Ranked",
  "Summoner's Rift",
  "ARAM & Modes",
  "Co-op",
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

function formatTimer(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatMemberName(member: LobbyMember): string {
  if (member.gameName && member.gameName.trim().length > 0) {
    return member.tagLine ? `${member.gameName} #${member.tagLine}` : member.gameName;
  }
  return member.summonerName || `Summoner #${member.summonerId}`;
}

function formatInviterName(inv: ReceivedInvitation): string {
  if (inv.fromGameName && inv.fromGameName.trim().length > 0) {
    return inv.fromTagLine ? `${inv.fromGameName} #${inv.fromTagLine}` : inv.fromGameName;
  }
  return inv.fromSummonerName || `Summoner #${inv.fromSummonerId}`;
}

function formatFriendRiotId(friend: Friend): string {
  if (friend.gameName && friend.gameName.trim().length > 0) {
    return friend.gameTag ? `${friend.gameName} #${friend.gameTag}` : friend.gameName;
  }
  return friend.name || `Summoner #${friend.summonerId}`;
}

function matchesQueueCategory(queue: GameQueue, tab: QueueFilterTab): boolean {
  if (tab === "All") return true;

  const isCoop =
    queue.category === "VersusAi" ||
    /co-?op|versus ai|\bai\b|intro bots|beginner bots|intermediate bots/i.test(
      `${queue.name} ${queue.shortName}`
    );

  if (tab === "Co-op") {
    return isCoop;
  }

  if (tab === "Ranked") {
    return (
      queue.isRanked ||
      /ranked/i.test(queue.name) ||
      /ranked/i.test(queue.shortName)
    );
  }

  if (tab === "Summoner's Rift") {
    return (
      !isCoop &&
      (queue.mapId === 11 ||
        queue.gameMode.toUpperCase() === "CLASSIC" ||
        queue.gameMode.toUpperCase() === "SWIFTPLAY")
    );
  }

  // "ARAM & Modes"
  return (
    !isCoop &&
    (queue.mapId === 12 ||
      queue.gameMode.toUpperCase() === "ARAM" ||
      (queue.mapId !== 11 && queue.gameMode.toUpperCase() !== "CLASSIC"))
  );
}

function formatGameModeLabel(mode: string): string {
  const upper = mode.trim().toUpperCase();
  switch (upper) {
    case "CLASSIC":
      return "Summoner's Rift";
    case "ARAM":
      return "ARAM";
    case "CHERRY":
      return "Arena";
    case "TFT":
      return "Teamfight Tactics";
    case "URF":
      return "URF";
    case "ULTBOOK":
      return "Ultimate Spellbook";
    case "SWIFTPLAY":
      return "Swiftplay";
    default:
      return mode || "Custom";
  }
}

function getPresenceDotColor(availability: string): string {
  switch (availability) {
    case "chat":
    case "mobile":
      return COLORS.emerald;
    case "dnd":
      return COLORS.cyan;
    case "away":
      return COLORS.amber;
    default:
      return COLORS.textMuted;
  }
}

export function LobbyScreen(): React.JSX.Element {
  const gameflowPhase = useRiftStore((s) => s.gameflowPhase);
  const summoner = useRiftStore((s) => s.summoner);
  const queues = useRiftStore((s) => s.queues);
  const lobby = useRiftStore((s) => s.lobby);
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

  const [selectedCategory, setSelectedCategory] = useState<QueueFilterTab>("All");
  const [inviteSheetOpen, setInviteSheetOpen] = useState(false);
  const [inviteSearch, setInviteSearch] = useState("");
  const [creatingQueueId, setCreatingQueueId] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);

  const isSearching = Boolean(
    searchState?.isCurrentlyInQueue ||
      searchState?.searchState === "Searching" ||
      gameflowPhase === "Matchmaking"
  );

  // Sync ticking elapsed matchmaking timer with searchState.timeInQueue
  useEffect(() => {
    if (!isSearching) {
      setElapsedSeconds(0);
      return;
    }

    const initial =
      typeof searchState?.timeInQueue === "number" && Number.isFinite(searchState.timeInQueue)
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
    const flagged = queues.filter((q) => q.queueAvailability === "Available");
    return flagged.length > 0 ? flagged : queues;
  }, [queues]);

  const filteredQueues = useMemo(
    () => availableQueues.filter((q) => matchesQueueCategory(q, selectedCategory)),
    [availableQueues, selectedCategory]
  );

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
        return formatFriendRiotId(a).localeCompare(formatFriendRiotId(b));
      });
  }, [friends, inviteSearch]);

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
        const swappedSecond: PositionPreference =
          currentFirst !== "UNSELECTED" && currentFirst !== pos && currentFirst !== "FILL"
            ? currentFirst
            : "FILL";
        void setPositions(pos, swappedSecond);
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
        const swappedFirst: PositionPreference =
          currentSecond !== "UNSELECTED" && currentSecond !== pos ? currentSecond : "FILL";
        void setPositions(swappedFirst, pos);
        return;
      }

      void setPositions(currentFirst, pos);
    },
    [lobby, setPositions]
  );

  const resolveQueueName = useCallback(
    (queueId: number, fallbackMode?: string): string => {
      const found = queueMap.get(queueId);
      if (found) {
        return found.name || found.shortName;
      }
      if (fallbackMode) {
        return formatGameModeLabel(fallbackMode);
      }
      return `Queue #${queueId}`;
    },
    [queueMap]
  );

  const localIsLeader = Boolean(lobby?.localMember?.isLeader);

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
        {/* Incoming Party Invitations Banner */}
        {pendingReceivedInvitations.length > 0 ? (
          <View style={styles.sectionBlock} testID="incoming-invitations-section">
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <Sparkles size={16} color={COLORS.gold} />
                <Text style={styles.sectionHeading}>INCOMING PARTY INVITATIONS</Text>
              </View>
              <View style={styles.goldCountBadge}>
                <Text style={styles.goldCountText}>
                  {pendingReceivedInvitations.length}
                </Text>
              </View>
            </View>

            {pendingReceivedInvitations.map((inv) => {
              const queueLabel =
                inv.gameConfig.inviteGameType ||
                resolveQueueName(inv.gameConfig.queueId, inv.gameConfig.gameMode);

              return (
                <View
                  key={inv.invitationId}
                  style={styles.inviteCard}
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
                      onPress={() => void respondPartyInvite(inv.invitationId, true)}
                      disabled={inv.canAcceptInvitation === false}
                      style={({ pressed }: { pressed: boolean }) => [
                        styles.inviteAcceptBtn,
                        inv.canAcceptInvitation === false && styles.btnDisabled,
                        pressed && styles.pressed,
                      ]}
                      testID={`accept-invite-${inv.invitationId}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Accept party invite from ${formatInviterName(inv)}`}
                    >
                      <Check size={16} color={COLORS.bgDeep} />
                      <Text style={styles.inviteAcceptBtnText}>Accept</Text>
                    </Pressable>

                    <Pressable
                      onPress={() => void respondPartyInvite(inv.invitationId, false)}
                      style={({ pressed }: { pressed: boolean }) => [
                        styles.inviteDeclineBtn,
                        pressed && styles.pressed,
                      ]}
                      testID={`decline-invite-${inv.invitationId}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Decline party invite from ${formatInviterName(inv)}`}
                    >
                      <X size={16} color={COLORS.crimson} />
                      <Text style={styles.inviteDeclineBtnText}>Decline</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}

        {/* NO LOBBY: Dynamic Queue Picker */}
        {lobby === null ? (
          <View style={styles.sectionBlock} testID="queue-picker-section">
            <View style={styles.heroHeader}>
              <View style={styles.heroTitleRow}>
                <Swords size={22} color={COLORS.gold} />
                <Text style={styles.heroTitle}>PLAY</Text>
              </View>
              <Text style={styles.heroSubtitle}>
                Choose a live League queue to create a lobby on your PC
              </Text>
            </View>

            {/* Category Filter Tabs */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterTabsRow}
              style={styles.filterTabsScroll}
            >
              {QUEUE_FILTER_TABS.map((tab) => {
                const active = selectedCategory === tab;
                return (
                  <Pressable
                    key={tab}
                    onPress={() => setSelectedCategory(tab)}
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.filterTab,
                      active && styles.filterTabActive,
                      pressed && styles.pressed,
                    ]}
                    testID={`queue-filter-${tab}`}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                  >
                    <Text
                      style={[
                        styles.filterTabText,
                        active && styles.filterTabTextActive,
                      ]}
                    >
                      {tab}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {/* Queue Cards */}
            {filteredQueues.length === 0 ? (
              <View style={styles.emptyCard} testID="queues-empty-state">
                <Swords size={28} color={COLORS.textMuted} />
                <Text style={styles.emptyTitle}>
                  {queues.length === 0
                    ? "Waiting for Queues"
                    : `No queues in ${selectedCategory}`}
                </Text>
                <Text style={styles.emptyDesc}>
                  {queues.length === 0
                    ? "Available game modes will appear automatically once the League Client finishes syncing."
                    : "Try switching to another filter tab to browse all available queues."}
                </Text>
                {selectedCategory !== "All" && queues.length > 0 ? (
                  <Pressable
                    onPress={() => setSelectedCategory("All")}
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.secondaryActionBtn,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.secondaryActionBtnText}>Show All Queues</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <View style={styles.queueList}>
                {filteredQueues.map((q) => {
                  const isCreating = creatingQueueId === q.id;
                  const teamLabel =
                    q.numPlayersPerTeam > 0
                      ? `${q.numPlayersPerTeam}v${q.numPlayersPerTeam}`
                      : null;

                  return (
                    <View
                      key={q.id}
                      style={[
                        styles.queueCard,
                        q.isRanked && styles.queueCardRanked,
                      ]}
                      testID={`queue-card-${q.id}`}
                    >
                      <View style={styles.queueCardTop}>
                        <View style={styles.queueCardTitleCol}>
                          <Text style={styles.queueCardName} numberOfLines={2}>
                            {q.name || q.shortName}
                          </Text>
                          <View style={styles.queueMetaRow}>
                            <View style={styles.metaChip}>
                              <Text style={styles.metaChipText}>
                                {formatGameModeLabel(q.gameMode)}
                              </Text>
                            </View>
                            {teamLabel ? (
                              <View style={styles.metaChip}>
                                <Users size={12} color={COLORS.cyan} />
                                <Text style={styles.metaChipText}>{teamLabel}</Text>
                              </View>
                            ) : null}
                            {q.isRanked ? (
                              <View style={styles.rankedBadge}>
                                <Trophy size={12} color={COLORS.gold} />
                                <Text style={styles.rankedBadgeText}>RANKED</Text>
                              </View>
                            ) : null}
                          </View>
                        </View>
                      </View>

                      {q.description &&
                      q.description.trim().length > 0 &&
                      q.description.trim() !== q.name.trim() ? (
                        <Text style={styles.queueCardDesc} numberOfLines={2}>
                          {q.description}
                        </Text>
                      ) : null}

                      <Pressable
                        onPress={() => void handleCreateLobby(q.id)}
                        disabled={creatingQueueId !== null}
                        style={({ pressed }: { pressed: boolean }) => [
                          styles.createLobbyBtn,
                          q.isRanked && styles.createLobbyBtnGold,
                          creatingQueueId !== null && !isCreating && styles.btnDisabled,
                          pressed && styles.pressed,
                        ]}
                        testID={`create-lobby-${q.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={`Create lobby for ${q.name || q.shortName}`}
                      >
                        <Play size={16} color={COLORS.bgDeep} />
                        <Text style={styles.createLobbyBtnText}>
                          {isCreating ? "CREATING..." : "CREATE LOBBY"}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        ) : (
          /* IN A LOBBY */
          <View style={styles.sectionBlock} testID="active-lobby-section">
            {/* Lobby Header Card */}
            <View style={styles.lobbyHeaderCard}>
              <View style={styles.lobbyHeaderTop}>
                <View style={styles.lobbyTitleCol}>
                  <View style={styles.lobbyModeRow}>
                    <Text style={styles.lobbyModeTag}>
                      {formatGameModeLabel(lobby.gameConfig.gameMode).toUpperCase()}
                    </Text>
                    {activeQueue?.isRanked ? (
                      <View style={styles.rankedBadge}>
                        <Trophy size={11} color={COLORS.gold} />
                        <Text style={styles.rankedBadgeText}>RANKED</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.lobbyQueueTitle} numberOfLines={2}>
                    {resolveQueueName(lobby.gameConfig.queueId, lobby.gameConfig.gameMode)}
                  </Text>
                  <View style={styles.partySizeRow}>
                    <Users size={14} color={COLORS.cyan} />
                    <Text style={styles.partySizeText}>
                      Party {lobby.members.length}/{lobby.gameConfig.maxLobbySize}
                    </Text>
                  </View>
                </View>

                <Pressable
                  onPress={() => void leaveLobby()}
                  style={({ pressed }: { pressed: boolean }) => [
                    styles.leaveLobbyBtn,
                    pressed && styles.pressed,
                  ]}
                  testID="leave-lobby-btn"
                  accessibilityRole="button"
                  accessibilityLabel="Leave lobby and change mode"
                >
                  <LogOut size={15} color={COLORS.crimson} />
                  <Text style={styles.leaveLobbyBtnText}>Leave</Text>
                </Pressable>
              </View>

              {lobby.restrictions && lobby.restrictions.length > 0 ? (
                <View style={styles.restrictionBanner} testID="lobby-restrictions">
                  <AlertTriangle size={15} color={COLORS.amber} />
                  <Text style={styles.restrictionText}>
                    {lobby.restrictions.map((r) => r.restrictionCode).join(" · ")}
                  </Text>
                </View>
              ) : null}
            </View>

            {/* Primary & Secondary Lane Selector */}
            {lobby.gameConfig.showPositionSelector ? (
              <View style={styles.panelCard} testID="position-selector-section">
                <View style={styles.panelHeaderRow}>
                  <Shield size={16} color={COLORS.gold} />
                  <Text style={styles.panelTitle}>LANE PREFERENCES</Text>
                </View>

                <Text style={styles.roleGroupLabel}>PRIMARY ROLE</Text>
                <View style={styles.rolePillGrid}>
                  {SELECTABLE_POSITIONS.map(({ key, label }) => {
                    const isSelected = lobby.localMember.firstPositionPreference === key;
                    return (
                      <Pressable
                        key={`primary-${key}`}
                        onPress={() => handleSelectPrimaryPosition(key)}
                        style={({ pressed }: { pressed: boolean }) => [
                          styles.rolePill,
                          isSelected && styles.rolePillPrimaryActive,
                          pressed && styles.pressed,
                        ]}
                        testID={`primary-pos-${key}`}
                        accessibilityRole="button"
                        accessibilityState={{ selected: isSelected }}
                        accessibilityLabel={`Primary position ${label}`}
                      >
                        <CdnImage
                          source={service.getPositionIconUrl(key)}
                          size={20}
                          alt={label}
                        />
                        <Text
                          style={[
                            styles.rolePillText,
                            isSelected && styles.rolePillTextPrimaryActive,
                          ]}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.roleDivider} />

                <View style={styles.secondaryLabelRow}>
                  <Text style={styles.roleGroupLabel}>SECONDARY ROLE</Text>
                  {lobby.localMember.firstPositionPreference === "FILL" ? (
                    <Text style={styles.fillHintText}>Fill covers any open lane</Text>
                  ) : null}
                </View>
                <View style={styles.rolePillGrid}>
                  {SELECTABLE_POSITIONS.map(({ key, label }) => {
                    const isSelected = lobby.localMember.secondPositionPreference === key;
                    const isSameAsPrimary =
                      lobby.localMember.firstPositionPreference === key && key !== "FILL";
                    return (
                      <Pressable
                        key={`secondary-${key}`}
                        onPress={() => handleSelectSecondaryPosition(key)}
                        style={({ pressed }: { pressed: boolean }) => [
                          styles.rolePill,
                          isSelected && styles.rolePillSecondaryActive,
                          isSameAsPrimary && styles.rolePillMuted,
                          pressed && styles.pressed,
                        ]}
                        testID={`secondary-pos-${key}`}
                        accessibilityRole="button"
                        accessibilityState={{ selected: isSelected }}
                        accessibilityLabel={`Secondary position ${label}`}
                      >
                        <CdnImage
                          source={service.getPositionIconUrl(key)}
                          size={20}
                          alt={label}
                        />
                        <Text
                          style={[
                            styles.rolePillText,
                            isSelected && styles.rolePillTextSecondaryActive,
                          ]}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {/* Party Roster List */}
            <View style={styles.panelCard} testID="party-roster-section">
              <View style={styles.rosterHeaderRow}>
                <View style={styles.panelHeaderRow}>
                  <Users size={16} color={COLORS.cyan} />
                  <Text style={styles.panelTitle}>
                    PARTY ROSTER ({lobby.members.length}/{lobby.gameConfig.maxLobbySize})
                  </Text>
                </View>

                <Pressable
                  onPress={() => setInviteSheetOpen(true)}
                  style={({ pressed }: { pressed: boolean }) => [
                    styles.inviteFriendsBtn,
                    pressed && styles.pressed,
                  ]}
                  testID="open-invite-friends-btn"
                  accessibilityRole="button"
                  accessibilityLabel="Invite friends to lobby"
                >
                  <UserPlus size={15} color={COLORS.bgDeep} />
                  <Text style={styles.inviteFriendsBtnText}>+ Invite Friends</Text>
                </Pressable>
              </View>

              <View style={styles.memberList}>
                {lobby.members.map((member) => {
                  const isLocal =
                    member.summonerId === lobby.localMember.summonerId ||
                    (Boolean(summoner?.puuid) && member.puuid === summoner?.puuid);
                  const canManage = localIsLeader && !isLocal;

                  return (
                    <View
                      key={`${member.summonerId}-${member.puuid}`}
                      style={[
                        styles.memberRow,
                        isLocal && styles.memberRowLocal,
                      ]}
                      testID={`lobby-member-${member.summonerId}`}
                    >
                      <View style={styles.memberAvatarWrap}>
                        <CdnImage
                          source={service.getProfileIconUrl(member.summonerIconId)}
                          size={44}
                          borderRadius={22}
                          alt={formatMemberName(member)}
                        />
                        <View
                          style={[
                            styles.readyBadgeDot,
                            {
                              backgroundColor: member.ready
                                ? COLORS.emerald
                                : COLORS.amber,
                            },
                          ]}
                        />
                      </View>

                      <View style={styles.memberInfoCol}>
                        <View style={styles.memberNameLine}>
                          <Text style={styles.memberName} numberOfLines={1}>
                            {formatMemberName(member)}
                          </Text>
                          {isLocal ? (
                            <View style={styles.youBadge}>
                              <Text style={styles.youBadgeText}>YOU</Text>
                            </View>
                          ) : null}
                          {member.isLeader ? (
                            <View
                              style={styles.leaderBadge}
                              testID={`leader-badge-${member.summonerId}`}
                            >
                              <Crown size={12} color={COLORS.gold} />
                              <Text style={styles.leaderBadgeText}>Leader</Text>
                            </View>
                          ) : null}
                        </View>

                        <View style={styles.memberMetaLine}>
                          <View style={styles.readyStatusInline}>
                            {member.ready ? (
                              <CheckCircle2 size={12} color={COLORS.emerald} />
                            ) : (
                              <Clock size={12} color={COLORS.amber} />
                            )}
                            <Text
                              style={[
                                styles.readyStatusText,
                                {
                                  color: member.ready
                                    ? COLORS.emerald
                                    : COLORS.amber,
                                },
                              ]}
                            >
                              {member.ready ? "Ready" : "Not Ready"}
                            </Text>
                          </View>

                          {lobby.gameConfig.showPositionSelector &&
                          member.firstPositionPreference !== "UNSELECTED" ? (
                            <View style={styles.memberLanesInline}>
                              <CdnImage
                                source={service.getPositionIconUrl(
                                  member.firstPositionPreference
                                )}
                                size={16}
                                alt={member.firstPositionPreference}
                              />
                              {member.secondPositionPreference !== "UNSELECTED" &&
                              member.firstPositionPreference !== "FILL" ? (
                                <>
                                  <Text style={styles.laneSep}>/</Text>
                                  <CdnImage
                                    source={service.getPositionIconUrl(
                                      member.secondPositionPreference
                                    )}
                                    size={16}
                                    alt={member.secondPositionPreference}
                                  />
                                </>
                              ) : null}
                            </View>
                          ) : null}
                        </View>
                      </View>

                      {canManage ? (
                        <View style={styles.memberActionsRow}>
                          <Pressable
                            onPress={() => void promoteLobbyMember(member.summonerId)}
                            style={({ pressed }: { pressed: boolean }) => [
                              styles.memberPromoteBtn,
                              pressed && styles.pressed,
                            ]}
                            testID={`promote-member-${member.summonerId}`}
                            accessibilityRole="button"
                            accessibilityLabel={`Promote ${formatMemberName(member)} to party leader`}
                          >
                            <Crown size={14} color={COLORS.gold} />
                            <Text style={styles.memberPromoteText}>Promote</Text>
                          </Pressable>

                          <Pressable
                            onPress={() => void kickLobbyMember(member.summonerId)}
                            style={({ pressed }: { pressed: boolean }) => [
                              styles.memberKickBtn,
                              pressed && styles.pressed,
                            ]}
                            testID={`kick-member-${member.summonerId}`}
                            accessibilityRole="button"
                            accessibilityLabel={`Kick ${formatMemberName(member)} from lobby`}
                          >
                            <UserMinus size={14} color={COLORS.crimson} />
                            <Text style={styles.memberKickText}>Kick</Text>
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>

              {/* Outgoing Lobby Invitations Preview */}
              {lobby.invitations.length > 0 ? (
                <View style={styles.outgoingInvitesBox} testID="lobby-outgoing-invitations">
                  <Text style={styles.outgoingInvitesLabel}>SENT INVITATIONS</Text>
                  <View style={styles.outgoingInviteChips}>
                    {lobby.invitations.map((inv) => {
                      const matchedFriend = friends.find(
                        (f) => f.summonerId === inv.toSummonerId
                      );
                      const label =
                        inv.toSummonerName ||
                        (matchedFriend ? formatFriendRiotId(matchedFriend) : `Player #${inv.toSummonerId}`);
                      const isPending = inv.state === "Pending";
                      const isDeclined = inv.state === "Declined" || inv.state === "Kicked";
                      return (
                        <View
                          key={inv.invitationId || String(inv.toSummonerId)}
                          style={styles.outgoingInviteChip}
                        >
                          <Text style={styles.outgoingInviteName} numberOfLines={1}>
                            {label}
                          </Text>
                          <Text
                            style={[
                              styles.outgoingInviteState,
                              isPending && { color: COLORS.gold },
                              inv.state === "Accepted" && { color: COLORS.emerald },
                              isDeclined && { color: COLORS.crimson },
                            ]}
                          >
                            {inv.state}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                </View>
              ) : null}
            </View>
          </View>
        )}
      </ScrollView>

      {/* Matchmaking Queue Control Bar (Thumb-Zone Bottom Dock when in Lobby) */}
      {lobby !== null ? (
        <View style={styles.bottomDock} testID="matchmaking-dock">
          {/* Quick Utility Row: Auto-Accept Toggle + Queue Status */}
          <View style={styles.dockTopRow}>
            <Pressable
              onPress={() => void setAutoAccept(!settings.autoAccept)}
              style={({ pressed }: { pressed: boolean }) => [
                styles.autoAcceptPill,
                settings.autoAccept && styles.autoAcceptPillActive,
                pressed && styles.pressed,
              ]}
              testID="lobby-auto-accept-toggle"
              accessibilityRole="switch"
              accessibilityState={{ checked: settings.autoAccept }}
              accessibilityLabel="Toggle Auto-Accept match ready check"
            >
              <Zap
                size={15}
                color={settings.autoAccept ? COLORS.cyan : COLORS.textMuted}
              />
              <Text
                style={[
                  styles.autoAcceptText,
                  settings.autoAccept && styles.autoAcceptTextActive,
                ]}
              >
                Auto-Accept: {settings.autoAccept ? "ON" : "OFF"}
              </Text>
            </Pressable>

            {isSearching ? (
              <View style={styles.timerReadout} testID="queue-elapsed-timer">
                <Clock size={14} color={COLORS.cyan} />
                <Text style={styles.timerElapsedText}>
                  {formatTimer(elapsedSeconds)}
                </Text>
                {searchState?.estimatedQueueTime &&
                searchState.estimatedQueueTime > 0 ? (
                  <Text style={styles.timerEstText}>
                    / Est. {formatTimer(searchState.estimatedQueueTime)}
                  </Text>
                ) : null}
              </View>
            ) : (
              <Text style={styles.dockStatusHint}>
                {lobby.canStartActivity ? "Ready to Queue" : "Waiting on Party"}
              </Text>
            )}
          </View>

          {searchState?.errors && searchState.errors.length > 0 ? (
            <View style={styles.queueErrorRow}>
              <AlertTriangle size={14} color={COLORS.crimson} />
              <Text style={styles.queueErrorText} numberOfLines={2}>
                {searchState.errors
                  .map((e) =>
                    e.penaltyTimeRemaining > 0
                      ? `${e.message || e.errorType} (${formatTimer(e.penaltyTimeRemaining)})`
                      : e.message || e.errorType
                  )
                  .join(" · ")}
              </Text>
            </View>
          ) : null}

          {isSearching ? (
            <Pressable
              onPress={() => void stopSearch()}
              style={({ pressed }: { pressed: boolean }) => [
                styles.cancelQueueBtn,
                pressed && styles.pressed,
              ]}
              testID="cancel-queue-btn"
              accessibilityRole="button"
              accessibilityLabel="Cancel Matchmaking Queue"
            >
              <X size={20} color={COLORS.textPrimary} />
              <Text style={styles.cancelQueueBtnText}>CANCEL QUEUE</Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={() => void startSearch()}
              disabled={!lobby.canStartActivity}
              style={({ pressed }: { pressed: boolean }) => [
                styles.findMatchBtn,
                !lobby.canStartActivity && styles.findMatchBtnDisabled,
                pressed && lobby.canStartActivity && styles.pressed,
              ]}
              testID="find-match-btn"
              accessibilityRole="button"
              accessibilityLabel="Find Match"
              accessibilityState={{ disabled: !lobby.canStartActivity }}
            >
              <Swords
                size={20}
                color={lobby.canStartActivity ? COLORS.bgDeep : COLORS.textMuted}
              />
              <Text
                style={[
                  styles.findMatchBtnText,
                  !lobby.canStartActivity && styles.findMatchBtnTextDisabled,
                ]}
              >
                FIND MATCH
              </Text>
            </Pressable>
          )}
        </View>
      ) : null}

      {/* Invite Friends BottomSheet */}
      <BottomSheet
        visible={inviteSheetOpen && lobby !== null}
        onClose={() => setInviteSheetOpen(false)}
        title="Invite Friends"
        subtitle={
          lobby
            ? `Party ${lobby.members.length}/${lobby.gameConfig.maxLobbySize} · ${resolveQueueName(
                lobby.gameConfig.queueId,
                lobby.gameConfig.gameMode
              )}`
            : undefined
        }
        maxHeightRatio={0.82}
        testID="invite-friends-sheet"
      >
        <View style={styles.sheetSearchRow}>
          <Search size={16} color={COLORS.textMuted} />
          <TextInput
            value={inviteSearch}
            onChangeText={setInviteSearch}
            placeholder="Search online friends..."
            placeholderTextColor={COLORS.textMuted}
            style={styles.sheetSearchInput}
            autoCapitalize="none"
            autoCorrect={false}
            testID="invite-friends-search"
          />
          {inviteSearch.length > 0 ? (
            <Pressable
              onPress={() => setInviteSearch("")}
              style={styles.clearSearchBtn}
              accessibilityLabel="Clear search"
            >
              <X size={15} color={COLORS.textSecondary} />
            </Pressable>
          ) : null}
        </View>

        {onlineFriendsForInvite.length === 0 ? (
          <View style={styles.sheetEmptyBox}>
            <Users size={24} color={COLORS.textMuted} />
            <Text style={styles.sheetEmptyText}>
              {inviteSearch.trim().length > 0
                ? "No online friends match your search."
                : "No friends are currently online."}
            </Text>
          </View>
        ) : (
          <View style={styles.sheetFriendList}>
            {onlineFriendsForInvite.map((friend) => {
              const inParty = partyMemberIds.has(friend.summonerId);
              const existingInvite = invitationBySummonerId.get(friend.summonerId);
              const isPending = existingInvite?.state === "Pending";

              return (
                <View
                  key={friend.id}
                  style={styles.sheetFriendRow}
                  testID={`invite-sheet-friend-${friend.summonerId}`}
                >
                  <View style={styles.sheetAvatarWrap}>
                    <CdnImage
                      source={service.getProfileIconUrl(friend.icon)}
                      size={40}
                      borderRadius={20}
                      alt={formatFriendRiotId(friend)}
                    />
                    <View
                      style={[
                        styles.presenceDot,
                        { backgroundColor: getPresenceDotColor(friend.availability) },
                      ]}
                    />
                  </View>

                  <View style={styles.sheetFriendInfo}>
                    <Text style={styles.sheetFriendName} numberOfLines={1}>
                      {formatFriendRiotId(friend)}
                    </Text>
                    <Text style={styles.sheetFriendStatus} numberOfLines={1}>
                      {friend.lol.gameStatus === "inGame"
                        ? "In Game"
                        : friend.lol.gameStatus === "champSelect"
                          ? "Champ Select"
                          : friend.availability === "away"
                            ? "Away"
                            : "Online"}
                    </Text>
                  </View>

                  {inParty ? (
                    <View style={styles.statusPillEmerald}>
                      <Text style={styles.statusPillEmeraldText}>In Party</Text>
                    </View>
                  ) : isPending ? (
                    <View style={styles.statusPillGold}>
                      <Text style={styles.statusPillGoldText}>Pending</Text>
                    </View>
                  ) : (
                    <Pressable
                      onPress={() => void inviteToLobby(friend.summonerId)}
                      style={({ pressed }: { pressed: boolean }) => [
                        styles.sheetInviteBtn,
                        pressed && styles.pressed,
                      ]}
                      testID={`invite-friend-${friend.summonerId}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Invite ${formatFriendRiotId(friend)}`}
                    >
                      <UserPlus size={14} color={COLORS.bgDeep} />
                      <Text style={styles.sheetInviteBtnText}>
                        {existingInvite?.state === "Declined" ? "Re-invite" : "Invite"}
                      </Text>
                    </Pressable>
                  )}
                </View>
              );
            })}
          </View>
        )}

        {lobby && lobby.invitations.length > 0 ? (
          <View style={styles.sheetInvitesSummary}>
            <Text style={styles.sheetSubHeading}>LOBBY INVITATION STATUSES</Text>
            {lobby.invitations.map((inv) => {
              const matched = friends.find((f) => f.summonerId === inv.toSummonerId);
              const name =
                inv.toSummonerName ||
                (matched ? formatFriendRiotId(matched) : `Summoner #${inv.toSummonerId}`);
              return (
                <View
                  key={`sheet-inv-${inv.invitationId || inv.toSummonerId}`}
                  style={styles.sheetInviteStatusRow}
                >
                  <Text style={styles.sheetInviteStatusName} numberOfLines={1}>
                    {name}
                  </Text>
                  <Text
                    style={[
                      styles.sheetInviteStatusBadge,
                      inv.state === "Pending" && { color: COLORS.gold },
                      inv.state === "Accepted" && { color: COLORS.emerald },
                      (inv.state === "Declined" || inv.state === "Kicked") && {
                        color: COLORS.crimson,
                      },
                    ]}
                  >
                    {inv.state}
                  </Text>
                </View>
              );
            })}
          </View>
        ) : null}
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bgDeep,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 32,
    gap: 16,
  },
  scrollContentWithDock: {
    paddingBottom: 24,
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
    gap: 8,
  },
  sectionHeading: {
    color: COLORS.gold,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
  goldCountBadge: {
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: COLORS.goldSoft,
    borderWidth: 1,
    borderColor: COLORS.gold,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  goldCountText: {
    color: COLORS.goldBright,
    fontSize: 12,
    fontWeight: "800",
  },
  inviteCard: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderGold,
    borderRadius: 14,
    padding: 14,
    gap: 12,
  },
  inviteInfoCol: {
    gap: 4,
  },
  inviteFromText: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: "700",
  },
  inviteQueueText: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  inviteActionsRow: {
    flexDirection: "row",
    gap: 10,
  },
  inviteAcceptBtn: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.cyan,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
  },
  inviteAcceptBtnText: {
    color: COLORS.bgDeep,
    fontSize: 14,
    fontWeight: "800",
  },
  inviteDeclineBtn: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.crimsonSoft,
    borderWidth: 1,
    borderColor: COLORS.crimson,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
  },
  inviteDeclineBtnText: {
    color: COLORS.crimson,
    fontSize: 14,
    fontWeight: "700",
  },
  heroHeader: {
    gap: 4,
    marginBottom: 2,
  },
  heroTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  heroTitle: {
    color: COLORS.textPrimary,
    fontSize: 22,
    fontWeight: "900",
    letterSpacing: 1.5,
  },
  heroSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  filterTabsScroll: {
    flexGrow: 0,
  },
  filterTabsRow: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 2,
  },
  filterTab: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  filterTabActive: {
    backgroundColor: COLORS.goldSoft,
    borderColor: COLORS.gold,
  },
  filterTabText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: "700",
  },
  filterTabTextActive: {
    color: COLORS.goldBright,
  },
  queueList: {
    gap: 12,
  },
  queueCard: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 16,
    gap: 12,
  },
  queueCardRanked: {
    borderColor: COLORS.borderGold,
  },
  queueCardTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 10,
  },
  queueCardTitleCol: {
    flex: 1,
    gap: 8,
  },
  queueCardName: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: "800",
  },
  queueMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  metaChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  metaChipText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "600",
  },
  rankedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: COLORS.goldSoft,
    borderWidth: 1,
    borderColor: COLORS.gold,
  },
  rankedBadgeText: {
    color: COLORS.gold,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.7,
  },
  queueCardDesc: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  createLobbyBtn: {
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: COLORS.cyan,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 16,
  },
  createLobbyBtnGold: {
    backgroundColor: COLORS.gold,
  },
  createLobbyBtnText: {
    color: COLORS.bgDeep,
    fontSize: 14,
    fontWeight: "900",
    letterSpacing: 1,
  },
  emptyCard: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 24,
    alignItems: "center",
    gap: 10,
  },
  emptyTitle: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: "700",
  },
  emptyDesc: {
    color: COLORS.textSecondary,
    fontSize: 13,
    textAlign: "center",
    lineHeight: 19,
  },
  secondaryActionBtn: {
    minHeight: 48,
    paddingHorizontal: 18,
    borderRadius: 10,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.borderGold,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  secondaryActionBtnText: {
    color: COLORS.goldBright,
    fontSize: 14,
    fontWeight: "700",
  },
  lobbyHeaderCard: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderGold,
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  lobbyHeaderTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  lobbyTitleCol: {
    flex: 1,
    gap: 6,
  },
  lobbyModeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  lobbyModeTag: {
    color: COLORS.cyan,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.1,
  },
  lobbyQueueTitle: {
    color: COLORS.textPrimary,
    fontSize: 20,
    fontWeight: "900",
  },
  partySizeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  partySizeText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: "600",
  },
  leaveLobbyBtn: {
    minHeight: 48,
    minWidth: 92,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: COLORS.crimsonSoft,
    borderWidth: 1,
    borderColor: COLORS.crimson,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  leaveLobbyBtnText: {
    color: COLORS.crimson,
    fontSize: 13,
    fontWeight: "800",
  },
  restrictionBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: COLORS.amberSoft,
    borderWidth: 1,
    borderColor: COLORS.amber,
  },
  restrictionText: {
    flex: 1,
    color: COLORS.amber,
    fontSize: 12,
    fontWeight: "600",
  },
  panelCard: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  panelHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  panelTitle: {
    color: COLORS.goldBright,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1.1,
  },
  roleGroupLabel: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.9,
  },
  secondaryLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  fillHintText: {
    color: COLORS.cyan,
    fontSize: 11,
    fontWeight: "600",
  },
  rolePillGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  rolePill: {
    minHeight: 48,
    minWidth: 96,
    flexGrow: 1,
    flexBasis: "30%",
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  rolePillPrimaryActive: {
    backgroundColor: COLORS.goldSoft,
    borderColor: COLORS.gold,
  },
  rolePillSecondaryActive: {
    backgroundColor: COLORS.cyanSoft,
    borderColor: COLORS.cyan,
  },
  rolePillMuted: {
    opacity: 0.55,
  },
  rolePillText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: "700",
  },
  rolePillTextPrimaryActive: {
    color: COLORS.goldBright,
  },
  rolePillTextSecondaryActive: {
    color: COLORS.cyan,
  },
  roleDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: 2,
  },
  rosterHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    flexWrap: "wrap",
  },
  inviteFriendsBtn: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: COLORS.gold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  inviteFriendsBtnText: {
    color: COLORS.bgDeep,
    fontSize: 13,
    fontWeight: "800",
  },
  memberList: {
    gap: 10,
  },
  memberRow: {
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flexWrap: "wrap",
  },
  memberRowLocal: {
    borderColor: COLORS.borderGold,
  },
  memberAvatarWrap: {
    position: "relative",
    width: 44,
    height: 44,
  },
  readyBadgeDot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 13,
    height: 13,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: COLORS.bgElevated,
  },
  memberInfoCol: {
    flex: 1,
    minWidth: 140,
    gap: 5,
  },
  memberNameLine: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  memberName: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: "700",
    flexShrink: 1,
  },
  youBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: COLORS.cyanSoft,
    borderWidth: 1,
    borderColor: COLORS.cyan,
  },
  youBadgeText: {
    color: COLORS.cyan,
    fontSize: 10,
    fontWeight: "800",
  },
  leaderBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: COLORS.goldSoft,
    borderWidth: 1,
    borderColor: COLORS.gold,
  },
  leaderBadgeText: {
    color: COLORS.gold,
    fontSize: 10,
    fontWeight: "800",
  },
  memberMetaLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  readyStatusInline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  readyStatusText: {
    fontSize: 12,
    fontWeight: "600",
  },
  memberLanesInline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  laneSep: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: "700",
  },
  memberActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  memberPromoteBtn: {
    minHeight: 40,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: COLORS.goldSoft,
    borderWidth: 1,
    borderColor: COLORS.borderGold,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  memberPromoteText: {
    color: COLORS.goldBright,
    fontSize: 12,
    fontWeight: "700",
  },
  memberKickBtn: {
    minHeight: 40,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: COLORS.crimsonSoft,
    borderWidth: 1,
    borderColor: COLORS.crimson,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  memberKickText: {
    color: COLORS.crimson,
    fontSize: 12,
    fontWeight: "700",
  },
  outgoingInvitesBox: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 12,
    gap: 8,
  },
  outgoingInvitesLabel: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1,
  },
  outgoingInviteChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  outgoingInviteChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.bgInput,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  outgoingInviteName: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: "600",
    maxWidth: 140,
  },
  outgoingInviteState: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: "800",
  },
  bottomDock: {
    backgroundColor: COLORS.bgSurface,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderGold,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
    gap: 10,
  },
  dockTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  autoAcceptPill: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 22,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  autoAcceptPillActive: {
    backgroundColor: COLORS.cyanSoft,
    borderColor: COLORS.cyan,
  },
  autoAcceptText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "800",
  },
  autoAcceptTextActive: {
    color: COLORS.cyan,
  },
  timerReadout: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: COLORS.bgInput,
    borderWidth: 1,
    borderColor: COLORS.cyanDark,
  },
  timerElapsedText: {
    color: COLORS.cyan,
    fontSize: 15,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
  timerEstText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  dockStatusHint: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "700",
  },
  queueErrorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: COLORS.crimsonSoft,
    borderWidth: 1,
    borderColor: COLORS.crimson,
  },
  queueErrorText: {
    flex: 1,
    color: COLORS.crimson,
    fontSize: 12,
    fontWeight: "600",
  },
  findMatchBtn: {
    minHeight: TOUCH_TARGET.cta,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.cyan,
    borderWidth: 2,
    borderColor: COLORS.gold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  findMatchBtnDisabled: {
    backgroundColor: COLORS.bgElevated,
    borderColor: COLORS.border,
  },
  findMatchBtnText: {
    color: COLORS.bgDeep,
    fontSize: 17,
    fontWeight: "900",
    letterSpacing: 1.6,
  },
  findMatchBtnTextDisabled: {
    color: COLORS.textMuted,
  },
  cancelQueueBtn: {
    minHeight: TOUCH_TARGET.cta,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.crimson,
    borderWidth: 1,
    borderColor: "#FF6B81",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  cancelQueueBtnText: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: "900",
    letterSpacing: 1.5,
  },
  sheetSearchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: COLORS.bgInput,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12,
  },
  sheetSearchInput: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 14,
    paddingVertical: 8,
  },
  clearSearchBtn: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetEmptyBox: {
    paddingVertical: 28,
    alignItems: "center",
    gap: 8,
  },
  sheetEmptyText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: "center",
  },
  sheetFriendList: {
    gap: 10,
  },
  sheetFriendRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 10,
    borderRadius: 12,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sheetAvatarWrap: {
    position: "relative",
    width: 40,
    height: 40,
  },
  presenceDot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: COLORS.bgElevated,
  },
  sheetFriendInfo: {
    flex: 1,
    gap: 2,
  },
  sheetFriendName: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: "700",
  },
  sheetFriendStatus: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  sheetInviteBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: COLORS.cyan,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  sheetInviteBtnText: {
    color: COLORS.bgDeep,
    fontSize: 13,
    fontWeight: "800",
  },
  statusPillEmerald: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.emeraldSoft,
    borderWidth: 1,
    borderColor: COLORS.emerald,
  },
  statusPillEmeraldText: {
    color: COLORS.emerald,
    fontSize: 12,
    fontWeight: "700",
  },
  statusPillGold: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.goldSoft,
    borderWidth: 1,
    borderColor: COLORS.gold,
  },
  statusPillGoldText: {
    color: COLORS.gold,
    fontSize: 12,
    fontWeight: "700",
  },
  sheetInvitesSummary: {
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    gap: 8,
  },
  sheetSubHeading: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1,
  },
  sheetInviteStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: COLORS.bgInput,
  },
  sheetInviteStatusName: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "600",
    flex: 1,
  },
  sheetInviteStatusBadge: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: "800",
  },
  btnDisabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.78,
  },
});
