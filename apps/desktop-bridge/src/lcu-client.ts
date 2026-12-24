import { EventEmitter } from "node:events";
import * as http from "node:http";
import * as https from "node:https";
import WebSocket from "ws";
import {
  CUSTOM_GAME_QUEUE_ID,
  EMOTE_WHEEL_SLOTS,
  PRACTICE_TOOL_QUEUE_ID,
  filterAndNormalizeQueues,
  type AvailableBotChampion,
  type BlockedPlayer,
  type BridgeSettings,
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
  type LcuCredentials,
  type LobbyState,
  type MatchHistoryGame,
  type PositionPreference,
  type RankedStats,
  type ReadyCheckState,
  type ReceivedInvitation,
  type RecommendedRunePage,
  type RunePage,
  type SearchState,
  type SkinCarouselItem,
  type SummonerProfile,
  type WampEventPayload,
  type WardSkinItem,
} from "@riftlink/shared";

export interface AccountLoadoutSlot {
  itemId: number;
  inventoryType?: string;
}

export interface AccountLoadout {
  id: string;
  name: string;
  scope: string;
  loadout: Record<string, AccountLoadoutSlot>;
}

export interface ChampSelectSelectionPatch {
  spell1Id?: number;
  spell2Id?: number;
  selectedSkinId?: number;
  wardSkinId?: number;
}

export interface CreateCustomLobbyOptions {
  mode?: "PRACTICETOOL" | "CLASSIC" | "ARAM";
  mapId?: 11 | 12;
  pickModeId?: 1 | 2 | 4 | 6;
  teamSize?: number;
  lobbyName?: string;
}

export interface ChampSelectReportPayload {
  offendedSummonerId?: number;
  offendedPuuid?: string;
  categories: string[];
  comment?: string;
  gameId?: number;
}

export interface SaveRunePageInput {
  id?: number;
  name: string;
  primaryStyleId: number;
  subStyleId: number;
  selectedPerkIds: number[];
  current?: boolean;
  isActive?: boolean;
  isDeletable?: boolean;
  isEditable?: boolean;
  isValid?: boolean;
  order?: number;
}

export class LcuHttpError extends Error {
  readonly status: number;
  readonly endpoint: string;
  readonly body?: unknown;

  constructor(status: number, endpoint: string, message: string, body?: unknown) {
    super(message);
    this.name = "LcuHttpError";
    this.status = status;
    this.endpoint = endpoint;
    this.body = body;
  }
}

export const RELEVANT_LCU_URI_PREFIXES = [
  "/lol-gameflow/",
  "/lol-summoner/",
  "/lol-ranked/",
  "/lol-lobby/",
  "/lol-matchmaking/",
  "/lol-champ-select/",
  "/lol-perks/",
  "/lol-chat/",
  "/lol-loadouts/",
  "/lol-collections/",
  "/lol-inventory/",
] as const;

export const EMOTE_SLOT_TO_LOADOUT_KEY: Record<EmoteWheelSlot, string> = {
  CENTER: "EMOTES_WHEEL_CENTER",
  TOP: "EMOTES_WHEEL_UPPER",
  TOP_RIGHT: "EMOTES_WHEEL_UPPER_RIGHT",
  RIGHT: "EMOTES_WHEEL_RIGHT",
  BOTTOM_RIGHT: "EMOTES_WHEEL_LOWER_RIGHT",
  BOTTOM: "EMOTES_WHEEL_LOWER",
  BOTTOM_LEFT: "EMOTES_WHEEL_LOWER_LEFT",
  LEFT: "EMOTES_WHEEL_LEFT",
  TOP_LEFT: "EMOTES_WHEEL_UPPER_LEFT",
  START: "EMOTES_START",
  FIRST_BLOOD: "EMOTES_FIRST_BLOOD",
  ACE: "EMOTES_ACE",
  VICTORY: "EMOTES_VICTORY",
};

const LOADOUT_KEY_TO_EMOTE_SLOT: Record<string, EmoteWheelSlot> =
  Object.fromEntries(
    Object.entries(EMOTE_SLOT_TO_LOADOUT_KEY).flatMap(([slot, loadoutKey]) => [
      [loadoutKey, slot as EmoteWheelSlot],
      [slot, slot as EmoteWheelSlot],
    ])
  );

const REQUEST_TIMEOUT_MS = 10_000;
const BASE_RECONNECT_DELAY_MS = 500;
const MAX_RECONNECT_DELAY_MS = 5_000;

export function createEmptyEmoteWheel(): Record<EmoteWheelSlot, number | null> {
  const wheel = {} as Record<EmoteWheelSlot, number | null>;
  for (const slot of EMOTE_WHEEL_SLOTS) {
    wheel[slot] = null;
  }
  return wheel;
}

export function extractCosmeticsFromLoadouts(loadouts: AccountLoadout[]): {
  emoteWheel: Record<EmoteWheelSlot, number | null>;
  equippedWardSkinId: number | null;
} {
  const emoteWheel = createEmptyEmoteWheel();
  let equippedWardSkinId: number | null = null;

  for (const entry of loadouts) {
    if (!entry || !entry.loadout || typeof entry.loadout !== "object") continue;
    for (const [key, slotValue] of Object.entries(entry.loadout)) {
      if (!slotValue || typeof slotValue.itemId !== "number") continue;

      const mappedSlot = LOADOUT_KEY_TO_EMOTE_SLOT[key];
      if (mappedSlot) {
        emoteWheel[mappedSlot] = slotValue.itemId > 0 ? slotValue.itemId : null;
        continue;
      }

      if (key === "WARD_SKIN_SLOT" || key === "WARD_SKIN") {
        if (slotValue.itemId >= 0) {
          equippedWardSkinId = slotValue.itemId;
        }
      }
    }
  }

  return { emoteWheel, equippedWardSkinId };
}

function isRelevantLcuUri(uri: string): boolean {
  return RELEVANT_LCU_URI_PREFIXES.some((prefix) => uri.startsWith(prefix));
}

function isBunRuntime(): boolean {
  return (
    typeof (globalThis as unknown as { Bun?: unknown }).Bun !== "undefined"
  );
}

export class LcuClient extends EventEmitter {
  private readonly credentials: LcuCredentials;
  private readonly authHeader: string;
  private httpsAgent: https.Agent | null = null;
  private httpAgent: http.Agent | null = null;
  private ws: WebSocket | null = null;
  private active = false;
  private connected = false;
  private restReachable = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(credentials: LcuCredentials) {
    super();
    this.credentials = { ...credentials };
    this.authHeader = `Basic ${Buffer.from(`riot:${credentials.password}`).toString("base64")}`;
    this.createAgents();
  }

  private createAgents(): void {
    if (this.credentials.protocol === "http") {
      this.httpAgent = new http.Agent({ keepAlive: true });
    } else {
      this.httpsAgent = new https.Agent({
        rejectUnauthorized: false,
        checkServerIdentity: () => undefined,
        keepAlive: true,
      });
    }
  }

  getCredentials(): LcuCredentials {
    return { ...this.credentials };
  }

  isConnected(): boolean {
    return this.connected || this.restReachable;
  }

  isWsConnected(): boolean {
    return this.connected && this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  isRestOnly(): boolean {
    return !this.isWsConnected() && this.restReachable;
  }

  private async probeEndpoint(
    endpoint: string
  ): Promise<"reachable" | "unauthorized" | "unreachable"> {
    try {
      await this.request<unknown>("GET", endpoint);
      return "reachable";
    } catch (err) {
      if (err instanceof LcuHttpError) {
        if (err.status === 401 || err.status === 403) {
          return "unauthorized";
        }
        // Any authenticated HTTP response (e.g. 404/500 while LCU plugins are still booting)
        // proves the LCU HTTPS server is alive and accepted our Basic Auth credentials.
        if (err.status > 0) {
          return "reachable";
        }
      }
      return "unreachable";
    }
  }

  async probeRestReachable(): Promise<boolean> {
    const probePaths = [
      "/lol-gameflow/v1/gameflow-phase",
      "/lol-summoner/v1/current-summoner",
      "/system/v1/builds",
      "/Help",
    ];
    for (const endpoint of probePaths) {
      const outcome = await this.probeEndpoint(endpoint);
      if (outcome === "reachable") {
        return true;
      }
      if (outcome === "unauthorized") {
        return false;
      }
    }
    return false;
  }

  async connect(): Promise<void> {
    if (this.connected && this.ws && this.ws.readyState === WebSocket.OPEN) {
      return;
    }

    if (!this.httpsAgent && !this.httpAgent) {
      this.createAgents();
    }

    this.active = true;
    this.clearReconnectTimer();

    try {
      await this.openWebSocket(true);
    } catch (wsErr) {
      if (!this.active) {
        throw wsErr;
      }
      const reachable = await this.probeRestReachable();
      if (!reachable || !this.active) {
        throw wsErr;
      }
      this.restReachable = true;
      this.emit("connected");
      this.scheduleReconnect();
    }
  }

  disconnect(): void {
    this.active = false;
    this.clearReconnectTimer();

    const wasConnected = this.isConnected();
    this.connected = false;
    this.restReachable = false;

    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      socket.removeAllListeners();
      // Keep a no-op error handler while closing to prevent unhandled errors
      socket.on("error", () => {});
      try {
        if (
          socket.readyState === WebSocket.OPEN ||
          socket.readyState === WebSocket.CONNECTING
        ) {
          socket.terminate();
        }
      } catch {
        // Ignore close errors during shutdown
      }
    }

    if (this.httpsAgent) {
      this.httpsAgent.destroy();
      this.httpsAgent = null;
    }
    if (this.httpAgent) {
      this.httpAgent.destroy();
      this.httpAgent = null;
    }

    if (wasConnected) {
      this.emit("disconnected");
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (!this.active || this.reconnectTimer) return;
    const delay = Math.min(
      BASE_RECONNECT_DELAY_MS * 2 ** this.reconnectAttempt,
      MAX_RECONNECT_DELAY_MS
    );
    this.reconnectAttempt += 1;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.active) return;
      void this.openWebSocket(false).catch(() => {
        if (this.active) {
          this.scheduleReconnect();
        }
      });
    }, delay);
  }

  private openWebSocket(rejectOnInitialError: boolean): Promise<void> {
    const wsProtocol = this.credentials.protocol === "http" ? "ws" : "wss";
    const url = `${wsProtocol}://127.0.0.1:${this.credentials.port}/`;

    return new Promise<void>((resolve, reject) => {
      let settled = false;

      const useAgent =
        this.credentials.protocol !== "http" &&
        this.httpsAgent &&
        !isBunRuntime();

      const wsOptions: WebSocket.ClientOptions = {
        headers: {
          Authorization: this.authHeader,
        },
        rejectUnauthorized: false,
        // Node/Bun TLS expects `undefined` (no Error), though @types/ws types it as boolean
        checkServerIdentity: (() =>
          undefined) as unknown as WebSocket.ClientOptions["checkServerIdentity"],
        handshakeTimeout: 5_000,
        ...(useAgent ? { agent: this.httpsAgent! } : {}),
      };

      const socket = new WebSocket(url, wsOptions);

      this.ws = socket;

      socket.on("open", () => {
        if (this.ws !== socket || !this.active) {
          socket.terminate();
          if (!settled) {
            settled = true;
            reject(new Error("LCU client disconnected during handshake"));
          }
          return;
        }

        const wasConnected = this.isConnected();
        this.reconnectAttempt = 0;
        this.connected = true;
        this.restReachable = true;

        try {
          socket.send(JSON.stringify([5, "OnJsonApiEvent"]));
        } catch {
          // If sending immediately fails, close event will handle reconnect
        }

        if (!wasConnected) {
          this.emit("connected");
        }
        this.emit("wsConnected");

        if (!settled) {
          settled = true;
          resolve();
        }
      });

      socket.on("message", (data: WebSocket.RawData) => {
        this.handleWampMessage(data);
      });

      socket.on("error", (err: Error) => {
        if (!settled && rejectOnInitialError) {
          settled = true;
          this.connected = false;
          reject(err);
        }
      });

      socket.on("close", () => {
        const isCurrent = this.ws === socket;
        if (isCurrent) {
          this.ws = null;
        }

        const wasWsConnected = this.connected;
        this.connected = false;
        if (wasWsConnected) {
          this.restReachable = false;
        }

        if (!settled) {
          settled = true;
          if (rejectOnInitialError) {
            reject(new Error("LCU WebSocket closed before opening"));
          } else {
            resolve();
          }
        }

        if (wasWsConnected) {
          this.emit("disconnected");
        }

        if (this.active && isCurrent && (!rejectOnInitialError || this.restReachable)) {
          this.scheduleReconnect();
        }
      });
    });
  }

  private handleWampMessage(raw: WebSocket.RawData): void {
    const text =
      typeof raw === "string"
        ? raw
        : Buffer.isBuffer(raw)
          ? raw.toString("utf8")
          : Array.isArray(raw)
            ? Buffer.concat(raw).toString("utf8")
            : Buffer.from(raw).toString("utf8");

    if (!text) return;

    let frame: unknown;
    try {
      frame = JSON.parse(text);
    } catch {
      return;
    }

    if (!Array.isArray(frame) || frame.length < 3) return;
    const [opcode, topic, payload] = frame;
    if (opcode !== 8 || topic !== "OnJsonApiEvent") return;
    if (!payload || typeof payload !== "object") return;

    const record = payload as Record<string, unknown>;
    const uri = record.uri;
    const eventType = record.eventType;

    if (typeof uri !== "string" || !isRelevantLcuUri(uri)) return;
    if (
      eventType !== "Create" &&
      eventType !== "Update" &&
      eventType !== "Delete"
    ) {
      return;
    }

    const event: WampEventPayload = {
      uri,
      eventType,
      data: record.data,
    };

    this.emit("event", event);
  }

  private async requestViaBunFetch<T>(
    method: string,
    normalizedPath: string,
    payload: string | undefined
  ): Promise<T> {
    const url = `https://127.0.0.1:${this.credentials.port}${normalizedPath}`;
    const headers: Record<string, string> = {
      Authorization: this.authHeader,
      Accept: "application/json",
    };
    if (payload !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    const fetchInit = {
      method: method.toUpperCase(),
      headers,
      ...(payload !== undefined ? { body: payload } : {}),
      tls: { rejectUnauthorized: false },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    } as RequestInit;

    const res = await globalThis.fetch(url, fetchInit);
    const status = res.status;
    const rawText = await res.text();

    let parsed: unknown = undefined;
    if (rawText.trim().length > 0) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = rawText;
      }
    }

    if (status >= 200 && status < 300) {
      return parsed as T;
    }

    const errMessage =
      parsed &&
      typeof parsed === "object" &&
      "message" in parsed &&
      typeof (parsed as { message: unknown }).message === "string"
        ? (parsed as { message: string }).message
        : `LCU ${method.toUpperCase()} ${normalizedPath} failed with HTTP ${status}`;

    throw new LcuHttpError(status, normalizedPath, errMessage, parsed);
  }

  private requestViaNodeHttp<T>(
    method: string,
    normalizedPath: string,
    payload: string | undefined
  ): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: this.authHeader,
      Accept: "application/json",
    };

    if (payload !== undefined) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = String(Buffer.byteLength(payload, "utf8"));
    }

    const requestOptions: https.RequestOptions = {
      hostname: "127.0.0.1",
      port: this.credentials.port,
      path: normalizedPath,
      method: method.toUpperCase(),
      headers,
      timeout: REQUEST_TIMEOUT_MS,
    };

    const useHttp = this.credentials.protocol === "http";
    if (useHttp) {
      if (!this.httpAgent) {
        this.httpAgent = new http.Agent({ keepAlive: true });
      }
      requestOptions.agent = this.httpAgent;
    } else {
      if (!this.httpsAgent) {
        this.httpsAgent = new https.Agent({
          rejectUnauthorized: false,
          checkServerIdentity: () => undefined,
          keepAlive: true,
        });
      }
      requestOptions.agent = this.httpsAgent;
      requestOptions.rejectUnauthorized = false;
      requestOptions.checkServerIdentity = () => undefined;
    }

    return new Promise<T>((resolve, reject) => {
      const req = (useHttp ? http.request : https.request)(
        requestOptions,
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer | string) => {
            chunks.push(
              typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk
            );
          });

          res.on("end", () => {
            const status = res.statusCode ?? 0;
            const rawText = Buffer.concat(chunks).toString("utf8");

            let parsed: unknown = undefined;
            if (rawText.trim().length > 0) {
              try {
                parsed = JSON.parse(rawText);
              } catch {
                parsed = rawText;
              }
            }

            if (status >= 200 && status < 300) {
              resolve(parsed as T);
              return;
            }

            const errMessage =
              parsed &&
              typeof parsed === "object" &&
              "message" in parsed &&
              typeof (parsed as { message: unknown }).message === "string"
                ? (parsed as { message: string }).message
                : `LCU ${method.toUpperCase()} ${normalizedPath} failed with HTTP ${status}`;

            reject(new LcuHttpError(status, normalizedPath, errMessage, parsed));
          });
        }
      );

      req.on("timeout", () => {
        req.destroy(
          new Error(
            `LCU ${method.toUpperCase()} ${normalizedPath} timed out after ${REQUEST_TIMEOUT_MS}ms`
          )
        );
      });

      req.on("error", (err) => {
        reject(err);
      });

      if (payload !== undefined) {
        req.write(payload);
      }
      req.end();
    });
  }

  async request<T = unknown>(
    method: string,
    endpoint: string,
    body?: unknown
  ): Promise<T> {
    const normalizedPath = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
    const payload = body !== undefined ? JSON.stringify(body) : undefined;

    if (
      isBunRuntime() &&
      this.credentials.protocol !== "http" &&
      typeof globalThis.fetch === "function"
    ) {
      try {
        return await this.requestViaBunFetch<T>(method, normalizedPath, payload);
      } catch (err) {
        if (err instanceof LcuHttpError) {
          throw err;
        }
        // Fallback to Node https.request on unexpected Bun fetch transport error
      }
    }

    return this.requestViaNodeHttp<T>(method, normalizedPath, payload);
  }

  // ---- Profile & Match History ----

  getCurrentSummoner(): Promise<SummonerProfile> {
    return this.request<SummonerProfile>(
      "GET",
      "/lol-summoner/v1/current-summoner"
    );
  }

  getCurrentRankedStats(): Promise<RankedStats> {
    return this.request<RankedStats>(
      "GET",
      "/lol-ranked/v1/current-ranked-stats"
    );
  }

  async getMatchHistory(
    begIndex = 0,
    endIndex = 19
  ): Promise<MatchHistoryGame[]> {
    const raw = await this.request<unknown>(
      "GET",
      `/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=${begIndex}&endIndex=${endIndex}`
    );

    if (Array.isArray(raw)) {
      return raw as MatchHistoryGame[];
    }
    if (raw && typeof raw === "object") {
      const record = raw as Record<string, unknown>;
      if (Array.isArray(record.games)) {
        return record.games as MatchHistoryGame[];
      }
      if (
        record.games &&
        typeof record.games === "object" &&
        Array.isArray((record.games as Record<string, unknown>).games)
      ) {
        return (record.games as { games: MatchHistoryGame[] }).games;
      }
    }
    return [];
  }

  getMatchDetails(gameId: number): Promise<MatchHistoryGame> {
    return this.request<MatchHistoryGame>(
      "GET",
      `/lol-match-history/v1/games/${gameId}`
    );
  }

  // ---- Gameflow, Queues & Lobby ----

  getGameflowPhase(): Promise<GameflowPhase> {
    return this.request<GameflowPhase>(
      "GET",
      "/lol-gameflow/v1/gameflow-phase"
    );
  }

  async getGameQueues(): Promise<GameQueue[]> {
    const raw = await this.request<GameQueue[]>("GET", "/lol-game-queues/v1/queues");
    return filterAndNormalizeQueues(raw);
  }

  getLobby(): Promise<LobbyState> {
    return this.request<LobbyState>("GET", "/lol-lobby/v2/lobby");
  }

  async createPracticeToolLobby(): Promise<LobbyState> {
    // Clear any pre-existing lobby so LCU never rejects with INVALID_LOBBY
    await this.leaveLobby().catch(() => {});

    const strategies: unknown[] = [
      {
        customGameLobby: {
          configuration: {
            gameMode: "PRACTICETOOL",
            gameMutator: "",
            gameServerRegion: "",
            mapId: 11,
            mutators: { id: 1 },
            spectatorPolicy: "NotAllowed",
            teamSize: 5,
          },
          lobbyName: "Practice Tool",
          lobbyPassword: null,
        },
        isCustom: true,
      },
      {
        customGameLobby: {
          configuration: {
            gameMode: "PRACTICETOOL",
            gameMutator: "",
            gameServerRegion: "",
            mapId: 11,
            mutators: { id: 1 },
            spectatorPolicy: "NotAllowed",
            teamSize: 1,
          },
          lobbyName: "Practice Tool",
          lobbyPassword: "",
        },
        isCustom: true,
      },
      { queueId: 3140 },
    ];

    let lastError: unknown;
    for (const payload of strategies) {
      try {
        return await this.request<LobbyState>("POST", "/lol-lobby/v2/lobby", payload);
      } catch (err) {
        lastError = err;
        if (!(err instanceof LcuHttpError)) {
          throw err;
        }
      }
    }
    throw lastError ?? new Error("Unable to create Practice Tool lobby");
  }

  async createCustomGameLobby(
    options: CreateCustomLobbyOptions = {}
  ): Promise<LobbyState> {
    if (options.mode === "PRACTICETOOL") {
      return this.createPracticeToolLobby();
    }

    await this.leaveLobby().catch(() => {});

    const isAram = options.mode === "ARAM" || options.mapId === 12;
    const mapId = isAram ? 12 : 11;
    const gameMode = isAram ? "ARAM" : "CLASSIC";
    const mutatorId = options.pickModeId ?? (isAram ? 4 : 1);
    const teamSize = Math.min(5, Math.max(1, options.teamSize ?? 5));
    const lobbyName =
      options.lobbyName?.trim() ||
      (isAram ? "Howling Abyss Custom" : "Custom Game");

    const strategies: unknown[] = [
      {
        customGameLobby: {
          configuration: {
            gameMode,
            gameMutator: "",
            gameServerRegion: "",
            mapId,
            mutators: { id: mutatorId },
            spectatorPolicy: "AllAllowed",
            teamSize,
          },
          lobbyName,
          lobbyPassword: null,
        },
        isCustom: true,
      },
      {
        customGameLobby: {
          configuration: {
            gameMode,
            gameMutator: "",
            gameServerRegion: "",
            mapId,
            mutators: { id: mutatorId },
            spectatorPolicy: "NotAllowed",
            teamSize,
          },
          lobbyName,
          lobbyPassword: "",
        },
        isCustom: true,
      },
    ];

    let lastError: unknown;
    for (const payload of strategies) {
      try {
        return await this.request<LobbyState>("POST", "/lol-lobby/v2/lobby", payload);
      } catch (err) {
        lastError = err;
        if (!(err instanceof LcuHttpError)) {
          throw err;
        }
      }
    }
    throw lastError ?? new Error("Unable to create Custom Game lobby");
  }

  async createLobby(queueId: number): Promise<LobbyState> {
    if (queueId === PRACTICE_TOOL_QUEUE_ID) {
      return this.createPracticeToolLobby();
    }
    if (queueId === CUSTOM_GAME_QUEUE_ID) {
      return this.createCustomGameLobby({
        mode: "CLASSIC",
        mapId: 11,
        pickModeId: 1,
        teamSize: 5,
      });
    }
    try {
      return await this.request<LobbyState>("POST", "/lol-lobby/v2/lobby", {
        queueId,
      });
    } catch (err) {
      if (err instanceof LcuHttpError && (err.status === 400 || err.status === 409)) {
        await this.leaveLobby().catch(() => {});
        return this.request<LobbyState>("POST", "/lol-lobby/v2/lobby", {
          queueId,
        });
      }
      throw err;
    }
  }

  async switchCustomTeam(): Promise<void> {
    await this.request<void>("POST", "/lol-lobby/v1/lobby/custom/switch-teams");
  }

  async getAvailableCustomBots(): Promise<AvailableBotChampion[]> {
    try {
      const raw = await this.request<unknown>(
        "GET",
        "/lol-lobby/v2/lobby/custom/available-bots"
      );
      if (!Array.isArray(raw)) return [];
      const bots: AvailableBotChampion[] = [];
      for (const item of raw) {
        if (!item || typeof item !== "object") continue;
        const rec = item as Record<string, unknown>;
        const id = Number(rec.id);
        if (!Number.isInteger(id) || id <= 0) continue;
        const name =
          typeof rec.name === "string" && rec.name.trim().length > 0
            ? rec.name.trim()
            : `Champion #${id}`;
        const botDifficulties = Array.isArray(rec.botDifficulties)
          ? rec.botDifficulties.filter((d): d is string => typeof d === "string")
          : undefined;
        bots.push({
          id,
          name,
          ...(botDifficulties && botDifficulties.length > 0
            ? { botDifficulties }
            : {}),
        });
      }
      return bots;
    } catch (err) {
      if (err instanceof LcuHttpError && err.status === 404) {
        return [];
      }
      throw err;
    }
  }

  async addCustomBot(
    championId: number,
    botDifficulty: string,
    teamId: "100" | "200"
  ): Promise<void> {
    const normalizedTeam: "100" | "200" = teamId === "200" ? "200" : "100";
    const requestedDiff = (botDifficulty || "MEDIUM").trim().toUpperCase();
    const candidates = Array.from(
      new Set([requestedDiff, "MEDIUM", "EASY", "INTRO"])
    );

    let lastError: unknown;
    for (const diff of candidates) {
      try {
        await this.request<void>("POST", "/lol-lobby/v1/lobby/custom/bots", {
          championId,
          botDifficulty: diff,
          teamId: normalizedTeam,
        });
        return;
      } catch (err) {
        lastError = err;
        if (!(err instanceof LcuHttpError)) {
          throw err;
        }
      }
    }
    throw lastError ?? new Error("Unable to add bot to custom lobby");
  }

  async removeCustomBot(
    botId: string,
    championId?: number,
    teamId?: "100" | "200"
  ): Promise<void> {
    const candidates = new Set<string>();
    const lobby = await this.getLobby().catch(() => null);

    if (lobby) {
      const pool = [
        ...(lobby.gameConfig.customTeam100 ?? []),
        ...(lobby.gameConfig.customTeam200 ?? []),
        ...(lobby.members ?? []),
      ];
      const matched = pool.find((member) => {
        if (!member?.isBot) return false;
        if (
          botId &&
          (member.botId === botId ||
            member.summonerInternalName === botId ||
            member.summonerName === botId)
        ) {
          return true;
        }
        if (
          typeof championId === "number" &&
          championId > 0 &&
          member.botChampionId === championId &&
          (!teamId || String(member.teamId ?? "") === teamId)
        ) {
          return true;
        }
        return false;
      });
      if (matched) {
        if (matched.botId) candidates.add(matched.botId);
        if (matched.summonerInternalName) {
          candidates.add(matched.summonerInternalName);
        }
        if (matched.summonerName) candidates.add(matched.summonerName);
      }
    }

    if (botId && botId.trim().length > 0) {
      candidates.add(botId.trim());
    }

    if (candidates.size === 0) {
      throw new Error("Bot identifier is required to remove bot");
    }

    let lastError: unknown;
    for (const candidate of candidates) {
      try {
        await this.request<void>(
          "DELETE",
          `/lol-lobby/v1/lobby/custom/bots/${encodeURIComponent(candidate)}`
        );
        return;
      } catch (err) {
        lastError = err;
        if (!(err instanceof LcuHttpError)) {
          throw err;
        }
      }
    }
    throw lastError ?? new Error("Unable to remove bot from custom lobby");
  }

  async leaveLobby(): Promise<void> {
    await this.request<void>("DELETE", "/lol-lobby/v2/lobby");
  }

  async playAgain(): Promise<void> {
    await this.request<void>("POST", "/lol-lobby/v2/play-again");
  }

  async setPositionPreferences(
    firstPreference: PositionPreference,
    secondPreference: PositionPreference
  ): Promise<void> {
    await this.request<void>(
      "PUT",
      "/lol-lobby/v2/lobby/members/localMember/position-preferences",
      { firstPreference, secondPreference }
    );
  }

  async inviteToLobby(toSummonerId: number): Promise<void> {
    await this.request<void>("POST", "/lol-lobby/v2/lobby/invitations", [
      { toSummonerId },
    ]);
  }

  async kickLobbyMember(summonerId: number): Promise<void> {
    await this.request<void>(
      "POST",
      `/lol-lobby/v2/lobby/members/${summonerId}/kick`
    );
  }

  async promoteLobbyMember(summonerId: number): Promise<void> {
    await this.request<void>(
      "POST",
      `/lol-lobby/v2/lobby/members/${summonerId}/promote`
    );
  }

  async setLobbyInvitePermission(
    summonerId: number,
    grant: boolean
  ): Promise<void> {
    const action = grant ? "grant-invite" : "revoke-invite";
    await this.request<void>(
      "POST",
      `/lol-lobby/v2/lobby/members/${summonerId}/${action}`
    );
  }

  getReceivedInvitations(): Promise<ReceivedInvitation[]> {
    return this.request<ReceivedInvitation[]>(
      "GET",
      "/lol-lobby/v2/received-invitations"
    );
  }

  async respondReceivedInvitation(
    invitationId: string,
    accept: boolean
  ): Promise<void> {
    const action = accept ? "accept" : "decline";
    await this.request<void>(
      "POST",
      `/lol-lobby/v2/received-invitations/${encodeURIComponent(invitationId)}/${action}`
    );
  }

  async startCustomChampSelect(): Promise<void> {
    await this.request<void>(
      "POST",
      "/lol-lobby/v1/lobby/custom/start-champ-select"
    );
  }

  async startMatchmakingSearch(): Promise<void> {
    const lobby = await this.getLobby().catch(() => null);
    if (
      lobby?.gameConfig?.isCustom ||
      lobby?.gameConfig?.gameMode?.toUpperCase() === "PRACTICETOOL"
    ) {
      await this.startCustomChampSelect();
      return;
    }
    await this.request<void>("POST", "/lol-lobby/v2/lobby/matchmaking/search");
  }

  async stopMatchmakingSearch(): Promise<void> {
    await this.request<void>(
      "DELETE",
      "/lol-lobby/v2/lobby/matchmaking/search"
    );
  }

  getSearchState(): Promise<SearchState> {
    return this.request<SearchState>(
      "GET",
      "/lol-lobby/v2/lobby/matchmaking/search-state"
    );
  }

  // ---- Ready Check ----

  getReadyCheck(): Promise<ReadyCheckState> {
    return this.request<ReadyCheckState>(
      "GET",
      "/lol-matchmaking/v1/ready-check"
    );
  }

  async acceptReadyCheck(): Promise<void> {
    await this.request<void>("POST", "/lol-matchmaking/v1/ready-check/accept");
  }

  async declineReadyCheck(): Promise<void> {
    await this.request<void>("POST", "/lol-matchmaking/v1/ready-check/decline");
  }

  // ---- Social & Chat ----

  async setChatStatus(payload: {
    availability?: "chat" | "away" | "dnd" | "offline" | "mobile";
    statusMessage?: string;
  }): Promise<void> {
    await this.request<void>("PUT", "/lol-chat/v1/me", payload);
  }

  getFriends(): Promise<Friend[]> {
    return this.request<Friend[]>("GET", "/lol-chat/v1/friends");
  }

  getFriendRequests(): Promise<FriendRequest[]> {
    return this.request<FriendRequest[]>("GET", "/lol-chat/v1/friend-requests");
  }

  async sendFriendRequest(gameName: string, tagLine: string): Promise<void> {
    await this.request<void>("POST", "/lol-chat/v1/friend-requests", {
      gameName,
      tagLine,
    });
  }

  async respondFriendRequest(id: string, accept: boolean): Promise<void> {
    const encoded = encodeURIComponent(id);
    if (accept) {
      await this.request<void>("PUT", `/lol-chat/v1/friend-requests/${encoded}`, {
        direction: "both",
      });
    } else {
      await this.request<void>(
        "DELETE",
        `/lol-chat/v1/friend-requests/${encoded}`
      );
    }
  }

  async removeFriend(id: string): Promise<void> {
    await this.request<void>(
      "DELETE",
      `/lol-chat/v1/friends/${encodeURIComponent(id)}`
    );
  }

  getBlockedPlayers(): Promise<BlockedPlayer[]> {
    return this.request<BlockedPlayer[]>("GET", "/lol-chat/v1/blocked-players");
  }

  async blockPlayer(payload: {
    summonerId?: number;
    puuid?: string;
    id?: string;
  }): Promise<void> {
    await this.request<void>("POST", "/lol-chat/v1/blocked-players", payload);
  }

  async unblockPlayer(id: string): Promise<void> {
    await this.request<void>(
      "DELETE",
      `/lol-chat/v1/blocked-players/${encodeURIComponent(id)}`
    );
  }

  getConversations(): Promise<ChatConversation[]> {
    return this.request<ChatConversation[]>("GET", "/lol-chat/v1/conversations");
  }

  createConversation(
    id: string,
    type = "chat"
  ): Promise<ChatConversation> {
    return this.request<ChatConversation>(
      "POST",
      "/lol-chat/v1/conversations",
      { id, type }
    );
  }

  getConversationMessages(conversationId: string): Promise<ChatMessage[]> {
    return this.request<ChatMessage[]>(
      "GET",
      `/lol-chat/v1/conversations/${encodeURIComponent(conversationId)}/messages`
    );
  }

  sendConversationMessage(
    conversationId: string,
    body: string,
    type = "chat"
  ): Promise<ChatMessage> {
    return this.request<ChatMessage>(
      "POST",
      `/lol-chat/v1/conversations/${encodeURIComponent(conversationId)}/messages`,
      { body, type }
    );
  }

  // ---- Champ Select ----

  getChampSelectSession(): Promise<ChampSelectSession> {
    return this.request<ChampSelectSession>(
      "GET",
      "/lol-champ-select/v1/session"
    );
  }

  getPickableChampionIds(): Promise<number[]> {
    return this.request<number[]>(
      "GET",
      "/lol-champ-select/v1/pickable-champion-ids"
    );
  }

  getBannableChampionIds(): Promise<number[]> {
    return this.request<number[]>(
      "GET",
      "/lol-champ-select/v1/bannable-champion-ids"
    );
  }

  getSkinCarouselSkins(): Promise<SkinCarouselItem[]> {
    return this.request<SkinCarouselItem[]>(
      "GET",
      "/lol-champ-select/v1/skin-carousel-skins"
    );
  }

  async hoverChampion(actionId: number, championId: number): Promise<void> {
    await this.request<void>(
      "PATCH",
      `/lol-champ-select/v1/session/actions/${actionId}`,
      { championId }
    );
  }

  async completeChampSelectAction(
    actionId: number,
    championId?: number
  ): Promise<void> {
    if (championId !== undefined) {
      await this.request<void>(
        "PATCH",
        `/lol-champ-select/v1/session/actions/${actionId}`,
        { championId }
      );
    }
    await this.request<void>(
      "POST",
      `/lol-champ-select/v1/session/actions/${actionId}/complete`
    );
  }

  async updateMySelection(patch: ChampSelectSelectionPatch): Promise<void> {
    await this.request<void>(
      "PATCH",
      "/lol-champ-select/v1/session/my-selection",
      patch
    );
  }

  async swapBenchChampion(championId: number): Promise<void> {
    await this.request<void>(
      "POST",
      `/lol-champ-select/v1/session/bench/swap/${championId}`
    );
  }

  async rerollChampSelect(): Promise<void> {
    await this.request<void>(
      "POST",
      "/lol-champ-select/v1/session/my-selection/reroll"
    );
  }

  async handleSwap(
    kind: "trade" | "pickOrder" | "position",
    id: number,
    action: "request" | "accept" | "decline" | "cancel"
  ): Promise<void> {
    const segment =
      kind === "trade"
        ? "trades"
        : kind === "pickOrder"
          ? "pick-order-swaps"
          : "position-swaps";
    await this.request<void>(
      "POST",
      `/lol-champ-select/v1/session/${segment}/${id}/${action}`
    );
  }

  async reportChampSelectPlayer(
    payload: ChampSelectReportPayload
  ): Promise<void> {
    await this.request<void>(
      "POST",
      "/lol-player-report-sender/v1/champ-select-reports",
      payload
    );
  }

  // ---- Runes ----

  getRunePages(): Promise<RunePage[]> {
    return this.request<RunePage[]>("GET", "/lol-perks/v1/pages");
  }

  getCurrentRunePage(): Promise<RunePage> {
    return this.request<RunePage>("GET", "/lol-perks/v1/currentpage");
  }

  async selectRunePage(pageId: number): Promise<void> {
    await this.request<void>("PUT", "/lol-perks/v1/currentpage", pageId);
  }

  async saveRunePage(page: SaveRunePageInput): Promise<RunePage> {
    if (page.id && page.id > 0) {
      const updated = await this.request<RunePage | undefined>(
        "PUT",
        `/lol-perks/v1/pages/${page.id}`,
        {
          current: true,
          ...page,
        }
      );
      if (updated && typeof updated === "object" && "id" in updated) {
        return updated;
      }
      const pages = await this.getRunePages();
      const found = pages.find((p) => p.id === page.id);
      if (found) return found;
      return {
        id: page.id,
        name: page.name,
        primaryStyleId: page.primaryStyleId,
        subStyleId: page.subStyleId,
        selectedPerkIds: [...page.selectedPerkIds],
        current: page.current ?? true,
        isActive: page.isActive ?? true,
        isDeletable: page.isDeletable ?? true,
        isEditable: page.isEditable ?? true,
        isValid: page.isValid ?? true,
        order: page.order,
      };
    }

    return this.request<RunePage>("POST", "/lol-perks/v1/pages", {
      current: true,
      ...page,
    });
  }

  async deleteRunePage(pageId: number): Promise<void> {
    await this.request<void>("DELETE", `/lol-perks/v1/pages/${pageId}`);
  }

  async getRecommendedRunePages(
    championId: number,
    position = "MIDDLE",
    mapId = 11
  ): Promise<RecommendedRunePage[]> {
    const raw = await this.request<unknown>(
      "GET",
      `/lol-perks/v1/recommended-pages/champion/${championId}/position/${encodeURIComponent(position)}/map/${mapId}`
    );
    if (Array.isArray(raw)) {
      return raw as RecommendedRunePage[];
    }
    if (
      raw &&
      typeof raw === "object" &&
      Array.isArray((raw as Record<string, unknown>).pages)
    ) {
      return (raw as { pages: RecommendedRunePage[] }).pages;
    }
    return [];
  }

  // ---- Cosmetics & Account Loadouts ----

  async getOwnedWardSkins(summonerId?: number): Promise<WardSkinItem[]> {
    if (summonerId !== undefined && summonerId > 0) {
      try {
        const items = await this.request<WardSkinItem[]>(
          "GET",
          `/lol-collections/v1/inventories/${summonerId}/ward-skins`
        );
        if (Array.isArray(items)) {
          return items.filter((w) => w?.ownership?.owned !== false);
        }
      } catch {
        // Fallback to inventory endpoint below
      }
    }

    const raw = await this.request<unknown[]>(
      "GET",
      "/lol-inventory/v2/inventory/WARD_SKIN"
    );
    if (!Array.isArray(raw)) return [];

    return raw
      .map((item): WardSkinItem | null => {
        if (!item || typeof item !== "object") return null;
        const r = item as Record<string, unknown>;
        if (typeof r.id === "number" && typeof r.name === "string") {
          const owned =
            r.ownership && typeof r.ownership === "object"
              ? Boolean((r.ownership as { owned?: unknown }).owned)
              : r.owned !== false;
          return {
            id: r.id,
            name: r.name,
            description:
              typeof r.description === "string" ? r.description : undefined,
            wardImagePath:
              typeof r.wardImagePath === "string" ? r.wardImagePath : "",
            wardShadowImagePath:
              typeof r.wardShadowImagePath === "string"
                ? r.wardShadowImagePath
                : undefined,
            ownership: { owned },
          };
        }
        if (typeof r.itemId === "number") {
          const payload = (r.payload as Record<string, unknown> | undefined) ?? {};
          return {
            id: r.itemId,
            name:
              typeof payload.name === "string"
                ? payload.name
                : `Ward Skin #${r.itemId}`,
            wardImagePath:
              typeof payload.wardImagePath === "string"
                ? payload.wardImagePath
                : "",
            ownership: { owned: r.owned !== false },
          };
        }
        return null;
      })
      .filter((w): w is WardSkinItem => w !== null && w.ownership.owned);
  }

  async getOwnedEmotes(): Promise<EmoteItem[]> {
    const raw = await this.request<unknown[]>(
      "GET",
      "/lol-inventory/v2/inventory/EMOTE"
    );
    if (!Array.isArray(raw)) return [];

    return raw
      .map((item): EmoteItem | null => {
        if (!item || typeof item !== "object") return null;
        const r = item as Record<string, unknown>;
        if (typeof r.id === "number" && typeof r.name === "string") {
          return {
            id: r.id,
            name: r.name,
            inventoryIcon:
              typeof r.inventoryIcon === "string" ? r.inventoryIcon : "",
            owned: r.owned !== false,
          };
        }
        if (typeof r.itemId === "number") {
          const payload = (r.payload as Record<string, unknown> | undefined) ?? {};
          return {
            id: r.itemId,
            name:
              typeof payload.name === "string"
                ? payload.name
                : `Emote #${r.itemId}`,
            inventoryIcon:
              typeof payload.inventoryIcon === "string"
                ? payload.inventoryIcon
                : "",
            owned: r.owned !== false,
          };
        }
        return null;
      })
      .filter((e): e is EmoteItem => e !== null && e.owned);
  }

  getAccountLoadouts(): Promise<AccountLoadout[]> {
    return this.request<AccountLoadout[]>(
      "GET",
      "/lol-loadouts/v4/loadouts/scope/account"
    );
  }

  updateAccountLoadout(
    loadoutId: string,
    payload: Record<string, unknown>
  ): Promise<AccountLoadout> {
    return this.request<AccountLoadout>(
      "PUT",
      `/lol-loadouts/v4/loadouts/${encodeURIComponent(loadoutId)}`,
      payload
    );
  }

  // ---- Full State Snapshot Hydration ----

  private async safeGet<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
    try {
      const value = await fn();
      return value === undefined ? fallback : value;
    } catch {
      return fallback;
    }
  }

  private async safeGetWithTimeout<T>(
    fn: () => Promise<T>,
    fallback: T,
    timeoutMs: number
  ): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const result = await Promise.race<T>([
        this.safeGet(fn, fallback),
        new Promise<T>((resolve) => {
          timer = setTimeout(() => resolve(fallback), timeoutMs);
          timer.unref?.();
        }),
      ]);
      return result;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async fetchFullStateSnapshot(meta: {
    stateSeq: number;
    bridgeName: string;
    isMockLcu: boolean;
    settings: BridgeSettings;
  }): Promise<FullStateSnapshot> {
    const [
      gameflowPhase,
      summoner,
      ranked,
      matchHistory,
      queues,
      lobby,
      searchState,
      receivedInvitations,
      readyCheck,
      champSelect,
      runePages,
      currentRunePage,
      friends,
      friendRequests,
      blockedPlayers,
      conversations,
      ownedEmotes,
      accountLoadouts,
    ] = await Promise.all([
      this.safeGet<GameflowPhase>(() => this.getGameflowPhase(), "None"),
      this.safeGet<SummonerProfile | null>(() => this.getCurrentSummoner(), null),
      this.safeGet<RankedStats | null>(() => this.getCurrentRankedStats(), null),
      this.safeGetWithTimeout<MatchHistoryGame[]>(
        () => this.getMatchHistory(0, 19),
        [],
        3500
      ),
      this.safeGet<GameQueue[]>(() => this.getGameQueues(), []),
      this.safeGet<LobbyState | null>(() => this.getLobby(), null),
      this.safeGet<SearchState | null>(() => this.getSearchState(), null),
      this.safeGet<ReceivedInvitation[]>(
        () => this.getReceivedInvitations(),
        []
      ),
      this.safeGet<ReadyCheckState | null>(() => this.getReadyCheck(), null),
      this.safeGet<ChampSelectSession | null>(
        () => this.getChampSelectSession(),
        null
      ),
      this.safeGet<RunePage[]>(() => this.getRunePages(), []),
      this.safeGet<RunePage | null>(() => this.getCurrentRunePage(), null),
      this.safeGet<Friend[]>(() => this.getFriends(), []),
      this.safeGet<FriendRequest[]>(() => this.getFriendRequests(), []),
      this.safeGet<BlockedPlayer[]>(() => this.getBlockedPlayers(), []),
      this.safeGet<ChatConversation[]>(() => this.getConversations(), []),
      this.safeGetWithTimeout<EmoteItem[]>(() => this.getOwnedEmotes(), [], 3500),
      this.safeGet<AccountLoadout[]>(() => this.getAccountLoadouts(), []),
    ]);

    const ownedWardSkins = await this.safeGetWithTimeout<WardSkinItem[]>(
      () => this.getOwnedWardSkins(summoner?.summonerId),
      [],
      3500
    );

    let pickableChampionIds: number[] = [];
    let bannableChampionIds: number[] = [];
    let skinCarousel: SkinCarouselItem[] = [];
    let recommendedRunePages: RecommendedRunePage[] = [];

    if (champSelect) {
      const localMember = champSelect.myTeam.find(
        (m) => m.cellId === champSelect.localPlayerCellId
      );
      const activeChampId =
        localMember && localMember.championId > 0
          ? localMember.championId
          : localMember && localMember.championPickIntent > 0
            ? localMember.championPickIntent
            : 0;
      const position = localMember?.assignedPosition
        ? localMember.assignedPosition.toUpperCase()
        : "MIDDLE";
      const mapId = champSelect.benchEnabled ? 12 : 11;

      const [pickable, bannable, skins, recommended] = await Promise.all([
        this.safeGet<number[]>(() => this.getPickableChampionIds(), []),
        this.safeGet<number[]>(() => this.getBannableChampionIds(), []),
        this.safeGet<SkinCarouselItem[]>(() => this.getSkinCarouselSkins(), []),
        activeChampId > 0
          ? this.safeGet<RecommendedRunePage[]>(
              () => this.getRecommendedRunePages(activeChampId, position, mapId),
              []
            )
          : Promise.resolve<RecommendedRunePage[]>([]),
      ]);

      pickableChampionIds = pickable;
      bannableChampionIds = bannable;
      skinCarousel = skins;
      recommendedRunePages = recommended;
    }

    const messagesByConversation: Record<string, ChatMessage[]> = {};
    if (conversations.length > 0) {
      const entries = await Promise.all(
        conversations.map(async (conv) => {
          const msgs = await this.safeGetWithTimeout<ChatMessage[]>(
            () => this.getConversationMessages(conv.id),
            [],
            3500
          );
          return [conv.id, msgs] as const;
        })
      );
      for (const [id, msgs] of entries) {
        messagesByConversation[id] = msgs;
      }
    }

    const { emoteWheel, equippedWardSkinId: loadoutWardSkinId } =
      extractCosmeticsFromLoadouts(accountLoadouts);
    const localChampSelectMember = champSelect?.myTeam.find(
      (m) => m.cellId === champSelect.localPlayerCellId
    );
    const equippedWardSkinId =
      localChampSelectMember && localChampSelectMember.wardSkinId > 0
        ? localChampSelectMember.wardSkinId
        : loadoutWardSkinId !== null
          ? loadoutWardSkinId
          : (ownedWardSkins[0]?.id ?? 0);

    const currentRunePageId =
      currentRunePage?.id ?? runePages.find((p) => p.current)?.id ?? null;

    return {
      stateSeq: meta.stateSeq,
      bridgeName: meta.bridgeName,
      lcuConnected: this.isConnected(),
      isMockLcu: meta.isMockLcu,
      lcuDiscoverySource: this.credentials.source,
      gameflowPhase,
      summoner,
      ranked,
      matchHistory,
      queues,
      lobby,
      searchState,
      receivedInvitations,
      readyCheck,
      champSelect,
      pickableChampionIds,
      bannableChampionIds,
      skinCarousel,
      runePages,
      currentRunePageId,
      recommendedRunePages,
      friends,
      friendRequests,
      blockedPlayers,
      conversations,
      messagesByConversation,
      ownedWardSkins,
      ownedEmotes,
      equippedWardSkinId,
      emoteWheel,
      settings: { ...meta.settings },
    };
  }
}
