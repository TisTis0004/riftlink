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
  Clock,
  Crosshair,
  Eye,
  Flame,
  RefreshCw,
  Shield,
  Swords,
  Trophy,
} from "lucide-react";
import type {
  GameQueue,
  MatchHistoryGame,
  MatchParticipant,
  RankedQueueEntry,
  SummonerProfile,
} from "@riftlink/shared";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";
import { useRiftStore } from "../state/store";
import { useAssetsStore } from "../state/assets-store";
import { CdnImage } from "../components/CdnImage";
import { BottomSheet } from "../components/BottomSheet";

const TINT = {
  bgSlot: "#050E1B",
  goldSoft: "rgba(200, 170, 110, 0.14)",
  blueTeam: "#3B82F6",
  blueTeamSoft: "rgba(59, 130, 246, 0.14)",
  crimsonSoft: "rgba(232, 64, 87, 0.14)",
} as const;

const FALLBACK_QUEUE_NAMES: Record<number, string> = {
  400: "Normal Draft",
  420: "Ranked Solo/Duo",
  430: "Normal Blind",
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

function resolveQueueName(queueId: number, queues: GameQueue[], gameMode?: string): string {
  const fromCatalog = queues.find((q) => q.id === queueId);
  if (fromCatalog) {
    return fromCatalog.shortName || fromCatalog.name;
  }
  if (FALLBACK_QUEUE_NAMES[queueId]) {
    return FALLBACK_QUEUE_NAMES[queueId];
  }
  return gameMode || `Queue ${queueId}`;
}

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}m ${secs.toString().padStart(2, "0")}s`;
}

function formatRelativeTime(timestampMs: number): string {
  if (!timestampMs || !Number.isFinite(timestampMs)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return "Just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

function formatDamage(dmg: number): string {
  if (!Number.isFinite(dmg) || dmg <= 0) return "0";
  if (dmg >= 1000) {
    return `${(dmg / 1000).toFixed(1)}k`;
  }
  return String(Math.round(dmg));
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
  if (participant.gameName) {
    return participant.tagLine
      ? `${participant.gameName} #${participant.tagLine}`
      : participant.gameName;
  }
  if (participant.summonerName) {
    return participant.summonerName;
  }
  const identity = game.participantIdentities?.find(
    (id) => id.participantId === participant.participantId
  );
  if (identity?.player.gameName) {
    return identity.player.tagLine
      ? `${identity.player.gameName} #${identity.player.tagLine}`
      : identity.player.gameName;
  }
  return identity?.player.summonerName || `Player ${participant.participantId}`;
}

function findLocalParticipant(
  game: MatchHistoryGame,
  summoner: SummonerProfile | null
): MatchParticipant | null {
  if (!game.participants || game.participants.length === 0) return null;
  if (!summoner) return game.participants[0];

  const byDirectPuuid = game.participants.find(
    (p) => p.puuid && p.puuid === summoner.puuid
  );
  if (byDirectPuuid) return byDirectPuuid;

  if (game.participantIdentities && game.participantIdentities.length > 0) {
    const matchedIdentity = game.participantIdentities.find(
      (id) =>
        (id.player.puuid && id.player.puuid === summoner.puuid) ||
        (id.player.summonerId && id.player.summonerId === summoner.summonerId) ||
        (id.player.gameName &&
          id.player.gameName.toLowerCase() === summoner.gameName.toLowerCase())
    );
    if (matchedIdentity) {
      const found = game.participants.find(
        (p) => p.participantId === matchedIdentity.participantId
      );
      if (found) return found;
    }
  }

  const byName = game.participants.find(
    (p) =>
      (p.gameName && p.gameName.toLowerCase() === summoner.gameName.toLowerCase()) ||
      (p.summonerName &&
        p.summonerName.toLowerCase() === summoner.displayName.toLowerCase())
  );
  return byName ?? game.participants[0];
}

function isLocalParticipant(
  participant: MatchParticipant,
  game: MatchHistoryGame,
  summoner: SummonerProfile | null
): boolean {
  if (!summoner) return false;
  if (participant.puuid && participant.puuid === summoner.puuid) return true;
  const identity = game.participantIdentities?.find(
    (id) => id.participantId === participant.participantId
  );
  if (identity?.player.puuid && identity.player.puuid === summoner.puuid) return true;
  if (
    identity?.player.summonerId &&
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
  const fromList = ranked?.queues?.find((q) => q.queueType === queueKey);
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
  avgCsPerMin: number;
  avgDamage: number;
  avgVision: number;
  topChampions: TopChampionSummary[];
}

export function ProfileScreen(): React.JSX.Element {
  const summoner = useRiftStore((s) => s.summoner);
  const ranked = useRiftStore((s) => s.ranked);
  const matchHistory = useRiftStore((s) => s.matchHistory);
  const queues = useRiftStore((s) => s.queues);
  const selectedMatchDetail = useRiftStore((s) => s.selectedMatchDetail);
  const loadingMatchDetail = useRiftStore((s) => s.loadingMatchDetail);
  const resyncFullState = useRiftStore((s) => s.resyncFullState);
  const loadMatchDetails = useRiftStore((s) => s.loadMatchDetails);
  const clearMatchDetails = useRiftStore((s) => s.clearMatchDetails);

  const service = useAssetsStore((s) => s.service);

  const [refreshing, setRefreshing] = useState(false);
  const [activeGameId, setActiveGameId] = useState<number | null>(null);

  const recentGames = useMemo(
    () => (matchHistory ?? []).slice(0, 20),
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
    let totalCsPerMin = 0;
    let totalDamage = 0;
    let totalVision = 0;

    for (const game of recentGames) {
      const me = findLocalParticipant(game, summoner);
      if (!me) continue;

      totalGames++;
      if (me.stats.win) wins++;
      kills += me.stats.kills;
      deaths += me.stats.deaths;
      assists += me.stats.assists;
      const cs =
        (me.stats.totalMinionsKilled || 0) + (me.stats.neutralMinionsKilled || 0);
      const mins = Math.max(1, (game.gameDuration || 60) / 60);
      totalCsPerMin += cs / mins;
      totalDamage += me.stats.totalDamageDealtToChampions || 0;
      totalVision += me.stats.visionScore || 0;

      const existing = champBuckets.get(me.championId);
      if (existing) {
        existing.games += 1;
        existing.wins += me.stats.win ? 1 : 0;
        existing.kills += me.stats.kills;
        existing.deaths += me.stats.deaths;
        existing.assists += me.stats.assists;
        existing.winrate = Math.round((existing.wins / existing.games) * 100);
      } else {
        champBuckets.set(me.championId, {
          championId: me.championId,
          games: 1,
          wins: me.stats.win ? 1 : 0,
          kills: me.stats.kills,
          deaths: me.stats.deaths,
          assists: me.stats.assists,
          winrate: me.stats.win ? 100 : 0,
        });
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
      avgCsPerMin: totalCsPerMin / divisor,
      avgDamage: totalDamage / divisor,
      avgVision: totalVision / divisor,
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

  const renderItemSlots = (stats: MatchParticipant["stats"], slotSize: number) => {
    const mainItems = [
      stats.item0,
      stats.item1,
      stats.item2,
      stats.item3,
      stats.item4,
      stats.item5,
    ];
    const trinket = stats.item6;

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
    const total = entry.wins + entry.losses;
    const winrate = total > 0 ? Math.round((entry.wins / total) * 100) : 0;
    const wrColor = getWinrateColor(winrate, total);
    const tierUpper = entry.tier.toUpperCase();
    const showDivision =
      !APEX_TIERS.has(tierUpper) &&
      entry.division &&
      entry.division.toUpperCase() !== "NA";
    const rankLabel = showDivision ? `${tierUpper} ${entry.division}` : tierUpper;

    return (
      <View style={styles.rankedCard} key={entry.queueType}>
        <Text style={styles.rankedQueueTitle}>{title}</Text>
        <View style={styles.rankedBodyRow}>
          <CdnImage
            source={service.getRankEmblemUrl(entry.tier)}
            size={54}
            borderRadius={8}
            resizeMode="contain"
            alt={`${rankLabel} emblem`}
          />
          <View style={styles.rankedInfoCol}>
            <Text style={styles.rankedTierText} numberOfLines={1}>
              {rankLabel}
            </Text>
            <Text style={styles.rankedLpText}>
              {tierUpper === "UNRANKED" ? "No Placements" : `${entry.leaguePoints} LP`}
            </Text>
            <Text style={styles.rankedRecordText}>
              {entry.wins}W {entry.losses}L
            </Text>
          </View>
        </View>
        <View style={styles.wrBarSection}>
          <View style={styles.wrLabelRow}>
            <Text style={styles.wrCaption}>Winrate</Text>
            <Text style={[styles.wrValue, { color: wrColor }]}>
              {total > 0 ? `${winrate}%` : "—"}
            </Text>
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
    const teamWon = participants[0]?.stats.win ?? false;
    const totalKills = participants.reduce((acc, p) => acc + p.stats.kills, 0);
    const totalDeaths = participants.reduce((acc, p) => acc + p.stats.deaths, 0);
    const totalAssists = participants.reduce((acc, p) => acc + p.stats.assists, 0);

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
          const cs =
            (p.stats.totalMinionsKilled || 0) + (p.stats.neutralMinionsKilled || 0);
          const dmgRatio =
            maxDamage > 0
              ? Math.min(
                  100,
                  Math.round((p.stats.totalDamageDealtToChampions / maxDamage) * 100)
                )
              : 0;
          const kdaColor = getKdaColor(p.stats.kills, p.stats.deaths, p.stats.assists);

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
                    source={service.getChampionIconUrl(p.championId)}
                    size={38}
                    borderRadius={7}
                    alt={service.getChampion(p.championId)?.name ?? "Champion"}
                  />
                  <View style={styles.champLevelPillSmall}>
                    <Text style={styles.champLevelTextSmall}>{p.stats.champLevel}</Text>
                  </View>
                </View>

                <View style={styles.spellRuneMiniCol}>
                  <View style={styles.miniIconPair}>
                    <CdnImage
                      source={service.getSummonerSpellIconUrl(p.spell1Id)}
                      size={17}
                      borderRadius={3}
                    />
                    <CdnImage
                      source={service.getRuneIconUrl(p.stats.perk0)}
                      size={17}
                      borderRadius={9}
                    />
                  </View>
                  <View style={styles.miniIconPair}>
                    <CdnImage
                      source={service.getSummonerSpellIconUrl(p.spell2Id)}
                      size={17}
                      borderRadius={3}
                    />
                    <CdnImage
                      source={service.getRuneIconUrl(p.stats.perkSubStyle)}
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
                    {cs} CS • {formatDamage(p.stats.totalDamageDealtToChampions)} DMG •{" "}
                    {Math.round((p.stats.goldEarned || 0) / 100) / 10}k G
                  </Text>
                </View>

                <View style={styles.breakdownKdaCol}>
                  <Text style={styles.breakdownKdaNumbers}>
                    {p.stats.kills}/
                    <Text style={styles.deathsText}>{p.stats.deaths}</Text>/
                    {p.stats.assists}
                  </Text>
                  <Text style={[styles.breakdownKdaRatio, { color: kdaColor }]}>
                    {formatKdaRatio(p.stats.kills, p.stats.deaths, p.stats.assists)}
                  </Text>
                </View>
              </View>

              <View style={styles.breakdownBottomLine}>
                {renderItemSlots(p.stats, 22)}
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

  const xpPercent = Math.min(
    100,
    Math.max(0, summoner?.percentCompleteForNextLevel ?? 0)
  );
  const riotName = summoner?.gameName || summoner?.displayName || "Summoner";
  const riotTag = summoner?.tagLine ? `#${summoner.tagLine}` : "";
  const overallKdaColor = getKdaColor(
    analytics.avgKills,
    analytics.avgDeaths,
    analytics.avgAssists
  );
  const overallWrColor = getWinrateColor(analytics.winrate, analytics.totalGames);

  const blueTeam = activeGame
    ? activeGame.participants.filter((p) => p.teamId === 100)
    : [];
  const redTeam = activeGame
    ? activeGame.participants.filter((p) => p.teamId === 200)
    : [];
  const maxMatchDamage = activeGame
    ? Math.max(
        1,
        ...activeGame.participants.map(
          (p) => p.stats.totalDamageDealtToChampions || 0
        )
      )
    : 1;

  return (
    <View style={styles.root} testID="profile-screen">
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Summoner Header Card */}
        <View style={styles.summonerCard}>
          {summoner ? (
            <View style={styles.summonerTopRow}>
              <View style={styles.avatarContainer}>
                <View style={styles.avatarRing}>
                  <CdnImage
                    source={service.getProfileIconUrl(summoner.profileIconId)}
                    size={68}
                    borderRadius={34}
                    alt={`${riotName} profile icon`}
                  />
                </View>
                <View style={styles.levelBadge}>
                  <Text style={styles.levelBadgeText}>
                    Lv. {summoner.summonerLevel}
                  </Text>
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

                <View style={styles.xpRow}>
                  <View style={styles.xpLabelRow}>
                    <Text style={styles.xpLabel}>Next Level Progress</Text>
                    <Text style={styles.xpPctText}>{Math.round(xpPercent)}%</Text>
                  </View>
                  <View style={styles.xpTrack}>
                    <View style={[styles.xpFill, { width: `${xpPercent}%` }]} />
                  </View>
                  <Text style={styles.xpDetailText}>
                    {summoner.xpSinceLastLevel.toLocaleString()} /{" "}
                    {summoner.xpUntilNextLevel.toLocaleString()} XP
                  </Text>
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
                  <RefreshCw size={18} color={HEXTECH.gold} />
                )}
              </Pressable>
            </View>
          ) : (
            <View style={styles.emptySummonerState}>
              <Shield size={28} color={HEXTECH.textMuted} />
              <Text style={styles.emptyTitle}>Waiting for Summoner Profile</Text>
              <Text style={styles.emptySubtitle}>
                Launch League of Legends on your Windows PC or tap refresh to resync.
              </Text>
              <Pressable
                onPress={() => void handleRefresh()}
                style={({ pressed }: { pressed: boolean }) => [
                  styles.emptyRefreshBtn,
                  pressed && styles.pressedOpacity,
                ]}
              >
                <RefreshCw size={16} color={HEXTECH.bg} />
                <Text style={styles.emptyRefreshText}>Refresh Profile</Text>
              </Pressable>
            </View>
          )}
        </View>

        {/* Ranked Cards Row: Solo/Duo & Ranked Flex */}
        <View style={styles.rankedRow}>
          {renderRankedCard("RANKED SOLO / DUO", soloEntry)}
          {renderRankedCard("RANKED FLEX 5v5", flexEntry)}
        </View>

        {/* OP.gg-Style Performance Analytics Card */}
        <View style={styles.analyticsCard} testID="profile-analytics-card">
          <View style={styles.sectionHeader}>
            <BarChart3 size={18} color={HEXTECH.gold} />
            <Text style={styles.sectionTitle}>
              RECENT PERFORMANCE ({analytics.totalGames} GAMES)
            </Text>
            {analytics.totalGames > 0 ? (
              <View style={styles.wlPill}>
                <Text style={styles.wlPillWin}>{analytics.wins}W</Text>
                <Text style={styles.wlPillSep}>/</Text>
                <Text style={styles.wlPillLoss}>{analytics.losses}L</Text>
              </View>
            ) : null}
          </View>

          {analytics.totalGames > 0 ? (
            <>
              {/* Winrate & KDA Summary Row */}
              <View style={styles.analyticsTopGrid}>
                <View style={styles.analyticsStatBox}>
                  <Text style={styles.analyticsBoxLabel}>WINRATE</Text>
                  <Text style={[styles.analyticsBigNum, { color: overallWrColor }]}>
                    {analytics.winrate}%
                  </Text>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barFill,
                        {
                          width: `${analytics.winrate}%`,
                          backgroundColor: overallWrColor,
                        },
                      ]}
                    />
                  </View>
                </View>

                <View style={styles.analyticsStatBox}>
                  <Text style={styles.analyticsBoxLabel}>AVG K / D / A</Text>
                  <Text style={styles.analyticsKdaAvg}>
                    {analytics.avgKills.toFixed(1)} /{" "}
                    <Text style={styles.deathsText}>
                      {analytics.avgDeaths.toFixed(1)}
                    </Text>{" "}
                    / {analytics.avgAssists.toFixed(1)}
                  </Text>
                  <Text
                    style={[styles.analyticsKdaRatio, { color: overallKdaColor }]}
                  >
                    {formatKdaRatio(
                      analytics.avgKills,
                      analytics.avgDeaths,
                      analytics.avgAssists
                    )}{" "}
                    KDA
                  </Text>
                </View>
              </View>

              {/* CS/min, Avg Damage, Avg Vision */}
              <View style={styles.microStatsRow}>
                <View style={styles.microStatPill}>
                  <Crosshair size={14} color={HEXTECH.cyan} />
                  <View>
                    <Text style={styles.microStatValue}>
                      {analytics.avgCsPerMin.toFixed(1)} /m
                    </Text>
                    <Text style={styles.microStatLabel}>Avg CS</Text>
                  </View>
                </View>

                <View style={styles.microStatPill}>
                  <Flame size={14} color={HEXTECH.crimson} />
                  <View>
                    <Text style={styles.microStatValue}>
                      {formatDamage(analytics.avgDamage)}
                    </Text>
                    <Text style={styles.microStatLabel}>Avg Damage</Text>
                  </View>
                </View>

                <View style={styles.microStatPill}>
                  <Eye size={14} color={HEXTECH.gold} />
                  <View>
                    <Text style={styles.microStatValue}>
                      {analytics.avgVision.toFixed(1)}
                    </Text>
                    <Text style={styles.microStatLabel}>Vision Score</Text>
                  </View>
                </View>
              </View>

              {/* Top 3 Played Champions Strip */}
              {analytics.topChampions.length > 0 ? (
                <View style={styles.topChampsSection}>
                  <View style={styles.topChampsHeader}>
                    <Trophy size={14} color={HEXTECH.gold} />
                    <Text style={styles.topChampsTitle}>TOP PLAYED CHAMPIONS</Text>
                  </View>
                  <View style={styles.topChampsStrip}>
                    {analytics.topChampions.map((champ) => {
                      const meta = service.getChampion(champ.championId);
                      const champWrColor = getWinrateColor(champ.winrate, champ.games);
                      const champKdaColor = getKdaColor(
                        champ.kills,
                        champ.deaths,
                        champ.assists
                      );
                      return (
                        <View
                          key={`top-champ-${champ.championId}`}
                          style={styles.topChampCard}
                        >
                          <CdnImage
                            source={service.getChampionIconUrl(champ.championId)}
                            size={36}
                            borderRadius={8}
                            alt={meta?.name ?? `Champion ${champ.championId}`}
                          />
                          <View style={styles.topChampMeta}>
                            <Text style={styles.topChampName} numberOfLines={1}>
                              {meta?.name ?? `#${champ.championId}`}
                            </Text>
                            <Text style={styles.topChampSub}>
                              <Text style={{ color: champWrColor, fontWeight: "700" }}>
                                {champ.winrate}%
                              </Text>{" "}
                              • {champ.games}G
                            </Text>
                            <Text style={[styles.topChampKda, { color: champKdaColor }]}>
                              {formatKdaRatio(champ.kills, champ.deaths, champ.assists)}
                            </Text>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                </View>
              ) : null}
            </>
          ) : (
            <Text style={styles.emptySubtitle}>
              Play matches or resync to generate your 20-game OP.gg analytics breakdown.
            </Text>
          )}
        </View>

        {/* 20-Game Match History Feed */}
        <View style={styles.historySection}>
          <View style={styles.sectionHeader}>
            <Swords size={18} color={HEXTECH.cyan} />
            <Text style={styles.sectionTitle}>MATCH HISTORY</Text>
            <Text style={styles.sectionCount}>
              {recentGames.length} {recentGames.length === 1 ? "Game" : "Games"}
            </Text>
          </View>

          {recentGames.length === 0 ? (
            <View style={styles.emptyHistoryBox}>
              <Award size={26} color={HEXTECH.textMuted} />
              <Text style={styles.emptyTitle}>No Recent Matches Found</Text>
              <Text style={styles.emptySubtitle}>
                Recent matches from your League client will appear here automatically.
              </Text>
            </View>
          ) : (
            <View style={styles.matchList}>
              {recentGames.map((game) => {
                const me = findLocalParticipant(game, summoner);
                if (!me) return null;

                const isWin = me.stats.win;
                const accentColor = isWin ? HEXTECH.cyan : HEXTECH.crimson;
                const cs =
                  (me.stats.totalMinionsKilled || 0) +
                  (me.stats.neutralMinionsKilled || 0);
                const csPerMin = (
                  cs / Math.max(1, (game.gameDuration || 60) / 60)
                ).toFixed(1);
                const queueName = resolveQueueName(
                  game.queueId,
                  queues,
                  game.gameMode
                );
                const kdaColor = getKdaColor(
                  me.stats.kills,
                  me.stats.deaths,
                  me.stats.assists
                );
                const champMeta = service.getChampion(me.championId);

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
                    {/* Left Victory / Defeat Bar */}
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
                        <View style={styles.matchMetaRight}>
                          <Clock size={11} color={HEXTECH.textMuted} />
                          <Text style={styles.matchTimeLabel}>
                            {formatDuration(game.gameDuration)}
                          </Text>
                          {game.gameCreation ? (
                            <Text style={styles.matchTimeDot}>
                              • {formatRelativeTime(game.gameCreation)}
                            </Text>
                          ) : null}
                        </View>
                      </View>

                      {/* Middle Line */}
                      <View style={styles.matchMainRow}>
                        <View style={styles.champWrap}>
                          <CdnImage
                            source={service.getChampionIconUrl(me.championId)}
                            size={50}
                            borderRadius={RADIUS.md}
                            alt={champMeta?.name ?? `Champion ${me.championId}`}
                          />
                          <View style={styles.champLevelPill}>
                            <Text style={styles.champLevelText}>
                              {me.stats.champLevel}
                            </Text>
                          </View>
                        </View>

                        {/* 2 Spells + Keystone + Secondary Rune Tree */}
                        <View style={styles.spellsRunesGrid}>
                          <View style={styles.iconColumn}>
                            <CdnImage
                              source={service.getSummonerSpellIconUrl(me.spell1Id)}
                              size={22}
                              borderRadius={4}
                              alt="Summoner Spell 1"
                            />
                            <CdnImage
                              source={service.getSummonerSpellIconUrl(me.spell2Id)}
                              size={22}
                              borderRadius={4}
                              alt="Summoner Spell 2"
                            />
                          </View>
                          <View style={styles.iconColumn}>
                            <View style={styles.runeIconBg}>
                              <CdnImage
                                source={service.getRuneIconUrl(me.stats.perk0)}
                                size={20}
                                borderRadius={10}
                                alt="Keystone Rune"
                              />
                            </View>
                            <View style={styles.runeIconBg}>
                              <CdnImage
                                source={service.getRuneIconUrl(me.stats.perkSubStyle)}
                                size={18}
                                borderRadius={9}
                                alt="Secondary Rune Tree"
                              />
                            </View>
                          </View>
                        </View>

                        {/* K/D/A + Ratio */}
                        <View style={styles.matchKdaBlock}>
                          <Text style={styles.matchKdaMain}>
                            {me.stats.kills} /{" "}
                            <Text style={styles.deathsText}>{me.stats.deaths}</Text> /{" "}
                            {me.stats.assists}
                          </Text>
                          <Text style={[styles.matchKdaRatioText, { color: kdaColor }]}>
                            {formatKdaRatio(
                              me.stats.kills,
                              me.stats.deaths,
                              me.stats.assists
                            )}{" "}
                            KDA
                          </Text>
                        </View>

                        {/* CS & Damage */}
                        <View style={styles.matchCsBlock}>
                          <Text style={styles.matchCsMain}>
                            {cs} CS ({csPerMin}/m)
                          </Text>
                          <Text style={styles.matchDmgSub}>
                            {formatDamage(me.stats.totalDamageDealtToChampions)} DMG
                          </Text>
                        </View>
                      </View>

                      {/* Bottom Row: 6 Items + Trinket */}
                      <View style={styles.matchBottomRow}>
                        {renderItemSlots(me.stats, 26)}
                        <Text style={styles.tapDetailHint}>10P Breakdown ›</Text>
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
            ? resolveQueueName(activeGame.queueId, queues, activeGame.gameMode)
            : "Match Breakdown"
        }
        subtitle={
          activeGame
            ? `${formatDuration(activeGame.gameDuration)} • ${formatRelativeTime(
                activeGame.gameCreation
              )}`
            : "Loading 10-player stats..."
        }
        maxHeightRatio={0.86}
        testID="match-breakdown-sheet"
      >
        {loadingMatchDetail && (!activeGame || activeGame.participants.length <= 1) ? (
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
                Full participant telemetry is unavailable for this match.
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
    backgroundColor: HEXTECH.bg,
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
  summonerCard: {
    backgroundColor: HEXTECH.surface,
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
    borderRadius: 38,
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
    paddingVertical: 2,
  },
  levelBadgeText: {
    color: HEXTECH.gold,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.4,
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
    fontSize: 19,
    fontWeight: "800",
  },
  tagLineText: {
    color: HEXTECH.textSecondary,
    fontSize: 14,
    fontWeight: "600",
  },
  xpRow: {
    gap: 4,
  },
  xpLabelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  xpLabel: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "600",
  },
  xpPctText: {
    color: HEXTECH.cyan,
    fontSize: 11,
    fontWeight: "700",
  },
  xpTrack: {
    height: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: TINT.bgSlot,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: HEXTECH.border,
  },
  xpFill: {
    height: "100%",
    backgroundColor: HEXTECH.cyan,
    borderRadius: RADIUS.pill,
  },
  xpDetailText: {
    color: HEXTECH.textMuted,
    fontSize: 10,
    fontWeight: "500",
  },
  refreshBtn: {
    width: TOUCH_TARGET.min,
    height: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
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
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.lg,
    padding: 12,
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
    fontWeight: "800",
  },
  rankedLpText: {
    color: HEXTECH.gold,
    fontSize: 12,
    fontWeight: "700",
  },
  rankedRecordText: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "600",
  },
  wrBarSection: {
    gap: 4,
  },
  wrLabelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  wrCaption: {
    color: HEXTECH.textMuted,
    fontSize: 10,
    fontWeight: "600",
  },
  wrValue: {
    fontSize: 11,
    fontWeight: "800",
  },
  barTrack: {
    height: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: TINT.bgSlot,
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    borderRadius: RADIUS.pill,
  },
  analyticsCard: {
    backgroundColor: HEXTECH.surface,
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
    letterSpacing: 1.2,
  },
  sectionCount: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
    fontWeight: "600",
  },
  wlPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  wlPillWin: {
    color: HEXTECH.cyan,
    fontSize: 11,
    fontWeight: "800",
  },
  wlPillSep: {
    color: HEXTECH.textMuted,
    fontSize: 11,
  },
  wlPillLoss: {
    color: HEXTECH.crimson,
    fontSize: 11,
    fontWeight: "800",
  },
  analyticsTopGrid: {
    flexDirection: "row",
    gap: 10,
  },
  analyticsStatBox: {
    flex: 1,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.md,
    padding: 12,
    gap: 6,
  },
  analyticsBoxLabel: {
    color: HEXTECH.textMuted,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.9,
  },
  analyticsBigNum: {
    fontSize: 24,
    fontWeight: "900",
  },
  analyticsKdaAvg: {
    color: HEXTECH.goldLight,
    fontSize: 16,
    fontWeight: "800",
  },
  analyticsKdaRatio: {
    fontSize: 13,
    fontWeight: "800",
  },
  deathsText: {
    color: HEXTECH.crimson,
  },
  microStatsRow: {
    flexDirection: "row",
    gap: 8,
  },
  microStatPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: TINT.bgSlot,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  microStatValue: {
    color: HEXTECH.goldLight,
    fontSize: 13,
    fontWeight: "800",
  },
  microStatLabel: {
    color: HEXTECH.textMuted,
    fontSize: 10,
    fontWeight: "600",
  },
  topChampsSection: {
    gap: 8,
    paddingTop: 2,
  },
  topChampsHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  topChampsTitle: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1,
  },
  topChampsStrip: {
    flexDirection: "row",
    gap: 8,
  },
  topChampCard: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.md,
    padding: 8,
  },
  topChampMeta: {
    flex: 1,
    gap: 1,
  },
  topChampName: {
    color: HEXTECH.goldLight,
    fontSize: 12,
    fontWeight: "700",
  },
  topChampSub: {
    color: HEXTECH.textSecondary,
    fontSize: 10,
    fontWeight: "600",
  },
  topChampKda: {
    fontSize: 10,
    fontWeight: "800",
  },
  historySection: {
    gap: 10,
  },
  emptyHistoryBox: {
    backgroundColor: HEXTECH.surface,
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
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.md,
    overflow: "hidden",
    minHeight: 110,
  },
  matchCardPressed: {
    opacity: 0.82,
    borderColor: HEXTECH.borderGold,
  },
  matchResultBar: {
    width: 6,
  },
  matchCardBody: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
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
  matchMetaRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  matchTimeLabel: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "600",
  },
  matchTimeDot: {
    color: HEXTECH.textMuted,
    fontSize: 11,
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
    minWidth: 20,
    height: 18,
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
    fontSize: 10,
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
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: TINT.bgSlot,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    alignItems: "center",
    justifyContent: "center",
  },
  matchKdaBlock: {
    flex: 1,
    gap: 2,
  },
  matchKdaMain: {
    color: HEXTECH.goldLight,
    fontSize: 15,
    fontWeight: "800",
  },
  matchKdaRatioText: {
    fontSize: 11,
    fontWeight: "700",
  },
  matchCsBlock: {
    alignItems: "flex-end",
    gap: 2,
  },
  matchCsMain: {
    color: HEXTECH.text,
    fontSize: 11,
    fontWeight: "700",
  },
  matchDmgSub: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "600",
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
