import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  Award,
  BarChart3,
  ChevronRight,
  Clock,
  Play,
  RefreshCw,
  Shield,
  Swords,
} from "lucide-react";
import type {
  GameQueue,
  MatchHistoryGame,
  MatchParticipant,
  RankedQueueEntry,
  SummonerProfile,
} from "@riftlink/shared";
import { FONTS, HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";
import { useRiftStore } from "../state/store";
import { useAssetsStore } from "../state/assets-store";
import { CdnImage } from "../components/CdnImage";
import { BottomSheet } from "../components/BottomSheet";

const TINT = {
  cardGlass: "rgba(9, 20, 40, 0.84)",
  elevatedGlass: "rgba(15, 31, 56, 0.78)",
  bgSlot: "rgba(5, 14, 27, 0.9)",
  goldSoft: "rgba(200, 170, 110, 0.14)",
  greenSoft: "rgba(34, 197, 94, 0.14)",
  blueTeam: "#3B82F6",
  blueTeamSoft: "rgba(59, 130, 246, 0.14)",
  crimsonSoft: "rgba(232, 64, 87, 0.14)",
} as const;

const FALLBACK_QUEUE_NAMES: Record<number, string> = {
  400: "Draft Pick",
  420: "Ranked Solo/Duo",
  430: "Blind Pick",
  440: "Ranked Flex",
  450: "ARAM",
  490: "Quickplay",
  700: "Clash",
  900: "ARURF",
  1020: "One for All",
  1300: "Nexus Blitz",
  1400: "Ultimate Spellbook",
  1700: "Arena",
  1900: "URF",
};

const APEX_TIERS = new Set(["MASTER", "GRANDMASTER", "CHALLENGER", "UNRANKED"]);

function resolveQueueName(
  queueId: number,
  queues: GameQueue[],
  gameMode?: string
): string {
  const fromCatalog = (queues ?? []).find((q) => q?.id === queueId);
  if (fromCatalog) {
    return fromCatalog.shortName || fromCatalog.name;
  }
  if (FALLBACK_QUEUE_NAMES[queueId]) {
    return FALLBACK_QUEUE_NAMES[queueId];
  }
  return gameMode || `Queue ${queueId}`;
}

function formatDuration(seconds?: number): string {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}m ${secs.toString().padStart(2, "0")}s`;
}

function formatRelativeTime(timestampMs?: number | null): string {
  if (!timestampMs || !Number.isFinite(timestampMs)) return "just now";
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return "just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

function formatDamage(dmg?: number): string {
  const value = Number(dmg) || 0;
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 1000) {
    return `${(value / 1000).toFixed(1)}k`;
  }
  return String(Math.round(value));
}

function computeKdaRatio(kills: number, deaths: number, assists: number): number {
  if (deaths <= 0) {
    return kills + assists;
  }
  return (kills + assists) / deaths;
}

function formatKdaRatio(kills: number, deaths: number, assists: number): string {
  if (deaths <= 0) {
    return "Perfect";
  }
  return `${((kills + assists) / deaths).toFixed(2)}:1`;
}

function getKdaColor(kills: number, deaths: number, assists: number): string {
  if (deaths <= 0 && kills + assists > 0) return HEXTECH.gold;
  const ratio = computeKdaRatio(kills, deaths, assists);
  if (ratio >= 4) return HEXTECH.gold;
  if (ratio >= 3) return HEXTECH.cyan;
  if (ratio < 2) return HEXTECH.textMuted;
  return HEXTECH.text;
}

function getWinrateColor(winrate: number, totalGames: number): string {
  if (totalGames <= 0) return HEXTECH.textMuted;
  if (winrate >= 60) return HEXTECH.gold;
  if (winrate >= 50) return HEXTECH.cyan;
  return HEXTECH.crimson;
}

function resolveParticipantName(
  participant: MatchParticipant,
  game: MatchHistoryGame
): string {
  if (participant?.gameName) {
    return participant.tagLine
      ? `${participant.gameName} #${participant.tagLine}`
      : participant.gameName;
  }
  if (participant?.summonerName) {
    return participant.summonerName;
  }
  const identity = (game?.participantIdentities ?? []).find(
    (id) => id?.participantId === participant?.participantId
  );
  if (identity?.player?.gameName) {
    return identity.player.tagLine
      ? `${identity.player.gameName} #${identity.player.tagLine}`
      : identity.player.gameName;
  }
  return (
    identity?.player?.summonerName ||
    `Player ${participant?.participantId ?? ""}`.trim()
  );
}

function findLocalParticipant(
  game: MatchHistoryGame,
  summoner: SummonerProfile | null
): MatchParticipant | null {
  const participants = game?.participants ?? [];
  if (participants.length === 0) return null;
  if (!summoner) return participants[0] ?? null;

  const puuid = summoner.puuid || "";
  const gameNameLower = (summoner.gameName || "").toLowerCase();
  const displayNameLower = (summoner.displayName || "").toLowerCase();

  if (puuid) {
    const byDirectPuuid = participants.find((p) => p?.puuid === puuid);
    if (byDirectPuuid) return byDirectPuuid;
  }

  const identities = game?.participantIdentities ?? [];
  if (identities.length > 0) {
    const matchedIdentity = identities.find(
      (id) =>
        (puuid && id?.player?.puuid === puuid) ||
        (summoner.summonerId && id?.player?.summonerId === summoner.summonerId) ||
        (gameNameLower &&
          (id?.player?.gameName || "").toLowerCase() === gameNameLower)
    );
    if (matchedIdentity) {
      const found = participants.find(
        (p) => p?.participantId === matchedIdentity.participantId
      );
      if (found) return found;
    }
  }

  const byName = participants.find(
    (p) =>
      (gameNameLower && (p?.gameName || "").toLowerCase() === gameNameLower) ||
      (displayNameLower &&
        (p?.summonerName || "").toLowerCase() === displayNameLower)
  );
  return byName ?? participants[0] ?? null;
}

function isLocalParticipant(
  participant: MatchParticipant,
  game: MatchHistoryGame,
  summoner: SummonerProfile | null
): boolean {
  if (!summoner || !participant) return false;
  if (participant.puuid && summoner.puuid && participant.puuid === summoner.puuid) {
    return true;
  }
  const identity = (game?.participantIdentities ?? []).find(
    (id) => id?.participantId === participant.participantId
  );
  if (identity?.player?.puuid && identity.player.puuid === summoner.puuid) {
    return true;
  }
  if (
    identity?.player?.summonerId &&
    summoner.summonerId &&
    identity.player.summonerId === summoner.summonerId
  ) {
    return true;
  }
  if (
    participant.gameName &&
    summoner.gameName &&
    participant.gameName.toLowerCase() === summoner.gameName.toLowerCase()
  ) {
    return true;
  }
  return false;
}

function getRankedEntry(
  ranked: ReturnType<typeof useRiftStore.getState>["ranked"],
  queueKey: string
): RankedQueueEntry {
  const fromMap = ranked?.queueMap?.[queueKey];
  if (fromMap) return fromMap;
  const fromList = ranked?.queues?.find((q) => q?.queueType === queueKey);
  if (fromList) return fromList;
  return {
    queueType: queueKey,
    tier: "UNRANKED",
    division: "",
    leaguePoints: 0,
    wins: 0,
    losses: 0,
  };
}

interface TopChampionSummary {
  championId: number;
  games: number;
  wins: number;
  kills: number;
  deaths: number;
  assists: number;
  winrate: number;
}

interface AnalyticsSummary {
  totalGames: number;
  wins: number;
  losses: number;
  winrate: number;
  avgKills: number;
  avgDeaths: number;
  avgAssists: number;
  topChampions: TopChampionSummary[];
}

export function ProfileScreen(): React.JSX.Element {
  const summoner = useRiftStore((s) => s.summoner);
  const ranked = useRiftStore((s) => s.ranked);
  const matchHistory = useRiftStore((s) => s.matchHistory);
  const queues = useRiftStore((s) => s.queues);
  const lobby = useRiftStore((s) => s.lobby);
  const gameflowPhase = useRiftStore((s) => s.gameflowPhase);
  const lcuConnected = useRiftStore((s) => s.lcuConnected);
  const lastSyncedAt = useRiftStore((s) => s.lastSyncedAt);
  const selectedMatchDetail = useRiftStore((s) => s.selectedMatchDetail);
  const loadingMatchDetail = useRiftStore((s) => s.loadingMatchDetail);
  const setActiveTab = useRiftStore((s) => s.setActiveTab);
  const resyncFullState = useRiftStore((s) => s.resyncFullState);
  const loadMatchDetails = useRiftStore((s) => s.loadMatchDetails);
  const clearMatchDetails = useRiftStore((s) => s.clearMatchDetails);

  const service = useAssetsStore((s) => s.service);

  const [refreshing, setRefreshing] = useState(false);
  const [activeGameId, setActiveGameId] = useState<number | null>(null);

  const recentGames = useMemo(
    () => (Array.isArray(matchHistory) ? matchHistory : []).slice(0, 20),
    [matchHistory]
  );

  const soloEntry = useMemo(
    () => getRankedEntry(ranked, "RANKED_SOLO_5x5"),
    [ranked]
  );
  const flexEntry = useMemo(
    () => getRankedEntry(ranked, "RANKED_FLEX_SR"),
    [ranked]
  );

  const analytics = useMemo<AnalyticsSummary>(() => {
    const champBuckets = new Map<number, TopChampionSummary>();
    let totalGames = 0;
    let wins = 0;
    let kills = 0;
    let deaths = 0;
    let assists = 0;

    for (const game of recentGames) {
      const me = findLocalParticipant(game, summoner);
      if (!me) continue;

      const stats = me.stats;
      const k = stats?.kills ?? 0;
      const d = stats?.deaths ?? 0;
      const a = stats?.assists ?? 0;
      const won = Boolean(stats?.win);
      const champId = me.championId ?? 0;

      totalGames++;
      if (won) wins++;
      kills += k;
      deaths += d;
      assists += a;

      if (champId > 0) {
        const existing = champBuckets.get(champId);
        if (existing) {
          existing.games += 1;
          existing.wins += won ? 1 : 0;
          existing.kills += k;
          existing.deaths += d;
          existing.assists += a;
          existing.winrate = Math.round((existing.wins / existing.games) * 100);
        } else {
          champBuckets.set(champId, {
            championId: champId,
            games: 1,
            wins: won ? 1 : 0,
            kills: k,
            deaths: d,
            assists: a,
            winrate: won ? 100 : 0,
          });
        }
      }
    }

    const topChampions = Array.from(champBuckets.values())
      .sort((a, b) => {
        if (b.games !== a.games) return b.games - a.games;
        if (b.winrate !== a.winrate) return b.winrate - a.winrate;
        return (
          computeKdaRatio(b.kills, b.deaths, b.assists) -
          computeKdaRatio(a.kills, a.deaths, a.assists)
        );
      })
      .slice(0, 3);

    const divisor = Math.max(1, totalGames);
    return {
      totalGames,
      wins,
      losses: totalGames - wins,
      winrate: totalGames > 0 ? Math.round((wins / totalGames) * 100) : 0,
      avgKills: kills / divisor,
      avgDeaths: deaths / divisor,
      avgAssists: assists / divisor,
      topChampions,
    };
  }, [recentGames, summoner]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await resyncFullState();
    } finally {
      setRefreshing(false);
    }
  }, [resyncFullState]);

  const handleOpenMatch = useCallback(
    (gameId: number) => {
      setActiveGameId(gameId);
      void loadMatchDetails(gameId);
    },
    [loadMatchDetails]
  );

  const handleCloseMatch = useCallback(() => {
    setActiveGameId(null);
    clearMatchDetails();
  }, [clearMatchDetails]);

  const activeGame = useMemo<MatchHistoryGame | null>(() => {
    if (activeGameId === null) return null;
    if (selectedMatchDetail && selectedMatchDetail.gameId === activeGameId) {
      return selectedMatchDetail;
    }
    return recentGames.find((g) => g.gameId === activeGameId) ?? null;
  }, [activeGameId, recentGames, selectedMatchDetail]);

  const renderItemSlots = (
    stats: Partial<MatchParticipant["stats"]> | undefined,
    slotSize: number
  ) => {
    const mainItems = [
      stats?.item0 ?? 0,
      stats?.item1 ?? 0,
      stats?.item2 ?? 0,
      stats?.item3 ?? 0,
      stats?.item4 ?? 0,
      stats?.item5 ?? 0,
    ];
    const trinket = stats?.item6 ?? 0;

    return (
      <View style={styles.itemsRow}>
        {mainItems.map((itemId, idx) => (
          <View
            key={`item-${idx}`}
            style={[
              styles.itemSlot,
              { width: slotSize, height: slotSize, borderRadius: RADIUS.sm },
            ]}
          >
            {itemId > 0 ? (
              <CdnImage
                source={service.getItemIconUrl(itemId)}
                size={slotSize - 2}
                borderRadius={4}
                alt={service.getItemName(itemId) ?? `Item ${itemId}`}
              />
            ) : null}
          </View>
        ))}
        <View
          style={[
            styles.itemSlot,
            styles.trinketSlot,
            {
              width: slotSize,
              height: slotSize,
              borderRadius: Math.round(slotSize / 2),
            },
          ]}
        >
          {trinket > 0 ? (
            <CdnImage
              source={service.getItemIconUrl(trinket)}
              size={slotSize - 2}
              borderRadius={Math.round((slotSize - 2) / 2)}
              alt={service.getItemName(trinket) ?? `Trinket ${trinket}`}
            />
          ) : null}
        </View>
      </View>
    );
  };

  const renderRankedCard = (title: string, entry: RankedQueueEntry) => {
    const wins = entry?.wins ?? 0;
    const losses = entry?.losses ?? 0;
    const lp = entry?.leaguePoints ?? 0;
    const total = wins + losses;
    const winrate = total > 0 ? Math.round((wins / total) * 100) : 0;
    const wrColor = getWinrateColor(winrate, total);
    const tierUpper = (entry?.tier || "UNRANKED").toUpperCase();
    const division = entry?.division || "";
    const showDivision =
      !APEX_TIERS.has(tierUpper) &&
      division.length > 0 &&
      division.toUpperCase() !== "NA";
    const rankLabel = showDivision ? `${tierUpper} ${division}` : tierUpper;

    return (
      <View style={styles.rankedCard} key={entry?.queueType || title}>
        <Text style={styles.rankedQueueTitle}>{title}</Text>
        <View style={styles.rankedBodyRow}>
          <CdnImage
            source={service.getRankEmblemUrl(tierUpper)}
            size={60}
            borderRadius={8}
            resizeMode="contain"
            alt={`${rankLabel} emblem`}
          />
          <View style={styles.rankedInfoCol}>
            <Text style={styles.rankedTierText} numberOfLines={1}>
              {rankLabel}
            </Text>
            <Text style={styles.rankedLpText}>
              {tierUpper === "UNRANKED" ? "Unplaced" : `${lp} LP`}
            </Text>
            <Text style={styles.rankedRecordText} numberOfLines={1}>
              {wins}W {losses}L{" "}
              <Text style={{ color: wrColor, fontWeight: "800" }}>
                • {total > 0 ? `${winrate}%` : "—"}
              </Text>
            </Text>
          </View>
        </View>
        <View style={styles.barTrack}>
          <View
            style={[
              styles.barFill,
              {
                width: `${Math.min(100, Math.max(0, winrate))}%`,
                backgroundColor: wrColor,
              },
            ]}
          />
        </View>
      </View>
    );
  };

  const renderBreakdownTeam = (
    teamId: 100 | 200,
    participants: MatchParticipant[],
    game: MatchHistoryGame,
    maxDamage: number
  ) => {
    const isBlue = teamId === 100;
    const teamWon = Boolean(participants[0]?.stats?.win);
    const totalKills = participants.reduce((acc, p) => acc + (p?.stats?.kills ?? 0), 0);
    const totalDeaths = participants.reduce((acc, p) => acc + (p?.stats?.deaths ?? 0), 0);
    const totalAssists = participants.reduce((acc, p) => acc + (p?.stats?.assists ?? 0), 0);

    return (
      <View style={styles.breakdownTeamBlock} key={`team-${teamId}`}>
        <View
          style={[
            styles.breakdownTeamHeader,
            {
              borderLeftColor: isBlue ? TINT.blueTeam : HEXTECH.crimson,
              backgroundColor: isBlue ? TINT.blueTeamSoft : TINT.crimsonSoft,
            },
          ]}
        >
          <View style={styles.breakdownTeamTitleRow}>
            <Text style={styles.breakdownTeamName}>
              {isBlue ? "BLUE TEAM" : "RED TEAM"}
            </Text>
            <Text
              style={[
                styles.breakdownResultTag,
                { color: teamWon ? HEXTECH.cyan : HEXTECH.crimson },
              ]}
            >
              {teamWon ? "VICTORY" : "DEFEAT"}
            </Text>
          </View>
          <Text style={styles.breakdownTeamKda}>
            {totalKills} / {totalDeaths} / {totalAssists}
          </Text>
        </View>

        {participants.map((p) => {
          const isMe = isLocalParticipant(p, game, summoner);
          const kills = p?.stats?.kills ?? 0;
          const deaths = p?.stats?.deaths ?? 0;
          const assists = p?.stats?.assists ?? 0;
          const cs =
            (p?.stats?.totalMinionsKilled ?? 0) +
            (p?.stats?.neutralMinionsKilled ?? 0);
          const dmg = p?.stats?.totalDamageDealtToChampions ?? 0;
          const gold = p?.stats?.goldEarned ?? 0;
          const dmgRatio =
            maxDamage > 0
              ? Math.min(100, Math.round((dmg / maxDamage) * 100))
              : 0;
          const kdaColor = getKdaColor(kills, deaths, assists);

          return (
            <View
              key={`p-${p.participantId}`}
              style={[
                styles.breakdownPlayerRow,
                isMe && styles.breakdownPlayerRowLocal,
              ]}
            >
              <View style={styles.breakdownTopLine}>
                <View style={styles.champWrapSmall}>
                  <CdnImage
                    source={service.getChampionIconUrl(p.championId ?? 0)}
                    size={38}
                    borderRadius={7}
                    alt={service.getChampion(p.championId ?? 0)?.name ?? "Champion"}
                  />
                  <View style={styles.champLevelPillSmall}>
                    <Text style={styles.champLevelTextSmall}>
                      {p?.stats?.champLevel ?? 1}
                    </Text>
                  </View>
                </View>

                <View style={styles.spellRuneMiniCol}>
                  <View style={styles.miniIconPair}>
                    <CdnImage
                      source={service.getSummonerSpellIconUrl(p.spell1Id ?? 4)}
                      size={17}
                      borderRadius={3}
                    />
                    <CdnImage
                      source={service.getRuneIconUrl(p?.stats?.perk0 ?? 8000)}
                      size={17}
                      borderRadius={9}
                    />
                  </View>
                  <View style={styles.miniIconPair}>
                    <CdnImage
                      source={service.getSummonerSpellIconUrl(p.spell2Id ?? 14)}
                      size={17}
                      borderRadius={3}
                    />
                    <CdnImage
                      source={service.getRuneIconUrl(p?.stats?.perkSubStyle ?? 8100)}
                      size={17}
                      borderRadius={9}
                    />
                  </View>
                </View>

                <View style={styles.breakdownNameCol}>
                  <Text
                    style={[
                      styles.breakdownPlayerName,
                      isMe && styles.breakdownPlayerNameLocal,
                    ]}
                    numberOfLines={1}
                  >
                    {resolveParticipantName(p, game)}
                    {isMe ? " (You)" : ""}
                  </Text>
                  <Text style={styles.breakdownSubStats}>
                    {cs} CS • {formatDamage(dmg)} DMG •{" "}
                    {(Math.round(gold / 100) / 10).toFixed(1)}k G
                  </Text>
                </View>

                <View style={styles.breakdownKdaCol}>
                  <Text style={styles.breakdownKdaNumbers}>
                    {kills}/
                    <Text style={styles.deathsText}>{deaths}</Text>/
                    {assists}
                  </Text>
                  <Text style={[styles.breakdownKdaRatio, { color: kdaColor }]}>
                    {formatKdaRatio(kills, deaths, assists)}
                  </Text>
                </View>
              </View>

              <View style={styles.breakdownBottomLine}>
                {renderItemSlots(p?.stats, 22)}
                <View style={styles.dmgBarWrap}>
                  <View style={styles.dmgBarTrack}>
                    <View
                      style={[
                        styles.dmgBarFill,
                        {
                          width: `${dmgRatio}%`,
                          backgroundColor: isBlue ? HEXTECH.cyan : HEXTECH.crimson,
                        },
                      ]}
                    />
                  </View>
                </View>
              </View>
            </View>
          );
        })}
      </View>
    );
  };

  const riotName = summoner?.gameName || summoner?.displayName || "Summoner";
  const riotTag = summoner?.tagLine ? `#${summoner.tagLine}` : "";
  const summonerLevel = summoner?.summonerLevel ?? 1;
  const profileIconId = summoner?.profileIconId ?? 29;
  const overallKdaColor = getKdaColor(
    analytics.avgKills,
    analytics.avgDeaths,
    analytics.avgAssists
  );
  const overallWrColor = getWinrateColor(analytics.winrate, analytics.totalGames);

  const activeParticipants = activeGame?.participants ?? [];
  const blueTeam = activeParticipants.filter((p) => p?.teamId === 100);
  const redTeam = activeParticipants.filter((p) => p?.teamId === 200);
  const maxMatchDamage = activeParticipants.length
    ? Math.max(
        1,
        ...activeParticipants.map(
          (p) => p?.stats?.totalDamageDealtToChampions ?? 0
        )
      )
    : 1;

  const playCtaTitle =
    gameflowPhase === "Matchmaking"
      ? "IN QUEUE"
      : lobby !== null
        ? "OPEN LOBBY"
        : "PLAY";
  const playCtaSubtitle =
    gameflowPhase === "Matchmaking"
      ? "Matchmaking active — tap to view lobby"
      : lobby !== null
        ? "Return to your active lobby & party"
        : "Summoner's Rift, ARAM, Practice Tool & Custom";

  return (
    <View style={styles.root} testID="profile-screen">
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
      >
        {/* 0. League Client PLAY Hero Shortcut */}
        <Pressable
          testID="profile-play-shortcut-btn"
          accessibilityRole="button"
          accessibilityLabel={playCtaTitle}
          onPress={() => setActiveTab("play")}
          style={({ pressed }: { pressed: boolean }) => [
            styles.playHeroBtn,
            pressed && styles.playHeroBtnPressed,
          ]}
        >
          <View style={styles.playHeroIconRing}>
            <Play size={22} color={HEXTECH.bg} fill={HEXTECH.bg} />
          </View>
          <View style={styles.playHeroTextCol}>
            <Text style={styles.playHeroTitle}>{playCtaTitle}</Text>
            <Text style={styles.playHeroSubtitle} numberOfLines={1}>
              {playCtaSubtitle}
            </Text>
          </View>
          <View style={styles.playHeroChevronWrap}>
            <ChevronRight size={20} color={HEXTECH.goldLight} />
          </View>
        </Pressable>

        {/* 1. Summoner Banner */}
        <View style={styles.summonerCard}>
          {summoner ? (
            <View style={styles.summonerTopRow}>
              <View style={styles.avatarContainer}>
                <View style={styles.avatarRing}>
                  <CdnImage
                    source={service.getProfileIconUrl(profileIconId)}
                    size={64}
                    borderRadius={32}
                    alt={`${riotName} profile icon`}
                  />
                </View>
                <View style={styles.levelBadge}>
                  <Text style={styles.levelBadgeText}>{summonerLevel}</Text>
                </View>
              </View>

              <View style={styles.summonerIdentity}>
                <View style={styles.riotIdRow}>
                  <Text style={styles.gameNameText} numberOfLines={1}>
                    {riotName}
                  </Text>
                  {riotTag ? (
                    <Text style={styles.tagLineText}>{riotTag}</Text>
                  ) : null}
                </View>

                {/* Live / Offline Cached Sync Status Pill */}
                <View style={styles.syncRow}>
                  {lcuConnected ? (
                    <View style={styles.livePill} testID="profile-live-pill">
                      <View style={styles.liveDot} />
                      <Text style={styles.livePillText}>Live</Text>
                    </View>
                  ) : lastSyncedAt ? (
                    <View
                      style={styles.cachedPill}
                      testID="profile-last-synced"
                    >
                      <Clock size={11} color={HEXTECH.textSecondary} />
                      <Text style={styles.cachedPillText}>
                        Last synced {formatRelativeTime(lastSyncedAt)}
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.cachedPill}>
                      <Clock size={11} color={HEXTECH.textMuted} />
                      <Text style={styles.cachedPillText}>Offline</Text>
                    </View>
                  )}
                </View>
              </View>

              <Pressable
                onPress={() => void handleRefresh()}
                disabled={refreshing}
                style={({ pressed }: { pressed: boolean }) => [
                  styles.refreshBtn,
                  pressed && styles.pressedOpacity,
                ]}
                testID="profile-refresh-btn"
                accessibilityRole="button"
                accessibilityLabel="Refresh summoner profile"
              >
                {refreshing ? (
                  <ActivityIndicator size="small" color={HEXTECH.gold} />
                ) : (
                  <RefreshCw size={17} color={HEXTECH.gold} />
                )}
              </Pressable>
            </View>
          ) : (
            <View style={styles.emptySummonerState}>
              <Shield size={28} color={HEXTECH.textMuted} />
              <Text style={styles.emptyTitle}>Waiting for Summoner Profile</Text>
              <Text style={styles.emptySubtitle}>
                Open League of Legends on your PC to sync your profile and match history.
              </Text>
              <Pressable
                onPress={() => void handleRefresh()}
                style={({ pressed }: { pressed: boolean }) => [
                  styles.emptyRefreshBtn,
                  pressed && styles.pressedOpacity,
                ]}
              >
                <RefreshCw size={16} color={HEXTECH.bg} />
                <Text style={styles.emptyRefreshText}>Refresh</Text>
              </Pressable>
            </View>
          )}
        </View>

        {/* 2. Ranked Solo/Duo & Ranked Flex Cards */}
        <View style={styles.rankedRow}>
          {renderRankedCard("RANKED SOLO / DUO", soloEntry)}
          {renderRankedCard("RANKED FLEX 5v5", flexEntry)}
        </View>

        {/* 3. Compact Recent Performance Strip */}
        <View style={styles.analyticsCard} testID="profile-analytics-card">
          <View style={styles.sectionHeader}>
            <BarChart3 size={16} color={HEXTECH.gold} />
            <Text style={styles.sectionTitle}>
              RECENT ({analytics.totalGames} GAMES)
            </Text>
            {analytics.totalGames > 0 ? (
              <Text style={styles.wlCompactText}>
                <Text style={{ color: HEXTECH.cyan }}>{analytics.wins}W</Text>{" "}
                <Text style={{ color: HEXTECH.crimson }}>{analytics.losses}L</Text>
              </Text>
            ) : null}
          </View>

          {analytics.totalGames > 0 ? (
            <View style={styles.perfStripRow}>
              {/* Winrate */}
              <View style={styles.perfMetricCol}>
                <Text style={styles.perfLabel}>WINRATE</Text>
                <Text style={[styles.perfBigVal, { color: overallWrColor }]}>
                  {analytics.winrate}%
                </Text>
              </View>

              <View style={styles.perfDivider} />

              {/* Avg KDA */}
              <View style={styles.perfMetricCol}>
                <Text style={styles.perfLabel}>AVG KDA</Text>
                <Text style={styles.perfKdaVal}>
                  {analytics.avgKills.toFixed(1)}/
                  <Text style={styles.deathsText}>
                    {analytics.avgDeaths.toFixed(1)}
                  </Text>
                  /{analytics.avgAssists.toFixed(1)}
                </Text>
                <Text style={[styles.perfKdaSub, { color: overallKdaColor }]}>
                  {formatKdaRatio(
                    analytics.avgKills,
                    analytics.avgDeaths,
                    analytics.avgAssists
                  )}
                </Text>
              </View>

              <View style={styles.perfDivider} />

              {/* Top 3 Champions */}
              <View style={styles.perfTopChampsCol}>
                <Text style={styles.perfLabel}>TOP CHAMPS</Text>
                <View style={styles.topChampIconsRow}>
                  {analytics.topChampions.map((champ) => {
                    const meta = service.getChampion(champ.championId);
                    return (
                      <View
                        key={`top-champ-${champ.championId}`}
                        style={styles.topChampIconWrap}
                      >
                        <CdnImage
                          source={service.getChampionIconUrl(champ.championId)}
                          size={34}
                          borderRadius={17}
                          alt={meta?.name ?? `Champion ${champ.championId}`}
                        />
                        <Text style={styles.topChampMiniWr}>
                          {champ.winrate}%
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            </View>
          ) : (
            <Text style={styles.emptySubtitle}>
              Play matches or refresh to view your recent performance summary.
            </Text>
          )}
        </View>

        {/* 4. Clean Match History Cards */}
        <View style={styles.historySection}>
          <View style={styles.sectionHeader}>
            <Swords size={16} color={HEXTECH.cyan} />
            <Text style={styles.sectionTitle}>MATCH HISTORY</Text>
            <Text style={styles.sectionCount}>
              {recentGames.length} {recentGames.length === 1 ? "Game" : "Games"}
            </Text>
          </View>

          {recentGames.length === 0 ? (
            <View style={styles.emptyHistoryBox}>
              <Award size={26} color={HEXTECH.textMuted} />
              <Text style={styles.emptyTitle}>No Recent Matches</Text>
              <Text style={styles.emptySubtitle}>
                Your match history will appear here once League syncs.
              </Text>
            </View>
          ) : (
            <View style={styles.matchList}>
              {recentGames.map((game) => {
                const me = findLocalParticipant(game, summoner);
                if (!me) return null;

                const stats = me.stats;
                const kills = stats?.kills ?? 0;
                const deaths = stats?.deaths ?? 0;
                const assists = stats?.assists ?? 0;
                const isWin = Boolean(stats?.win);
                const accentColor = isWin ? HEXTECH.cyan : HEXTECH.crimson;
                const queueName = resolveQueueName(
                  game.queueId ?? 0,
                  queues,
                  game.gameMode
                );
                const kdaColor = getKdaColor(kills, deaths, assists);
                const champMeta = service.getChampion(me.championId ?? 0);

                return (
                  <Pressable
                    key={`match-${game.gameId}`}
                    onPress={() => handleOpenMatch(game.gameId)}
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.matchCard,
                      pressed && styles.matchCardPressed,
                    ]}
                    testID={`match-card-${game.gameId}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${isWin ? "Victory" : "Defeat"} as ${
                      champMeta?.name ?? "Champion"
                    } in ${queueName}`}
                  >
                    {/* Crisp Victory / Defeat Bar */}
                    <View
                      style={[
                        styles.matchResultBar,
                        { backgroundColor: accentColor },
                      ]}
                    />

                    <View style={styles.matchCardBody}>
                      {/* Top Meta Line */}
                      <View style={styles.matchMetaTop}>
                        <View style={styles.matchMetaLeft}>
                          <Text
                            style={[styles.matchResultLabel, { color: accentColor }]}
                          >
                            {isWin ? "VICTORY" : "DEFEAT"}
                          </Text>
                          <Text style={styles.matchQueueLabel} numberOfLines={1}>
                            • {queueName}
                          </Text>
                        </View>
                        <Text style={styles.matchTimeLabel}>
                          {formatDuration(game.gameDuration)}
                          {game.gameCreation
                            ? ` • ${formatRelativeTime(game.gameCreation)}`
                            : ""}
                        </Text>
                      </View>

                      {/* Main Row: Champ + Spells/Runes + KDA */}
                      <View style={styles.matchMainRow}>
                        <View style={styles.champWrap}>
                          <CdnImage
                            source={service.getChampionIconUrl(me.championId ?? 0)}
                            size={48}
                            borderRadius={RADIUS.md}
                            alt={champMeta?.name ?? `Champion ${me.championId ?? 0}`}
                          />
                          <View style={styles.champLevelPill}>
                            <Text style={styles.champLevelText}>
                              {stats?.champLevel ?? 1}
                            </Text>
                          </View>
                        </View>

                        <View style={styles.spellsRunesGrid}>
                          <View style={styles.iconColumn}>
                            <CdnImage
                              source={service.getSummonerSpellIconUrl(me.spell1Id ?? 4)}
                              size={21}
                              borderRadius={4}
                              alt="Summoner Spell 1"
                            />
                            <CdnImage
                              source={service.getSummonerSpellIconUrl(me.spell2Id ?? 14)}
                              size={21}
                              borderRadius={4}
                              alt="Summoner Spell 2"
                            />
                          </View>
                          <View style={styles.iconColumn}>
                            <View style={styles.runeIconBg}>
                              <CdnImage
                                source={service.getRuneIconUrl(stats?.perk0 ?? 8000)}
                                size={19}
                                borderRadius={10}
                                alt="Keystone Rune"
                              />
                            </View>
                            <View style={styles.runeIconBg}>
                              <CdnImage
                                source={service.getRuneIconUrl(
                                  stats?.perkSubStyle ?? 8100
                                )}
                                size={17}
                                borderRadius={9}
                                alt="Secondary Rune Tree"
                              />
                            </View>
                          </View>
                        </View>

                        <View style={styles.matchKdaBlock}>
                          <Text style={styles.matchKdaMain}>
                            {kills} /{" "}
                            <Text style={styles.deathsText}>{deaths}</Text> /{" "}
                            {assists}
                          </Text>
                          <Text style={[styles.matchKdaRatioText, { color: kdaColor }]}>
                            {formatKdaRatio(kills, deaths, assists)} KDA
                          </Text>
                        </View>
                      </View>

                      {/* Bottom Row: Compact 6+1 Items */}
                      <View style={styles.matchBottomRow}>
                        {renderItemSlots(stats, 25)}
                        <Text style={styles.tapDetailHint}>Details ›</Text>
                      </View>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>

      {/* 10-Player Match Breakdown BottomSheet */}
      <BottomSheet
        visible={activeGameId !== null}
        onClose={handleCloseMatch}
        title={
          activeGame
            ? resolveQueueName(
                activeGame.queueId ?? 0,
                queues,
                activeGame.gameMode
              )
            : "Match Breakdown"
        }
        subtitle={
          activeGame
            ? `${formatDuration(activeGame.gameDuration)} • ${formatRelativeTime(
                activeGame.gameCreation
              )}`
            : "Loading scoreboard..."
        }
        maxHeightRatio={0.86}
        testID="match-breakdown-sheet"
      >
        {loadingMatchDetail &&
        (!activeGame || (activeGame.participants?.length ?? 0) <= 1) ? (
          <View style={styles.sheetLoading}>
            <ActivityIndicator size="large" color={HEXTECH.gold} />
            <Text style={styles.sheetLoadingText}>
              Loading 10-player scoreboard...
            </Text>
          </View>
        ) : activeGame ? (
          <View style={styles.breakdownContent}>
            {blueTeam.length > 0
              ? renderBreakdownTeam(100, blueTeam, activeGame, maxMatchDamage)
              : null}
            {redTeam.length > 0
              ? renderBreakdownTeam(200, redTeam, activeGame, maxMatchDamage)
              : null}
            {blueTeam.length === 0 && redTeam.length === 0 ? (
              <Text style={styles.emptySubtitle}>
                Full participant details are unavailable for this match.
              </Text>
            ) : null}
          </View>
        ) : null}
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "transparent",
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 36,
    gap: 14,
    maxWidth: 680,
    width: "100%",
    alignSelf: "center",
  },
  playHeroBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: "rgba(10, 38, 60, 0.94)",
    borderRadius: RADIUS.lg,
    borderWidth: 1.5,
    borderColor: HEXTECH.gold,
    paddingVertical: 13,
    paddingHorizontal: 15,
    minHeight: 68,
  },
  playHeroBtnPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.99 }],
  },
  playHeroIconRing: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: HEXTECH.cyan,
    borderWidth: 2,
    borderColor: HEXTECH.goldLight,
    alignItems: "center",
    justifyContent: "center",
  },
  playHeroTextCol: {
    flex: 1,
    gap: 2,
  },
  playHeroTitle: {
    color: HEXTECH.goldLight,
    fontFamily: FONTS.display,
    fontSize: 20,
    fontWeight: "800",
    letterSpacing: 1.6,
  },
  playHeroSubtitle: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
    fontWeight: "600",
  },
  playHeroChevronWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(200, 170, 110, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(200, 170, 110, 0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  summonerCard: {
    backgroundColor: TINT.cardGlass,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    borderRadius: RADIUS.lg,
    padding: 15,
  },
  summonerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  avatarContainer: {
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: 8,
  },
  avatarRing: {
    padding: 2,
    borderRadius: 36,
    borderWidth: 2,
    borderColor: HEXTECH.gold,
    backgroundColor: HEXTECH.bg,
  },
  levelBadge: {
    position: "absolute",
    bottom: 0,
    backgroundColor: HEXTECH.bg,
    borderWidth: 1,
    borderColor: HEXTECH.gold,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 1,
  },
  levelBadgeText: {
    color: HEXTECH.gold,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  summonerIdentity: {
    flex: 1,
    gap: 6,
  },
  riotIdRow: {
    flexDirection: "row",
    alignItems: "baseline",
    flexWrap: "wrap",
    gap: 6,
  },
  gameNameText: {
    color: HEXTECH.goldLight,
    fontFamily: FONTS.display,
    fontSize: 20,
    fontWeight: "800",
  },
  tagLineText: {
    color: HEXTECH.textSecondary,
    fontSize: 14,
    fontWeight: "600",
  },
  syncRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
    backgroundColor: TINT.greenSoft,
    borderWidth: 1,
    borderColor: "rgba(34, 197, 94, 0.4)",
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: HEXTECH.green,
  },
  livePillText: {
    color: HEXTECH.green,
    fontSize: 11,
    fontWeight: "800",
  },
  cachedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
    backgroundColor: TINT.elevatedGlass,
    borderWidth: 1,
    borderColor: HEXTECH.border,
  },
  cachedPillText: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "600",
  },
  refreshBtn: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.md,
    backgroundColor: TINT.elevatedGlass,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    alignItems: "center",
    justifyContent: "center",
  },
  emptySummonerState: {
    alignItems: "center",
    paddingVertical: 14,
    gap: 8,
  },
  emptyTitle: {
    color: HEXTECH.goldLight,
    fontSize: 15,
    fontWeight: "700",
  },
  emptySubtitle: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
    textAlign: "center",
    lineHeight: 18,
  },
  emptyRefreshBtn: {
    marginTop: 6,
    minHeight: TOUCH_TARGET.min,
    paddingHorizontal: 18,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.gold,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  emptyRefreshText: {
    color: HEXTECH.bg,
    fontSize: 13,
    fontWeight: "800",
  },
  rankedRow: {
    flexDirection: "row",
    gap: 10,
  },
  rankedCard: {
    flex: 1,
    backgroundColor: TINT.cardGlass,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.lg,
    padding: 13,
    gap: 10,
  },
  rankedQueueTitle: {
    color: HEXTECH.textSecondary,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.1,
  },
  rankedBodyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  rankedInfoCol: {
    flex: 1,
    gap: 2,
  },
  rankedTierText: {
    color: HEXTECH.goldLight,
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  rankedLpText: {
    color: HEXTECH.gold,
    fontSize: 13,
    fontWeight: "800",
  },
  rankedRecordText: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "600",
  },
  barTrack: {
    height: 4,
    borderRadius: RADIUS.pill,
    backgroundColor: TINT.bgSlot,
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    borderRadius: RADIUS.pill,
  },
  analyticsCard: {
    backgroundColor: TINT.cardGlass,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.lg,
    padding: 14,
    gap: 12,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sectionTitle: {
    flex: 1,
    color: HEXTECH.goldLight,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1.1,
  },
  sectionCount: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
    fontWeight: "600",
  },
  wlCompactText: {
    fontSize: 12,
    fontWeight: "800",
  },
  perfStripRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  perfMetricCol: {
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    minWidth: 74,
  },
  perfLabel: {
    color: HEXTECH.textMuted,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.9,
  },
  perfBigVal: {
    fontSize: 22,
    fontWeight: "900",
  },
  perfKdaVal: {
    color: HEXTECH.goldLight,
    fontSize: 14,
    fontWeight: "800",
  },
  perfKdaSub: {
    fontSize: 11,
    fontWeight: "800",
  },
  perfDivider: {
    width: 1,
    height: 42,
    backgroundColor: HEXTECH.border,
  },
  perfTopChampsCol: {
    flex: 1,
    alignItems: "center",
    gap: 5,
  },
  topChampIconsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  topChampIconWrap: {
    alignItems: "center",
    gap: 2,
  },
  topChampMiniWr: {
    color: HEXTECH.textSecondary,
    fontSize: 10,
    fontWeight: "700",
  },
  deathsText: {
    color: HEXTECH.crimson,
  },
  historySection: {
    gap: 10,
  },
  emptyHistoryBox: {
    backgroundColor: TINT.cardGlass,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.lg,
    padding: 24,
    alignItems: "center",
    gap: 8,
  },
  matchList: {
    gap: 10,
  },
  matchCard: {
    flexDirection: "row",
    backgroundColor: TINT.cardGlass,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.md,
    overflow: "hidden",
  },
  matchCardPressed: {
    opacity: 0.82,
    borderColor: HEXTECH.borderGold,
  },
  matchResultBar: {
    width: 5,
  },
  matchCardBody: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 9,
  },
  matchMetaTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  matchMetaLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
  },
  matchResultLabel: {
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  matchQueueLabel: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "600",
    flexShrink: 1,
  },
  matchTimeLabel: {
    color: HEXTECH.textMuted,
    fontSize: 11,
    fontWeight: "600",
  },
  matchMainRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  champWrap: {
    position: "relative",
  },
  champLevelPill: {
    position: "absolute",
    right: -3,
    bottom: -3,
    minWidth: 19,
    height: 17,
    paddingHorizontal: 4,
    borderRadius: RADIUS.pill,
    backgroundColor: HEXTECH.bg,
    borderWidth: 1,
    borderColor: HEXTECH.gold,
    alignItems: "center",
    justifyContent: "center",
  },
  champLevelText: {
    color: HEXTECH.goldLight,
    fontSize: 9,
    fontWeight: "800",
  },
  spellsRunesGrid: {
    flexDirection: "row",
    gap: 4,
  },
  iconColumn: {
    gap: 4,
    justifyContent: "center",
  },
  runeIconBg: {
    width: 21,
    height: 21,
    borderRadius: 11,
    backgroundColor: TINT.bgSlot,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    alignItems: "center",
    justifyContent: "center",
  },
  matchKdaBlock: {
    flex: 1,
    alignItems: "flex-end",
    gap: 2,
  },
  matchKdaMain: {
    color: HEXTECH.goldLight,
    fontSize: 16,
    fontWeight: "800",
  },
  matchKdaRatioText: {
    fontSize: 11,
    fontWeight: "700",
  },
  matchBottomRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  itemsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  itemSlot: {
    backgroundColor: TINT.bgSlot,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  trinketSlot: {
    borderColor: HEXTECH.borderGold,
    marginLeft: 2,
  },
  tapDetailHint: {
    color: HEXTECH.gold,
    fontSize: 11,
    fontWeight: "700",
  },
  sheetLoading: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 40,
    gap: 12,
  },
  sheetLoadingText: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    fontWeight: "600",
  },
  breakdownContent: {
    gap: 14,
    paddingBottom: 20,
  },
  breakdownTeamBlock: {
    gap: 6,
  },
  breakdownTeamHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderLeftWidth: 4,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  breakdownTeamTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  breakdownTeamName: {
    color: HEXTECH.goldLight,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
  },
  breakdownResultTag: {
    fontSize: 11,
    fontWeight: "900",
  },
  breakdownTeamKda: {
    color: HEXTECH.text,
    fontSize: 12,
    fontWeight: "700",
  },
  breakdownPlayerRow: {
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.md,
    padding: 9,
    gap: 7,
  },
  breakdownPlayerRowLocal: {
    borderColor: HEXTECH.gold,
    backgroundColor: TINT.goldSoft,
  },
  breakdownTopLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  champWrapSmall: {
    position: "relative",
  },
  champLevelPillSmall: {
    position: "absolute",
    right: -3,
    bottom: -3,
    minWidth: 16,
    height: 15,
    paddingHorizontal: 3,
    borderRadius: RADIUS.pill,
    backgroundColor: HEXTECH.bg,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    alignItems: "center",
    justifyContent: "center",
  },
  champLevelTextSmall: {
    color: HEXTECH.goldLight,
    fontSize: 9,
    fontWeight: "800",
  },
  spellRuneMiniCol: {
    gap: 3,
  },
  miniIconPair: {
    flexDirection: "row",
    gap: 3,
  },
  breakdownNameCol: {
    flex: 1,
    gap: 2,
  },
  breakdownPlayerName: {
    color: HEXTECH.goldLight,
    fontSize: 12,
    fontWeight: "700",
  },
  breakdownPlayerNameLocal: {
    color: HEXTECH.gold,
  },
  breakdownSubStats: {
    color: HEXTECH.textSecondary,
    fontSize: 10,
    fontWeight: "600",
  },
  breakdownKdaCol: {
    alignItems: "flex-end",
    gap: 1,
  },
  breakdownKdaNumbers: {
    color: HEXTECH.goldLight,
    fontSize: 12,
    fontWeight: "800",
  },
  breakdownKdaRatio: {
    fontSize: 10,
    fontWeight: "700",
  },
  breakdownBottomLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  dmgBarWrap: {
    flex: 1,
    maxWidth: 96,
  },
  dmgBarTrack: {
    height: 5,
    borderRadius: RADIUS.pill,
    backgroundColor: TINT.bgSlot,
    overflow: "hidden",
  },
  dmgBarFill: {
    height: "100%",
    borderRadius: RADIUS.pill,
  },
  pressedOpacity: {
    opacity: 0.75,
  },
});

export default ProfileScreen;
