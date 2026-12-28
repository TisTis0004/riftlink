import { create } from "zustand";
import {
  CUSTOM_GAME_QUEUE_ID,
  EMOTE_WHEEL_SLOTS,
  parsePairingInput,
  resolveLocalActiveChampSelectAction,
  type AvailableBotChampion,
  type BlockedPlayer,
  type BridgeSettings,
  type ChampSelectActionKind,
  type ChampSelectSession,
  type ChatConversation,
  type ChatMessage,
  type EmoteItem,
  type EmoteWheelSlot,
  type Friend,
  type FriendRequest,
  type FullStateSnapshot,
  type GameQueue,
  type GameflowPhase,
  type LobbyState,
  type MatchHistoryGame,
  type PairingPayload,
  type PositionPreference,
  type RankedStats,
  type ReadyCheckState,
  type ReceivedInvitation,
  type RecommendedRunePage,
  type RpcMethod,
  type RpcParams,
  type RpcResult,
  type RunePage,
  type SearchState,
  type SkinCarouselItem,
  type SummonerProfile,
  type WampEventPayload,
  type WardSkinItem,
} from "@riftlink/shared";
import {
  extractInitialPairingUrlFromWindow,
  playMatchFoundChime,
  showMatchFoundNotification,
  storage,
  triggerErrorHaptic,
  triggerImpactHaptic,
  triggerMatchFoundVibration,
  triggerSelectionHaptic,
} from "../platform/adapters";
import {
  RiftLinkConnection,
  type ConnectionMode,
  type RiftLinkConnectionCallbacks,
} from "../transport/connection";

export type { ConnectionMode };

export interface ToastMessage {
  id: string;
  type: "info" | "success" | "warning" | "error";
  title: string;
  message: string;
  body?: string;
  createdAt: number;
}

export type ActiveTab =
  | "play"
  | "champ-select"
  | "social"
  | "profile"
  | "cosmetics"
  | "settings";

export interface ConnectionLike {
  connect: RiftLinkConnection["connect"];
  sendRpc: RiftLinkConnection["sendRpc"];
  disconnect: RiftLinkConnection["disconnect"];
}

export type ConnectionFactory = (
  callbacks: RiftLinkConnectionCallbacks
) => ConnectionLike;

export interface ChampSelectSelectionUpdate {
  spell1Id?: number;
  spell2Id?: number;
  selectedSkinId?: number;
  wardSkinId?: number;
}

export interface ChampSelectReportInput {
  offendedSummonerId?: number;
  offendedPuuid?: string;
  categories: string[];
  comment?: string;
  gameId?: number;
}

export interface SaveRunePagePayload {
  id?: number;
  name: string;
  primaryStyleId: number;
  subStyleId: number;
  selectedPerkIds: number[];
  current?: boolean;
}

const STORAGE_KEYS = {
  deviceId: "riftlink.deviceId",
  pairingPayload: "riftlink.pairingPayload",
  deviceToken: "riftlink.deviceToken",
  hapticsEnabled: "riftlink.hapticsEnabled",
  soundEnabled: "riftlink.soundEnabled",
  cachedProfile: "riftlink.cachedProfile.v1",
} as const;

const TOAST_DEDUPE_WINDOW_MS = 8000;
const TOAST_AUTO_DISMISS_MS = 3200;

interface CachedProfileData {
  summoner: SummonerProfile | null;
  ranked: RankedStats | null;
  matchHistory: MatchHistoryGame[];
  queues: GameQueue[];
  lastSyncedAt: number | null;
}

export const FRIENDLY_CONNECT_ERROR =
  "Can't reach your PC. Make sure RiftLink is open on your PC, then scan its current QR code again.";

/** Converts low-level transport errors into a short, non-technical message */
export function toFriendlyConnectError(raw: string | null | undefined): string {
  const text = (raw ?? "").trim();
  if (!text) return FRIENDLY_CONNECT_ERROR;
  if (/revoked/i.test(text)) {
    return "This phone was unpaired from your PC. Scan the QR code on your PC to pair again.";
  }
  if (/invalid pairing|secret key|pairing input|pairing json/i.test(text)) {
    return "That pairing link isn't valid. Scan the QR code on your PC again.";
  }
  if (/unable to reach|timed out|socket|websocket|probe|relay|network|connection/i.test(text)) {
    return FRIENDLY_CONNECT_ERROR;
  }
  return text;
}

export function isConnectivityErrorMessage(text: string): boolean {
  return /not connected|unable to reach|timed out after|connection timed out|request timed out|probe timed out|handshake timed out|bridge is currently offline|league of legends client is not connected|websocket|network|sync failed|connection failed|disconnected by client|connection reset/i.test(
    text
  );
}

function sanitizeToastBody(body?: string): string | undefined {
  if (!body) return undefined;
  let cleaned = body.replace(/\s*\(RPC\s+['"][^'"]+['"]\)/gi, "").trim();
  if (/INVALID_LOBBY/i.test(cleaned)) {
    cleaned =
      "League Client couldn't open that lobby right now — try leaving any open lobby first.";
  } else if (/QPInvalidPositionSelectionRestriction/i.test(cleaned)) {
    cleaned = "Choose two different lanes before starting matchmaking.";
  } else if (/Unsupported RPC method/i.test(cleaned)) {
    cleaned =
      "Please update RiftLink on your PC to the latest version (v1.2.2) to use this mode.";
  }
  return cleaned.length > 0 ? cleaned : undefined;
}

function shouldSuppressErrorToast(
  state: Pick<RiftStoreState, "connectionMode" | "lcuConnected">,
  errMsg: string
): boolean {
  const isOnline =
    state.connectionMode === "lan" || state.connectionMode === "relay";
  if (!isOnline || !state.lcuConnected) {
    return true;
  }
  return isConnectivityErrorMessage(errMsg);
}

function loadCachedProfile(): CachedProfileData | null {
  const raw = storage.getItem(STORAGE_KEYS.cachedProfile);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const summoner = isRecord(parsed.summoner)
      ? (parsed.summoner as unknown as SummonerProfile)
      : null;
    const ranked = isRecord(parsed.ranked)
      ? (parsed.ranked as unknown as RankedStats)
      : null;
    const matchHistory = Array.isArray(parsed.matchHistory)
      ? (parsed.matchHistory as MatchHistoryGame[])
      : [];
    const queues = Array.isArray(parsed.queues)
      ? (parsed.queues as GameQueue[])
      : [];
    const lastSyncedAt =
      typeof parsed.lastSyncedAt === "number" && Number.isFinite(parsed.lastSyncedAt)
        ? parsed.lastSyncedAt
        : null;
    if (!summoner && !ranked && matchHistory.length === 0 && queues.length === 0) {
      return null;
    }
    return {
      summoner,
      ranked,
      matchHistory,
      queues,
      lastSyncedAt,
    };
  } catch {
    return null;
  }
}

function saveCachedProfile(data: CachedProfileData): void {
  if (!data.summoner) return;
  try {
    storage.setItem(
      STORAGE_KEYS.cachedProfile,
      JSON.stringify({
        summoner: data.summoner,
        ranked: data.ranked ?? null,
        matchHistory: Array.isArray(data.matchHistory) ? data.matchHistory : [],
        queues: Array.isArray(data.queues) ? data.queues : [],
        lastSyncedAt: data.lastSyncedAt ?? Date.now(),
      })
    );
  } catch {
    // Ignore storage quota or serialization errors
  }
}

const EMOTE_LOADOUT_KEY_TO_SLOT: Record<string, EmoteWheelSlot> = {
  EMOTES_WHEEL_CENTER: "CENTER",
  EMOTES_WHEEL_UPPER: "TOP",
  EMOTES_WHEEL_UPPER_RIGHT: "TOP_RIGHT",
  EMOTES_WHEEL_RIGHT: "RIGHT",
  EMOTES_WHEEL_LOWER_RIGHT: "BOTTOM_RIGHT",
  EMOTES_WHEEL_LOWER: "BOTTOM",
  EMOTES_WHEEL_LOWER_LEFT: "BOTTOM_LEFT",
  EMOTES_WHEEL_LEFT: "LEFT",
  EMOTES_WHEEL_UPPER_LEFT: "TOP_LEFT",
  EMOTES_START: "START",
  EMOTES_FIRST_BLOOD: "FIRST_BLOOD",
  EMOTES_ACE: "ACE",
  EMOTES_VICTORY: "VICTORY",
  CENTER: "CENTER",
  TOP: "TOP",
  TOP_RIGHT: "TOP_RIGHT",
  RIGHT: "RIGHT",
  BOTTOM_RIGHT: "BOTTOM_RIGHT",
  BOTTOM: "BOTTOM",
  BOTTOM_LEFT: "BOTTOM_LEFT",
  LEFT: "LEFT",
  TOP_LEFT: "TOP_LEFT",
  START: "START",
  FIRST_BLOOD: "FIRST_BLOOD",
  ACE: "ACE",
  VICTORY: "VICTORY",
};

function createEmptyEmoteWheel(): Record<EmoteWheelSlot, number | null> {
  const wheel = {} as Record<EmoteWheelSlot, number | null>;
  for (const slot of EMOTE_WHEEL_SLOTS) {
    wheel[slot] = null;
  }
  return wheel;
}

function getOrCreateDeviceId(): string {
  const existing = storage.getItem(STORAGE_KEYS.deviceId);
  if (existing && existing.trim().length > 0) {
    return existing.trim();
  }
  const randomPart =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const created = `mobile-${randomPart}`;
  storage.setItem(STORAGE_KEYS.deviceId, created);
  return created;
}

function readBoolPref(key: string, defaultValue: boolean): boolean {
  const raw = storage.getItem(key);
  if (raw === null) return defaultValue;
  return raw !== "false";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeLcuUri(uri: string): string {
  const qIndex = uri.indexOf("?");
  const clean = qIndex >= 0 ? uri.slice(0, qIndex) : uri;
  return clean.length > 1 && clean.endsWith("/") ? clean.slice(0, -1) : clean;
}

function dedupeMessages(messages: ChatMessage[]): ChatMessage[] {
  const seen = new Map<string, ChatMessage>();
  for (const msg of messages) {
    if (!msg || typeof msg.id !== "string") continue;
    seen.set(msg.id, msg);
  }
  return Array.from(seen.values());
}

function parseLoadoutUpdate(
  rawData: unknown,
  currentWheel: Record<EmoteWheelSlot, number | null>,
  currentWardSkinId: number
): {
  changed: boolean;
  emoteWheel: Record<EmoteWheelSlot, number | null>;
  equippedWardSkinId: number;
} {
  const entries: unknown[] = Array.isArray(rawData)
    ? rawData
    : isRecord(rawData)
      ? [rawData]
      : [];

  if (entries.length === 0) {
    return {
      changed: false,
      emoteWheel: currentWheel,
      equippedWardSkinId: currentWardSkinId,
    };
  }

  let changed = false;
  const nextWheel = { ...currentWheel };
  let nextWard = currentWardSkinId;

  for (const entry of entries) {
    if (!isRecord(entry)) continue;
    const loadout = isRecord(entry.loadout) ? entry.loadout : entry;
    for (const [key, value] of Object.entries(loadout)) {
      if (!isRecord(value) || typeof value.itemId !== "number") continue;
      const mappedSlot = EMOTE_LOADOUT_KEY_TO_SLOT[key];
      if (mappedSlot) {
        nextWheel[mappedSlot] = value.itemId > 0 ? value.itemId : null;
        changed = true;
        continue;
      }
      if (key === "WARD_SKIN_SLOT" || key === "WARD_SKIN") {
        if (value.itemId >= 0) {
          nextWard = value.itemId;
          changed = true;
        }
      }
    }
  }

  return {
    changed,
    emoteWheel: nextWheel,
    equippedWardSkinId: nextWard,
  };
}

const DEFAULT_SETTINGS: BridgeSettings = {
  autoAccept: false,
  autoAcceptDelayMs: 1500,
};

const INITIAL_DOMAIN_STATE = {
  bridgeName: "",
  bridgeVersion: null as string | null,
  lcuConnected: false,
  isMockLcu: false,
  lcuDiscoverySource: null as string | null,
  lastStateSeq: 0,
  lastSyncedAt: null as number | null,
  gameflowPhase: "None" as GameflowPhase,
  summoner: null as SummonerProfile | null,
  ranked: null as RankedStats | null,
  matchHistory: [] as MatchHistoryGame[],
  queues: [] as GameQueue[],
  lobby: null as LobbyState | null,
  searchState: null as SearchState | null,
  receivedInvitations: [] as ReceivedInvitation[],
  readyCheck: null as ReadyCheckState | null,
  champSelect: null as ChampSelectSession | null,
  pickableChampionIds: [] as number[],
  bannableChampionIds: [] as number[],
  skinCarousel: [] as SkinCarouselItem[],
  runePages: [] as RunePage[],
  currentRunePageId: null as number | null,
  recommendedRunePages: [] as RecommendedRunePage[],
  friends: [] as Friend[],
  friendRequests: [] as FriendRequest[],
  blockedPlayers: [] as BlockedPlayer[],
  conversations: [] as ChatConversation[],
  messagesByConversation: {} as Record<string, ChatMessage[]>,
  ownedWardSkins: [] as WardSkinItem[],
  ownedEmotes: [] as EmoteItem[],
  equippedWardSkinId: 0,
  emoteWheel: createEmptyEmoteWheel(),
  settings: { ...DEFAULT_SETTINGS },
  availableBots: [] as AvailableBotChampion[],
  botLaneAssignments: {} as Record<string, PositionPreference>,
  selectedMatchDetails: null as MatchHistoryGame | null,
  selectedMatchDetail: null as MatchHistoryGame | null,
  loadingMatchDetails: false,
  loadingMatchDetail: false,
};

let customConnectionFactory: ConnectionFactory | null = null;
let activeConnection: ConnectionLike | null = null;
let readyCheckAlertActive = false;
let toastCounter = 0;
const toastTimers = new Map<string, ReturnType<typeof setTimeout>>();
const recentToastTimestamps = new Map<string, number>();

export function setConnectionFactory(factory: ConnectionFactory | null): void {
  customConnectionFactory = factory;
}

function createConnection(callbacks: RiftLinkConnectionCallbacks): ConnectionLike {
  if (customConnectionFactory) {
    return customConnectionFactory(callbacks);
  }
  return new RiftLinkConnection(callbacks);
}

function clearAllToastTimers(): void {
  for (const timer of toastTimers.values()) {
    clearTimeout(timer);
  }
  toastTimers.clear();
}

export interface RiftStoreState {
  // Connection & session
  connectionMode: ConnectionMode;
  connectionError: string | null;
  errorBanner: string | null;
  latencyMs: number | null;
  pairingPayload: PairingPayload | null;
  deviceId: string;
  deviceToken: string | null;
  bridgeName: string;
  bridgeVersion: string | null;
  lcuConnected: boolean;
  isMockLcu: boolean;
  lcuDiscoverySource: string | null;
  lastStateSeq: number;
  lastSyncedAt: number | null;
  isSyncing: boolean;
  syncPromptHighlighted: boolean;

  // UI & preferences
  activeTab: ActiveTab;
  hapticsEnabled: boolean;
  soundEnabled: boolean;
  toasts: ToastMessage[];
  selectedMatchDetails: MatchHistoryGame | null;
  selectedMatchDetail: MatchHistoryGame | null;
  loadingMatchDetails: boolean;
  loadingMatchDetail: boolean;

  // LCU state
  gameflowPhase: GameflowPhase;
  summoner: SummonerProfile | null;
  ranked: RankedStats | null;
  matchHistory: MatchHistoryGame[];
  queues: GameQueue[];
  lobby: LobbyState | null;
  searchState: SearchState | null;
  receivedInvitations: ReceivedInvitation[];
  readyCheck: ReadyCheckState | null;
  champSelect: ChampSelectSession | null;
  pickableChampionIds: number[];
  bannableChampionIds: number[];
  skinCarousel: SkinCarouselItem[];
  runePages: RunePage[];
  currentRunePageId: number | null;
  recommendedRunePages: RecommendedRunePage[];
  friends: Friend[];
  friendRequests: FriendRequest[];
  blockedPlayers: BlockedPlayer[];
  conversations: ChatConversation[];
  messagesByConversation: Record<string, ChatMessage[]>;
  ownedWardSkins: WardSkinItem[];
  ownedEmotes: EmoteItem[];
  equippedWardSkinId: number;
  emoteWheel: Record<EmoteWheelSlot, number | null>;
  settings: BridgeSettings;
  availableBots: AvailableBotChampion[];
  botLaneAssignments: Record<string, PositionPreference>;

  // Core lifecycle & state management
  connectWithPairingInput: (input: string) => Promise<boolean>;
  connectWithPairingPayload: (
    payload: PairingPayload,
    options?: { background?: boolean }
  ) => Promise<boolean>;
  restoreSavedSession: () => Promise<boolean>;
  hydrateCachedProfile: () => boolean;
  disconnectAndUnpair: () => void;
  resyncFullState: () => Promise<FullStateSnapshot | null>;
  setActiveTab: (tab: ActiveTab) => void;
  setHapticsEnabled: (enabled: boolean) => void;
  setSoundEnabled: (enabled: boolean) => void;
  dismissToast: (id: string) => void;
  pushToast: {
    (toast: Omit<ToastMessage, "id" | "createdAt" | "message"> & { message?: string }): string;
    (message: string, type?: ToastMessage["type"], body?: string): string;
  };
  applySnapshot: (snapshot: FullStateSnapshot) => void;
  applyWampEvent: (event: WampEventPayload, stateSeq: number) => void;
  rpc: {
    <M extends RpcMethod>(method: M, params?: RpcParams<M>): Promise<RpcResult<M>>;
    <TResult = unknown>(
      method: string,
      params?: Record<string, unknown>
    ): Promise<TResult>;
  };
  executeOptimistic: <T>(
    applyOptimistic: (state: RiftStoreState) => Partial<RiftStoreState>,
    action: () => Promise<T>,
    rollbackMessage?: string,
    options?: {
      forceToastOnError?: boolean;
      suppressToastOnError?: boolean;
    }
  ) => Promise<T | null>;

  // Profile & match history
  loadMatchDetails: (gameId: number) => Promise<MatchHistoryGame | null>;
  clearMatchDetails: () => void;

  // Lobby & matchmaking
  createLobby: (queueId: number) => Promise<LobbyState | null>;
  createCustomLobby: (
    params: RpcParams<"lobby.createCustom">
  ) => Promise<LobbyState | null>;
  switchCustomTeam: () => Promise<{ ok: true } | null>;
  fetchAvailableBots: () => Promise<AvailableBotChampion[]>;
  addCustomBot: (params: {
    championId: number;
    botDifficulty: string;
    teamId: "100" | "200";
    position?: PositionPreference;
  }) => Promise<{ ok: true } | null>;
  removeCustomBot: (params: {
    botId: string;
    championId?: number;
    teamId?: "100" | "200";
  }) => Promise<{ ok: true } | null>;
  setBotLaneAssignment: (botKey: string, position: PositionPreference) => void;
  startCustomChampSelect: () => Promise<{ ok: true } | null>;
  leaveLobby: () => Promise<{ ok: true } | null>;
  setPositions: (
    firstPreference: PositionPreference,
    secondPreference: PositionPreference
  ) => Promise<{ ok: true } | null>;
  inviteToLobby: (toSummonerId: number) => Promise<{ ok: true } | null>;
  kickLobbyMember: (summonerId: number) => Promise<{ ok: true } | null>;
  promoteLobbyMember: (summonerId: number) => Promise<{ ok: true } | null>;
  respondPartyInvite: (
    invitationId: string,
    accept: boolean
  ) => Promise<{ ok: true } | null>;
  startSearch: () => Promise<{ ok: true } | null>;
  stopSearch: () => Promise<{ ok: true } | null>;

  // Ready check & bridge settings
  acceptReadyCheck: () => Promise<{ ok: true } | null>;
  declineReadyCheck: () => Promise<{ ok: true } | null>;
  setAutoAccept: (
    enabled: boolean,
    delayMs?: number
  ) => Promise<BridgeSettings | null>;
  setLeagueInstallDir: (
    installDir: string | null
  ) => Promise<BridgeSettings | null>;

  // Social & chat
  sendChatMessage: (
    conversationId: string,
    body: string,
    toSummonerId?: number
  ) => Promise<ChatMessage | null>;
  openConversation: (friendId: string) => Promise<ChatConversation | null>;
  sendFriendRequest: (
    gameName: string,
    tagLine: string
  ) => Promise<{ ok: true } | null>;
  respondFriendRequest: (
    id: string,
    accept: boolean
  ) => Promise<{ ok: true } | null>;
  removeFriend: (id: string) => Promise<{ ok: true } | null>;
  blockPlayer: {
    (target: { summonerId?: number; puuid?: string; id?: string }): Promise<{ ok: true } | null>;
    (summonerIdOrId: number | string, puuid?: string): Promise<{ ok: true } | null>;
  };
  unblockPlayer: (id: string) => Promise<{ ok: true } | null>;

  // Champion select
  hoverChampion: (
    actionId: number,
    championId: number,
    actionType?: ChampSelectActionKind
  ) => Promise<{ ok: true } | null>;
  completeChampSelectAction: (
    actionId: number,
    championId?: number,
    actionType?: ChampSelectActionKind
  ) => Promise<{ ok: true } | null>;
  benchSwap: (championId: number) => Promise<{ ok: true } | null>;
  rerollChampSelect: () => Promise<{ ok: true } | null>;
  updateMySelection: (
    patch: ChampSelectSelectionUpdate
  ) => Promise<{ ok: true } | null>;
  handleChampSelectSwap: (
    kind: "trade" | "pickOrder" | "position",
    id: number,
    action: "request" | "accept" | "decline" | "cancel"
  ) => Promise<{ ok: true } | null>;
  reportChampSelectPlayer: (
    payload: ChampSelectReportInput
  ) => Promise<{ ok: true } | null>;
  sendChampSelectChat: (body: string) => Promise<ChatMessage | null>;

  // Runes
  fetchRecommendedRunes: (
    championId: number,
    position?: string,
    mapId?: number
  ) => Promise<RecommendedRunePage[]>;
  applyRecommendedRunes: (
    rec: RecommendedRunePage,
    championId?: number,
    championName?: string
  ) => Promise<RunePage | null>;
  selectRunePage: (pageId: number) => Promise<{ ok: true } | null>;
  saveRunePage: (page: SaveRunePagePayload) => Promise<RunePage | null>;
  deleteRunePage: (pageId: number) => Promise<{ ok: true } | null>;

  // Cosmetics
  setWardSkin: (
    wardSkinId: number
  ) => Promise<{ equippedWardSkinId: number } | null>;
  setEmoteWheel: (
    wheel: Partial<Record<EmoteWheelSlot, number | null>>
  ) => Promise<{ emoteWheel: Record<EmoteWheelSlot, number | null> } | null>;
}

function triggerMatchFoundAlerts(state: {
  hapticsEnabled: boolean;
  soundEnabled: boolean;
}): void {
  if (readyCheckAlertActive) return;
  readyCheckAlertActive = true;
  triggerMatchFoundVibration(state.hapticsEnabled);
  playMatchFoundChime(state.soundEnabled);
  showMatchFoundNotification(
    "Match Found!",
    "Your League of Legends match is ready. Tap to accept."
  );
}

export const useRiftStore = create<RiftStoreState>((set, get) => {
  const rpcImpl = <TResult = unknown>(
    method: string,
    params?: Record<string, unknown>
  ): Promise<TResult> => {
    if (!activeConnection) {
      return Promise.reject(
        new Error(`Not connected to PC bridge (RPC '${method}')`)
      );
    }
    return activeConnection.sendRpc<TResult>(method, params);
  };

  const initialCachedProfile = loadCachedProfile();

  return {
    connectionMode: "disconnected",
    connectionError: null,
    errorBanner: null,
    latencyMs: null,
    pairingPayload: null,
    deviceId: getOrCreateDeviceId(),
    deviceToken: storage.getItem(STORAGE_KEYS.deviceToken),
    isSyncing: false,
    syncPromptHighlighted: false,

    activeTab: "profile",
    hapticsEnabled: readBoolPref(STORAGE_KEYS.hapticsEnabled, true),
    soundEnabled: readBoolPref(STORAGE_KEYS.soundEnabled, true),
    toasts: [],

    ...INITIAL_DOMAIN_STATE,
    ...(initialCachedProfile
      ? {
          summoner: initialCachedProfile.summoner,
          ranked: initialCachedProfile.ranked,
          matchHistory: initialCachedProfile.matchHistory,
          queues: initialCachedProfile.queues,
          lastSyncedAt: initialCachedProfile.lastSyncedAt,
        }
      : {}),

    connectWithPairingInput: async (input: string): Promise<boolean> => {
      try {
        const parsed = parsePairingInput(input);
        return await get().connectWithPairingPayload(parsed);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Invalid pairing input";
        set({ connectionError: message, errorBanner: message });
        triggerErrorHaptic(get().hapticsEnabled);
        get().pushToast({
          type: "error",
          title: "Invalid Pairing Link",
          body: message,
        });
        return false;
      }
    },

    connectWithPairingPayload: async (
      payload: PairingPayload,
      options?: { background?: boolean }
    ): Promise<boolean> => {
      const background = Boolean(options?.background);
      if (activeConnection) {
        try {
          activeConnection.disconnect();
        } catch {
          // Ignore disconnect errors on previous instance
        }
        activeConnection = null;
      }

      const deviceId = get().deviceId || getOrCreateDeviceId();
      const existingToken =
        get().deviceToken ?? storage.getItem(STORAGE_KEYS.deviceToken) ?? undefined;

      set({
        pairingPayload: payload,
        connectionError: null,
        errorBanner: null,
        connectionMode: "connecting",
        bridgeName: payload.bridgeName ?? get().bridgeName,
      });

      const conn = createConnection({
        onStateChange: (mode, detail) => {
          set((state) => {
            let nextErr: string | null;
            if (mode === "disconnected") {
              nextErr = detail ? toFriendlyConnectError(detail) : state.connectionError;
            } else {
              // Online, connecting & background-retrying states never show red error banners
              nextErr = null;
            }
            const becameOnline =
              (mode === "lan" || mode === "relay") &&
              state.connectionMode !== "lan" &&
              state.connectionMode !== "relay";
            return {
              connectionMode: mode,
              connectionError: nextErr,
              errorBanner: nextErr,
              syncPromptHighlighted:
                mode === "disconnected"
                  ? false
                  : becameOnline
                    ? true
                    : state.syncPromptHighlighted,
            };
          });
        },
        onEndpointsUpdate: (lanUrls) => {
          const current = get().pairingPayload;
          if (!current) return;
          const updated: PairingPayload = { ...current, lanUrls: [...lanUrls] };
          set({ pairingPayload: updated });
          storage.setItem(STORAGE_KEYS.pairingPayload, JSON.stringify(updated));
        },
        onSnapshot: (snapshot, nextToken, bridgeName) => {
          if (nextToken) {
            storage.setItem(STORAGE_KEYS.deviceToken, nextToken);
            set({ deviceToken: nextToken });
          }
          if (bridgeName) {
            set({ bridgeName });
          }
          get().applySnapshot(snapshot);
        },
        onWampEvent: (event, stateSeq) => {
          get().applyWampEvent(event, stateSeq);
        },
        onBridgeStatus: (status) => {
          const wasLcuConnected = get().lcuConnected;
          set((state) => ({
            bridgeVersion: status.bridgeVersion ?? state.bridgeVersion,
            lcuConnected: status.lcuConnected,
            isMockLcu: status.isMockLcu,
            lcuDiscoverySource:
              status.lcuDiscoverySource ?? state.lcuDiscoverySource,
            settings: { ...status.settings },
            lastStateSeq: Math.max(state.lastStateSeq, status.stateSeq),
          }));
          if (!wasLcuConnected && status.lcuConnected) {
            void get().resyncFullState();
          }
        },
        onRevoked: (reason) => {
          storage.removeItem(STORAGE_KEYS.pairingPayload);
          storage.removeItem(STORAGE_KEYS.deviceToken);
          storage.removeItem(STORAGE_KEYS.cachedProfile);
          activeConnection = null;
          readyCheckAlertActive = false;
          set({
            ...INITIAL_DOMAIN_STATE,
            connectionMode: "disconnected",
            connectionError: reason || "Device pairing was revoked by PC bridge",
            errorBanner: reason || "Device pairing was revoked by PC bridge",
            pairingPayload: null,
            deviceToken: null,
            latencyMs: null,
          });
          triggerErrorHaptic(get().hapticsEnabled);
          get().pushToast({
            type: "warning",
            title: "Pairing Revoked",
            body: reason || "Re-scan the QR code on your PC to reconnect.",
          });
        },
        onLatency: (latencyMs) => {
          set({ latencyMs });
        },
      });

      activeConnection = conn;

      try {
        await conn.connect(payload, deviceId, existingToken, {
          retryOnFailure: background,
        });
        storage.setItem(STORAGE_KEYS.pairingPayload, JSON.stringify(get().pairingPayload ?? payload));
        triggerImpactHaptic(get().hapticsEnabled);
        return true;
      } catch (err) {
        const rawMessage =
          err instanceof Error ? err.message : "Failed to connect to PC bridge";
        if (background && activeConnection === conn && !/revoked/i.test(rawMessage)) {
          // Saved pairing: keep the cached profile on screen and keep retrying quietly
          set({
            connectionMode: "reconnecting",
            connectionError: null,
            errorBanner: null,
          });
          return false;
        }
        const message = toFriendlyConnectError(rawMessage);
        if (activeConnection === conn) {
          activeConnection = null;
        }
        set({
          connectionMode: "disconnected",
          connectionError: message,
          errorBanner: message,
        });
        return false;
      }
    },

    hydrateCachedProfile: (): boolean => {
      const cached = loadCachedProfile();
      if (!cached) {
        return false;
      }
      set((state) => ({
        summoner: state.summoner ?? cached.summoner,
        ranked: state.ranked ?? cached.ranked,
        matchHistory:
          state.matchHistory.length > 0
            ? state.matchHistory
            : cached.matchHistory,
        queues: state.queues.length > 0 ? state.queues : cached.queues,
        lastSyncedAt: state.lastSyncedAt ?? cached.lastSyncedAt,
      }));
      return true;
    },

    restoreSavedSession: async (): Promise<boolean> => {
      get().hydrateCachedProfile();

      const windowPairingUrl = extractInitialPairingUrlFromWindow();
      if (windowPairingUrl) {
        return get().connectWithPairingInput(windowPairingUrl);
      }

      const rawSaved = storage.getItem(STORAGE_KEYS.pairingPayload);
      if (!rawSaved) {
        return false;
      }

      try {
        const parsed = parsePairingInput(rawSaved);
        return await get().connectWithPairingPayload(parsed, { background: true });
      } catch {
        storage.removeItem(STORAGE_KEYS.pairingPayload);
        return false;
      }
    },

    disconnectAndUnpair: (): void => {
      if (activeConnection) {
        try {
          activeConnection.disconnect();
        } catch {
          // Ignore close errors
        }
        activeConnection = null;
      }
      readyCheckAlertActive = false;
      clearAllToastTimers();
      recentToastTimestamps.clear();
      storage.removeItem(STORAGE_KEYS.pairingPayload);
      storage.removeItem(STORAGE_KEYS.deviceToken);
      storage.removeItem(STORAGE_KEYS.cachedProfile);
      set({
        ...INITIAL_DOMAIN_STATE,
        activeTab: "profile",
        connectionMode: "disconnected",
        connectionError: null,
        errorBanner: null,
        latencyMs: null,
        pairingPayload: null,
        deviceToken: null,
        isSyncing: false,
        syncPromptHighlighted: false,
      });
    },

    resyncFullState: async (): Promise<FullStateSnapshot | null> => {
      if (!activeConnection || get().isSyncing) {
        return null;
      }
      set({ isSyncing: true, syncPromptHighlighted: false });
      try {
        if (!get().lcuConnected) {
          await get()
            .rpc("bridge.reconnectLcu")
            .catch(() => null);
        }
        const snapshot = await get().rpc("sync.fullState");
        get().applySnapshot(snapshot);
        return snapshot;
      } catch {
        return null;
      } finally {
        set({ isSyncing: false });
      }
    },

    setActiveTab: (tab: ActiveTab): void => {
      triggerSelectionHaptic(get().hapticsEnabled);
      set({ activeTab: tab });
    },

    setHapticsEnabled: (enabled: boolean): void => {
      storage.setItem(STORAGE_KEYS.hapticsEnabled, String(enabled));
      set({ hapticsEnabled: enabled });
    },

    setSoundEnabled: (enabled: boolean): void => {
      storage.setItem(STORAGE_KEYS.soundEnabled, String(enabled));
      set({ soundEnabled: enabled });
    },

    dismissToast: (id: string): void => {
      const existingTimer = toastTimers.get(id);
      if (existingTimer) {
        clearTimeout(existingTimer);
        toastTimers.delete(id);
      }
      set((state) => ({
        toasts: state.toasts.filter((t) => t.id !== id),
      }));
    },

    pushToast: ((
      toastOrMessage:
        | (Omit<ToastMessage, "id" | "createdAt" | "message"> & { message?: string })
        | string,
      type?: ToastMessage["type"],
      body?: string
    ): string => {
      const now = Date.now();
      const rawTitle =
        typeof toastOrMessage === "string"
          ? toastOrMessage
          : toastOrMessage.title;
      const resolvedType: ToastMessage["type"] =
        typeof toastOrMessage === "string"
          ? (type ?? "info")
          : toastOrMessage.type;
      const rawMessage =
        typeof toastOrMessage === "string"
          ? toastOrMessage
          : (toastOrMessage.message ?? toastOrMessage.title);
      const rawBody =
        typeof toastOrMessage === "string" ? body : toastOrMessage.body;
      const cleanBody = sanitizeToastBody(rawBody);
      const dedupeKey = `${resolvedType}:${rawTitle.trim().toLowerCase()}`;

      const existing = get().toasts.find(
        (t) => `${t.type}:${t.title.trim().toLowerCase()}` === dedupeKey
      );
      if (existing) {
        const prevTimer = toastTimers.get(existing.id);
        if (prevTimer) {
          clearTimeout(prevTimer);
        }
        const updatedEntry: ToastMessage = {
          id: existing.id,
          type: resolvedType,
          title: rawTitle,
          message: rawMessage,
          ...(cleanBody !== undefined ? { body: cleanBody } : {}),
          createdAt: now,
        };
        recentToastTimestamps.set(dedupeKey, now);
        set({ toasts: [updatedEntry] });
        const timer = setTimeout(() => {
          toastTimers.delete(existing.id);
          get().dismissToast(existing.id);
        }, TOAST_AUTO_DISMISS_MS);
        toastTimers.set(existing.id, timer);
        return existing.id;
      }

      const lastShownAt = recentToastTimestamps.get(dedupeKey);
      if (
        lastShownAt !== undefined &&
        now - lastShownAt < TOAST_DEDUPE_WINDOW_MS
      ) {
        return "";
      }

      clearAllToastTimers();

      const id = `toast-${++toastCounter}-${now.toString(36)}`;
      const entry: ToastMessage = {
        id,
        type: resolvedType,
        title: rawTitle,
        message: rawMessage,
        ...(cleanBody !== undefined ? { body: cleanBody } : {}),
        createdAt: now,
      };
      recentToastTimestamps.set(dedupeKey, now);
      set({ toasts: [entry] });
      const timer = setTimeout(() => {
        toastTimers.delete(id);
        get().dismissToast(id);
      }, TOAST_AUTO_DISMISS_MS);
      toastTimers.set(id, timer);
      return id;
    }) as RiftStoreState["pushToast"],

    applySnapshot: (snapshot: FullStateSnapshot): void => {
      const prev = get();
      const enteringReadyCheck =
        (snapshot.gameflowPhase === "ReadyCheck" ||
          (snapshot.readyCheck?.state === "InProgress" &&
            snapshot.readyCheck.playerResponse === "None")) &&
        prev.gameflowPhase !== "ReadyCheck" &&
        prev.readyCheck?.state !== "InProgress";

      if (
        snapshot.gameflowPhase !== "ReadyCheck" &&
        snapshot.readyCheck?.state !== "InProgress"
      ) {
        readyCheckAlertActive = false;
      }

      const preserveOfflineCache =
        !snapshot.lcuConnected && snapshot.summoner === null;
      const fallbackCache =
        preserveOfflineCache && !prev.summoner ? loadCachedProfile() : null;

      const nextSummoner = preserveOfflineCache
        ? (prev.summoner ?? fallbackCache?.summoner ?? null)
        : snapshot.summoner;
      const nextRanked = preserveOfflineCache
        ? (snapshot.ranked ?? prev.ranked ?? fallbackCache?.ranked ?? null)
        : snapshot.ranked;
      const nextMatchHistory = preserveOfflineCache
        ? snapshot.matchHistory && snapshot.matchHistory.length > 0
          ? snapshot.matchHistory
          : prev.matchHistory.length > 0
            ? prev.matchHistory
            : (fallbackCache?.matchHistory ?? [])
        : (snapshot.matchHistory ?? []);
      const nextQueues = preserveOfflineCache
        ? snapshot.queues && snapshot.queues.length > 0
          ? snapshot.queues
          : prev.queues.length > 0
            ? prev.queues
            : (fallbackCache?.queues ?? [])
        : (snapshot.queues ?? []);
      const nextLastSyncedAt =
        snapshot.summoner !== null
          ? Date.now()
          : (prev.lastSyncedAt ?? fallbackCache?.lastSyncedAt ?? null);

      set({
        lastStateSeq: snapshot.stateSeq,
        lastSyncedAt: nextLastSyncedAt,
        bridgeName: snapshot.bridgeName || prev.bridgeName,
        bridgeVersion: snapshot.bridgeVersion ?? prev.bridgeVersion,
        lcuConnected: snapshot.lcuConnected,
        isMockLcu: snapshot.isMockLcu,
        lcuDiscoverySource: snapshot.lcuDiscoverySource ?? null,
        gameflowPhase: snapshot.gameflowPhase,
        summoner: nextSummoner,
        ranked: nextRanked,
        matchHistory: nextMatchHistory,
        queues: nextQueues,
        lobby: snapshot.lobby,
        searchState: snapshot.searchState,
        receivedInvitations: snapshot.receivedInvitations ?? [],
        readyCheck: snapshot.readyCheck,
        champSelect: snapshot.champSelect,
        pickableChampionIds: snapshot.pickableChampionIds ?? [],
        bannableChampionIds: snapshot.bannableChampionIds ?? [],
        skinCarousel: snapshot.skinCarousel ?? [],
        runePages: snapshot.runePages ?? [],
        currentRunePageId: snapshot.currentRunePageId,
        recommendedRunePages: snapshot.recommendedRunePages ?? [],
        friends: snapshot.friends ?? [],
        friendRequests: snapshot.friendRequests ?? [],
        blockedPlayers: snapshot.blockedPlayers ?? [],
        conversations: snapshot.conversations ?? [],
        messagesByConversation: snapshot.messagesByConversation ?? {},
        ownedWardSkins: snapshot.ownedWardSkins ?? [],
        ownedEmotes: snapshot.ownedEmotes ?? [],
        equippedWardSkinId: snapshot.equippedWardSkinId ?? 0,
        emoteWheel: snapshot.emoteWheel
          ? { ...createEmptyEmoteWheel(), ...snapshot.emoteWheel }
          : createEmptyEmoteWheel(),
        settings: snapshot.settings
          ? { ...snapshot.settings }
          : { ...DEFAULT_SETTINGS },
      });

      if (snapshot.summoner !== null) {
        saveCachedProfile({
          summoner: nextSummoner,
          ranked: nextRanked,
          matchHistory: nextMatchHistory,
          queues: nextQueues,
          lastSyncedAt: nextLastSyncedAt,
        });
      }

      if (enteringReadyCheck) {
        triggerMatchFoundAlerts(get());
      }
    },

    applyWampEvent: (event: WampEventPayload, stateSeq: number): void => {
      const prev = get();
      if (stateSeq > 0 && prev.lastStateSeq > 0 && stateSeq <= prev.lastStateSeq) {
        return;
      }

      const hasSequenceGap =
        prev.lastStateSeq > 0 && stateSeq > prev.lastStateSeq + 1;

      const uri = normalizeLcuUri(event.uri);
      const isDelete = event.eventType === "Delete";
      const patch: Partial<RiftStoreState> = {
        lastStateSeq: Math.max(prev.lastStateSeq, stateSeq),
      };

      let shouldTriggerMatchFound = false;
      let shouldPersistProfileCache = false;

      if (uri === "/lol-gameflow/v1/gameflow-phase") {
        if (typeof event.data === "string") {
          const nextPhase = event.data as GameflowPhase;
          patch.gameflowPhase = nextPhase;
          if (nextPhase === "ReadyCheck") {
            if (prev.gameflowPhase !== "ReadyCheck") {
              shouldTriggerMatchFound = true;
            }
          } else {
            readyCheckAlertActive = false;
            if (prev.readyCheck?.state === "InProgress") {
              patch.readyCheck = null;
            }
          }
        }
      } else if (uri === "/lol-summoner/v1/current-summoner") {
        patch.summoner = isDelete ? null : (event.data as SummonerProfile);
        if (!isDelete && patch.summoner) {
          patch.lastSyncedAt = Date.now();
          shouldPersistProfileCache = true;
        }
      } else if (uri === "/lol-ranked/v1/current-ranked-stats") {
        patch.ranked = isDelete ? null : (event.data as RankedStats);
        if (prev.summoner !== null) {
          patch.lastSyncedAt = Date.now();
          shouldPersistProfileCache = true;
        }
      } else if (uri === "/lol-lobby/v2/lobby") {
        patch.lobby = isDelete ? null : (event.data as LobbyState);
      } else if (
        uri === "/lol-lobby/v2/lobby/matchmaking/search-state" ||
        uri === "/lol-matchmaking/v1/search"
      ) {
        patch.searchState = isDelete ? null : (event.data as SearchState);
      } else if (uri === "/lol-lobby/v2/received-invitations") {
        if (isDelete) {
          patch.receivedInvitations = [];
        } else if (Array.isArray(event.data)) {
          patch.receivedInvitations = event.data as ReceivedInvitation[];
        }
      } else if (uri === "/lol-matchmaking/v1/ready-check") {
        if (isDelete || !isRecord(event.data)) {
          patch.readyCheck = null;
          readyCheckAlertActive = false;
        } else {
          const nextRc = event.data as unknown as ReadyCheckState;
          patch.readyCheck = nextRc;
          if (
            nextRc.state === "InProgress" &&
            nextRc.playerResponse === "None"
          ) {
            shouldTriggerMatchFound = true;
          } else if (nextRc.state !== "InProgress") {
            readyCheckAlertActive = false;
          }
        }
      } else if (uri === "/lol-champ-select/v1/session") {
        patch.champSelect = isDelete
          ? null
          : (event.data as ChampSelectSession);
      } else if (uri === "/lol-champ-select/v1/skin-carousel-skins") {
        patch.skinCarousel = isDelete
          ? []
          : Array.isArray(event.data)
            ? (event.data as SkinCarouselItem[])
            : prev.skinCarousel;
      } else if (uri === "/lol-champ-select/v1/pickable-champion-ids") {
        patch.pickableChampionIds = isDelete
          ? []
          : Array.isArray(event.data)
            ? (event.data as number[])
            : prev.pickableChampionIds;
      } else if (uri === "/lol-champ-select/v1/bannable-champion-ids") {
        patch.bannableChampionIds = isDelete
          ? []
          : Array.isArray(event.data)
            ? (event.data as number[])
            : prev.bannableChampionIds;
      } else if (uri === "/lol-perks/v1/pages") {
        if (isDelete) {
          patch.runePages = [];
        } else if (Array.isArray(event.data)) {
          const pages = event.data as RunePage[];
          patch.runePages = pages;
          const activePage = pages.find((p) => p.current);
          if (activePage) {
            patch.currentRunePageId = activePage.id;
          }
        }
      } else if (uri.startsWith("/lol-perks/v1/pages/")) {
        const pageIdStr = uri.slice("/lol-perks/v1/pages/".length);
        const pageId = Number(pageIdStr);
        if (isDelete && Number.isFinite(pageId)) {
          patch.runePages = prev.runePages.filter((p) => p.id !== pageId);
          if (prev.currentRunePageId === pageId) {
            patch.currentRunePageId = patch.runePages[0]?.id ?? null;
          }
        } else if (!isDelete && isRecord(event.data)) {
          const updated = event.data as unknown as RunePage;
          const exists = prev.runePages.some((p) => p.id === updated.id);
          const nextPages = exists
            ? prev.runePages.map((p) =>
                p.id === updated.id
                  ? updated
                  : updated.current
                    ? { ...p, current: false }
                    : p
              )
            : [
                ...prev.runePages.map((p) =>
                  updated.current ? { ...p, current: false } : p
                ),
                updated,
              ];
          patch.runePages = nextPages;
          if (updated.current) {
            patch.currentRunePageId = updated.id;
          }
        }
      } else if (uri === "/lol-perks/v1/currentpage") {
        if (isDelete) {
          patch.currentRunePageId = null;
        } else if (typeof event.data === "number") {
          patch.currentRunePageId = event.data;
          patch.runePages = prev.runePages.map((p) => ({
            ...p,
            current: p.id === event.data,
          }));
        } else if (isRecord(event.data) && typeof event.data.id === "number") {
          const page = event.data as unknown as RunePage;
          patch.currentRunePageId = page.id;
          const exists = prev.runePages.some((p) => p.id === page.id);
          patch.runePages = exists
            ? prev.runePages.map((p) =>
                p.id === page.id
                  ? { ...page, current: true }
                  : { ...p, current: false }
              )
            : [
                ...prev.runePages.map((p) => ({ ...p, current: false })),
                { ...page, current: true },
              ];
        }
      } else if (uri === "/lol-chat/v1/friends") {
        if (isDelete) {
          patch.friends = [];
        } else if (Array.isArray(event.data)) {
          patch.friends = event.data as Friend[];
        }
      } else if (uri.startsWith("/lol-chat/v1/friends/")) {
        const friendId = decodeURIComponent(
          uri.slice("/lol-chat/v1/friends/".length)
        );
        if (isDelete) {
          patch.friends = prev.friends.filter(
            (f) => f.id !== friendId && f.puuid !== friendId
          );
        } else if (isRecord(event.data)) {
          const friend = event.data as unknown as Friend;
          const key = friend.id || friendId;
          const exists = prev.friends.some(
            (f) => f.id === key || (friend.puuid && f.puuid === friend.puuid)
          );
          patch.friends = exists
            ? prev.friends.map((f) =>
                f.id === key || (friend.puuid && f.puuid === friend.puuid)
                  ? { ...f, ...friend }
                  : f
              )
            : [...prev.friends, friend];
        }
      } else if (uri === "/lol-chat/v1/friend-requests") {
        if (isDelete) {
          patch.friendRequests = [];
        } else if (Array.isArray(event.data)) {
          patch.friendRequests = event.data as FriendRequest[];
        }
      } else if (uri.startsWith("/lol-chat/v1/friend-requests/")) {
        const reqId = decodeURIComponent(
          uri.slice("/lol-chat/v1/friend-requests/".length)
        );
        if (isDelete) {
          patch.friendRequests = prev.friendRequests.filter(
            (r) => r.id !== reqId && r.puuid !== reqId
          );
        } else if (isRecord(event.data)) {
          const req = event.data as unknown as FriendRequest;
          const exists = prev.friendRequests.some((r) => r.id === req.id);
          patch.friendRequests = exists
            ? prev.friendRequests.map((r) => (r.id === req.id ? req : r))
            : [...prev.friendRequests, req];
        }
      } else if (uri === "/lol-chat/v1/blocked-players") {
        if (isDelete) {
          patch.blockedPlayers = [];
        } else if (Array.isArray(event.data)) {
          patch.blockedPlayers = event.data as BlockedPlayer[];
        }
      } else if (uri.startsWith("/lol-chat/v1/blocked-players/")) {
        const blockedId = decodeURIComponent(
          uri.slice("/lol-chat/v1/blocked-players/".length)
        );
        if (isDelete) {
          patch.blockedPlayers = prev.blockedPlayers.filter(
            (b) => b.id !== blockedId && b.puuid !== blockedId
          );
        } else if (isRecord(event.data)) {
          const blocked = event.data as unknown as BlockedPlayer;
          const exists = prev.blockedPlayers.some((b) => b.id === blocked.id);
          patch.blockedPlayers = exists
            ? prev.blockedPlayers.map((b) =>
                b.id === blocked.id ? blocked : b
              )
            : [...prev.blockedPlayers, blocked];
        }
      } else if (uri === "/lol-chat/v1/conversations") {
        if (isDelete) {
          patch.conversations = [];
        } else if (Array.isArray(event.data)) {
          patch.conversations = event.data as ChatConversation[];
        }
      } else if (uri.startsWith("/lol-chat/v1/conversations/")) {
        const msgMatch = uri.match(
          /^\/lol-chat\/v1\/conversations\/([^/]+)\/messages(?:\/([^/]+))?$/
        );
        if (msgMatch) {
          const cid = decodeURIComponent(msgMatch[1]);
          const msgId = msgMatch[2] ? decodeURIComponent(msgMatch[2]) : null;
          const existingList = prev.messagesByConversation[cid] ?? [];

          if (isDelete && msgId) {
            patch.messagesByConversation = {
              ...prev.messagesByConversation,
              [cid]: existingList.filter((m) => m.id !== msgId),
            };
          } else if (Array.isArray(event.data)) {
            const incoming = event.data as ChatMessage[];
            const merged = dedupeMessages([...existingList, ...incoming]);
            patch.messagesByConversation = {
              ...prev.messagesByConversation,
              [cid]: merged,
            };
            const lastMsg = merged[merged.length - 1];
            if (lastMsg) {
              const convExists = prev.conversations.some((c) => c.id === cid);
              patch.conversations = convExists
                ? prev.conversations.map((c) =>
                    c.id === cid ? { ...c, lastMessage: lastMsg } : c
                  )
                : [
                    ...prev.conversations,
                    {
                      id: cid,
                      name: lastMsg.fromName ?? cid,
                      type: lastMsg.type === "groupchat" ? "championSelect" : "chat",
                      unreadMessageCount: 0,
                      lastMessage: lastMsg,
                    },
                  ];
            }
          } else if (isRecord(event.data)) {
            const msg = event.data as unknown as ChatMessage;
            const merged = dedupeMessages([...existingList, msg]);
            const isNewMessage = merged.length > existingList.length;
            patch.messagesByConversation = {
              ...prev.messagesByConversation,
              [cid]: merged,
            };

            const isFromSelf =
              prev.summoner !== null &&
              (msg.fromSummonerId === prev.summoner.summonerId ||
                msg.fromId === prev.summoner.puuid);

            const convExists = prev.conversations.some((c) => c.id === cid);
            patch.conversations = convExists
              ? prev.conversations.map((c) =>
                  c.id === cid
                    ? {
                        ...c,
                        lastMessage: msg,
                        unreadMessageCount:
                          isNewMessage && !isFromSelf
                            ? c.unreadMessageCount + 1
                            : c.unreadMessageCount,
                      }
                    : c
                )
              : [
                  ...prev.conversations,
                  {
                    id: cid,
                    name: msg.fromName ?? cid,
                    type: msg.type === "groupchat" ? "championSelect" : "chat",
                    unreadMessageCount: isNewMessage && !isFromSelf ? 1 : 0,
                    lastMessage: msg,
                  },
                ];
          }
        } else {
          const cid = decodeURIComponent(
            uri.slice("/lol-chat/v1/conversations/".length)
          );
          if (isDelete) {
            patch.conversations = prev.conversations.filter(
              (c) => c.id !== cid
            );
          } else if (isRecord(event.data)) {
            const conv = event.data as unknown as ChatConversation;
            const exists = prev.conversations.some((c) => c.id === conv.id);
            patch.conversations = exists
              ? prev.conversations.map((c) =>
                  c.id === conv.id ? { ...c, ...conv } : c
                )
              : [...prev.conversations, conv];
          }
        }
      } else if (
        uri === "/lol-loadouts/v4/loadouts" ||
        uri.startsWith("/lol-loadouts/v4/loadouts/")
      ) {
        if (!isDelete) {
          const parsed = parseLoadoutUpdate(
            event.data,
            prev.emoteWheel,
            prev.equippedWardSkinId
          );
          if (parsed.changed) {
            patch.emoteWheel = parsed.emoteWheel;
            patch.equippedWardSkinId = parsed.equippedWardSkinId;
          }
        }
      }

      set(patch);

      if (shouldPersistProfileCache) {
        const after = get();
        if (after.summoner !== null) {
          saveCachedProfile({
            summoner: after.summoner,
            ranked: after.ranked,
            matchHistory: after.matchHistory,
            queues: after.queues,
            lastSyncedAt: after.lastSyncedAt,
          });
        }
      }

      if (shouldTriggerMatchFound) {
        triggerMatchFoundAlerts(get());
      }

      if (hasSequenceGap) {
        void get().resyncFullState();
      }
    },

    rpc: rpcImpl as RiftStoreState["rpc"],

    executeOptimistic: async <T>(
      applyOptimistic: (state: RiftStoreState) => Partial<RiftStoreState>,
      action: () => Promise<T>,
      rollbackMessage?: string,
      options?: {
        forceToastOnError?: boolean;
        suppressToastOnError?: boolean;
      }
    ): Promise<T | null> => {
      const preState = get();
      const preSeq = preState.lastStateSeq;
      const optimisticPatch = applyOptimistic(preState);

      const rollbackPatch: Partial<RiftStoreState> = {};
      for (const key of Object.keys(optimisticPatch) as Array<
        keyof RiftStoreState
      >) {
        (rollbackPatch as Record<string, unknown>)[key] = preState[key];
      }

      if (Object.keys(optimisticPatch).length > 0) {
        set(optimisticPatch);
      }
      triggerSelectionHaptic(get().hapticsEnabled);

      try {
        return await action();
      } catch (err) {
        if (get().lastStateSeq === preSeq && Object.keys(rollbackPatch).length > 0) {
          set(rollbackPatch);
        }
        const errMsg = err instanceof Error ? err.message : String(err);
        const shouldShowToast = options?.forceToastOnError
          ? true
          : options?.suppressToastOnError
            ? false
            : !shouldSuppressErrorToast(get(), errMsg);
        if (shouldShowToast) {
          triggerErrorHaptic(get().hapticsEnabled);
          get().pushToast({
            type: "error",
            title: rollbackMessage ?? "Action failed",
            body: errMsg,
          });
        }
        return null;
      }
    },

    // ---- Profile & Match History ----
    loadMatchDetails: async (
      gameId: number
    ): Promise<MatchHistoryGame | null> => {
      set({ loadingMatchDetails: true, loadingMatchDetail: true });
      try {
        const details = await get().rpc("profile.getMatchDetails", { gameId });
        set({
          selectedMatchDetails: details,
          selectedMatchDetail: details,
          loadingMatchDetails: false,
          loadingMatchDetail: false,
        });
        return details;
      } catch (err) {
        set({ loadingMatchDetails: false, loadingMatchDetail: false });
        const errMsg = err instanceof Error ? err.message : String(err);
        if (!shouldSuppressErrorToast(get(), errMsg)) {
          triggerErrorHaptic(get().hapticsEnabled);
          get().pushToast({
            type: "error",
            title: "Could not load match details",
            body: errMsg,
          });
        }
        return null;
      }
    },

    clearMatchDetails: (): void => {
      set({
        selectedMatchDetails: null,
        selectedMatchDetail: null,
        loadingMatchDetails: false,
        loadingMatchDetail: false,
      });
    },

    // ---- Lobby & Matchmaking ----
    createLobby: async (queueId: number): Promise<LobbyState | null> => {
      if (queueId === CUSTOM_GAME_QUEUE_ID) {
        return get().createCustomLobby({
          mode: "CLASSIC",
          mapId: 11,
          pickModeId: 1,
          teamSize: 5,
        });
      }
      return get().executeOptimistic(
        () => ({}),
        async () => {
          const lobby = await get().rpc("lobby.create", { queueId });
          set({ lobby, activeTab: "play" });
          return lobby;
        },
        "Failed to create lobby"
      );
    },

    createCustomLobby: async (
      params: RpcParams<"lobby.createCustom">
    ): Promise<LobbyState | null> => {
      return get().executeOptimistic(
        () => ({}),
        async () => {
          const lobby = await get().rpc("lobby.createCustom", params);
          set({ lobby, activeTab: "play" });
          return lobby;
        },
        "Failed to create custom lobby"
      );
    },

    switchCustomTeam: async (): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        () => ({}),
        async () => {
          const res = await get().rpc("lobby.switchCustomTeam");
          return res;
        },
        "Failed to switch team"
      );
    },

    fetchAvailableBots: async (): Promise<AvailableBotChampion[]> => {
      try {
        const bots = await get().rpc("lobby.getAvailableBots");
        if (Array.isArray(bots)) {
          set({ availableBots: bots });
          return bots;
        }
        return get().availableBots;
      } catch {
        return get().availableBots;
      }
    },

    addCustomBot: async (params: {
      championId: number;
      botDifficulty: string;
      teamId: "100" | "200";
      position?: PositionPreference;
    }): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        () => ({}),
        async () => {
          const res = await get().rpc("lobby.addCustomBot", {
            championId: params.championId,
            botDifficulty: params.botDifficulty,
            teamId: params.teamId,
          });
          if (params.position && params.position !== "UNSELECTED") {
            const fallbackKey = `${params.teamId}:${params.championId}`;
            set((state) => ({
              botLaneAssignments: {
                ...state.botLaneAssignments,
                [fallbackKey]: params.position!,
              },
            }));
          }
          return res;
        },
        "Failed to add bot"
      );
    },

    removeCustomBot: async (params: {
      botId: string;
      championId?: number;
      teamId?: "100" | "200";
    }): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        () => ({}),
        async () => {
          const res = await get().rpc("lobby.removeCustomBot", params);
          return res;
        },
        "Failed to remove bot"
      );
    },

    setBotLaneAssignment: (
      botKey: string,
      position: PositionPreference
    ): void => {
      triggerSelectionHaptic(get().hapticsEnabled);
      set((state) => ({
        botLaneAssignments: {
          ...state.botLaneAssignments,
          [botKey]: position,
        },
      }));
    },

    startCustomChampSelect: async (): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        () => ({}),
        () => get().rpc("lobby.startCustomChampSelect"),
        "Failed to start custom match"
      );
    },

    leaveLobby: async (): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        () => ({ lobby: null, searchState: null, botLaneAssignments: {} }),
        () => get().rpc("lobby.leave"),
        "Failed to leave lobby"
      );
    },

    setPositions: async (
      firstPreference: PositionPreference,
      secondPreference: PositionPreference
    ): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        (state) => {
          if (!state.lobby) return {};
          const localId = state.lobby.localMember.summonerId;
          return {
            lobby: {
              ...state.lobby,
              localMember: {
                ...state.lobby.localMember,
                firstPositionPreference: firstPreference,
                secondPositionPreference: secondPreference,
              },
              members: state.lobby.members.map((m) =>
                m.summonerId === localId
                  ? {
                      ...m,
                      firstPositionPreference: firstPreference,
                      secondPositionPreference: secondPreference,
                    }
                  : m
              ),
            },
          };
        },
        () =>
          get().rpc("lobby.setRoles", { firstPreference, secondPreference }),
        "Failed to update lane preferences"
      );
    },

    inviteToLobby: async (
      toSummonerId: number
    ): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        () => ({}),
        async () => {
          const res = await get().rpc("lobby.invite", { toSummonerId });
          get().pushToast({
            type: "success",
            title: "Lobby Invite Sent",
          });
          return res;
        },
        "Failed to send lobby invitation"
      );
    },

    kickLobbyMember: async (
      summonerId: number
    ): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        (state) => {
          if (!state.lobby) return {};
          return {
            lobby: {
              ...state.lobby,
              members: state.lobby.members.filter(
                (m) => m.summonerId !== summonerId
              ),
            },
          };
        },
        () => get().rpc("lobby.kick", { summonerId }),
        "Failed to kick party member"
      );
    },

    promoteLobbyMember: async (
      summonerId: number
    ): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        (state) => {
          if (!state.lobby) return {};
          return {
            lobby: {
              ...state.lobby,
              localMember: {
                ...state.lobby.localMember,
                isLeader: state.lobby.localMember.summonerId === summonerId,
              },
              members: state.lobby.members.map((m) => ({
                ...m,
                isLeader: m.summonerId === summonerId,
              })),
            },
          };
        },
        () => get().rpc("lobby.promote", { summonerId }),
        "Failed to promote party leader"
      );
    },

    respondPartyInvite: async (
      invitationId: string,
      accept: boolean
    ): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        (state) => ({
          receivedInvitations: state.receivedInvitations.filter(
            (inv) => inv.invitationId !== invitationId
          ),
        }),
        () =>
          accept
            ? get().rpc("lobby.acceptInvitation", { invitationId })
            : get().rpc("lobby.declineInvitation", { invitationId }),
        accept ? "Failed to accept invite" : "Failed to decline invite"
      );
    },

    startSearch: async (): Promise<{ ok: true } | null> => {
      const currentLobby = get().lobby;
      const isCustomOrPractice = Boolean(
        currentLobby?.gameConfig?.isCustom ||
          currentLobby?.gameConfig?.gameMode?.toUpperCase() === "PRACTICETOOL"
      );
      return get().executeOptimistic(
        (state) => {
          if (isCustomOrPractice) return {};
          return {
            searchState: state.searchState ?? {
              searchState: "Searching",
              timeInQueue: 0,
              estimatedQueueTime: 60,
              isCurrentlyInQueue: true,
            },
          };
        },
        () => get().rpc("lobby.startQueue"),
        isCustomOrPractice
          ? "Failed to start Practice Tool"
          : "Failed to start matchmaking queue"
      );
    },

    stopSearch: async (): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        () => ({ searchState: null }),
        () => get().rpc("lobby.cancelQueue"),
        "Failed to cancel matchmaking queue"
      );
    },

    // ---- Ready Check & Bridge Settings ----
    acceptReadyCheck: async (): Promise<{ ok: true } | null> => {
      triggerImpactHaptic(get().hapticsEnabled);
      return get().executeOptimistic(
        (state) => ({
          readyCheck: state.readyCheck
            ? { ...state.readyCheck, playerResponse: "Accepted" }
            : state.readyCheck,
        }),
        () => get().rpc("readyCheck.accept"),
        "Failed to accept match"
      );
    },

    declineReadyCheck: async (): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        (state) => ({
          readyCheck: state.readyCheck
            ? { ...state.readyCheck, playerResponse: "Declined" }
            : state.readyCheck,
        }),
        () => get().rpc("readyCheck.decline"),
        "Failed to decline match"
      );
    },

    setAutoAccept: async (
      enabled: boolean,
      delayMs?: number
    ): Promise<BridgeSettings | null> => {
      return get().executeOptimistic(
        (state) => ({
          settings: {
            ...state.settings,
            autoAccept: enabled,
            ...(delayMs !== undefined ? { autoAcceptDelayMs: delayMs } : {}),
          },
        }),
        async () => {
          const updated = await get().rpc("settings.setAutoAccept", {
            enabled,
            ...(delayMs !== undefined ? { delayMs } : {}),
          });
          set({ settings: { ...updated } });
          return updated;
        },
        "Failed to update Auto-Accept setting"
      );
    },

    setLeagueInstallDir: async (
      installDir: string | null
    ): Promise<BridgeSettings | null> => {
      return get().executeOptimistic(
        (state) => ({
          settings: {
            ...state.settings,
            leagueInstallDir: installDir ?? undefined,
          },
        }),
        async () => {
          const updated = await get().rpc("bridge.setLeagueInstallDir", {
            installDir,
          });
          set({ settings: { ...updated } });
          get().pushToast({
            type: "success",
            title: "Install Path Saved",
          });
          return updated;
        },
        "Failed to update League install directory"
      );
    },

    // ---- Social & Chat ----
    sendChatMessage: async (
      conversationId: string,
      body: string,
      _toSummonerId?: number
    ): Promise<ChatMessage | null> => {
      const trimmed = body.trim();
      if (!trimmed) return null;

      return get().executeOptimistic(
        () => ({}),
        async () => {
          const sent = await get().rpc("social.sendMessage", {
            conversationId,
            body: trimmed,
          });
          set((state) => {
            const existing = state.messagesByConversation[conversationId] ?? [];
            const merged = dedupeMessages([...existing, sent]);
            return {
              messagesByConversation: {
                ...state.messagesByConversation,
                [conversationId]: merged,
              },
              conversations: state.conversations.map((c) =>
                c.id === conversationId ? { ...c, lastMessage: sent } : c
              ),
            };
          });
          return sent;
        },
        "Failed to send message"
      );
    },

    openConversation: async (
      friendId: string
    ): Promise<ChatConversation | null> => {
      return get().executeOptimistic(
        () => ({}),
        async () => {
          const conv = await get().rpc("social.openConversation", { friendId });
          set((state) => {
            const exists = state.conversations.some((c) => c.id === conv.id);
            return {
              conversations: exists
                ? state.conversations.map((c) =>
                    c.id === conv.id ? { ...c, ...conv } : c
                  )
                : [conv, ...state.conversations],
            };
          });
          return conv;
        },
        "Failed to open conversation"
      );
    },

    sendFriendRequest: async (
      gameName: string,
      tagLine: string
    ): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        () => ({}),
        async () => {
          const res = await get().rpc("social.sendFriendRequest", {
            gameName: gameName.trim(),
            tagLine: tagLine.trim().replace(/^#/, ""),
          });
          get().pushToast({
            type: "success",
            title: "Friend Request Sent",
            body: `${gameName.trim()}#${tagLine.trim().replace(/^#/, "")}`,
          });
          return res;
        },
        "Failed to send friend request"
      );
    },

    respondFriendRequest: async (
      id: string,
      accept: boolean
    ): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        (state) => ({
          friendRequests: state.friendRequests.filter((r) => r.id !== id),
        }),
        () =>
          accept
            ? get().rpc("social.acceptFriendRequest", { id })
            : get().rpc("social.declineFriendRequest", { id }),
        accept
          ? "Failed to accept friend request"
          : "Failed to decline friend request"
      );
    },

    removeFriend: async (id: string): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        (state) => ({
          friends: state.friends.filter((f) => f.id !== id && f.puuid !== id),
        }),
        () => get().rpc("social.removeFriend", { id }),
        "Failed to remove friend"
      );
    },

    blockPlayer: (async (
      targetOrId:
        | { summonerId?: number; puuid?: string; id?: string }
        | number
        | string,
      puuid?: string
    ): Promise<{ ok: true } | null> => {
      const target: { summonerId?: number; puuid?: string; id?: string } =
        typeof targetOrId === "number"
          ? { summonerId: targetOrId, ...(puuid ? { puuid } : {}) }
          : typeof targetOrId === "string"
            ? { id: targetOrId, ...(puuid ? { puuid } : {}) }
            : targetOrId;

      return get().executeOptimistic(
        (state) => ({
          friends: state.friends.filter(
            (f) =>
              (target.id ? f.id !== target.id : true) &&
              (target.puuid ? f.puuid !== target.puuid : true) &&
              (target.summonerId !== undefined
                ? f.summonerId !== target.summonerId
                : true)
          ),
        }),
        () => get().rpc("social.blockPlayer", target),
        "Failed to block player"
      );
    }) as RiftStoreState["blockPlayer"],

    unblockPlayer: async (id: string): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        (state) => ({
          blockedPlayers: state.blockedPlayers.filter(
            (b) => b.id !== id && b.puuid !== id
          ),
        }),
        () => get().rpc("social.unblockPlayer", { id }),
        "Failed to unblock player"
      );
    },

    // ---- Champion Select ----
    hoverChampion: async (
      actionId: number,
      championId: number,
      actionType?: ChampSelectActionKind
    ): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        (state) => {
          if (!state.champSelect || actionId < 0) return {};
          return {
            champSelect: {
              ...state.champSelect,
              actions: state.champSelect.actions.map((group) =>
                group.map((a) =>
                  Number(a.id) === Number(actionId) ? { ...a, championId } : a
                )
              ),
            },
          };
        },
        () =>
          get().rpc("champSelect.hover", {
            actionId,
            championId,
            ...(actionType ? { actionType } : {}),
          }),
        "Failed to hover champion"
      );
    },

    completeChampSelectAction: async (
      actionId: number,
      championId?: number,
      actionType?: ChampSelectActionKind
    ): Promise<{ ok: true } | null> => {
      triggerImpactHaptic(get().hapticsEnabled);
      const cs = get().champSelect;
      const currentAction = cs
        ? (resolveLocalActiveChampSelectAction(cs, {
            preferredActionId: actionId,
            expectedType: actionType,
            allowPlanningPick: false,
          }) ??
            cs.actions
              .flat()
              .find((a) => Number(a.id) === Number(actionId)) ??
            null)
        : null;
      const resolvedType: ChampSelectActionKind =
        actionType ?? (currentAction?.type === "ban" ? "ban" : "pick");
      const resolvedChampionId =
        championId !== undefined && championId > 0
          ? championId
          : (currentAction?.championId ?? 0);

      // Do NOT optimistically mark completed=true before LCU confirms; otherwise
      // any LCU rejection or race prematurely flips the UI to "Waiting for your turn".
      const preSeq = get().lastStateSeq;
      return get().executeOptimistic(
        () => ({}),
        async () => {
          const res =
            resolvedType === "ban"
              ? await get().rpc("champSelect.ban", {
                  actionId,
                  championId: resolvedChampionId,
                  completed: true,
                  actionType: "ban",
                })
              : await get().rpc("champSelect.lock", {
                  actionId,
                  championId: resolvedChampionId,
                  actionType: "pick",
                });
          if (res && "session" in res && res.session) {
            const currentCs = get().champSelect;
            const currentActionStillIncomplete =
              actionId >= 0 &&
              Boolean(
                currentCs?.actions
                  ?.flat()
                  .find((a) => Number(a.id) === Number(actionId) && !a.completed)
              );
            const returnedActionCompleted =
              actionId >= 0 &&
              Boolean(
                res.session.actions
                  ?.flat()
                  .find((a) => Number(a.id) === Number(actionId) && a.completed)
              );
            if (
              get().lastStateSeq === preSeq ||
              (currentActionStillIncomplete && returnedActionCompleted)
            ) {
              set({ champSelect: res.session });
            }
          }
          return { ok: true as const };
        },
        resolvedType === "ban"
          ? "Failed to ban champion"
          : "Failed to lock in champion",
        { forceToastOnError: true }
      );
    },

    benchSwap: async (championId: number): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        () => ({}),
        () => get().rpc("champSelect.benchSwap", { championId }),
        "Failed to swap bench champion"
      );
    },

    rerollChampSelect: async (): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        (state) => {
          if (!state.champSelect) return {};
          return {
            champSelect: {
              ...state.champSelect,
              rerollsRemaining: Math.max(
                0,
                state.champSelect.rerollsRemaining - 1
              ),
            },
          };
        },
        () => get().rpc("champSelect.reroll"),
        "Failed to reroll champion"
      );
    },

    updateMySelection: async (
      patch: ChampSelectSelectionUpdate
    ): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        (state) => {
          if (!state.champSelect) return {};
          const localCell = state.champSelect.localPlayerCellId;
          return {
            champSelect: {
              ...state.champSelect,
              myTeam: state.champSelect.myTeam.map((member) =>
                member.cellId === localCell
                  ? {
                      ...member,
                      ...(patch.spell1Id !== undefined
                        ? { spell1Id: patch.spell1Id }
                        : {}),
                      ...(patch.spell2Id !== undefined
                        ? { spell2Id: patch.spell2Id }
                        : {}),
                      ...(patch.selectedSkinId !== undefined
                        ? { selectedSkinId: patch.selectedSkinId }
                        : {}),
                      ...(patch.wardSkinId !== undefined
                        ? { wardSkinId: patch.wardSkinId }
                        : {}),
                    }
                  : member
              ),
            },
          };
        },
        () => {
          const hasSpells =
            patch.spell1Id !== undefined && patch.spell2Id !== undefined;
          const hasSkin = patch.selectedSkinId !== undefined;
          const hasWard = patch.wardSkinId !== undefined;

          if (hasSpells && !hasSkin && !hasWard) {
            return get().rpc("champSelect.setSpells", {
              spell1Id: patch.spell1Id as number,
              spell2Id: patch.spell2Id as number,
            });
          }
          if (hasSkin && !hasSpells && !hasWard) {
            return get().rpc("champSelect.setSkin", {
              skinId: patch.selectedSkinId as number,
            });
          }
          if (hasWard && !hasSpells && !hasSkin) {
            return get().rpc("champSelect.setWardSkin", {
              wardSkinId: patch.wardSkinId as number,
            });
          }
          return get().rpc<{ ok: true }>(
            "champSelect.updateMySelection",
            patch as Record<string, unknown>
          );
        },
        "Failed to update Champion Select loadout"
      );
    },

    handleChampSelectSwap: async (
      kind: "trade" | "pickOrder" | "position",
      id: number,
      action: "request" | "accept" | "decline" | "cancel"
    ): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        () => ({}),
        () => {
          if (kind === "trade") {
            if (action === "request") {
              return get().rpc("champSelect.requestTrade", { tradeId: id });
            }
            if (action === "accept") {
              return get().rpc("champSelect.acceptTrade", { tradeId: id });
            }
            if (action === "decline") {
              return get().rpc("champSelect.declineTrade", { tradeId: id });
            }
            return get().rpc("champSelect.cancelTrade", { tradeId: id });
          }
          if (kind === "pickOrder") {
            if (action === "request") {
              return get().rpc("champSelect.requestPickOrderSwap", {
                swapId: id,
              });
            }
            if (action === "accept") {
              return get().rpc("champSelect.acceptPickOrderSwap", {
                swapId: id,
              });
            }
            if (action === "decline") {
              return get().rpc("champSelect.declinePickOrderSwap", {
                swapId: id,
              });
            }
            return get().rpc<{ ok: true }>("champSelect.swap", {
              kind,
              id,
              action,
            });
          }
          if (action === "request") {
            return get().rpc("champSelect.requestPositionSwap", { swapId: id });
          }
          if (action === "accept") {
            return get().rpc("champSelect.acceptPositionSwap", { swapId: id });
          }
          if (action === "decline") {
            return get().rpc("champSelect.declinePositionSwap", { swapId: id });
          }
          return get().rpc<{ ok: true }>("champSelect.swap", {
            kind,
            id,
            action,
          });
        },
        "Swap request failed"
      );
    },

    reportChampSelectPlayer: async (
      payload: ChampSelectReportInput
    ): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        () => ({}),
        async () => {
          const res = await get().rpc<{ ok: true }>(
            "champSelect.reportPlayer",
            payload as unknown as Record<string, unknown>
          );
          get().pushToast({
            type: "success",
            title: "Player Report Submitted",
          });
          return res;
        },
        "Failed to submit report"
      );
    },

    sendChampSelectChat: async (body: string): Promise<ChatMessage | null> => {
      const trimmed = body.trim();
      if (!trimmed) return null;

      return get().executeOptimistic(
        () => ({}),
        async () => {
          const msg = await get().rpc("champSelect.sendChat", {
            body: trimmed,
          });
          const cid = get().champSelect?.chatDetails?.multiUserChatId;
          if (cid) {
            set((state) => ({
              messagesByConversation: {
                ...state.messagesByConversation,
                [cid]: dedupeMessages([
                  ...(state.messagesByConversation[cid] ?? []),
                  msg,
                ]),
              },
            }));
          }
          return msg;
        },
        "Failed to send champion select message"
      );
    },

    // ---- Runes ----
    fetchRecommendedRunes: async (
      championId: number,
      position = "MIDDLE",
      mapId = 11
    ): Promise<RecommendedRunePage[]> => {
      try {
        const recommended = await get().rpc<RecommendedRunePage[]>(
          "runes.getRecommended",
          { championId, position, mapId }
        );
        const list = Array.isArray(recommended) ? recommended : [];
        set({ recommendedRunePages: list });
        return list;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        if (!shouldSuppressErrorToast(get(), errMsg)) {
          get().pushToast({
            type: "error",
            title: "Could not load recommended runes",
            body: errMsg,
          });
        }
        return [];
      }
    },

    applyRecommendedRunes: async (
      rec: RecommendedRunePage,
      championId = 0,
      championName?: string
    ): Promise<RunePage | null> => {
      const cleanPerks = (rec.perks ?? [])
        .map((p) => Number(p))
        .filter((n) => Number.isInteger(n) && n > 0);
      const baseTitle =
        rec.title || rec.keystoneName || "Recommended";
      const pageTitle =
        championName &&
        !baseTitle.toLowerCase().startsWith(championName.toLowerCase())
          ? `${championName} · ${baseTitle}`.slice(0, 48)
          : baseTitle.slice(0, 48);

      return get().executeOptimistic(
        () => ({}),
        async () => {
          const saved = await get().rpc("runes.applyRecommended", {
            championId,
            position: rec.position,
            primaryStyleId: rec.primaryPerkStyleId,
            subStyleId: rec.secondaryPerkStyleId,
            selectedPerkIds: cleanPerks,
            name: pageTitle,
          });

          set((state) => {
            const exists = state.runePages.some((p) => p.id === saved.id);
            const nextPages = exists
              ? state.runePages.map((p) =>
                  p.id === saved.id
                    ? { ...saved, current: true }
                    : { ...p, current: false }
                )
              : [
                  ...state.runePages.map((p) => ({ ...p, current: false })),
                  { ...saved, current: true },
                ];
            return {
              runePages: nextPages,
              currentRunePageId: saved.id,
            };
          });

          get().pushToast({
            type: "success",
            title: "Runes Equipped",
            body: saved.name || pageTitle,
          });
          return saved;
        },
        "Failed to equip recommended runes"
      );
    },

    selectRunePage: async (pageId: number): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        (state) => ({
          currentRunePageId: pageId,
          runePages: state.runePages.map((p) => ({
            ...p,
            current: p.id === pageId,
          })),
        }),
        () => get().rpc("runes.setCurrentPage", { pageId }),
        "Failed to select rune page"
      );
    },

    saveRunePage: async (
      page: SaveRunePagePayload
    ): Promise<RunePage | null> => {
      return get().executeOptimistic(
        () => ({}),
        async () => {
          const saved =
            page.id !== undefined
              ? await get().rpc("runes.updatePage", {
                  pageId: page.id,
                  name: page.name,
                  primaryStyleId: page.primaryStyleId,
                  subStyleId: page.subStyleId,
                  selectedPerkIds: page.selectedPerkIds,
                  current: page.current ?? true,
                })
              : await get().rpc("runes.createPage", {
                  name: page.name,
                  primaryStyleId: page.primaryStyleId,
                  subStyleId: page.subStyleId,
                  selectedPerkIds: page.selectedPerkIds,
                  current: page.current ?? true,
                });

          set((state) => {
            const exists = state.runePages.some((p) => p.id === saved.id);
            const nextPages = exists
              ? state.runePages.map((p) =>
                  p.id === saved.id
                    ? saved
                    : saved.current
                      ? { ...p, current: false }
                      : p
                )
              : [
                  ...state.runePages.map((p) =>
                    saved.current ? { ...p, current: false } : p
                  ),
                  saved,
                ];
            return {
              runePages: nextPages,
              currentRunePageId: saved.current
                ? saved.id
                : state.currentRunePageId,
            };
          });

          get().pushToast({
            type: "success",
            title: "Rune Page Saved",
            body: saved.name,
          });
          return saved;
        },
        "Failed to save rune page"
      );
    },

    deleteRunePage: async (pageId: number): Promise<{ ok: true } | null> => {
      return get().executeOptimistic(
        (state) => {
          const nextPages = state.runePages.filter((p) => p.id !== pageId);
          return {
            runePages: nextPages,
            currentRunePageId:
              state.currentRunePageId === pageId
                ? (nextPages[0]?.id ?? null)
                : state.currentRunePageId,
          };
        },
        () => get().rpc("runes.deletePage", { pageId }),
        "Failed to delete rune page"
      );
    },

    // ---- Cosmetics ----
    setWardSkin: async (
      wardSkinId: number
    ): Promise<{ equippedWardSkinId: number } | null> => {
      return get().executeOptimistic(
        () => ({ equippedWardSkinId: wardSkinId }),
        async () => {
          const res = await get().rpc("cosmetics.setWardSkin", { wardSkinId });
          set({ equippedWardSkinId: res.equippedWardSkinId });
          return res;
        },
        "Failed to equip ward skin"
      );
    },

    setEmoteWheel: async (
      wheel: Partial<Record<EmoteWheelSlot, number | null>>
    ): Promise<{ emoteWheel: Record<EmoteWheelSlot, number | null> } | null> => {
      return get().executeOptimistic(
        (state) => ({
          emoteWheel: { ...state.emoteWheel, ...wheel },
        }),
        async () => {
          const res = await get().rpc("cosmetics.setEmoteWheel", { wheel });
          set({
            emoteWheel: { ...createEmptyEmoteWheel(), ...res.emoteWheel },
          });
          return res;
        },
        "Failed to update emote wheel"
      );
    },
  };
});
