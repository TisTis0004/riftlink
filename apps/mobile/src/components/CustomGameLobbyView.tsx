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
  ArrowLeftRight,
  Bot,
  Crown,
  Play,
  Plus,
  Search,
  Shield,
  Swords,
  UserMinus,
  UserPlus,
  X,
} from "lucide-react";
import {
  PRACTICE_TOOL_QUEUE_ID,
  type LobbyMember,
  type LobbyState,
  type PositionPreference,
} from "@riftlink/shared";
import { FONTS, HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";
import { useRiftStore } from "../state/store";
import { useAssetsStore } from "../state/assets-store";
import { CdnImage } from "./CdnImage";
import { BottomSheet } from "./BottomSheet";

const BOT_LANES: ReadonlyArray<{ key: PositionPreference; label: string; short: string }> = [
  { key: "TOP", label: "Top", short: "Top" },
  { key: "JUNGLE", label: "Jungle", short: "Jgl" },
  { key: "MIDDLE", label: "Mid", short: "Mid" },
  { key: "BOTTOM", label: "Bot", short: "Bot" },
  { key: "UTILITY", label: "Support", short: "Sup" },
];

const BOT_DIFFICULTIES: ReadonlyArray<{ key: "INTRO" | "EASY" | "MEDIUM"; label: string }> = [
  { key: "INTRO", label: "Intro" },
  { key: "EASY", label: "Beginner" },
  { key: "MEDIUM", label: "Intermediate" },
];

function cleanMemberName(member: LobbyMember): string {
  const fromGame = member.gameName?.trim();
  if (fromGame) return fromGame;
  const fromSummoner = member.summonerName?.split("#")[0]?.trim();
  if (fromSummoner) return fromSummoner;
  return member.isBot ? "AI Bot" : "Summoner";
}

function getBotKey(bot: LobbyMember, index: number): string {
  return (
    bot.botId ||
    bot.summonerInternalName ||
    `${bot.teamId ?? 100}:${bot.botChampionId ?? index}`
  );
}

function formatBotDifficultyLabel(diff?: string): string {
  switch ((diff || "").toUpperCase()) {
    case "INTRO":
      return "Intro";
    case "EASY":
    case "BEGINNER":
      return "Beginner";
    case "MEDIUM":
    case "INTERMEDIATE":
      return "Intermediate";
    default:
      return diff || "Intermediate";
  }
}

export interface CustomGameLobbyViewProps {
  lobby: LobbyState;
  onOpenInviteSheet: () => void;
}

export const CustomGameLobbyView: React.FC<CustomGameLobbyViewProps> = ({
  lobby,
  onOpenInviteSheet,
}) => {
  const availableBots = useRiftStore((s) => s.availableBots);
  const botLaneAssignments = useRiftStore((s) => s.botLaneAssignments);
  const createCustomLobby = useRiftStore((s) => s.createCustomLobby);
  const switchCustomTeam = useRiftStore((s) => s.switchCustomTeam);
  const fetchAvailableBots = useRiftStore((s) => s.fetchAvailableBots);
  const addCustomBot = useRiftStore((s) => s.addCustomBot);
  const removeCustomBot = useRiftStore((s) => s.removeCustomBot);
  const setBotLaneAssignment = useRiftStore((s) => s.setBotLaneAssignment);
  const startCustomChampSelect = useRiftStore((s) => s.startCustomChampSelect);
  const leaveLobby = useRiftStore((s) => s.leaveLobby);
  const kickLobbyMember = useRiftStore((s) => s.kickLobbyMember);
  const promoteLobbyMember = useRiftStore((s) => s.promoteLobbyMember);

  const service = useAssetsStore((s) => s.service);

  const [addBotOpen, setAddBotOpen] = useState(false);
  const [targetTeam, setTargetTeam] = useState<"100" | "200">("200");
  const [selectedBotDifficulty, setSelectedBotDifficulty] = useState<
    "INTRO" | "EASY" | "MEDIUM"
  >("MEDIUM");
  const [selectedBotLane, setSelectedBotLane] =
    useState<PositionPreference>("MIDDLE");
  const [selectedBotChampId, setSelectedBotChampId] = useState<number>(103);
  const [botSearch, setBotSearch] = useState("");
  const [submittingBot, setSubmittingBot] = useState(false);
  const [switchingConfig, setSwitchingConfig] = useState(false);

  const isPracticeTool =
    lobby.gameConfig.gameMode.toUpperCase() === "PRACTICETOOL" ||
    lobby.gameConfig.queueId === PRACTICE_TOOL_QUEUE_ID;
  const localIsLeader = Boolean(lobby.localMember?.isLeader);
  const teamSizeCap = Math.min(5, Math.max(1, lobby.gameConfig.teamSize ?? 5));

  const { blueTeam, redTeam } = useMemo(() => {
    const hasCustomArrays =
      (lobby.gameConfig.customTeam100 && lobby.gameConfig.customTeam100.length > 0) ||
      (lobby.gameConfig.customTeam200 && lobby.gameConfig.customTeam200.length > 0);
    if (hasCustomArrays) {
      return {
        blueTeam: lobby.gameConfig.customTeam100 ?? [],
        redTeam: lobby.gameConfig.customTeam200 ?? [],
      };
    }
    const blue: LobbyMember[] = [];
    const red: LobbyMember[] = [];
    for (const member of lobby.members) {
      if (member.teamId === 200) {
        red.push(member);
      } else {
        blue.push(member);
      }
    }
    return { blueTeam: blue, redTeam: red };
  }, [lobby]);

  useEffect(() => {
    if (addBotOpen) {
      void fetchAvailableBots();
    }
  }, [addBotOpen, fetchAvailableBots]);

  const botChampionOptions = useMemo(() => {
    const allChamps = service.getAllChampions();
    const byId = new Map<number, { id: number; name: string }>();

    if (availableBots.length > 0) {
      for (const b of availableBots) {
        byId.set(b.id, { id: b.id, name: b.name });
      }
    }
    for (const c of allChamps) {
      if (!byId.has(c.id)) {
        byId.set(c.id, { id: c.id, name: c.name });
      }
    }

    const q = botSearch.trim().toLowerCase();
    return Array.from(byId.values())
      .filter((item) => !q || item.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [availableBots, service, botSearch]);

  const openAddBotForTeam = useCallback((team: "100" | "200") => {
    setTargetTeam(team);
    setAddBotOpen(true);
  }, []);

  const handleConfirmAddBot = useCallback(async () => {
    if (submittingBot) return;
    setSubmittingBot(true);
    try {
      const res = await addCustomBot({
        championId: selectedBotChampId,
        botDifficulty: selectedBotDifficulty,
        teamId: targetTeam,
        position: selectedBotLane,
      });
      if (res) {
        setAddBotOpen(false);
        setBotSearch("");
      }
    } finally {
      setSubmittingBot(false);
    }
  }, [
    submittingBot,
    addCustomBot,
    selectedBotChampId,
    selectedBotDifficulty,
    targetTeam,
    selectedBotLane,
  ]);

  const handleCycleBotLane = useCallback(
    (botKey: string, currentLane: PositionPreference) => {
      const idx = BOT_LANES.findIndex((l) => l.key === currentLane);
      const next = BOT_LANES[(idx + 1) % BOT_LANES.length];
      setBotLaneAssignment(botKey, next.key);
    },
    [setBotLaneAssignment]
  );

  const handleReconfigureCustom = useCallback(
    async (preset: "sr-blind" | "sr-draft" | "aram") => {
      if (switchingConfig) return;
      setSwitchingConfig(true);
      try {
        if (preset === "aram") {
          await createCustomLobby({
            mode: "ARAM",
            mapId: 12,
            pickModeId: 4,
            teamSize: 5,
            lobbyName: "Howling Abyss Custom",
          });
        } else if (preset === "sr-draft") {
          await createCustomLobby({
            mode: "CLASSIC",
            mapId: 11,
            pickModeId: 2,
            teamSize: 5,
            lobbyName: "Custom Draft 5v5",
          });
        } else {
          await createCustomLobby({
            mode: "CLASSIC",
            mapId: 11,
            pickModeId: 1,
            teamSize: 5,
            lobbyName: "Custom Game",
          });
        }
      } finally {
        setSwitchingConfig(false);
      }
    },
    [switchingConfig, createCustomLobby]
  );

  const renderTeamRoster = (
    teamId: "100" | "200",
    title: string,
    members: LobbyMember[]
  ) => {
    const isBlue = teamId === "100";
    const accent = isBlue ? HEXTECH.cyan : HEXTECH.crimson;
    const canAddMore = members.length < teamSizeCap;

    return (
      <View
        key={teamId}
        testID={`custom-team-${teamId}`}
        style={[
          styles.teamPanel,
          { borderColor: isBlue ? "rgba(10, 200, 185, 0.36)" : "rgba(232, 64, 87, 0.36)" },
        ]}
      >
        <View style={styles.teamHeaderRow}>
          <View style={styles.teamTitleGroup}>
            <View style={[styles.teamDot, { backgroundColor: accent }]} />
            <Text style={[styles.teamHeading, { color: accent }]}>{title}</Text>
          </View>
          <Text style={styles.teamCountText}>
            {members.length}/{teamSizeCap}
          </Text>
        </View>

        <View style={styles.rosterList}>
          {members.map((member, idx) => {
            if (member.isBot) {
              const botKey = getBotKey(member, idx);
              const fallbackLaneKey = `${teamId}:${member.botChampionId ?? 0}`;
              const assignedLane: PositionPreference =
                botLaneAssignments[botKey] ??
                botLaneAssignments[fallbackLaneKey] ??
                member.botPosition ??
                BOT_LANES[idx % BOT_LANES.length].key;
              const laneMeta =
                BOT_LANES.find((l) => l.key === assignedLane) ?? BOT_LANES[2];
              const champ = member.botChampionId
                ? service.getChampion(member.botChampionId)
                : undefined;
              const botDisplayName = champ
                ? `${champ.name} Bot`
                : cleanMemberName(member);

              return (
                <View
                  key={`bot-${botKey}-${idx}`}
                  testID={`custom-bot-row-${botKey}`}
                  style={styles.memberRow}
                >
                  <View style={styles.botAvatarWrap}>
                    <CdnImage
                      source={service.getChampionIconUrl(member.botChampionId ?? 0)}
                      size={40}
                      borderRadius={20}
                      alt={botDisplayName}
                    />
                    <View style={styles.botCornerBadge}>
                      <Bot size={10} color={HEXTECH.bg} />
                    </View>
                  </View>

                  <View style={styles.memberInfoCol}>
                    <Text style={styles.memberName} numberOfLines={1}>
                      {botDisplayName}
                    </Text>
                    <Text style={styles.memberSub}>
                      AI • {formatBotDifficultyLabel(member.botDifficulty)}
                    </Text>
                  </View>

                  <Pressable
                    testID={`bot-lane-cycle-${botKey}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Change ${botDisplayName} lane (${laneMeta.label})`}
                    onPress={() => handleCycleBotLane(botKey, assignedLane)}
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.botLanePill,
                      pressed && styles.pressed,
                    ]}
                  >
                    <CdnImage
                      source={service.getPositionIconUrl(assignedLane)}
                      size={16}
                      resizeMode="contain"
                      alt={laneMeta.label}
                    />
                    <Text style={styles.botLaneText}>{laneMeta.short}</Text>
                  </Pressable>

                  <Pressable
                    testID={`remove-bot-${botKey}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${botDisplayName}`}
                    onPress={() =>
                      void removeCustomBot({
                        botId: member.botId || member.summonerInternalName || botKey,
                        championId: member.botChampionId,
                        teamId,
                      })
                    }
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.iconActionBtnDanger,
                      pressed && styles.pressed,
                    ]}
                  >
                    <X size={15} color={HEXTECH.crimson} />
                  </Pressable>
                </View>
              );
            }

            const isSelf = member.summonerId === lobby.localMember.summonerId;
            return (
              <View
                key={`human-${member.summonerId}-${idx}`}
                testID={`custom-human-row-${member.summonerId}`}
                style={[styles.memberRow, member.isLeader && styles.memberRowLeader]}
              >
                <View style={styles.avatarWrap}>
                  <CdnImage
                    source={service.getProfileIconUrl(member.summonerIconId)}
                    size={42}
                    borderRadius={21}
                    alt={cleanMemberName(member)}
                  />
                  <View style={styles.levelPill}>
                    <Text style={styles.levelPillText}>
                      {member.summonerLevel || 1}
                    </Text>
                  </View>
                </View>

                <View style={styles.memberInfoCol}>
                  <View style={styles.nameBadgeRow}>
                    <Text style={styles.memberName} numberOfLines={1}>
                      {cleanMemberName(member)}
                    </Text>
                    {member.isLeader ? (
                      <View style={styles.leaderChip}>
                        <Text style={styles.leaderChipText}>LEADER</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.memberSub}>
                    {isSelf ? "You" : "Player"}
                  </Text>
                </View>

                {isSelf ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Switch team"
                    onPress={() => void switchCustomTeam()}
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.iconActionBtn,
                      pressed && styles.pressed,
                    ]}
                  >
                    <ArrowLeftRight size={15} color={HEXTECH.gold} />
                  </Pressable>
                ) : localIsLeader ? (
                  <View style={styles.leaderControlsRow}>
                    <Pressable
                      testID={`promote-member-${member.summonerId}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Promote ${cleanMemberName(member)}`}
                      onPress={() => void promoteLobbyMember(member.summonerId)}
                      style={({ pressed }: { pressed: boolean }) => [
                        styles.iconActionBtn,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Crown size={14} color={HEXTECH.gold} />
                    </Pressable>
                    <Pressable
                      testID={`kick-member-${member.summonerId}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Kick ${cleanMemberName(member)}`}
                      onPress={() => void kickLobbyMember(member.summonerId)}
                      style={({ pressed }: { pressed: boolean }) => [
                        styles.iconActionBtnDanger,
                        pressed && styles.pressed,
                      ]}
                    >
                      <UserMinus size={14} color={HEXTECH.crimson} />
                    </Pressable>
                  </View>
                ) : null}
              </View>
            );
          })}

          {canAddMore ? (
            <Pressable
              testID={`add-bot-team-${teamId}-btn`}
              accessibilityRole="button"
              accessibilityLabel={`Add AI bot to ${title}`}
              onPress={() => openAddBotForTeam(teamId)}
              style={({ pressed }: { pressed: boolean }) => [
                styles.addSlotBtn,
                pressed && styles.pressed,
              ]}
            >
              <Plus size={15} color={HEXTECH.gold} />
              <Text style={styles.addSlotText}>
                Add Bot to {isBlue ? "Blue Team" : "Red Team"}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  };

  const bannerGradientStyle: ViewStyle | undefined =
    Platform.OS === "web"
      ? ({
          backgroundImage:
            "linear-gradient(135deg, rgba(13, 52, 66, 0.92) 0%, rgba(10, 22, 40, 0.96) 100%)",
        } as unknown as ViewStyle)
      : undefined;

  const isAramCustom = lobby.gameConfig.mapId === 12 || lobby.gameConfig.gameMode.toUpperCase() === "ARAM";

  return (
    <View style={styles.wrapper} testID="custom-lobby-section">
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {/* Top Atmospheric Custom / Practice Banner */}
        <View
          testID="active-lobby-section"
          style={[styles.bannerCard, bannerGradientStyle]}
        >
          <View style={styles.bannerArtLayer} pointerEvents="none">
            <CdnImage
              source={service.getGameModeCardArtUrl(
                isPracticeTool ? "training" : isAramCustom ? "aram" : "sr"
              )}
              fillContainer
              resizeMode="cover"
              style={styles.bannerArtImage}
            />
            <View style={styles.bannerTintOverlay} />
          </View>

          <View style={styles.bannerTopRow}>
            <View style={styles.bannerTitleWrap}>
              <Text style={styles.bannerTitle}>
                {isPracticeTool ? "Practice Tool" : "Custom Game"}
              </Text>
              <Text style={styles.bannerSub}>
                {isPracticeTool
                  ? "Summoner's Rift • Sandbox & AI Bots"
                  : `${isAramCustom ? "Howling Abyss" : "Summoner's Rift"} • ${teamSizeCap}v${teamSizeCap} Custom`}
              </Text>
            </View>
            <Pressable
              testID="leave-lobby-btn"
              accessibilityRole="button"
              accessibilityLabel="Leave lobby"
              onPress={() => void leaveLobby()}
              style={({ pressed }: { pressed: boolean }) => [
                styles.leaveIconBtn,
                pressed && styles.pressed,
              ]}
            >
              <X size={20} color={HEXTECH.text} />
            </Pressable>
          </View>

          <View style={styles.bannerBottomRow}>
            <CdnImage
              source={service.getGameModeCrestUrl(
                isPracticeTool ? "training" : isAramCustom ? "aram" : "custom",
                true
              )}
              size={44}
              transparentBg
              resizeMode="contain"
              alt={isPracticeTool ? "Practice Tool crest" : "Custom Game crest"}
            />
            {!isPracticeTool && localIsLeader ? (
              <View style={styles.presetRow}>
                <Pressable
                  disabled={switchingConfig}
                  onPress={() => void handleReconfigureCustom("sr-blind")}
                  style={[
                    styles.presetPill,
                    !isAramCustom && styles.presetPillActive,
                  ]}
                >
                  <Text style={styles.presetPillText}>SR Blind</Text>
                </Pressable>
                <Pressable
                  disabled={switchingConfig}
                  onPress={() => void handleReconfigureCustom("sr-draft")}
                  style={styles.presetPill}
                >
                  <Text style={styles.presetPillText}>SR Draft</Text>
                </Pressable>
                <Pressable
                  disabled={switchingConfig}
                  onPress={() => void handleReconfigureCustom("aram")}
                  style={[
                    styles.presetPill,
                    isAramCustom && styles.presetPillActive,
                  ]}
                >
                  <Text style={styles.presetPillText}>ARAM</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        </View>

        {/* Quick Action Toolbar */}
        <View style={styles.quickActionsRow}>
          <Pressable
            testID="custom-switch-team-btn"
            accessibilityRole="button"
            accessibilityLabel="Switch team"
            onPress={() => void switchCustomTeam()}
            style={({ pressed }: { pressed: boolean }) => [
              styles.quickActionBtn,
              pressed && styles.pressed,
            ]}
          >
            <ArrowLeftRight size={16} color={HEXTECH.cyan} />
            <Text style={styles.quickActionText}>Switch Team</Text>
          </Pressable>

          <Pressable
            testID="open-invite-friends-btn"
            accessibilityRole="button"
            accessibilityLabel="Invite friends"
            onPress={onOpenInviteSheet}
            style={({ pressed }: { pressed: boolean }) => [
              styles.quickActionBtn,
              pressed && styles.pressed,
            ]}
          >
            <UserPlus size={16} color={HEXTECH.gold} />
            <Text style={styles.quickActionText}>Invite Friend</Text>
          </Pressable>

          <Pressable
            testID="open-add-bot-btn"
            accessibilityRole="button"
            accessibilityLabel="Add AI bot"
            onPress={() => openAddBotForTeam("200")}
            style={({ pressed }: { pressed: boolean }) => [
              styles.quickActionBtnGold,
              pressed && styles.pressed,
            ]}
          >
            <Bot size={16} color={HEXTECH.bg} />
            <Text style={styles.quickActionTextGold}>Add Bot</Text>
          </Pressable>
        </View>

        {/* Blue Side & Red Side Rosters */}
        {renderTeamRoster("100", "TEAM 1 · BLUE SIDE", blueTeam)}
        {renderTeamRoster("200", "TEAM 2 · RED SIDE", redTeam)}
      </ScrollView>

      {/* Bottom Launch Dock */}
      <View style={styles.dockWrap}>
        <View style={styles.dockCard}>
          <Pressable
            testID="start-custom-game-btn"
            accessibilityRole="button"
            accessibilityLabel={
              isPracticeTool ? "Start Practice Tool" : "Start Custom Game"
            }
            disabled={!localIsLeader}
            accessibilityState={{ disabled: !localIsLeader }}
            onPress={() => void startCustomChampSelect()}
            style={({ pressed }: { pressed: boolean }) => [
              styles.startBtn,
              !localIsLeader && styles.startBtnDisabled,
              pressed && localIsLeader && styles.pressed,
            ]}
          >
            <Play size={18} color={HEXTECH.bg} fill={HEXTECH.bg} />
            <Text style={styles.startBtnText}>
              {isPracticeTool ? "START PRACTICE" : "START CUSTOM GAME"}
            </Text>
          </Pressable>
          {!localIsLeader ? (
            <Text style={styles.dockHint}>
              Waiting for the lobby leader to start the game.
            </Text>
          ) : null}
        </View>
      </View>

      {/* Add Bot Bottom Sheet */}
      <BottomSheet
        visible={addBotOpen}
        onClose={() => setAddBotOpen(false)}
        title="Add AI Bot"
        subtitle="Choose team, lane, difficulty & champion"
        testID="add-bot-sheet"
      >
        <View style={styles.sheetBody}>
          {/* Team Choice */}
          <Text style={styles.sheetSectionLabel}>TEAM</Text>
          <View style={styles.segmentedRow}>
            <Pressable
              testID="bot-team-100"
              accessibilityRole="button"
              onPress={() => setTargetTeam("100")}
              style={[
                styles.segmentBtn,
                targetTeam === "100" && styles.segmentBtnBlueActive,
              ]}
            >
              <Shield size={14} color={targetTeam === "100" ? HEXTECH.cyan : HEXTECH.textSecondary} />
              <Text
                style={[
                  styles.segmentText,
                  targetTeam === "100" && { color: HEXTECH.cyan },
                ]}
              >
                Blue Team
              </Text>
            </Pressable>
            <Pressable
              testID="bot-team-200"
              accessibilityRole="button"
              onPress={() => setTargetTeam("200")}
              style={[
                styles.segmentBtn,
                targetTeam === "200" && styles.segmentBtnRedActive,
              ]}
            >
              <Swords size={14} color={targetTeam === "200" ? HEXTECH.crimson : HEXTECH.textSecondary} />
              <Text
                style={[
                  styles.segmentText,
                  targetTeam === "200" && { color: HEXTECH.crimson },
                ]}
              >
                Red Team
              </Text>
            </Pressable>
          </View>

          {/* Lane Choice */}
          <Text style={styles.sheetSectionLabel}>BOT LANE</Text>
          <View style={styles.laneRow}>
            {BOT_LANES.map((lane) => {
              const active = selectedBotLane === lane.key;
              return (
                <Pressable
                  key={lane.key}
                  testID={`bot-lane-${lane.key}`}
                  accessibilityRole="button"
                  onPress={() => setSelectedBotLane(lane.key)}
                  style={[styles.laneChip, active && styles.laneChipActive]}
                >
                  <CdnImage
                    source={service.getPositionIconUrl(lane.key)}
                    size={16}
                    resizeMode="contain"
                    alt={lane.label}
                  />
                  <Text
                    style={[
                      styles.laneChipText,
                      active && styles.laneChipTextActive,
                    ]}
                  >
                    {lane.short}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Difficulty Choice */}
          <Text style={styles.sheetSectionLabel}>DIFFICULTY</Text>
          <View style={styles.segmentedRow}>
            {BOT_DIFFICULTIES.map((diff) => {
              const active = selectedBotDifficulty === diff.key;
              return (
                <Pressable
                  key={diff.key}
                  testID={`bot-diff-${diff.key}`}
                  accessibilityRole="button"
                  onPress={() => setSelectedBotDifficulty(diff.key)}
                  style={[styles.segmentBtn, active && styles.segmentBtnGoldActive]}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      active && { color: HEXTECH.goldLight },
                    ]}
                  >
                    {diff.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Champion Search & Grid */}
          <Text style={styles.sheetSectionLabel}>CHAMPION</Text>
          <View style={styles.searchBar}>
            <Search size={15} color={HEXTECH.textMuted} />
            <TextInput
              testID="bot-champ-search"
              value={botSearch}
              onChangeText={setBotSearch}
              placeholder="Search champion..."
              placeholderTextColor={HEXTECH.textMuted}
              style={styles.searchInput}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {botSearch ? (
              <Pressable onPress={() => setBotSearch("")}>
                <X size={14} color={HEXTECH.textSecondary} />
              </Pressable>
            ) : null}
          </View>

          <View style={styles.champGrid}>
            {botChampionOptions.slice(0, 30).map((champ) => {
              const selected = selectedBotChampId === champ.id;
              return (
                <Pressable
                  key={champ.id}
                  testID={`bot-champ-${champ.id}`}
                  accessibilityRole="button"
                  onPress={() => setSelectedBotChampId(champ.id)}
                  style={[
                    styles.champTile,
                    selected && styles.champTileSelected,
                  ]}
                >
                  <CdnImage
                    source={service.getChampionIconUrl(champ.id)}
                    size={42}
                    borderRadius={8}
                    alt={champ.name}
                  />
                  <Text
                    style={[
                      styles.champTileName,
                      selected && styles.champTileNameSelected,
                    ]}
                    numberOfLines={1}
                  >
                    {champ.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            testID="confirm-add-bot-btn"
            accessibilityRole="button"
            disabled={submittingBot}
            onPress={() => void handleConfirmAddBot()}
            style={({ pressed }: { pressed: boolean }) => [
              styles.confirmAddBtn,
              submittingBot && styles.startBtnDisabled,
              pressed && styles.pressed,
            ]}
          >
            <Bot size={17} color={HEXTECH.bg} />
            <Text style={styles.confirmAddBtnText}>
              {submittingBot ? "ADDING BOT..." : "ADD BOT TO TEAM"}
            </Text>
          </Pressable>
        </View>
      </BottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    flex: 1,
    backgroundColor: "transparent",
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 112,
    gap: 12,
    maxWidth: 680,
    width: "100%",
    alignSelf: "center",
  },
  pressed: {
    opacity: 0.8,
  },
  bannerCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    overflow: "hidden",
    minHeight: 122,
    padding: 14,
    justifyContent: "space-between",
    backgroundColor: "#0A2334",
    position: "relative",
  },
  bannerArtLayer: {
    ...StyleSheet.absoluteFillObject,
  },
  bannerArtImage: {
    width: "100%",
    height: "100%",
  },
  bannerTintOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(7, 25, 34, 0.72)",
  },
  bannerTopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
    zIndex: 1,
  },
  bannerTitleWrap: {
    flex: 1,
    gap: 2,
  },
  bannerTitle: {
    color: "#FFFFFF",
    fontFamily: FONTS.display,
    fontSize: 20,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  bannerSub: {
    color: HEXTECH.goldLight,
    fontSize: 12,
    fontWeight: "600",
    opacity: 0.85,
  },
  leaveIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(1, 10, 19, 0.55)",
    borderWidth: 1,
    borderColor: "rgba(240, 230, 210, 0.25)",
    alignItems: "center",
    justifyContent: "center",
  },
  bannerBottomRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
    zIndex: 1,
    gap: 10,
  },
  presetRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
    justifyContent: "flex-end",
  },
  presetPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
    backgroundColor: "rgba(9, 20, 40, 0.8)",
    borderWidth: 1,
    borderColor: HEXTECH.border,
  },
  presetPillActive: {
    borderColor: HEXTECH.gold,
    backgroundColor: "rgba(200, 170, 110, 0.2)",
  },
  presetPillText: {
    color: HEXTECH.goldLight,
    fontSize: 11,
    fontWeight: "700",
  },
  quickActionsRow: {
    flexDirection: "row",
    gap: 8,
  },
  quickActionBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: "rgba(11, 22, 38, 0.92)",
    borderWidth: 1,
    borderColor: HEXTECH.border,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 8,
  },
  quickActionBtnGold: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: HEXTECH.gold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 8,
  },
  quickActionText: {
    color: HEXTECH.goldLight,
    fontSize: 12,
    fontWeight: "700",
  },
  quickActionTextGold: {
    color: HEXTECH.bg,
    fontSize: 12,
    fontWeight: "800",
  },
  teamPanel: {
    backgroundColor: "rgba(11, 22, 38, 0.9)",
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  teamHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  teamTitleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  teamDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  teamHeading: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
  teamCountText: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
    fontWeight: "700",
  },
  rosterList: {
    gap: 8,
  },
  memberRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(15, 29, 50, 0.85)",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    paddingVertical: 10,
    paddingHorizontal: 11,
  },
  memberRowLeader: {
    borderColor: HEXTECH.borderGold,
  },
  avatarWrap: {
    position: "relative",
    alignItems: "center",
    paddingBottom: 6,
  },
  levelPill: {
    position: "absolute",
    bottom: 0,
    backgroundColor: HEXTECH.bg,
    borderWidth: 1,
    borderColor: HEXTECH.gold,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  levelPillText: {
    color: HEXTECH.goldLight,
    fontSize: 9,
    fontWeight: "800",
  },
  botAvatarWrap: {
    position: "relative",
    width: 40,
    height: 40,
  },
  botCornerBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: HEXTECH.gold,
    borderWidth: 1.5,
    borderColor: HEXTECH.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  memberInfoCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  nameBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  memberName: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
    flexShrink: 1,
  },
  leaderChip: {
    backgroundColor: HEXTECH.gold,
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  leaderChipText: {
    color: HEXTECH.bg,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  memberSub: {
    color: HEXTECH.textSecondary,
    fontSize: 11.5,
    fontWeight: "600",
  },
  botLanePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(200, 170, 110, 0.14)",
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  botLaneText: {
    color: HEXTECH.goldLight,
    fontSize: 11,
    fontWeight: "700",
  },
  leaderControlsRow: {
    flexDirection: "row",
    gap: 6,
  },
  iconActionBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: "rgba(200, 170, 110, 0.14)",
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    alignItems: "center",
    justifyContent: "center",
  },
  iconActionBtnDanger: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: "rgba(232, 64, 87, 0.15)",
    borderWidth: 1,
    borderColor: "rgba(232, 64, 87, 0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  addSlotBtn: {
    minHeight: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "rgba(200, 170, 110, 0.42)",
    backgroundColor: "rgba(200, 170, 110, 0.06)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  addSlotText: {
    color: HEXTECH.gold,
    fontSize: 12.5,
    fontWeight: "700",
  },
  dockWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 14,
    paddingBottom: 12,
    paddingTop: 6,
  },
  dockCard: {
    maxWidth: 680,
    width: "100%",
    alignSelf: "center",
    backgroundColor: "rgba(11, 22, 38, 0.96)",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    padding: 10,
    gap: 6,
  },
  startBtn: {
    minHeight: TOUCH_TARGET.cta - 4,
    borderRadius: 13,
    backgroundColor: HEXTECH.cyan,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  startBtnDisabled: {
    opacity: 0.45,
  },
  startBtnText: {
    color: HEXTECH.bg,
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: 1.1,
  },
  dockHint: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
    textAlign: "center",
    fontWeight: "600",
  },
  sheetBody: {
    gap: 10,
    paddingBottom: 10,
  },
  sheetSectionLabel: {
    color: HEXTECH.gold,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1,
    marginTop: 2,
  },
  segmentedRow: {
    flexDirection: "row",
    gap: 8,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    backgroundColor: "rgba(15, 29, 50, 0.9)",
    borderWidth: 1,
    borderColor: HEXTECH.border,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  segmentBtnBlueActive: {
    borderColor: HEXTECH.cyan,
    backgroundColor: "rgba(10, 200, 185, 0.16)",
  },
  segmentBtnRedActive: {
    borderColor: HEXTECH.crimson,
    backgroundColor: "rgba(232, 64, 87, 0.16)",
  },
  segmentBtnGoldActive: {
    borderColor: HEXTECH.gold,
    backgroundColor: "rgba(200, 170, 110, 0.18)",
  },
  segmentText: {
    color: HEXTECH.textSecondary,
    fontSize: 12.5,
    fontWeight: "700",
  },
  laneRow: {
    flexDirection: "row",
    gap: 6,
  },
  laneChip: {
    flex: 1,
    minHeight: 40,
    borderRadius: 9,
    backgroundColor: "rgba(15, 29, 50, 0.9)",
    borderWidth: 1,
    borderColor: HEXTECH.border,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    paddingVertical: 5,
  },
  laneChipActive: {
    borderColor: HEXTECH.gold,
    backgroundColor: "rgba(200, 170, 110, 0.18)",
  },
  laneChipText: {
    color: HEXTECH.textSecondary,
    fontSize: 10.5,
    fontWeight: "700",
  },
  laneChipTextActive: {
    color: HEXTECH.goldLight,
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(5, 16, 31, 0.9)",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    paddingHorizontal: 10,
    minHeight: 40,
  },
  searchInput: {
    flex: 1,
    color: HEXTECH.text,
    fontSize: 13.5,
  },
  champGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  champTile: {
    width: "18%",
    minWidth: 58,
    alignItems: "center",
    padding: 5,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    backgroundColor: "rgba(15, 29, 50, 0.7)",
    gap: 4,
  },
  champTileSelected: {
    borderColor: HEXTECH.gold,
    backgroundColor: "rgba(200, 170, 110, 0.2)",
  },
  champTileName: {
    color: HEXTECH.textSecondary,
    fontSize: 10,
    fontWeight: "600",
    textAlign: "center",
  },
  champTileNameSelected: {
    color: HEXTECH.goldLight,
    fontWeight: "800",
  },
  confirmAddBtn: {
    marginTop: 6,
    minHeight: TOUCH_TARGET.min,
    borderRadius: 12,
    backgroundColor: HEXTECH.cyan,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  confirmAddBtnText: {
    color: HEXTECH.bg,
    fontSize: 14,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
});

export default CustomGameLobbyView;
