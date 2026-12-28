import { z } from "zod";
import type {
  AvailableBotChampion,
  BlockedPlayer,
  ChampSelectSession,
  ChatConversation,
  ChatMessage,
  EmoteItem,
  EmoteWheelSlot,
  Friend,
  FriendRequest,
  GameflowPhase,
  GameQueue,
  LobbyState,
  MatchHistoryGame,
  PositionPreference,
  RankedStats,
  ReadyCheckState,
  ReceivedInvitation,
  RecommendedRunePage,
  RunePage,
  SearchState,
  SkinCarouselItem,
  SummonerProfile,
  WampEventPayload,
  WardSkinItem,
} from "./lcu-types.js";

export const BridgeSettingsSchema = z.object({
  autoAccept: z.boolean(),
  autoAcceptDelayMs: z.number().int().min(0).max(15000),
  leagueInstallDir: z.string().optional(),
});

export interface BridgeSettings {
  autoAccept: boolean;
  autoAcceptDelayMs: number;
  leagueInstallDir?: string;
}

export interface FullStateSnapshot {
  stateSeq: number;
  bridgeName: string;
  bridgeVersion?: string;
  lcuConnected: boolean;
  isMockLcu: boolean;
  lcuDiscoverySource?: string;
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
}

export interface RpcMethodMap {
  "sync.fullState": {
    params: Record<string, never> | undefined;
    result: FullStateSnapshot;
  };
  "profile.getMatchDetails": {
    params: { gameId: number };
    result: MatchHistoryGame;
  };
  "profile.refresh": {
    params: Record<string, never> | undefined;
    result: {
      summoner: SummonerProfile | null;
      ranked: RankedStats | null;
      matchHistory: MatchHistoryGame[];
    };
  };
  "lobby.create": {
    params: { queueId: number };
    result: LobbyState;
  };
  "lobby.createCustom": {
    params: {
      mode: "PRACTICETOOL" | "CLASSIC" | "ARAM";
      mapId?: 11 | 12;
      pickModeId?: 1 | 2 | 4 | 6;
      teamSize?: number;
      lobbyName?: string;
    };
    result: LobbyState;
  };
  "lobby.switchCustomTeam": {
    params: Record<string, never> | undefined;
    result: { ok: true };
  };
  "lobby.addCustomBot": {
    params: {
      championId: number;
      botDifficulty: string;
      teamId: "100" | "200";
    };
    result: { ok: true };
  };
  "lobby.removeCustomBot": {
    params: {
      botId: string;
      championId?: number;
      teamId?: "100" | "200";
    };
    result: { ok: true };
  };
  "lobby.getAvailableBots": {
    params: Record<string, never> | undefined;
    result: AvailableBotChampion[];
  };
  "lobby.startCustomChampSelect": {
    params: Record<string, never> | undefined;
    result: { ok: true };
  };
  "lobby.leave": {
    params: Record<string, never> | undefined;
    result: { ok: true };
  };
  "lobby.setRoles": {
    params: {
      firstPreference: PositionPreference;
      secondPreference: PositionPreference;
    };
    result: { ok: true };
  };
  "lobby.startQueue": {
    params: Record<string, never> | undefined;
    result: { ok: true };
  };
  "lobby.cancelQueue": {
    params: Record<string, never> | undefined;
    result: { ok: true };
  };
  "lobby.invite": {
    params: { toSummonerId: number };
    result: { ok: true };
  };
  "lobby.kick": {
    params: { summonerId: number };
    result: { ok: true };
  };
  "lobby.promote": {
    params: { summonerId: number };
    result: { ok: true };
  };
  "lobby.acceptInvitation": {
    params: { invitationId: string };
    result: { ok: true };
  };
  "lobby.declineInvitation": {
    params: { invitationId: string };
    result: { ok: true };
  };
  "lobby.playAgain": {
    params: Record<string, never> | undefined;
    result: { ok: true };
  };
  "readyCheck.accept": {
    params: Record<string, never> | undefined;
    result: { ok: true };
  };
  "readyCheck.decline": {
    params: Record<string, never> | undefined;
    result: { ok: true };
  };
  "settings.setAutoAccept": {
    params: { enabled: boolean; delayMs?: number };
    result: BridgeSettings;
  };
  "bridge.setLeagueInstallDir": {
    params: { installDir: string | null };
    result: BridgeSettings;
  };
  "bridge.reconnectLcu": {
    params: Record<string, never> | undefined;
    result: { lcuConnected: boolean };
  };
  "social.setStatus": {
    params: {
      availability?: "chat" | "away" | "dnd" | "offline" | "mobile";
      statusMessage?: string;
    };
    result: { ok: true };
  };
  "social.sendFriendRequest": {
    params: { gameName: string; tagLine: string };
    result: { ok: true };
  };
  "social.acceptFriendRequest": {
    params: { id: string };
    result: { ok: true };
  };
  "social.declineFriendRequest": {
    params: { id: string };
    result: { ok: true };
  };
  "social.removeFriend": {
    params: { id: string };
    result: { ok: true };
  };
  "social.blockPlayer": {
    params: { summonerId?: number; puuid?: string; id?: string };
    result: { ok: true };
  };
  "social.unblockPlayer": {
    params: { id: string };
    result: { ok: true };
  };
  "social.getMessages": {
    params: { conversationId: string };
    result: ChatMessage[];
  };
  "social.sendMessage": {
    params: { conversationId: string; body: string };
    result: ChatMessage;
  };
  "social.openConversation": {
    params: { friendId: string };
    result: ChatConversation;
  };
  "champSelect.hover": {
    params: {
      actionId: number;
      championId: number;
      actionType?: "ban" | "pick";
    };
    result: { ok: true };
  };
  "champSelect.lock": {
    params: {
      actionId: number;
      championId: number;
      actionType?: "ban" | "pick";
    };
    result: { ok: true; session?: ChampSelectSession };
  };
  "champSelect.ban": {
    params: {
      actionId: number;
      championId: number;
      completed?: boolean;
      actionType?: "ban" | "pick";
    };
    result: { ok: true; session?: ChampSelectSession };
  };
  "champSelect.declareIntent": {
    params: { championId: number };
    result: { ok: true };
  };
  "champSelect.setSpells": {
    params: { spell1Id: number; spell2Id: number };
    result: { ok: true };
  };
  "champSelect.setSkin": {
    params: { skinId: number };
    result: { ok: true };
  };
  "champSelect.setWardSkin": {
    params: { wardSkinId: number };
    result: { ok: true };
  };
  "champSelect.reroll": {
    params: Record<string, never> | undefined;
    result: { ok: true };
  };
  "champSelect.benchSwap": {
    params: { championId: number };
    result: { ok: true };
  };
  "champSelect.requestTrade": {
    params: { tradeId: number };
    result: { ok: true };
  };
  "champSelect.acceptTrade": {
    params: { tradeId: number };
    result: { ok: true };
  };
  "champSelect.declineTrade": {
    params: { tradeId: number };
    result: { ok: true };
  };
  "champSelect.cancelTrade": {
    params: { tradeId: number };
    result: { ok: true };
  };
  "champSelect.requestPickOrderSwap": {
    params: { swapId: number };
    result: { ok: true };
  };
  "champSelect.acceptPickOrderSwap": {
    params: { swapId: number };
    result: { ok: true };
  };
  "champSelect.declinePickOrderSwap": {
    params: { swapId: number };
    result: { ok: true };
  };
  "champSelect.requestPositionSwap": {
    params: { swapId: number };
    result: { ok: true };
  };
  "champSelect.acceptPositionSwap": {
    params: { swapId: number };
    result: { ok: true };
  };
  "champSelect.declinePositionSwap": {
    params: { swapId: number };
    result: { ok: true };
  };
  "champSelect.sendChat": {
    params: { body: string };
    result: ChatMessage;
  };
  "champSelect.dodge": {
    params: Record<string, never> | undefined;
    result: { ok: true };
  };
  "runes.setCurrentPage": {
    params: { pageId: number };
    result: { ok: true };
  };
  "runes.createPage": {
    params: {
      name: string;
      primaryStyleId: number;
      subStyleId: number;
      selectedPerkIds: number[];
      current?: boolean;
    };
    result: RunePage;
  };
  "runes.updatePage": {
    params: {
      pageId: number;
      name: string;
      primaryStyleId: number;
      subStyleId: number;
      selectedPerkIds: number[];
      current?: boolean;
    };
    result: RunePage;
  };
  "runes.deletePage": {
    params: { pageId: number };
    result: { ok: true };
  };
  "runes.applyRecommended": {
    params: {
      championId: number;
      position?: string;
      primaryStyleId: number;
      subStyleId: number;
      selectedPerkIds: number[];
      name?: string;
    };
    result: RunePage;
  };
  "cosmetics.setWardSkin": {
    params: { wardSkinId: number };
    result: { equippedWardSkinId: number };
  };
  "cosmetics.setEmoteSlot": {
    params: { slot: EmoteWheelSlot; emoteId: number | null };
    result: { emoteWheel: Record<EmoteWheelSlot, number | null> };
  };
  "cosmetics.setEmoteWheel": {
    params: { wheel: Partial<Record<EmoteWheelSlot, number | null>> };
    result: { emoteWheel: Record<EmoteWheelSlot, number | null> };
  };
}

export type RpcMethod = keyof RpcMethodMap;
export type RpcParams<M extends RpcMethod> = RpcMethodMap[M]["params"];
export type RpcResult<M extends RpcMethod> = RpcMethodMap[M]["result"];

export interface RpcRequest<M extends RpcMethod = RpcMethod> {
  kind: "rpc.req";
  id: string;
  method: M;
  params?: RpcParams<M> extends undefined ? Record<string, unknown> : RpcParams<M>;
}

export type RpcResponse<M extends RpcMethod = RpcMethod> =
  | {
      kind: "rpc.res";
      id: string;
      ok: true;
      data: RpcResult<M>;
      error?: undefined;
    }
  | {
      kind: "rpc.res";
      id: string;
      ok: false;
      data?: undefined;
      error: string;
    };

export type BridgeWireMessage =
  | {
      kind: "auth.hello";
      deviceId: string;
      deviceName?: string;
      deviceToken?: string;
    }
  | {
      kind: "auth.ok";
      deviceToken: string;
      bridgeName: string;
      snapshot: FullStateSnapshot;
      /** Current reachable bridge endpoints (tunnel wss:// + LAN ws://) so phones can self-heal saved links */
      lanUrls?: string[];
    }
  | {
      kind: "auth.revoked";
      reason: string;
    }
  | {
      kind: "rpc.req";
      id: string;
      method: RpcMethod;
      params?: Record<string, unknown>;
    }
  | {
      kind: "rpc.res";
      id: string;
      ok: boolean;
      data?: unknown;
      error?: string;
    }
  | {
      kind: "lcu.event";
      stateSeq: number;
      event: WampEventPayload;
    }
  | {
      kind: "state.snapshot";
      snapshot: FullStateSnapshot;
    }
  | {
      kind: "bridge.status";
      stateSeq: number;
      bridgeVersion?: string;
      lcuConnected: boolean;
      isMockLcu: boolean;
      settings: BridgeSettings;
      lcuDiscoverySource?: string;
      lcuStatusHint?: string;
      lanUrls?: string[];
    }
  | {
      kind: "ping";
      ts: number;
    }
  | {
      kind: "pong";
      ts: number;
    };

export const E2EEnvelopeSchema = z.object({
  type: z.literal("e2e"),
  seq: z.number().int().positive(),
  nonce: z.string().min(1),
  box: z.string().min(1),
  senderId: z.string().min(1).optional(),
});

export type E2EEnvelope = z.infer<typeof E2EEnvelopeSchema>;

export const RelayRegisterFrameSchema = z.object({
  type: z.literal("relay.register"),
  roomId: z.string().min(1).max(128),
  pairingCode: z.string().min(4).max(16),
  publicMeta: z
    .object({
      bridgeName: z.string().min(1).max(128),
    })
    .optional(),
});

export const RelayRegisteredFrameSchema = z.object({
  type: z.literal("relay.registered"),
  roomId: z.string().min(1),
  pairingCode: z.string().min(1),
});

export const RelayJoinFrameSchema = z.object({
  type: z.literal("relay.join"),
  roomId: z.string().min(1).max(128),
});

export const RelayJoinByCodeFrameSchema = z.object({
  type: z.literal("relay.joinByCode"),
  pairingCode: z.string().min(4).max(16),
});

export const RelayJoinedFrameSchema = z.object({
  type: z.literal("relay.joined"),
  roomId: z.string().min(1),
  bridgeOnline: z.boolean(),
  bridgeName: z.string().optional(),
});

export const RelayPeerStatusFrameSchema = z.object({
  type: z.literal("relay.peerStatus"),
  bridgeOnline: z.boolean(),
  mobileCount: z.number().int().nonnegative(),
});

export const RelayErrorFrameSchema = z.object({
  type: z.literal("relay.error"),
  code: z.string().min(1),
  message: z.string().min(1),
});

export const RelayControlFrameSchema = z.discriminatedUnion("type", [
  RelayRegisterFrameSchema,
  RelayRegisteredFrameSchema,
  RelayJoinFrameSchema,
  RelayJoinByCodeFrameSchema,
  RelayJoinedFrameSchema,
  RelayPeerStatusFrameSchema,
  RelayErrorFrameSchema,
  E2EEnvelopeSchema,
]);

export type RelayControlFrame = z.infer<typeof RelayControlFrameSchema>;

export function parseE2EEnvelope(raw: unknown): E2EEnvelope {
  return E2EEnvelopeSchema.parse(raw);
}

export function parseRelayControlFrame(raw: unknown): RelayControlFrame {
  return RelayControlFrameSchema.parse(raw);
}
