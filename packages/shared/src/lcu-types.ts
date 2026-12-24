import { z } from "zod";

export const LcuCredentialsSchema = z.object({
  pid: z.number().int().nonnegative(),
  port: z.number().int().min(1).max(65535),
  password: z.string(),
  protocol: z.enum(["https", "http"]),
  source: z.enum(["powershell", "wmic", "lockfile", "mock", "ps"]).optional(),
  installDir: z.string().optional(),
});

export interface LcuCredentials {
  pid: number;
  port: number;
  password: string;
  protocol: "https" | "http";
  source?: "powershell" | "wmic" | "lockfile" | "mock" | "ps";
  installDir?: string;
}

export const GAMEFLOW_PHASES = [
  "None",
  "Lobby",
  "Matchmaking",
  "CheckedIntoTournament",
  "ReadyCheck",
  "ChampSelect",
  "GameStart",
  "FailedToLaunch",
  "InProgress",
  "Reconnect",
  "WaitingForStats",
  "PreEndOfGame",
  "EndOfGame",
] as const;

export const GameflowPhaseSchema = z.enum(GAMEFLOW_PHASES);
export type GameflowPhase = (typeof GAMEFLOW_PHASES)[number];

export const POSITION_PREFERENCES = [
  "TOP",
  "JUNGLE",
  "MIDDLE",
  "BOTTOM",
  "UTILITY",
  "FILL",
  "UNSELECTED",
] as const;

export const PositionPreferenceSchema = z.enum(POSITION_PREFERENCES);
export type PositionPreference = (typeof POSITION_PREFERENCES)[number];

export const LANE_ROLES = [
  "TOP",
  "JUNGLE",
  "MIDDLE",
  "BOTTOM",
  "UTILITY",
] as const;

export const LaneRoleSchema = z.enum(LANE_ROLES);
export type LaneRole = (typeof LANE_ROLES)[number];

export const SummonerProfileSchema = z.object({
  summonerId: z.number(),
  accountId: z.number(),
  puuid: z.string(),
  gameName: z.string(),
  tagLine: z.string(),
  displayName: z.string(),
  profileIconId: z.number(),
  summonerLevel: z.number(),
  percentCompleteForNextLevel: z.number(),
  xpSinceLastLevel: z.number(),
  xpUntilNextLevel: z.number(),
});

export interface SummonerProfile {
  summonerId: number;
  accountId: number;
  puuid: string;
  gameName: string;
  tagLine: string;
  displayName: string;
  profileIconId: number;
  summonerLevel: number;
  percentCompleteForNextLevel: number;
  xpSinceLastLevel: number;
  xpUntilNextLevel: number;
}

export const RANKED_TIERS = [
  "UNRANKED",
  "IRON",
  "BRONZE",
  "SILVER",
  "GOLD",
  "PLATINUM",
  "EMERALD",
  "DIAMOND",
  "MASTER",
  "GRANDMASTER",
  "CHALLENGER",
] as const;

export const RankedTierSchema = z.enum(RANKED_TIERS);
export type RankedTier = (typeof RANKED_TIERS)[number];

export const RankedQueueEntrySchema = z.object({
  queueType: z.string(),
  tier: RankedTierSchema,
  division: z.string(),
  leaguePoints: z.number(),
  wins: z.number(),
  losses: z.number(),
  isProvisional: z.boolean().optional(),
  miniSeriesProgress: z.string().optional(),
});

export interface RankedQueueEntry {
  queueType: string;
  tier: RankedTier;
  division: string;
  leaguePoints: number;
  wins: number;
  losses: number;
  isProvisional?: boolean;
  miniSeriesProgress?: string;
}

export const RankedStatsSchema = z.object({
  queues: z.array(RankedQueueEntrySchema),
  queueMap: z.record(z.string(), RankedQueueEntrySchema),
  highestRankedEntry: RankedQueueEntrySchema.optional(),
});

export interface RankedStats {
  queues: RankedQueueEntry[];
  queueMap: Record<string, RankedQueueEntry>;
  highestRankedEntry?: RankedQueueEntry;
}

export interface MatchParticipantStats {
  win: boolean;
  kills: number;
  deaths: number;
  assists: number;
  champLevel: number;
  totalMinionsKilled: number;
  neutralMinionsKilled: number;
  goldEarned: number;
  totalDamageDealtToChampions: number;
  visionScore: number;
  item0: number;
  item1: number;
  item2: number;
  item3: number;
  item4: number;
  item5: number;
  item6: number;
  perk0: number;
  perkPrimaryStyle: number;
  perkSubStyle: number;
}

export interface MatchParticipant {
  participantId: number;
  teamId: 100 | 200;
  championId: number;
  spell1Id: number;
  spell2Id: number;
  summonerName: string;
  gameName?: string;
  tagLine?: string;
  puuid?: string;
  stats: MatchParticipantStats;
}

export interface MatchParticipantIdentity {
  participantId: number;
  player: {
    summonerName: string;
    gameName?: string;
    tagLine?: string;
    puuid?: string;
    summonerId?: number;
    profileIcon?: number;
  };
}

export interface MatchHistoryGame {
  gameId: number;
  gameCreation: number;
  gameDuration: number;
  gameMode: string;
  gameType: string;
  mapId: number;
  queueId: number;
  participantIdentities?: MatchParticipantIdentity[];
  participants: MatchParticipant[];
}

export interface GameQueue {
  id: number;
  name: string;
  shortName: string;
  description: string;
  detailedDescription?: string;
  category: "PvP" | "VersusAi" | "Custom" | "Alpha" | (string & {});
  gameMode: string;
  mapId: number;
  maxTierForPremadeSize2?: string;
  numPlayersPerTeam: number;
  queueAvailability:
    | "Available"
    | "PlatformDisabled"
    | "DoesntMeetRequirements"
    | (string & {});
  showPositionSelector: boolean;
  isRanked: boolean;
  areFreeChampionsAllowed?: boolean;
  isVisible?: boolean;
  type?: string;
  gameSelectCategory?: string;
  gameSelectModeGroup?: string;
}

export interface LobbyMember {
  summonerId: number;
  puuid: string;
  summonerName: string;
  gameName?: string;
  tagLine?: string;
  summonerIconId: number;
  summonerLevel: number;
  isLeader: boolean;
  isBot?: boolean;
  teamId?: 100 | 200;
  botChampionId?: number;
  botDifficulty?:
    | "INTRO"
    | "EASY"
    | "MEDIUM"
    | "HARD"
    | "UBER"
    | "TUTORIAL"
    | (string & {});
  botId?: string;
  summonerInternalName?: string;
  botPosition?: PositionPreference;
  ready: boolean;
  allowedInviteOthers: boolean;
  allowedKickOthers: boolean;
  allowedStartActivity: boolean;
  firstPositionPreference: PositionPreference;
  secondPositionPreference: PositionPreference;
}

export interface AvailableBotChampion {
  id: number;
  name: string;
  botDifficulties?: string[];
}

export interface LobbyInvitation {
  invitationId: string;
  toSummonerId: number;
  toSummonerName?: string;
  state: "Pending" | "Accepted" | "Declined" | "Kicked" | (string & {});
}

export interface LobbyState {
  partyId: string;
  gameConfig: {
    queueId: number;
    mapId: number;
    gameMode: string;
    showPositionSelector: boolean;
    isCustom: boolean;
    maxLobbySize: number;
    customTeam100?: LobbyMember[];
    customTeam200?: LobbyMember[];
    customSpectators?: LobbyMember[];
    customLobbyName?: string;
    gameMutator?: string;
    teamSize?: number;
  };
  localMember: LobbyMember;
  members: LobbyMember[];
  invitations: LobbyInvitation[];
  canStartActivity: boolean;
  restrictions?: Array<{
    restrictionCode: string;
    restrictionArgs?: Record<string, string>;
  }>;
}

export interface ReceivedInvitation {
  invitationId: string;
  fromSummonerId: number;
  fromSummonerName: string;
  fromGameName?: string;
  fromTagLine?: string;
  state: "Pending" | "Accepted" | "Declined" | (string & {});
  timestamp: string;
  canAcceptInvitation: boolean;
  gameConfig: {
    queueId: number;
    mapId: number;
    gameMode: string;
    inviteGameType?: string;
  };
}

export interface SearchState {
  searchState:
    | "Searching"
    | "Found"
    | "Invalid"
    | "Canceled"
    | "Error"
    | (string & {});
  timeInQueue: number;
  estimatedQueueTime: number;
  isCurrentlyInQueue: boolean;
  errors?: Array<{
    id: number;
    errorType: string;
    message: string;
    penaltyTimeRemaining: number;
  }>;
}

export const ReadyCheckStateSchema = z.object({
  state: z.string(),
  playerResponse: z.enum(["None", "Accepted", "Declined"]),
  timer: z.number(),
  dodgeWarning: z.string(),
  declinerIds: z.array(z.number()),
  suppressUx: z.boolean().optional(),
});

export interface ReadyCheckState {
  state:
    | "Invalid"
    | "InProgress"
    | "EveryoneReady"
    | "StrangerNotReady"
    | "PartyNotReady"
    | "Error"
    | (string & {});
  playerResponse: "None" | "Accepted" | "Declined";
  timer: number;
  dodgeWarning: "None" | "Warning" | "Penalty" | (string & {});
  declinerIds: number[];
  suppressUx?: boolean;
}

export interface ChampSelectAction {
  id: number;
  actorCellId: number;
  championId: number;
  completed: boolean;
  isAllyAction: boolean;
  isInProgress: boolean;
  type: "pick" | "ban" | "ten_bans_reveal" | (string & {});
}

export interface ChampSelectTeamMember {
  cellId: number;
  team: 1 | 2;
  summonerId: number;
  puuid?: string;
  gameName?: string;
  tagLine?: string;
  displayName?: string;
  assignedPosition: string;
  championId: number;
  championPickIntent: number;
  selectedSkinId: number;
  spell1Id: number;
  spell2Id: number;
  wardSkinId: number;
  nameVisibilityType?: "VISIBLE" | "HIDDEN" | "UNSET" | (string & {});
}

export interface ChampSelectSwap {
  id: number;
  cellId: number;
  state:
    | "AVAILABLE"
    | "BUSY"
    | "INVALID"
    | "RECEIVED"
    | "SENT"
    | (string & {});
}

export interface ChampSelectTimer {
  adjustedTimeLeftInPhase: number;
  internalNowInEpochMs: number;
  isInfinite: boolean;
  phase:
    | "PLANNING"
    | "BAN_PICK"
    | "FINALIZATION"
    | "GAME_STARTING"
    | (string & {});
  totalTimeInPhase: number;
}

export interface ChampSelectSession {
  gameId: number;
  localPlayerCellId: number;
  timer: ChampSelectTimer;
  actions: ChampSelectAction[][];
  myTeam: ChampSelectTeamMember[];
  theirTeam: ChampSelectTeamMember[];
  bans: {
    myTeamBans: number[];
    theirTeamBans: number[];
    numBans: number;
  };
  chatDetails: {
    multiUserChatId: string;
    multiUserChatPassword?: string;
  };
  trades: ChampSelectSwap[];
  pickOrderSwaps: ChampSelectSwap[];
  positionSwaps: ChampSelectSwap[];
  benchEnabled: boolean;
  benchChampions: Array<{ championId: number; isPriority: boolean }>;
  rerollsRemaining: number;
  allowSkinSelection: boolean;
  allowRerolling: boolean;
  hasSimultaneousBans: boolean;
  hasSimultaneousPicks: boolean;
}

export interface CosmeticOwnership {
  owned: boolean;
  freeToPlay?: boolean;
  rented?: boolean;
  loyaltyReward?: boolean;
}

export interface ChromaItem {
  id: number;
  name: string;
  chromaPath?: string;
  colors: string[];
  unlocked: boolean;
  ownership: CosmeticOwnership;
}

export interface SkinCarouselItem {
  id: number;
  championId: number;
  name: string;
  splashPath: string;
  tilePath?: string;
  isBase: boolean;
  unlocked: boolean;
  ownership: CosmeticOwnership;
  childSkins: ChromaItem[];
}

export const RunePageSchema = z.object({
  id: z.number(),
  name: z.string(),
  primaryStyleId: z.number(),
  subStyleId: z.number(),
  selectedPerkIds: z.array(z.number()),
  current: z.boolean(),
  isActive: z.boolean().optional(),
  isDeletable: z.boolean(),
  isEditable: z.boolean(),
  isValid: z.boolean(),
  order: z.number().optional(),
});

export interface RunePage {
  id: number;
  name: string;
  primaryStyleId: number;
  subStyleId: number;
  selectedPerkIds: number[];
  current: boolean;
  isActive?: boolean;
  isDeletable: boolean;
  isEditable: boolean;
  editable?: boolean;
  isTemporary?: boolean;
  isValid: boolean;
  order?: number;
}

export interface RecommendedPerkDetail {
  id: number;
  name?: string;
  iconPath?: string;
  slotType?: string;
}

export interface RecommendedRunePage {
  title?: string;
  position: string;
  primaryPerkStyleId: number;
  secondaryPerkStyleId: number;
  perks: number[];
  keystoneId: number;
  keystoneName?: string;
  keystoneIconPath?: string;
  perkDetails?: RecommendedPerkDetail[];
  summonerSpellIds?: number[];
  recommendationId?: string;
  isDefaultPosition?: boolean;
}

export interface FriendLolPresence {
  championId?: string;
  gameQueueType?: string;
  gameStatus?: string;
  level?: string;
  rankedLeagueTier?: string;
  rankedLeagueDivision?: string;
  timeStamp?: string;
  mapId?: string;
}

export interface Friend {
  id: string;
  puuid: string;
  summonerId: number;
  gameName: string;
  gameTag: string;
  name: string;
  icon: number;
  availability: "chat" | "away" | "dnd" | "offline" | "mobile" | (string & {});
  statusMessage: string;
  groupId?: number;
  groupName?: string;
  lol: FriendLolPresence;
}

export interface FriendRequest {
  id: string;
  puuid: string;
  summonerId?: number;
  gameName: string;
  gameTag: string;
  name: string;
  icon: number;
  direction: "in" | "out" | "inbound" | "outbound" | (string & {});
}

export interface BlockedPlayer {
  id: string;
  puuid: string;
  summonerId?: number;
  gameName: string;
  gameTag: string;
  name: string;
  icon?: number;
}

export interface ChatMessage {
  id: string;
  body: string;
  fromId: string;
  fromPid?: string;
  fromSummonerId?: number;
  fromName?: string;
  timestamp: string;
  type: string;
  isHistorical?: boolean;
}

export interface ChatConversation {
  id: string;
  name: string;
  type: "chat" | "championSelect" | "customGame" | "postGame" | (string & {});
  unreadMessageCount: number;
  lastMessage?: ChatMessage;
}

export interface WardSkinItem {
  id: number;
  name: string;
  description?: string;
  wardImagePath: string;
  wardShadowImagePath?: string;
  ownership: { owned: boolean };
}

export interface EmoteItem {
  id: number;
  name: string;
  inventoryIcon: string;
  owned: boolean;
}

export const EMOTE_WHEEL_SLOTS = [
  "CENTER",
  "TOP",
  "TOP_RIGHT",
  "RIGHT",
  "BOTTOM_RIGHT",
  "BOTTOM",
  "BOTTOM_LEFT",
  "LEFT",
  "TOP_LEFT",
  "START",
  "FIRST_BLOOD",
  "ACE",
  "VICTORY",
] as const;

export const EmoteWheelSlotSchema = z.enum(EMOTE_WHEEL_SLOTS);
export type EmoteWheelSlot = (typeof EMOTE_WHEEL_SLOTS)[number];

export const WampEventPayloadSchema = z.object({
  uri: z.string(),
  eventType: z.enum(["Create", "Update", "Delete"]),
  data: z.unknown(),
});

export interface WampEventPayload {
  uri: string;
  eventType: "Create" | "Update" | "Delete";
  data: unknown;
}
