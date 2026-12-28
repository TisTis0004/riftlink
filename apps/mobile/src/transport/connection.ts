import {
  decodeSecretKey,
  decryptEnvelope,
  encryptEnvelope,
  parseE2EEnvelope,
  parseRelayControlFrame,
  type BridgeSettings,
  type BridgeWireMessage,
  type FullStateSnapshot,
  type PairingPayload,
  type RelayControlFrame,
  type RpcMethod,
  type RpcParams,
  type RpcResult,
  type WampEventPayload,
} from "@riftlink/shared";

export type ConnectionMode =
  | "lan"
  | "relay"
  | "disconnected"
  | "connecting"
  | "reconnecting";

export interface WebSocketMessageEventLike {
  data: unknown;
}

export interface WebSocketLike {
  readonly readyState: number;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: WebSocketMessageEventLike) => void) | null;
  onclose: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export type WebSocketConstructorLike = new (url: string) => WebSocketLike;

export interface BridgeStatusEvent {
  stateSeq: number;
  bridgeVersion?: string;
  lcuConnected: boolean;
  isMockLcu: boolean;
  settings: BridgeSettings;
  lcuDiscoverySource?: string;
}

export interface RiftLinkConnectionCallbacks {
  onStateChange: (mode: ConnectionMode, detail?: string) => void;
  onSnapshot: (
    snapshot: FullStateSnapshot,
    deviceToken?: string,
    bridgeName?: string
  ) => void;
  onWampEvent: (event: WampEventPayload, stateSeq: number) => void;
  onBridgeStatus: (status: BridgeStatusEvent) => void;
  onRevoked: (reason: string) => void;
  onLatency?: (latencyMs: number) => void;
  /** Fired when the bridge reports a fresh set of reachable endpoints (e.g. new tunnel address) */
  onEndpointsUpdate?: (lanUrls: string[]) => void;
}

export interface RiftLinkConnectionOptions {
  WebSocketCtor?: WebSocketConstructorLike;
  lanProbeTimeoutMs?: number;
  relayHandshakeTimeoutMs?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  rpcTimeoutMs?: number;
  pingIntervalMs?: number;
  deviceName?: string;
}

export interface ConnectOptions {
  /** Keep retrying in the background (with backoff) if the first attempt fails */
  retryOnFailure?: boolean;
}

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const WS_OPEN = 1;
const DEFAULT_LAN_PROBE_TIMEOUT_MS = 2_500;
const DEFAULT_WSS_PROBE_TIMEOUT_MS = 6_000;
const AUTH_HANDSHAKE_TIMEOUT_MS = 8_000;
const WSS_TRANSIENT_RETRY_DELAY_MS = 700;
const DEFAULT_RELAY_HANDSHAKE_TIMEOUT_MS = 8_000;
const DEFAULT_BASE_BACKOFF_MS = 500;
const DEFAULT_MAX_BACKOFF_MS = 10_000;
const DEFAULT_RPC_TIMEOUT_MS = 8_000;
const DEFAULT_PING_INTERVAL_MS = 10_000;

/**
 * Orders bridge transport candidate URLs cleanly based on page security context:
 * - On HTTPS pages (e.g. GitHub Pages PWA), places secure `wss://` tunnel URLs
 *   ahead of insecure `ws://` LAN URLs to avoid mixed-content failures.
 * - On HTTP / native WebView origins, prefers direct LAN `ws://` ahead of
 *   `wss://` tunnels for minimal latency with automatic tunnel failover.
 */
export function orderTransportCandidates(
  lanUrls: string[],
  pageIsHttps: boolean
): string[] {
  const seen = new Set<string>();
  const wssUrls: string[] = [];
  const wsUrls: string[] = [];
  const otherUrls: string[] = [];

  for (const raw of lanUrls) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    const lower = trimmed.toLowerCase();
    if (lower.startsWith("wss://")) {
      wssUrls.push(trimmed);
    } else if (lower.startsWith("ws://")) {
      wsUrls.push(trimmed);
    } else {
      otherUrls.push(trimmed);
    }
  }

  return pageIsHttps
    ? [...wssUrls, ...wsUrls, ...otherUrls]
    : [...wsUrls, ...wssUrls, ...otherUrls];
}

function isSecurityError(err: unknown): boolean {
  if (err instanceof Error) {
    if (
      err.name === "SecurityError" ||
      /SecurityError|insecure WebSocket/i.test(err.message)
    ) {
      return true;
    }
  }
  if (
    typeof err === "object" &&
    err !== null &&
    "name" in err &&
    (err as { name?: unknown }).name === "SecurityError"
  ) {
    return true;
  }
  return false;
}

function extractMessageText(data: unknown): string | null {
  if (typeof data === "string") {
    return data;
  }
  if (data instanceof Uint8Array) {
    return new TextDecoder().decode(data);
  }
  if (data instanceof ArrayBuffer) {
    return new TextDecoder().decode(new Uint8Array(data));
  }
  if (
    typeof Buffer !== "undefined" &&
    Buffer.isBuffer(data)
  ) {
    return data.toString("utf8");
  }
  if (Array.isArray(data)) {
    const chunks: Uint8Array[] = [];
    for (const part of data) {
      if (part instanceof Uint8Array) {
        chunks.push(part);
      }
    }
    if (chunks.length > 0) {
      const totalLen = chunks.reduce((acc, c) => acc + c.byteLength, 0);
      const merged = new Uint8Array(totalLen);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
      }
      return new TextDecoder().decode(merged);
    }
  }
  return null;
}

function defaultDeviceName(): string {
  try {
    if (typeof navigator !== "undefined" && navigator.userAgent) {
      const ua = navigator.userAgent;
      if (/iPhone/i.test(ua)) return "iPhone (RiftLink)";
      if (/iPad/i.test(ua)) return "iPad (RiftLink)";
      if (/Android/i.test(ua)) return "Android (RiftLink)";
    }
  } catch {
    // Ignore UA read errors
  }
  return "RiftLink Mobile";
}

export class RiftLinkConnection {
  private readonly callbacks: RiftLinkConnectionCallbacks;
  private readonly WebSocketCtor: WebSocketConstructorLike;
  private readonly lanProbeTimeoutMs: number;
  private readonly relayHandshakeTimeoutMs: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly rpcTimeoutMs: number;
  private readonly pingIntervalMs: number;
  private readonly deviceName: string;

  private payload: PairingPayload | null = null;
  private secretKey: Uint8Array | null = null;
  private deviceId = "";
  private deviceToken: string | undefined = undefined;

  private activeSocket: WebSocketLike | null = null;
  private activeTransport: "lan" | "relay" | null = null;
  private mode: ConnectionMode = "disconnected";

  private txSeq = 1;
  private rxSeq = 0;
  private sessionCounter = 0;
  private activeSenderId = "";
  private rpcCounter = 0;

  private readonly pendingRpcs = new Map<string, PendingRpc>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private intentionallyDisconnected = false;
  private reconnectInFlight = false;
  private hasConnectedOnce = false;
  private lifecycleListenersAttached = false;
  private lastBridgeOnlineOverRelay = true;
  private retryOnFailure = false;

  private readonly handleVisibilityChange = (): void => {
    try {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "visible"
      ) {
        this.handleResumeSignal();
      }
    } catch {
      // Ignore DOM access errors
    }
  };

  private readonly handleOnline = (): void => {
    this.handleResumeSignal();
  };

  constructor(
    callbacks: RiftLinkConnectionCallbacks,
    options: RiftLinkConnectionOptions = {}
  ) {
    this.callbacks = callbacks;
    const resolvedCtor =
      options.WebSocketCtor ??
      (globalThis.WebSocket as unknown as WebSocketConstructorLike);
    if (!resolvedCtor) {
      throw new Error(
        "WebSocket constructor is unavailable in this environment; provide options.WebSocketCtor"
      );
    }
    this.WebSocketCtor = resolvedCtor;
    this.lanProbeTimeoutMs = Math.max(
      100,
      options.lanProbeTimeoutMs ?? DEFAULT_LAN_PROBE_TIMEOUT_MS
    );
    this.relayHandshakeTimeoutMs = Math.max(
      500,
      options.relayHandshakeTimeoutMs ?? DEFAULT_RELAY_HANDSHAKE_TIMEOUT_MS
    );
    this.baseBackoffMs = Math.max(
      50,
      options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS
    );
    this.maxBackoffMs = Math.max(
      this.baseBackoffMs,
      options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS
    );
    this.rpcTimeoutMs = Math.max(
      200,
      options.rpcTimeoutMs ?? DEFAULT_RPC_TIMEOUT_MS
    );
    this.pingIntervalMs = Math.max(
      500,
      options.pingIntervalMs ?? DEFAULT_PING_INTERVAL_MS
    );
    this.deviceName = options.deviceName ?? defaultDeviceName();
  }

  getMode(): ConnectionMode {
    return this.mode;
  }

  isConnected(): boolean {
    return (
      (this.mode === "lan" || this.mode === "relay") &&
      this.activeSocket !== null &&
      this.activeSocket.readyState === WS_OPEN
    );
  }

  getDeviceToken(): string | undefined {
    return this.deviceToken;
  }

  async connect(
    payload: PairingPayload,
    deviceId: string,
    deviceToken?: string,
    connectOptions: ConnectOptions = {}
  ): Promise<void> {
    const keyBytes = decodeSecretKey(payload.secretKeyBase64Url);

    this.clearReconnectTimer();
    this.stopPingLoop();
    this.rejectAllPendingRpcs(new Error("Connection reset"));
    this.closeActiveSocketQuietly();

    this.payload = {
      ...payload,
      lanUrls: [...(payload.lanUrls ?? [])],
    };
    this.secretKey = keyBytes;
    this.deviceId = deviceId;
    this.deviceToken = deviceToken;
    this.intentionallyDisconnected = false;
    this.reconnectAttempt = 0;
    this.hasConnectedOnce = false;
    this.retryOnFailure = Boolean(connectOptions.retryOnFailure);
    this.attachLifecycleListeners();

    this.setMode("connecting", "Probing LAN & Relay...");

    try {
      await this.establishTransport();
      this.hasConnectedOnce = true;
      this.reconnectAttempt = 0;
    } catch (err) {
      this.closeActiveSocketQuietly();
      if (this.retryOnFailure && !this.intentionallyDisconnected) {
        this.setMode("reconnecting");
        this.scheduleReconnect();
      } else {
        this.setMode(
          "disconnected",
          err instanceof Error ? err.message : String(err)
        );
      }
      throw err;
    }
  }

  /** Replaces the endpoint list used for (re)connecting, e.g. after the bridge reports a new tunnel */
  updateEndpoints(lanUrls: string[]): boolean {
    if (!this.payload) return false;
    const cleaned = lanUrls
      .map((u) => (typeof u === "string" ? u.trim() : ""))
      .filter((u) => u.length > 0);
    if (cleaned.length === 0) return false;
    const prev = this.payload.lanUrls ?? [];
    if (prev.length === cleaned.length && prev.every((u, i) => u === cleaned[i])) {
      return false;
    }
    this.payload = { ...this.payload, lanUrls: cleaned };
    this.callbacks.onEndpointsUpdate?.(cleaned);
    return true;
  }

  sendRpc<M extends RpcMethod>(
    method: M,
    params?: RpcParams<M>
  ): Promise<RpcResult<M>>;
  sendRpc<TResult = unknown>(
    method: string,
    params?: Record<string, unknown>
  ): Promise<TResult>;
  sendRpc(
    method: string,
    params?: Record<string, unknown>
  ): Promise<unknown> {
    if (!this.isConnected() || !this.activeSocket) {
      return Promise.reject(
        new Error(`Cannot execute RPC '${method}': not connected to PC bridge`)
      );
    }

    const id = `rpc-${++this.rpcCounter}-${Date.now().toString(36)}`;

    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRpcs.delete(id);
        reject(
          new Error(
            `RPC '${method}' timed out after ${this.rpcTimeoutMs}ms`
          )
        );
      }, this.rpcTimeoutMs);

      this.pendingRpcs.set(id, { resolve, reject, timer });

      try {
        this.sendEncrypted({
          kind: "rpc.req",
          id,
          method: method as RpcMethod,
          ...(params !== undefined ? { params } : {}),
        });
      } catch (err) {
        clearTimeout(timer);
        this.pendingRpcs.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  disconnect(): void {
    this.intentionallyDisconnected = true;
    this.reconnectInFlight = false;
    this.clearReconnectTimer();
    this.stopPingLoop();
    this.detachLifecycleListeners();
    this.rejectAllPendingRpcs(new Error("Disconnected by client"));
    this.closeActiveSocketQuietly();
    this.activeTransport = null;
    this.setMode("disconnected");
  }

  private setMode(next: ConnectionMode, detail?: string): void {
    if (this.mode === next && detail === undefined) {
      return;
    }
    this.mode = next;
    this.callbacks.onStateChange(next, detail);
  }

  private attachLifecycleListeners(): void {
    if (this.lifecycleListenersAttached) return;
    this.lifecycleListenersAttached = true;
    try {
      if (typeof document !== "undefined") {
        document.addEventListener(
          "visibilitychange",
          this.handleVisibilityChange
        );
      }
      if (typeof window !== "undefined") {
        window.addEventListener("online", this.handleOnline);
      }
    } catch {
      // Ignore non-browser environments
    }
  }

  private detachLifecycleListeners(): void {
    if (!this.lifecycleListenersAttached) return;
    this.lifecycleListenersAttached = false;
    try {
      if (typeof document !== "undefined") {
        document.removeEventListener(
          "visibilitychange",
          this.handleVisibilityChange
        );
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("online", this.handleOnline);
      }
    } catch {
      // Ignore non-browser environments
    }
  }

  private handleResumeSignal(): void {
    if (this.intentionallyDisconnected || !this.payload) return;

    if (this.isConnected()) {
      void this.sendRpc("sync.fullState")
        .then((snapshot) => {
          this.callbacks.onSnapshot(snapshot, this.deviceToken);
        })
        .catch(() => {
          // If sync fails due to stale socket, close handler will trigger reconnect
        });
      return;
    }

    if ((this.hasConnectedOnce || this.retryOnFailure) && !this.reconnectInFlight) {
      this.clearReconnectTimer();
      this.reconnectAttempt = 0;
      void this.attemptReconnect();
    }
  }

  private async establishTransport(): Promise<void> {
    if (!this.payload || !this.secretKey) {
      throw new Error("Missing pairing payload");
    }

    const errors: string[] = [];
    const pageIsHttps =
      typeof window !== "undefined" &&
      window.location?.protocol === "https:";
    const candidates = orderTransportCandidates(
      this.payload.lanUrls,
      pageIsHttps
    );

    // 1. Probe LAN / Cloudflare Tunnel endpoints first with context-aware ordering
    for (const lanUrl of candidates) {
      if (this.intentionallyDisconnected) {
        throw new Error("Connection cancelled");
      }
      const isSecureTunnel = lanUrl.trim().toLowerCase().startsWith("wss://");
      let attempt = 0;
      let lastErr: unknown = null;

      while (attempt < (isSecureTunnel ? 2 : 1)) {
        attempt += 1;
        if (this.intentionallyDisconnected) {
          throw new Error("Connection cancelled");
        }
        try {
          await this.probeLanUrl(lanUrl);
          return;
        } catch (err) {
          lastErr = err;
          const msg = err instanceof Error ? err.message : String(err);
          const isTransientSocketErr =
            isSecureTunnel &&
            attempt === 1 &&
            (msg === "LAN socket error" || msg === "LAN socket closed before auth");
          if (isTransientSocketErr && !this.intentionallyDisconnected) {
            await new Promise((r) => setTimeout(r, WSS_TRANSIENT_RETRY_DELAY_MS));
            continue;
          }
          break;
        }
      }

      if (lastErr !== null) {
        errors.push(
          `LAN (${lanUrl}): ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`
        );
      }
    }

    // 2. Failover automatically to Zero-Knowledge Relay
    if (this.payload.relayUrl && this.payload.relayUrl.trim().length > 0) {
      if (this.intentionallyDisconnected) {
        throw new Error("Connection cancelled");
      }
      try {
        await this.connectViaRelay(this.payload.relayUrl.trim());
        return;
      } catch (err) {
        errors.push(
          `Relay (${this.payload.relayUrl}): ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    throw new Error(
      errors.length > 0
        ? `Unable to reach PC bridge: ${errors.join("; ")}`
        : "No LAN or Relay URLs configured in pairing payload"
    );
  }

  private resetSessionCounters(): void {
    this.sessionCounter += 1;
    this.txSeq = 1;
    this.rxSeq = 0;
    this.activeSenderId = `${this.deviceId}:${this.sessionCounter}`;
  }

  private probeLanUrl(url: string): Promise<void> {
    const isSecureWs = url.trim().toLowerCase().startsWith("wss://");
    const probeTimeoutMs = isSecureWs
      ? DEFAULT_WSS_PROBE_TIMEOUT_MS
      : this.lanProbeTimeoutMs;

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      let socket: WebSocketLike;

      const finishError = (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        this.detachSocketHandlers(socket);
        try {
          socket.close();
        } catch {
          // Ignore close errors
        }
        reject(err);
      };

      try {
        socket = new this.WebSocketCtor(url);
      } catch (err) {
        if (isSecurityError(err) && url.trim().toLowerCase().startsWith("ws://")) {
          reject(
            new Error(
              "Blocked insecure ws:// from HTTPS page; use Cloudflare tunnel wss://"
            )
          );
          return;
        }
        reject(err instanceof Error ? err : new Error(String(err)));
        return;
      }

      let timeout = setTimeout(() => {
        finishError(
          new Error(`LAN probe timed out after ${probeTimeoutMs}ms`)
        );
      }, probeTimeoutMs);

      this.resetSessionCounters();
      const probeSenderId = this.activeSenderId;
      let probeTxSeq = 1;
      let probeRxSeq = 0;

      socket.onopen = () => {
        if (settled || !this.secretKey) return;
        // Stage 2: Once TCP + WebSocket upgrade succeeds, give auth.ok a generous handshake window
        // so slow LCU state hydration on PC never kills a working connection.
        clearTimeout(timeout);
        const authTimeoutMs = Math.max(probeTimeoutMs, AUTH_HANDSHAKE_TIMEOUT_MS);
        timeout = setTimeout(() => {
          finishError(
            new Error(`Auth handshake timed out after ${authTimeoutMs}ms`)
          );
        }, authTimeoutMs);

        try {
          const hello: BridgeWireMessage = {
            kind: "auth.hello",
            deviceId: this.deviceId,
            deviceName: this.deviceName,
            ...(this.deviceToken ? { deviceToken: this.deviceToken } : {}),
          };
          const env = encryptEnvelope(
            this.secretKey,
            probeTxSeq++,
            hello,
            probeSenderId
          );
          socket.send(JSON.stringify(env));
        } catch (err) {
          finishError(err instanceof Error ? err : new Error(String(err)));
        }
      };

      socket.onmessage = (event) => {
        if (settled || !this.secretKey) return;
        const text = extractMessageText(event.data);
        if (!text) return;

        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          return;
        }

        let envelope;
        try {
          envelope = parseE2EEnvelope(parsed);
        } catch {
          return;
        }

        let msg: BridgeWireMessage;
        try {
          msg = decryptEnvelope<BridgeWireMessage>(
            this.secretKey,
            envelope,
            probeRxSeq
          );
          probeRxSeq = envelope.seq;
        } catch {
          return;
        }

        if (msg.kind === "auth.revoked") {
          settled = true;
          clearTimeout(timeout);
          this.detachSocketHandlers(socket);
          try {
            socket.close();
          } catch {
            // Ignore
          }
          this.handleRevoked(msg.reason);
          reject(new Error(`Pairing revoked: ${msg.reason}`));
          return;
        }

        if (msg.kind === "auth.ok") {
          settled = true;
          clearTimeout(timeout);
          this.txSeq = probeTxSeq;
          this.rxSeq = probeRxSeq;
          this.promoteActiveSocket(socket, "lan", msg);
          resolve();
        }
      };

      socket.onerror = () => {
        finishError(new Error("LAN socket error"));
      };

      socket.onclose = () => {
        finishError(new Error("LAN socket closed before auth"));
      };
    });
  }

  private connectViaRelay(relayUrl: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (!this.payload || !this.secretKey) {
        reject(new Error("Missing pairing credentials"));
        return;
      }

      const payload = this.payload;
      let settled = false;
      let triedJoinByCode = false;
      let helloSent = false;
      let socket: WebSocketLike;

      const finishError = (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        this.detachSocketHandlers(socket);
        try {
          socket.close();
        } catch {
          // Ignore
        }
        reject(err);
      };

      try {
        socket = new this.WebSocketCtor(relayUrl);
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
        return;
      }

      const timeout = setTimeout(() => {
        finishError(
          new Error(
            `Relay handshake timed out after ${this.relayHandshakeTimeoutMs}ms`
          )
        );
      }, this.relayHandshakeTimeoutMs);

      this.resetSessionCounters();
      const probeSenderId = this.activeSenderId;
      let probeTxSeq = 1;
      let probeRxSeq = 0;

      const sendAuthHello = () => {
        if (settled || helloSent || !this.secretKey) return;
        helloSent = true;
        try {
          const hello: BridgeWireMessage = {
            kind: "auth.hello",
            deviceId: this.deviceId,
            deviceName: this.deviceName,
            ...(this.deviceToken ? { deviceToken: this.deviceToken } : {}),
          };
          const env = encryptEnvelope(
            this.secretKey,
            probeTxSeq++,
            hello,
            probeSenderId
          );
          socket.send(JSON.stringify(env));
        } catch (err) {
          finishError(err instanceof Error ? err : new Error(String(err)));
        }
      };

      socket.onopen = () => {
        if (settled) return;
        try {
          if (payload.roomId && payload.roomId.trim().length > 0) {
            const joinFrame: RelayControlFrame = {
              type: "relay.join",
              roomId: payload.roomId.trim(),
            };
            socket.send(JSON.stringify(joinFrame));
          } else {
            triedJoinByCode = true;
            const joinCodeFrame: RelayControlFrame = {
              type: "relay.joinByCode",
              pairingCode: payload.pairingCode.trim().toUpperCase(),
            };
            socket.send(JSON.stringify(joinCodeFrame));
          }
        } catch (err) {
          finishError(err instanceof Error ? err : new Error(String(err)));
        }
      };

      socket.onmessage = (event) => {
        if (settled || !this.secretKey) return;
        const text = extractMessageText(event.data);
        if (!text) return;

        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          return;
        }

        let frame: RelayControlFrame;
        try {
          frame = parseRelayControlFrame(parsed);
        } catch {
          return;
        }

        switch (frame.type) {
          case "relay.joined": {
            this.lastBridgeOnlineOverRelay = frame.bridgeOnline;
            if (frame.bridgeOnline) {
              sendAuthHello();
            }
            break;
          }
          case "relay.peerStatus": {
            this.lastBridgeOnlineOverRelay = frame.bridgeOnline;
            if (frame.bridgeOnline && !helloSent) {
              sendAuthHello();
            }
            break;
          }
          case "relay.error": {
            if (
              !triedJoinByCode &&
              payload.pairingCode &&
              payload.pairingCode.trim().length >= 4
            ) {
              triedJoinByCode = true;
              try {
                const joinCodeFrame: RelayControlFrame = {
                  type: "relay.joinByCode",
                  pairingCode: payload.pairingCode.trim().toUpperCase(),
                };
                socket.send(JSON.stringify(joinCodeFrame));
                return;
              } catch (err) {
                finishError(err instanceof Error ? err : new Error(String(err)));
                return;
              }
            }
            finishError(new Error(`Relay error (${frame.code}): ${frame.message}`));
            break;
          }
          case "e2e": {
            let msg: BridgeWireMessage;
            try {
              msg = decryptEnvelope<BridgeWireMessage>(
                this.secretKey,
                frame,
                probeRxSeq
              );
              probeRxSeq = frame.seq;
            } catch {
              return;
            }

            if (msg.kind === "auth.revoked") {
              settled = true;
              clearTimeout(timeout);
              this.detachSocketHandlers(socket);
              try {
                socket.close();
              } catch {
                // Ignore
              }
              this.handleRevoked(msg.reason);
              reject(new Error(`Pairing revoked: ${msg.reason}`));
              return;
            }

            if (msg.kind === "auth.ok") {
              settled = true;
              clearTimeout(timeout);
              this.txSeq = probeTxSeq;
              this.rxSeq = probeRxSeq;
              this.promoteActiveSocket(socket, "relay", msg);
              resolve();
            }
            break;
          }
          default:
            break;
        }
      };

      socket.onerror = () => {
        finishError(new Error("Relay socket error"));
      };

      socket.onclose = () => {
        finishError(new Error("Relay socket closed before auth"));
      };
    });
  }

  private promoteActiveSocket(
    socket: WebSocketLike,
    transport: "lan" | "relay",
    authOk: Extract<BridgeWireMessage, { kind: "auth.ok" }>
  ): void {
    this.activeSocket = socket;
    this.activeTransport = transport;
    this.deviceToken = authOk.deviceToken;
    this.hasConnectedOnce = true;
    if (Array.isArray(authOk.lanUrls)) {
      this.updateEndpoints(authOk.lanUrls);
    }

    socket.onmessage = (event) => {
      if (this.activeSocket !== socket) return;
      this.handleActiveMessage(event.data);
    };

    socket.onclose = () => {
      if (this.activeSocket !== socket) return;
      this.handleActiveSocketDrop();
    };

    socket.onerror = () => {
      // onclose handles teardown & reconnect
    };

    this.setMode(transport);
    this.callbacks.onSnapshot(
      authOk.snapshot,
      authOk.deviceToken,
      authOk.bridgeName
    );
    this.startPingLoop();
  }

  private handleActiveMessage(rawData: unknown): void {
    if (!this.secretKey) return;
    const text = extractMessageText(rawData);
    if (!text) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }

    if (this.activeTransport === "relay") {
      let frame: RelayControlFrame;
      try {
        frame = parseRelayControlFrame(parsed);
      } catch {
        return;
      }

      if (frame.type === "relay.peerStatus") {
        const wasOffline = !this.lastBridgeOnlineOverRelay;
        this.lastBridgeOnlineOverRelay = frame.bridgeOnline;
        if (wasOffline && frame.bridgeOnline) {
          // PC bridge reconnected to relay room — re-authenticate & rehydrate
          this.sendAuthHelloOnActiveSocket();
        }
        return;
      }

      if (frame.type !== "e2e") {
        return;
      }

      this.processEncryptedEnvelope(frame);
      return;
    }

    let envelope;
    try {
      envelope = parseE2EEnvelope(parsed);
    } catch {
      return;
    }
    this.processEncryptedEnvelope(envelope);
  }

  private processEncryptedEnvelope(envelope: ReturnType<typeof parseE2EEnvelope>): void {
    if (!this.secretKey) return;

    let msg: BridgeWireMessage;
    try {
      msg = decryptEnvelope<BridgeWireMessage>(
        this.secretKey,
        envelope,
        this.rxSeq
      );
      this.rxSeq = envelope.seq;
    } catch {
      // Drop tampered, wrong-key, or replayed frames
      return;
    }

    switch (msg.kind) {
      case "auth.ok": {
        this.deviceToken = msg.deviceToken;
        if (Array.isArray(msg.lanUrls)) {
          this.updateEndpoints(msg.lanUrls);
        }
        this.callbacks.onSnapshot(msg.snapshot, msg.deviceToken, msg.bridgeName);
        break;
      }
      case "state.snapshot": {
        this.callbacks.onSnapshot(msg.snapshot, this.deviceToken);
        break;
      }
      case "auth.revoked": {
        this.handleRevoked(msg.reason);
        break;
      }
      case "lcu.event": {
        this.callbacks.onWampEvent(msg.event, msg.stateSeq);
        break;
      }
      case "bridge.status": {
        if (Array.isArray(msg.lanUrls)) {
          this.updateEndpoints(msg.lanUrls);
        }
        this.callbacks.onBridgeStatus({
          stateSeq: msg.stateSeq,
          ...(msg.bridgeVersion ? { bridgeVersion: msg.bridgeVersion } : {}),
          lcuConnected: msg.lcuConnected,
          isMockLcu: msg.isMockLcu,
          settings: msg.settings,
          lcuDiscoverySource: msg.lcuDiscoverySource,
        });
        break;
      }
      case "rpc.res": {
        const pending = this.pendingRpcs.get(msg.id);
        if (!pending) break;
        this.pendingRpcs.delete(msg.id);
        clearTimeout(pending.timer);
        if (msg.ok) {
          pending.resolve(msg.data);
        } else {
          pending.reject(new Error(msg.error ?? "RPC request failed"));
        }
        break;
      }
      case "pong": {
        const latencyMs = Math.max(0, Date.now() - msg.ts);
        this.callbacks.onLatency?.(latencyMs);
        break;
      }
      case "ping": {
        try {
          this.sendEncrypted({ kind: "pong", ts: msg.ts });
        } catch {
          // Ignore send errors
        }
        break;
      }
      default:
        break;
    }
  }

  private sendAuthHelloOnActiveSocket(): void {
    try {
      this.sendEncrypted({
        kind: "auth.hello",
        deviceId: this.deviceId,
        deviceName: this.deviceName,
        ...(this.deviceToken ? { deviceToken: this.deviceToken } : {}),
      });
    } catch {
      // Ignore send errors
    }
  }

  private sendEncrypted(message: BridgeWireMessage): void {
    if (
      !this.activeSocket ||
      this.activeSocket.readyState !== WS_OPEN ||
      !this.secretKey
    ) {
      throw new Error("Socket is not open");
    }
    const seq = this.txSeq++;
    const envelope = encryptEnvelope(
      this.secretKey,
      seq,
      message,
      this.activeSenderId
    );
    this.activeSocket.send(JSON.stringify(envelope));
  }

  private handleRevoked(reason: string): void {
    this.intentionallyDisconnected = true;
    this.clearReconnectTimer();
    this.stopPingLoop();
    this.detachLifecycleListeners();
    this.rejectAllPendingRpcs(new Error(`Revoked: ${reason}`));
    this.closeActiveSocketQuietly();
    this.activeTransport = null;
    this.setMode("disconnected", reason);
    this.callbacks.onRevoked(reason);
  }

  private handleActiveSocketDrop(): void {
    this.stopPingLoop();
    this.activeSocket = null;
    this.activeTransport = null;
    this.rejectAllPendingRpcs(new Error("Connection lost"));

    if (this.intentionallyDisconnected || !this.payload) {
      this.setMode("disconnected");
      return;
    }

    this.setMode("reconnecting");
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.intentionallyDisconnected || !this.payload) return;
    this.clearReconnectTimer();

    const expDelay = Math.min(
      this.maxBackoffMs,
      this.baseBackoffMs * Math.pow(2, this.reconnectAttempt)
    );
    const jitter = Math.floor(Math.random() * Math.min(250, expDelay * 0.25));
    const delayMs = Math.min(this.maxBackoffMs, expDelay + jitter);
    this.reconnectAttempt += 1;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.attemptReconnect();
    }, delayMs);
  }

  private async attemptReconnect(): Promise<void> {
    if (
      this.intentionallyDisconnected ||
      !this.payload ||
      this.reconnectInFlight
    ) {
      return;
    }

    this.reconnectInFlight = true;
    this.setMode("reconnecting");

    try {
      await this.establishTransport();
      this.reconnectAttempt = 0;
    } catch {
      if (!this.intentionallyDisconnected) {
        this.setMode("reconnecting");
        this.scheduleReconnect();
      }
    } finally {
      this.reconnectInFlight = false;
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingTimer = setInterval(() => {
      if (!this.isConnected()) return;
      try {
        this.sendEncrypted({ kind: "ping", ts: Date.now() });
      } catch {
        // Drop handler will recover
      }
    }, this.pingIntervalMs);
  }

  private stopPingLoop(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private rejectAllPendingRpcs(error: Error): void {
    for (const [id, pending] of this.pendingRpcs.entries()) {
      clearTimeout(pending.timer);
      pending.reject(error);
      this.pendingRpcs.delete(id);
    }
  }

  private detachSocketHandlers(socket: WebSocketLike): void {
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
  }

  private closeActiveSocketQuietly(): void {
    const socket = this.activeSocket;
    this.activeSocket = null;
    if (!socket) return;
    this.detachSocketHandlers(socket);
    try {
      socket.close(1000, "Client disconnect");
    } catch {
      // Ignore close errors
    }
  }
}
