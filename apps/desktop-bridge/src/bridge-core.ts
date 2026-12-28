import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import WebSocket, { WebSocketServer, type RawData } from "ws";
import {
  EMOTE_WHEEL_SLOTS,
  PUBLISHED_PWA_URL,
  RIFTLINK_VERSION,
  buildCompactPairingUrl,
  decodeSecretKey,
  decryptEnvelope,
  encryptEnvelope,
  generateSessionCredentials,
  parseE2EEnvelope,
  parseRelayControlFrame,
  type BridgeSettings,
  type BridgeWireMessage,
  type ChampSelectSession,
  type ChatConversation,
  type ChatMessage,
  type E2EEnvelope,
  type EmoteWheelSlot,
  type FullStateSnapshot,
  type GameflowPhase,
  type LcuCredentials,
  type PairingPayload,
  type PositionPreference,
  type RelayControlFrame,
  type RunePage,
  type SessionCredentials,
  type WampEventPayload,
} from "@riftlink/shared";
import {
  renderDashboardHtml,
  type BridgeStatusSummary,
  type DesktopIntegrationSettings,
  type PairedDeviceSummary,
} from "./dashboard-ui.js";
import {
  LcuDiscoveryWatcher,
  type DiscoveryDiagnostics,
} from "./discovery.js";
import {
  EMOTE_SLOT_TO_LOADOUT_KEY,
  LcuClient,
  createEmptyEmoteWheel,
  extractCosmeticsFromLoadouts,
  type AccountLoadout,
  type ChampSelectReportPayload,
  type ChampSelectSelectionPatch,
  type SaveRunePageInput,
} from "./lcu-client.js";
import { MockLcuServer } from "./mock-lcu.js";
import {
  CloudflareTunnelManager,
  type TunnelOptions,
  type TunnelReadyEvent,
  type TunnelStatus,
} from "./tunnel.js";
import {
  checkWindowsFirewallRule,
  ensureWindowsFirewallRule,
  setWindowsStartupRegistry,
} from "./windows-integration.js";

export interface PairedDeviceRecord {
  deviceId: string;
  deviceName: string;
  deviceToken: string;
  pairedAt: string;
}

export interface PersistedSessionCredentials {
  roomId: string;
  pairingCode: string;
  secretKeyBase64Url: string;
}

export interface BridgeConfig {
  leagueInstallDir?: string;
  autoAccept: boolean;
  autoAcceptDelayMs: number;
  firstRunCompleted: boolean;
  runOnWindowsStartup: boolean;
  autoOpenWithLeague: boolean;
  pairedDevices: PairedDeviceRecord[];
  sessionCredentials?: PersistedSessionCredentials;
}

export interface DesktopBridgeOptions {
  bridgeName?: string;
  lanPort?: number;
  dashboardPort?: number;
  relayUrl?: string;
  pwaBaseUrl?: string;
  mockLcu?: boolean;
  customInstallDir?: string;
  customLockfilePath?: string;
  configPath?: string;
  disableConfigPersistence?: boolean;
  autoAccept?: boolean;
  autoAcceptDelayMs?: number;
  enableTunnel?: boolean;
  tunnelOptions?: Partial<TunnelOptions>;
  startupRegistrySetter?: typeof setWindowsStartupRegistry;
  firewallChecker?: typeof checkWindowsFirewallRule;
  firewallEnsurer?: typeof ensureWindowsFirewallRule;
  authSnapshotTimeoutMs?: number;
  loginReadinessIntervalMs?: number;
  discoveryPollIntervalMs?: number;
}

interface LanPeerSession {
  id: string;
  ws: WebSocket;
  authenticated: boolean;
  deviceId?: string;
  deviceName?: string;
  lastInboundSeq: number;
  nextOutboundSeq: number;
}

interface RelayPeerSession {
  senderKey: string;
  authenticated: boolean;
  deviceId?: string;
  deviceName?: string;
  lastInboundSeq: number;
}

interface EncryptedReplyTarget {
  send: (message: BridgeWireMessage) => void;
  getLastInboundSeq: () => number;
  setLastInboundSeq: (seq: number) => void;
  isAuthenticated: () => boolean;
  markAuthenticated: (deviceId: string, deviceName: string) => void;
}

const DEFAULT_LAN_PORT = 47820;
const DEFAULT_AUTO_ACCEPT_DELAY_MS = 1500;
const DEFAULT_LOGIN_READINESS_INTERVAL_MS = 2500;
const DEFAULT_AUTH_SNAPSHOT_TIMEOUT_MS = 800;
const REST_FALLBACK_POLL_INTERVAL_MS = 2000;
const ON_DEMAND_DISCOVERY_COOLDOWN_MS = 1500;
const MAX_HTTP_BODY_BYTES = 1024 * 1024; // 1 MiB
const RELAY_RECONNECT_BASE_MS = 1000;
const RELAY_RECONNECT_MAX_MS = 15_000;

export function resolveDefaultConfigPath(): string {
  if (process.platform === "win32") {
    const appData =
      process.env.APPDATA && process.env.APPDATA.trim().length > 0
        ? process.env.APPDATA.trim()
        : path.join(os.homedir(), "AppData", "Roaming");
    return path.join(appData, "RiftLink", "config.json");
  }
  const xdg =
    process.env.XDG_CONFIG_HOME && process.env.XDG_CONFIG_HOME.trim().length > 0
      ? process.env.XDG_CONFIG_HOME.trim()
      : path.join(os.homedir(), ".config");
  return path.join(xdg, "riftlink", "config.json");
}

function createDefaultConfig(): BridgeConfig {
  return {
    autoAccept: false,
    autoAcceptDelayMs: DEFAULT_AUTO_ACCEPT_DELAY_MS,
    firstRunCompleted: false,
    runOnWindowsStartup: false,
    autoOpenWithLeague: true,
    pairedDevices: [],
  };
}

function clampDelayMs(value: unknown, fallback = DEFAULT_AUTO_ACCEPT_DELAY_MS): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(15_000, Math.round(num)));
}

export function loadBridgeConfig(configPath?: string): BridgeConfig {
  const targetPath = configPath ?? resolveDefaultConfigPath();
  if (!fs.existsSync(targetPath)) {
    return createDefaultConfig();
  }

  try {
    const raw = fs.readFileSync(targetPath, "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") {
      return createDefaultConfig();
    }

    const config: BridgeConfig = {
      autoAccept: Boolean(parsed.autoAccept),
      autoAcceptDelayMs: clampDelayMs(parsed.autoAcceptDelayMs),
      firstRunCompleted:
        typeof parsed.firstRunCompleted === "boolean"
          ? parsed.firstRunCompleted
          : false,
      runOnWindowsStartup:
        typeof parsed.runOnWindowsStartup === "boolean"
          ? parsed.runOnWindowsStartup
          : false,
      autoOpenWithLeague:
        typeof parsed.autoOpenWithLeague === "boolean"
          ? parsed.autoOpenWithLeague
          : true,
      pairedDevices: [],
    };

    if (
      typeof parsed.leagueInstallDir === "string" &&
      parsed.leagueInstallDir.trim().length > 0
    ) {
      config.leagueInstallDir = parsed.leagueInstallDir.trim();
    }

    if (Array.isArray(parsed.pairedDevices)) {
      config.pairedDevices = parsed.pairedDevices
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
        .map((item) => ({
          deviceId: typeof item.deviceId === "string" ? item.deviceId : "",
          deviceName:
            typeof item.deviceName === "string" && item.deviceName.trim().length > 0
              ? item.deviceName.trim()
              : "Mobile Controller",
          deviceToken: typeof item.deviceToken === "string" ? item.deviceToken : "",
          pairedAt:
            typeof item.pairedAt === "string"
              ? item.pairedAt
              : new Date().toISOString(),
        }))
        .filter((d) => d.deviceId.length > 0 && d.deviceToken.length > 0);
    }

    if (
      parsed.sessionCredentials &&
      typeof parsed.sessionCredentials === "object"
    ) {
      const sc = parsed.sessionCredentials as Record<string, unknown>;
      if (
        typeof sc.roomId === "string" &&
        sc.roomId.trim().length > 0 &&
        typeof sc.pairingCode === "string" &&
        sc.pairingCode.trim().length > 0 &&
        typeof sc.secretKeyBase64Url === "string" &&
        sc.secretKeyBase64Url.trim().length > 0
      ) {
        try {
          decodeSecretKey(sc.secretKeyBase64Url);
          config.sessionCredentials = {
            roomId: sc.roomId.trim(),
            pairingCode: sc.pairingCode.trim().toUpperCase(),
            secretKeyBase64Url: sc.secretKeyBase64Url.trim(),
          };
        } catch {
          // Ignore invalid stored key and regenerate fresh credentials
        }
      }
    }

    return config;
  } catch {
    return createDefaultConfig();
  }
}

export function saveBridgeConfig(config: BridgeConfig, configPath?: string): void {
  const targetPath = configPath ?? resolveDefaultConfigPath();
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });

  const serialized = JSON.stringify(config, null, 2) + "\n";
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;

  try {
    fs.writeFileSync(tmpPath, serialized, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmpPath, targetPath);
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    fs.writeFileSync(targetPath, serialized, { encoding: "utf8", mode: 0o600 });
  }
}

const VIRTUAL_INTERFACE_NAME_RE =
  /(vethernet|wsl|hyper-v|virtualbox|vbox|vmware|vmnet|docker|br-|veth|virbr|tailscale|zerotier|loopback|npcap|hamachi|radmin|tun\d*|tap\d*)/i;

function isRfc1918ClassB(ip: string): boolean {
  const parts = ip.split(".").map((p) => Number.parseInt(p, 10));
  return parts.length === 4 && parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31;
}

function isVirtualLanIp(ip: string): boolean {
  if (ip.startsWith("192.168.56.")) return true; // VirtualBox Host-Only
  if (isRfc1918ClassB(ip)) return true; // WSL / Hyper-V / Docker default bridges
  return false;
}

function isPreferredRealLanIp(ip: string, ifaceName: string): boolean {
  if (VIRTUAL_INTERFACE_NAME_RE.test(ifaceName)) return false;
  if (ip.startsWith("192.168.56.")) return false;
  return ip.startsWith("192.168.") || ip.startsWith("10.");
}

function scoreLanCandidate(ip: string, ifaceName: string): number {
  const virtualName = VIRTUAL_INTERFACE_NAME_RE.test(ifaceName);
  if (!virtualName && ip.startsWith("192.168.") && !ip.startsWith("192.168.56.")) {
    return 0;
  }
  if (!virtualName && ip.startsWith("10.")) {
    return 1;
  }
  if (!virtualName && !isVirtualLanIp(ip)) {
    return 2;
  }
  if (!virtualName && isRfc1918ClassB(ip)) {
    return 3;
  }
  return 4;
}

export function detectLanIpv4Addresses(): string[] {
  const interfaces = os.networkInterfaces();
  const bestByIp = new Map<string, { ip: string; ifaceName: string; score: number; preferredReal: boolean }>();

  for (const [ifaceName, entries] of Object.entries(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      const family = String(entry.family);
      if (family !== "IPv4" && family !== "4") continue;
      if (entry.internal) continue;
      if (!entry.address || entry.address.startsWith("169.254.")) continue;

      const score = scoreLanCandidate(entry.address, ifaceName);
      const preferredReal = isPreferredRealLanIp(entry.address, ifaceName);
      const existing = bestByIp.get(entry.address);
      if (!existing || score < existing.score) {
        bestByIp.set(entry.address, {
          ip: entry.address,
          ifaceName,
          score,
          preferredReal,
        });
      }
    }
  }

  const all = Array.from(bestByIp.values());
  const realLan = all.filter((item) => item.preferredReal);
  const candidates = realLan.length > 0 ? realLan : all;

  return candidates
    .sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score;
      return a.ip.localeCompare(b.ip);
    })
    .map((item) => item.ip);
}

function rawDataToString(data: RawData): string {
  if (typeof data === "string") return data;
  if (Buffer.isBuffer(data)) return data.toString("utf8");
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  return Buffer.from(data).toString("utf8");
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on("data", (chunk: Buffer | string) => {
      const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
      totalBytes += buf.length;
      if (totalBytes > MAX_HTTP_BODY_BYTES) {
        req.destroy();
        reject(new Error("Request body exceeds 1 MiB limit"));
        return;
      }
      chunks.push(buf);
    });

    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          resolve(parsed as Record<string, unknown>);
        } else {
          reject(new Error("Expected JSON object body"));
        }
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });

    req.on("error", (err) => reject(err));
  });
}

const PROXY_HEADER_NAMES = new Set([
  "cf-connecting-ip",
  "cf-ray",
  "cdn-loop",
  "x-forwarded-for",
  "x-forwarded-host",
  "forwarded",
]);

const STATIC_MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

function isLoopbackAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  return addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
}

function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "127.0.0.1" || lower === "localhost" || lower === "[::1]";
}

function extractHostHeaderHostname(rawHost: string | string[] | undefined): string | null {
  if (typeof rawHost !== "string") return null;
  const trimmed = rawHost.trim();
  if (!trimmed || /[\s@/\\?#]/.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(`http://${trimmed}`);
    if (
      parsed.username !== "" ||
      parsed.password !== "" ||
      parsed.pathname !== "/" ||
      parsed.search !== "" ||
      parsed.hash !== ""
    ) {
      return null;
    }
    return parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Returns `true` ONLY for direct, unproxied requests originating from the local
 * PC (`127.0.0.1` / `localhost` / `[::1]`). Prevents Cloudflare Quick Tunnel
 * visitors, LAN peers, and DNS-rebinding pages from accessing the local
 * dashboard, QR code, pairing key, or control APIs.
 */
export function isTrustedLocalRequest(req: IncomingMessage): boolean {
  // 1. Socket remoteAddress must be loopback
  if (!isLoopbackAddress(req.socket?.remoteAddress)) {
    return false;
  }

  // 2. Must NOT contain any Cloudflare or reverse-proxy headers
  const headers = req.headers ?? {};
  for (const [key, value] of Object.entries(headers)) {
    if (PROXY_HEADER_NAMES.has(key.toLowerCase()) && value !== undefined) {
      return false;
    }
  }

  // 3. Host header hostname must be 127.0.0.1, localhost, or [::1]
  let rawHost: string | string[] | undefined;
  let rawOrigin: string | string[] | undefined;
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (lower === "host") rawHost = value;
    if (lower === "origin") rawOrigin = value;
  }

  const hostHostname = extractHostHeaderHostname(rawHost);
  if (!hostHostname || !isLocalHostname(hostHostname)) {
    return false;
  }

  // 4. For POST requests, if Origin header is present, its hostname must be local
  const method = (req.method ?? "GET").toUpperCase();
  if (method === "POST" && rawOrigin !== undefined) {
    if (typeof rawOrigin !== "string" || rawOrigin.trim().length === 0) {
      return false;
    }
    try {
      const originUrl = new URL(rawOrigin.trim());
      if (originUrl.protocol !== "http:" && originUrl.protocol !== "https:") {
        return false;
      }
      if (!isLocalHostname(originUrl.hostname)) {
        return false;
      }
    } catch {
      return false;
    }
  }

  return true;
}

function resolveOptionalMobileWebDistDir(): string | null {
  const candidates = [
    path.resolve(process.cwd(), "apps", "mobile", "dist-web"),
    path.resolve(process.cwd(), "..", "mobile", "dist-web"),
  ];
  try {
    if (typeof import.meta !== "undefined" && typeof import.meta.url === "string") {
      const here = path.dirname(fileURLToPath(import.meta.url));
      candidates.push(path.resolve(here, "..", "..", "mobile", "dist-web"));
    }
  } catch {
    // Ignore in CJS bundles
  }

  for (const dir of candidates) {
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        return fs.realpathSync(dir);
      }
    } catch {
      // Ignore unreadable candidate
    }
  }
  return null;
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
  allowCrossOrigin = false
): void {
  const payload = JSON.stringify(body);
  const headers: Record<string, string | number> = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(payload, "utf8"),
  };
  if (allowCrossOrigin) {
    headers["Access-Control-Allow-Origin"] = "*";
    headers["Access-Control-Allow-Methods"] = "GET, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
  }
  res.writeHead(statusCode, headers);
  res.end(payload);
}

function createOfflineSnapshot(meta: {
  stateSeq: number;
  bridgeName: string;
  isMockLcu: boolean;
  settings: BridgeSettings;
  lcuDiscoverySource?: string;
}): FullStateSnapshot {
  return {
    stateSeq: meta.stateSeq,
    bridgeName: meta.bridgeName,
    bridgeVersion: RIFTLINK_VERSION,
    lcuConnected: false,
    isMockLcu: meta.isMockLcu,
    lcuDiscoverySource: meta.lcuDiscoverySource,
    gameflowPhase: "None",
    summoner: null,
    ranked: null,
    matchHistory: [],
    queues: [],
    lobby: null,
    searchState: null,
    receivedInvitations: [],
    readyCheck: null,
    champSelect: null,
    pickableChampionIds: [],
    bannableChampionIds: [],
    skinCarousel: [],
    runePages: [],
    currentRunePageId: null,
    recommendedRunePages: [],
    friends: [],
    friendRequests: [],
    blockedPlayers: [],
    conversations: [],
    messagesByConversation: {},
    ownedWardSkins: [],
    ownedEmotes: [],
    equippedWardSkinId: 0,
    emoteWheel: createEmptyEmoteWheel(),
    settings: { ...meta.settings },
  };
}

function normalizeSwapKind(raw: unknown): "trade" | "pickOrder" | "position" {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s === "trade" || s === "trades") return "trade";
  if (s === "pickorder" || s === "pick-order" || s === "pick_order") return "pickOrder";
  if (s === "position" || s === "positions") return "position";
  throw new Error(`Unsupported swap kind: ${String(raw)}`);
}

function normalizeSwapAction(raw: unknown): "request" | "accept" | "decline" | "cancel" {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s === "request" || s === "accept" || s === "decline" || s === "cancel") {
    return s;
  }
  throw new Error(`Unsupported swap action: ${String(raw)}`);
}

export class DesktopBridge extends EventEmitter {
  private readonly options: DesktopBridgeOptions;
  private readonly bridgeName: string;
  private readonly pwaBaseUrl: string;
  private readonly configPath?: string;
  private readonly disableConfigPersistence: boolean;
  private readonly startedAt = Date.now();
  private readonly mobileWebDistDir: string | null;

  private config: BridgeConfig;
  private settings: BridgeSettings;
  private session: SessionCredentials;

  private isMockLcu: boolean;
  private mockLcu: MockLcuServer | null = null;
  private discoveryWatcher: LcuDiscoveryWatcher | null = null;
  private lcuClient: LcuClient | null = null;
  private lcuCredentials: LcuCredentials | null = null;
  private lcuStatusHint: string | null = null;
  private connectingLcuPromise: Promise<void> | null = null;
  private forceRediscoverPromise: Promise<boolean> | null = null;
  private lastForceRediscoverAt = 0;
  private lastGameflowPhase = "None";
  private lastSummonerName: string | null = null;
  private bootQueuesHydrated = false;
  private bootRankedHydrated = false;
  private firewallAllowed: boolean | null = null;

  private httpServer: http.Server | null = null;
  private extraDashboardServer: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private actualLanPort = 0;
  private actualDashboardPort = 0;

  private tunnelManager: CloudflareTunnelManager | null = null;

  private readonly lanPeers = new Map<string, LanPeerSession>();
  private readonly relayPeers = new Map<string, RelayPeerSession>();

  private relayWs: WebSocket | null = null;
  private relayConnected = false;
  private connectedRelayPeers = 0;
  private relayOutboundSeq = 1;
  private relayReconnectAttempt = 0;
  private relayReconnectTimer: ReturnType<typeof setTimeout> | null = null;

  private stateSeq = 0;
  private autoAcceptTimer: ReturnType<typeof setTimeout> | null = null;
  private autoAcceptFiredForCurrentPopup = false;
  private loginReadinessTimer: ReturnType<typeof setInterval> | null = null;
  private restFallbackTimer: ReturnType<typeof setInterval> | null = null;

  private started = false;
  private stopped = false;

  constructor(options: DesktopBridgeOptions = {}) {
    super();
    this.options = { ...options };
    this.bridgeName =
      options.bridgeName && options.bridgeName.trim().length > 0
        ? options.bridgeName.trim()
        : `${os.hostname()} (RiftLink)`;
    this.pwaBaseUrl =
      options.pwaBaseUrl && options.pwaBaseUrl.trim().length > 0
        ? options.pwaBaseUrl.trim()
        : PUBLISHED_PWA_URL;
    this.configPath = options.configPath;
    this.disableConfigPersistence = Boolean(options.disableConfigPersistence);
    this.isMockLcu = Boolean(options.mockLcu);
    this.mobileWebDistDir = resolveOptionalMobileWebDistDir();

    this.config = this.disableConfigPersistence
      ? createDefaultConfig()
      : loadBridgeConfig(this.configPath);

    const effectiveInstallDir =
      options.customInstallDir !== undefined
        ? options.customInstallDir.trim() || undefined
        : this.config.leagueInstallDir;

    this.settings = {
      autoAccept:
        options.autoAccept !== undefined
          ? Boolean(options.autoAccept)
          : this.config.autoAccept,
      autoAcceptDelayMs:
        options.autoAcceptDelayMs !== undefined
          ? clampDelayMs(options.autoAcceptDelayMs)
          : this.config.autoAcceptDelayMs,
      ...(effectiveInstallDir ? { leagueInstallDir: effectiveInstallDir } : {}),
    };

    this.config.autoAccept = this.settings.autoAccept;
    this.config.autoAcceptDelayMs = this.settings.autoAcceptDelayMs;
    this.config.leagueInstallDir = this.settings.leagueInstallDir;

    if (this.config.sessionCredentials) {
      this.session = {
        roomId: this.config.sessionCredentials.roomId,
        pairingCode: this.config.sessionCredentials.pairingCode,
        secretKeyBase64Url: this.config.sessionCredentials.secretKeyBase64Url,
        secretKeyBytes: decodeSecretKey(
          this.config.sessionCredentials.secretKeyBase64Url
        ),
      };
    } else {
      this.session = generateSessionCredentials();
      this.config.sessionCredentials = {
        roomId: this.session.roomId,
        pairingCode: this.session.pairingCode,
        secretKeyBase64Url: this.session.secretKeyBase64Url,
      };
    }
  }

  private persistConfig(): void {
    if (this.disableConfigPersistence) return;
    try {
      saveBridgeConfig(this.config, this.configPath);
    } catch {
      // Non-fatal in read-only environments
    }
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.stopped = false;

    this.persistConfig();

    await this.startHttpAndLanServer();

    if (this.options.enableTunnel) {
      void this.enableTunnel();
    }

    if (this.options.relayUrl && this.options.relayUrl.trim().length > 0) {
      this.connectRelay();
    }

    if (this.isMockLcu) {
      await this.startMockLcuMode();
    } else {
      this.startLiveDiscoveryMode();
    }

    if (process.platform === "win32" || this.options.firewallChecker) {
      void this.refreshFirewallStatus();
    }
  }

  private async startHttpAndLanServer(): Promise<void> {
    const requestedLanPort =
      this.options.lanPort !== undefined ? this.options.lanPort : DEFAULT_LAN_PORT;

    const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });
    this.wss = wss;

    wss.on("connection", (ws: WebSocket) => {
      this.attachLanPeer(ws);
    });

    const server = http.createServer((req, res) => {
      void this.handleHttpRequest(req, res).catch((err) => {
        if (!res.headersSent) {
          sendJson(res, 500, {
            ok: false,
            error: err instanceof Error ? err.message : "Internal server error",
          });
        }
      });
    });

    server.on("upgrade", (req, socket, head) => {
      const urlPath = (req.url ?? "/").split("?")[0];
      if (urlPath !== "/ws" && urlPath !== "/") {
        socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req);
      });
    });

    await new Promise<void>((resolve, reject) => {
      const onError = (err: Error) => {
        server.off("listening", onListening);
        reject(err);
      };
      const onListening = () => {
        server.off("error", onError);
        resolve();
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(requestedLanPort, "0.0.0.0");
    });

    const addr = server.address() as AddressInfo;
    this.actualLanPort = addr.port;
    this.actualDashboardPort = addr.port;
    this.httpServer = server;

    if (
      this.options.dashboardPort !== undefined &&
      this.options.dashboardPort !== requestedLanPort
    ) {
      const dashServer = http.createServer((req, res) => {
        void this.handleHttpRequest(req, res).catch((err) => {
          if (!res.headersSent) {
            sendJson(res, 500, {
              ok: false,
              error: err instanceof Error ? err.message : "Internal server error",
            });
          }
        });
      });

      await new Promise<void>((resolve, reject) => {
        const onError = (err: Error) => {
          dashServer.off("listening", onListening);
          reject(err);
        };
        const onListening = () => {
          dashServer.off("error", onError);
          resolve();
        };
        dashServer.once("error", onError);
        dashServer.once("listening", onListening);
        dashServer.listen(this.options.dashboardPort, "127.0.0.1");
      });

      const dashAddr = dashServer.address() as AddressInfo;
      this.actualDashboardPort = dashAddr.port;
      this.extraDashboardServer = dashServer;
    }
  }

  private tryServeMobileWebApp(
    req: IncomingMessage,
    res: ServerResponse,
    urlPath: string,
    headOnly: boolean
  ): boolean {
    const rootDir = this.mobileWebDistDir;
    if (!rootDir) return false;

    if (urlPath === "/app") {
      const qsIndex = (req.url ?? "").indexOf("?");
      const qs = qsIndex !== -1 ? (req.url ?? "").slice(qsIndex) : "";
      res.writeHead(302, { Location: `/app/${qs}` });
      res.end();
      return true;
    }

    const rawRel = urlPath.slice("/app/".length);
    let decodedRel: string;
    try {
      decodedRel = decodeURIComponent(rawRel);
    } catch {
      sendJson(res, 400, { ok: false, error: "Malformed URL encoding" });
      return true;
    }

    if (decodedRel.includes("\0")) {
      sendJson(res, 400, { ok: false, error: "Invalid path" });
      return true;
    }

    const normalizedRel = decodedRel === "" ? "index.html" : decodedRel;
    let candidate = path.resolve(rootDir, normalizedRel);

    if (candidate !== rootDir && !candidate.startsWith(rootDir + path.sep)) {
      sendJson(res, 403, { ok: false, error: "Forbidden path" });
      return true;
    }

    let stat: fs.Stats | null = null;
    try {
      stat = fs.statSync(candidate);
      if (stat.isDirectory()) {
        candidate = path.join(candidate, "index.html");
        stat = fs.statSync(candidate);
      }
    } catch {
      stat = null;
    }

    // SPA client-side route fallback for extensionless paths
    if (!stat && !path.extname(normalizedRel)) {
      const indexFile = path.join(rootDir, "index.html");
      try {
        stat = fs.statSync(indexFile);
        if (stat.isFile()) {
          candidate = indexFile;
        } else {
          stat = null;
        }
      } catch {
        stat = null;
      }
    }

    if (!stat || !stat.isFile()) {
      return false;
    }

    let realCandidate: string;
    try {
      realCandidate = fs.realpathSync(candidate);
    } catch {
      return false;
    }
    if (realCandidate !== rootDir && !realCandidate.startsWith(rootDir + path.sep)) {
      sendJson(res, 403, { ok: false, error: "Forbidden path" });
      return true;
    }

    const ext = path.extname(realCandidate).toLowerCase();
    const contentType = STATIC_MIME_TYPES[ext] ?? "application/octet-stream";
    const data = fs.readFileSync(realCandidate);

    res.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": data.length,
      "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600",
    });
    if (headOnly) {
      res.end();
    } else {
      res.end(data);
    }
    return true;
  }

  private async handleHttpRequest(
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<void> {
    const method = (req.method ?? "GET").toUpperCase();
    const urlPath = (req.url ?? "/").split("?")[0];

    // Public health probe (accessible through Cloudflare Quick Tunnel, no secrets)
    if (method === "GET" && urlPath === "/healthz") {
      sendJson(
        res,
        200,
        { ok: true, service: "riftlink-bridge", version: RIFTLINK_VERSION },
        true
      );
      return;
    }

    if (method === "OPTIONS" && urlPath === "/healthz") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      });
      res.end();
      return;
    }

    // Optional public static hosting of apps/mobile/dist-web at /app/
    if (
      (method === "GET" || method === "HEAD") &&
      (urlPath === "/app" || urlPath.startsWith("/app/"))
    ) {
      if (this.tryServeMobileWebApp(req, res, urlPath, method === "HEAD")) {
        return;
      }
    }

    // Enforce strict localhost-only access on dashboard UI, QR, status, and all /api/* routes
    const isLocalProtectedRoute =
      urlPath === "/" ||
      urlPath === "/index.html" ||
      urlPath.startsWith("/api/");

    if (isLocalProtectedRoute && !isTrustedLocalRequest(req)) {
      sendJson(res, 403, {
        error: "Dashboard is only available locally on this PC",
      });
      return;
    }

    if (method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (method === "GET" && (urlPath === "/" || urlPath === "/index.html")) {
      const html = renderDashboardHtml(this.getStatus());
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Length": Buffer.byteLength(html, "utf8"),
      });
      res.end(html);
      return;
    }

    if (method === "GET" && urlPath === "/api/status") {
      sendJson(res, 200, this.getStatus());
      return;
    }

    if (method === "GET" && urlPath === "/api/qr.svg") {
      const svg = await QRCode.toString(this.getPairingUrl(), {
        type: "svg",
        errorCorrectionLevel: "L",
        margin: 4,
        width: 360,
        color: {
          dark: "#000000",
          light: "#FFFFFF",
        },
      });
      res.writeHead(200, {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Length": Buffer.byteLength(svg, "utf8"),
      });
      res.end(svg);
      return;
    }

    if (method === "POST" && urlPath === "/api/settings/desktop-integration") {
      const body = await readJsonBody(req);
      const update: {
        firstRunCompleted?: boolean;
        runOnWindowsStartup?: boolean;
        autoOpenWithLeague?: boolean;
      } = {};
      if (typeof body.firstRunCompleted === "boolean") {
        update.firstRunCompleted = body.firstRunCompleted;
      }
      if (typeof body.runOnWindowsStartup === "boolean") {
        update.runOnWindowsStartup = body.runOnWindowsStartup;
      }
      if (typeof body.autoOpenWithLeague === "boolean") {
        update.autoOpenWithLeague = body.autoOpenWithLeague;
      }
      const result = await this.setDesktopIntegration(update);
      if (
        update.firstRunCompleted === true &&
        (process.platform === "win32" || this.options.firewallEnsurer) &&
        this.firewallAllowed === false
      ) {
        void this.allowWindowsFirewall();
      }
      sendJson(res, result.ok ? 200 : 500, {
        ok: result.ok,
        desktopIntegration: result.desktopIntegration,
        ...(result.error ? { error: result.error } : {}),
        status: this.getStatus(),
      });
      return;
    }

    if (method === "POST" && urlPath === "/api/settings/firewall") {
      const result = await this.allowWindowsFirewall();
      sendJson(res, result.ok ? 200 : 500, {
        ok: result.ok,
        firewallAllowed: result.allowed,
        ...(result.error ? { error: result.error } : {}),
        status: this.getStatus(),
      });
      return;
    }

    if (method === "POST" && urlPath === "/api/config/install-dir") {
      const body = await readJsonBody(req);
      const installDir =
        typeof body.installDir === "string" ? body.installDir : "";
      const settings = this.setLeagueInstallDir(installDir);
      sendJson(res, 200, { ok: true, settings, status: this.getStatus() });
      return;
    }

    if (method === "POST" && urlPath === "/api/rotate-session") {
      await this.rotateSession();
      sendJson(res, 200, { ok: true, status: this.getStatus() });
      return;
    }

    if (method === "POST" && urlPath === "/api/settings/auto-accept") {
      const body = await readJsonBody(req);
      const enabled =
        typeof body.enabled === "boolean"
          ? body.enabled
          : typeof body.autoAccept === "boolean"
            ? body.autoAccept
            : this.settings.autoAccept;
      const delayRaw =
        body.delayMs !== undefined
          ? body.delayMs
          : body.autoAcceptDelayMs !== undefined
            ? body.autoAcceptDelayMs
            : undefined;
      const delayMs = delayRaw !== undefined ? Number(delayRaw) : undefined;
      const settings = this.setAutoAccept(enabled, delayMs);
      sendJson(res, 200, { ok: true, settings, status: this.getStatus() });
      return;
    }

    if (method === "POST" && urlPath === "/api/tunnel") {
      const body = await readJsonBody(req);
      if (typeof body.enabled !== "boolean") {
        sendJson(res, 400, { ok: false, error: "Expected boolean 'enabled' field" });
        return;
      }
      if (body.enabled) {
        void this.enableTunnel();
      } else {
        await this.disableTunnel();
      }
      sendJson(res, 200, {
        ok: true,
        tunnel: this.getTunnelStatus(),
        status: this.getStatus(),
      });
      return;
    }

    if (method === "POST" && urlPath === "/api/lcu/reconnect") {
      const lcuConnected = await this.forceRediscoverLcu();
      sendJson(res, 200, {
        ok: true,
        lcuConnected,
        status: this.getStatus(),
      });
      return;
    }

    if (method === "POST" && urlPath === "/api/mock/toggle") {
      const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>));
      const enable = typeof body.enable === "boolean" ? body.enable : undefined;
      const isMockLcu = await this.toggleMockLcu(enable);
      sendJson(res, 200, { ok: true, isMockLcu, status: this.getStatus() });
      return;
    }

    if (method === "POST" && urlPath === "/api/mock/trigger") {
      const body = await readJsonBody(req);
      const action = typeof body.action === "string" ? body.action.trim() : "";
      if (!action) {
        sendJson(res, 400, { ok: false, error: "Missing 'action' field" });
        return;
      }
      try {
        await this.triggerMockAction(action);
        sendJson(res, 200, { ok: true, action, status: this.getStatus() });
      } catch (err) {
        sendJson(res, 400, {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return;
    }

    sendJson(res, 404, { ok: false, error: "Not found" });
  }

  // ---- LAN Peer Management ----

  private attachLanPeer(ws: WebSocket): void {
    const peerId = crypto.randomUUID();
    const peer: LanPeerSession = {
      id: peerId,
      ws,
      authenticated: false,
      lastInboundSeq: 0,
      nextOutboundSeq: 1,
    };
    this.lanPeers.set(peerId, peer);

    const target: EncryptedReplyTarget = {
      send: (message) => this.sendToLanPeer(peer, message),
      getLastInboundSeq: () => peer.lastInboundSeq,
      setLastInboundSeq: (seq) => {
        peer.lastInboundSeq = seq;
      },
      isAuthenticated: () => peer.authenticated,
      markAuthenticated: (deviceId, deviceName) => {
        peer.authenticated = true;
        peer.deviceId = deviceId;
        peer.deviceName = deviceName;
      },
    };

    ws.on("message", (raw: RawData) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawDataToString(raw));
      } catch {
        return;
      }
      let envelope: E2EEnvelope;
      try {
        envelope = parseE2EEnvelope(parsed);
      } catch {
        return;
      }
      void this.handleEncryptedFrame(envelope, target);
    });

    ws.on("close", () => {
      this.lanPeers.delete(peerId);
    });

    ws.on("error", () => {
      this.lanPeers.delete(peerId);
    });
  }

  private sendToLanPeer(peer: LanPeerSession, message: BridgeWireMessage): void {
    if (peer.ws.readyState !== WebSocket.OPEN) return;
    const seq = peer.nextOutboundSeq++;
    const envelope = encryptEnvelope(this.session.secretKeyBytes, seq, message);
    try {
      peer.ws.send(JSON.stringify(envelope));
    } catch {
      // Ignore send errors on closing sockets
    }
  }

  // ---- Cloud Relay Client ----

  private clearRelayReconnectTimer(): void {
    if (this.relayReconnectTimer) {
      clearTimeout(this.relayReconnectTimer);
      this.relayReconnectTimer = null;
    }
  }

  private scheduleRelayReconnect(): void {
    if (this.stopped || !this.options.relayUrl || this.relayReconnectTimer) return;
    const delay = Math.min(
      RELAY_RECONNECT_BASE_MS * 2 ** this.relayReconnectAttempt,
      RELAY_RECONNECT_MAX_MS
    );
    this.relayReconnectAttempt += 1;
    this.relayReconnectTimer = setTimeout(() => {
      this.relayReconnectTimer = null;
      if (!this.stopped && this.options.relayUrl) {
        this.connectRelay();
      }
    }, delay);
  }

  private disconnectRelaySocket(): void {
    this.clearRelayReconnectTimer();
    this.relayConnected = false;
    this.connectedRelayPeers = 0;
    this.relayPeers.clear();

    if (this.relayWs) {
      const ws = this.relayWs;
      this.relayWs = null;
      ws.removeAllListeners();
      ws.on("error", () => {});
      try {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close(1000, "Bridge disconnect");
        }
      } catch {
        ws.terminate();
      }
    }
  }

  private connectRelay(): void {
    const relayUrl = this.options.relayUrl?.trim();
    if (!relayUrl || this.stopped) return;

    this.disconnectRelaySocket();

    const ws = new WebSocket(relayUrl);
    this.relayWs = ws;

    ws.on("open", () => {
      if (this.relayWs !== ws || this.stopped) {
        ws.terminate();
        return;
      }
      this.relayReconnectAttempt = 0;
      const registerFrame: RelayControlFrame = {
        type: "relay.register",
        roomId: this.session.roomId,
        pairingCode: this.session.pairingCode,
        publicMeta: { bridgeName: this.bridgeName },
      };
      try {
        ws.send(JSON.stringify(registerFrame));
      } catch {
        // close handler will reconnect
      }
    });

    ws.on("message", (raw: RawData) => {
      if (this.relayWs !== ws) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawDataToString(raw));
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
        case "relay.registered": {
          this.relayConnected = true;
          break;
        }
        case "relay.peerStatus": {
          this.connectedRelayPeers = frame.mobileCount;
          if (frame.mobileCount === 0) {
            this.relayPeers.clear();
          }
          break;
        }
        case "relay.error": {
          break;
        }
        case "e2e": {
          const senderKey = frame.senderId ?? "__default_relay_peer__";
          let relayPeer = this.relayPeers.get(senderKey);
          if (!relayPeer) {
            relayPeer = {
              senderKey,
              authenticated: false,
              lastInboundSeq: 0,
            };
            this.relayPeers.set(senderKey, relayPeer);
          }

          const target: EncryptedReplyTarget = {
            send: (message) => this.sendToRelay(message),
            getLastInboundSeq: () => relayPeer.lastInboundSeq,
            setLastInboundSeq: (seq) => {
              relayPeer.lastInboundSeq = seq;
            },
            isAuthenticated: () => relayPeer.authenticated,
            markAuthenticated: (deviceId, deviceName) => {
              relayPeer.authenticated = true;
              relayPeer.deviceId = deviceId;
              relayPeer.deviceName = deviceName;
            },
          };

          void this.handleEncryptedFrame(frame, target);
          break;
        }
        default:
          break;
      }
    });

    ws.on("close", () => {
      if (this.relayWs === ws) {
        this.relayWs = null;
        this.relayConnected = false;
        this.connectedRelayPeers = 0;
        this.relayPeers.clear();
        if (!this.stopped) {
          this.scheduleRelayReconnect();
        }
      }
    });

    ws.on("error", () => {
      // close event handles reconnect
    });
  }

  private sendToRelay(message: BridgeWireMessage): void {
    if (!this.relayWs || this.relayWs.readyState !== WebSocket.OPEN) return;
    const seq = this.relayOutboundSeq++;
    const envelope = encryptEnvelope(this.session.secretKeyBytes, seq, message);
    try {
      this.relayWs.send(JSON.stringify(envelope));
    } catch {
      // Ignore send errors on closing relay socket
    }
  }

  private broadcastToPeers(message: BridgeWireMessage): void {
    for (const peer of this.lanPeers.values()) {
      if (peer.authenticated) {
        this.sendToLanPeer(peer, message);
      }
    }
    if (
      this.relayWs &&
      this.relayWs.readyState === WebSocket.OPEN &&
      this.relayConnected &&
      (this.connectedRelayPeers > 0 || this.relayPeers.size > 0)
    ) {
      this.sendToRelay(message);
    }
  }

  private broadcastBridgeStatus(): void {
    this.stateSeq += 1;
    this.broadcastToPeers({
      kind: "bridge.status",
      stateSeq: this.stateSeq,
      bridgeVersion: RIFTLINK_VERSION,
      lcuConnected: this.isLcuConnected(),
      isMockLcu: this.isMockLcu,
      settings: { ...this.settings },
      ...(this.lcuCredentials?.source
        ? { lcuDiscoverySource: this.lcuCredentials.source }
        : {}),
      ...(!this.isLcuConnected() && this.lcuStatusHint
        ? { lcuStatusHint: this.lcuStatusHint }
        : {}),
      lanUrls: this.getLanWsUrls(),
    });
  }

  // ---- E2EE Frame Handling ----

  private async handleEncryptedFrame(
    envelope: E2EEnvelope,
    target: EncryptedReplyTarget
  ): Promise<void> {
    let message: BridgeWireMessage;
    try {
      message = decryptEnvelope<BridgeWireMessage>(
        this.session.secretKeyBytes,
        envelope,
        target.getLastInboundSeq()
      );
      target.setLastInboundSeq(envelope.seq);
    } catch {
      // Decryption failed (wrong key, tampered ciphertext, or replay) — drop silently
      return;
    }

    if (!message || typeof message !== "object" || typeof message.kind !== "string") {
      return;
    }

    switch (message.kind) {
      case "ping": {
        target.send({ kind: "pong", ts: message.ts });
        return;
      }

      case "auth.hello": {
        const deviceId =
          typeof message.deviceId === "string" && message.deviceId.trim().length > 0
            ? message.deviceId.trim()
            : `device-${crypto.randomBytes(6).toString("hex")}`;
        const deviceName =
          typeof message.deviceName === "string" && message.deviceName.trim().length > 0
            ? message.deviceName.trim()
            : "Mobile Controller";

        const existingIndex = this.config.pairedDevices.findIndex(
          (d) => d.deviceId === deviceId
        );
        let deviceToken: string;

        if (
          existingIndex !== -1 &&
          message.deviceToken &&
          this.config.pairedDevices[existingIndex].deviceToken === message.deviceToken
        ) {
          deviceToken = message.deviceToken;
          this.config.pairedDevices[existingIndex] = {
            ...this.config.pairedDevices[existingIndex],
            deviceName,
          };
        } else {
          deviceToken = crypto.randomBytes(24).toString("base64url");
          const record: PairedDeviceRecord = {
            deviceId,
            deviceName,
            deviceToken,
            pairedAt: new Date().toISOString(),
          };
          if (existingIndex !== -1) {
            this.config.pairedDevices[existingIndex] = record;
          } else {
            this.config.pairedDevices.push(record);
          }
        }

        this.persistConfig();
        target.markAuthenticated(deviceId, deviceName);

        const authBudgetMs = Math.max(
          50,
          this.options.authSnapshotTimeoutMs ?? DEFAULT_AUTH_SNAPSHOT_TIMEOUT_MS
        );
        const fullSnapshotPromise = this.getFullStateSnapshot();
        const TIMED_OUT = Symbol("auth-snapshot-timeout");
        let budgetTimer: ReturnType<typeof setTimeout> | null = null;
        const fastResult = await Promise.race<FullStateSnapshot | typeof TIMED_OUT>([
          fullSnapshotPromise,
          new Promise<typeof TIMED_OUT>((resolve) => {
            budgetTimer = setTimeout(() => resolve(TIMED_OUT), authBudgetMs);
            budgetTimer.unref?.();
          }),
        ]);
        if (budgetTimer) clearTimeout(budgetTimer);

        if (fastResult !== TIMED_OUT) {
          target.send({
            kind: "auth.ok",
            deviceToken,
            bridgeName: this.bridgeName,
            snapshot: fastResult,
            lanUrls: this.getLanWsUrls(),
          });
        } else {
          // Send auth.ok immediately so LAN/tunnel probe never times out waiting on slow Riot endpoints,
          // then push the full hydrated snapshot right after it resolves.
          const preliminary: FullStateSnapshot = {
            ...createOfflineSnapshot({
              stateSeq: this.stateSeq,
              bridgeName: this.bridgeName,
              isMockLcu: this.isMockLcu,
              settings: this.settings,
              lcuDiscoverySource: this.lcuCredentials?.source,
            }),
            lcuConnected: this.isLcuConnected(),
            gameflowPhase: this.lastGameflowPhase as GameflowPhase,
          };
          target.send({
            kind: "auth.ok",
            deviceToken,
            bridgeName: this.bridgeName,
            snapshot: preliminary,
            lanUrls: this.getLanWsUrls(),
          });
          void fullSnapshotPromise
            .then((fullSnapshot) => {
              if (!this.stopped && target.isAuthenticated()) {
                target.send({
                  kind: "state.snapshot",
                  snapshot: fullSnapshot,
                });
              }
            })
            .catch(() => {
              // Non-fatal; mobile can resync or receive live WAMP updates
            });
        }

        // Trigger non-blocking LCU discovery AFTER auth.ok so PowerShell/WMIC never delays pairing
        if (!this.isMockLcu && !this.isLcuConnected()) {
          void this.ensureLcuCheckedRecently();
        }
        return;
      }

      case "rpc.req": {
        if (!target.isAuthenticated()) {
          target.send({
            kind: "rpc.res",
            id: message.id,
            ok: false,
            error: "Not authenticated: send auth.hello before RPC calls",
          });
          return;
        }

        try {
          const data = await this.dispatchRpc(
            message.method,
            (message.params ?? {}) as Record<string, unknown>
          );
          target.send({
            kind: "rpc.res",
            id: message.id,
            ok: true,
            data,
          });
        } catch (err) {
          target.send({
            kind: "rpc.res",
            id: message.id,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
        return;
      }

      default:
        return;
    }
  }

  // ---- RPC Dispatcher ----

  private requireLcu(): LcuClient {
    if (!this.lcuClient || !this.lcuClient.isConnected()) {
      throw new Error("League of Legends client is not connected");
    }
    return this.lcuClient;
  }

  private async dispatchRpc(
    method: string,
    params: Record<string, unknown>
  ): Promise<unknown> {
    switch (method) {
      // ---- Sync & Bridge ----
      case "sync.fullState":
        if (!this.isMockLcu && !this.isLcuConnected()) {
          await this.ensureLcuCheckedRecently();
        }
        return this.getFullStateSnapshot();

      case "settings.setAutoAccept": {
        const enabled =
          typeof params.enabled === "boolean"
            ? params.enabled
            : Boolean(params.autoAccept);
        const delayRaw =
          params.delayMs !== undefined
            ? params.delayMs
            : params.autoAcceptDelayMs;
        const delayMs = delayRaw !== undefined ? Number(delayRaw) : undefined;
        return this.setAutoAccept(enabled, delayMs);
      }

      case "bridge.setLeagueInstallDir": {
        const dir =
          typeof params.installDir === "string"
            ? params.installDir
            : typeof params.dir === "string"
              ? params.dir
              : "";
        return this.setLeagueInstallDir(dir);
      }

      case "bridge.reconnectLcu": {
        await this.forceRediscoverLcu();
        return { lcuConnected: this.isLcuConnected() };
      }

      // ---- Profile & Match History ----
      case "profile.getMatchDetails": {
        const lcu = this.requireLcu();
        return lcu.getMatchDetails(Number(params.gameId));
      }

      case "profile.refresh": {
        const snap = await this.getFullStateSnapshot();
        return {
          summoner: snap.summoner,
          ranked: snap.ranked,
          matchHistory: snap.matchHistory,
        };
      }

      // ---- Lobby & Matchmaking ----
      case "lobby.create": {
        const lcu = this.requireLcu();
        return lcu.createLobby(Number(params.queueId));
      }

      case "lobby.createCustom": {
        const lcu = this.requireLcu();
        const modeRaw = typeof params.mode === "string" ? params.mode.toUpperCase() : "CLASSIC";
        const mode =
          modeRaw === "PRACTICETOOL" || modeRaw === "ARAM" || modeRaw === "CLASSIC"
            ? modeRaw
            : "CLASSIC";
        const mapId =
          params.mapId === 11 || params.mapId === 12
            ? params.mapId
            : undefined;
        const pickModeId =
          params.pickModeId === 1 ||
          params.pickModeId === 2 ||
          params.pickModeId === 4 ||
          params.pickModeId === 6
            ? params.pickModeId
            : undefined;
        const teamSize =
          params.teamSize !== undefined ? Number(params.teamSize) : undefined;
        const lobbyName =
          typeof params.lobbyName === "string" ? params.lobbyName : undefined;
        const created = await lcu.createCustomGameLobby({
          mode,
          mapId,
          pickModeId,
          teamSize,
          lobbyName,
        });
        if (lcu.isRestOnly()) {
          void this.pushFullSnapshotToPeers();
        }
        return created;
      }

      case "lobby.switchCustomTeam": {
        const lcu = this.requireLcu();
        await lcu.switchCustomTeam();
        if (lcu.isRestOnly()) {
          void this.pushFullSnapshotToPeers();
        }
        return { ok: true };
      }

      case "lobby.getAvailableBots": {
        const lcu = this.requireLcu();
        return lcu.getAvailableCustomBots();
      }

      case "lobby.addCustomBot": {
        const lcu = this.requireLcu();
        const teamId: "100" | "200" =
          String(params.teamId) === "200" ? "200" : "100";
        await lcu.addCustomBot(
          Number(params.championId),
          String(params.botDifficulty ?? "MEDIUM"),
          teamId
        );
        if (lcu.isRestOnly()) {
          void this.pushFullSnapshotToPeers();
        }
        return { ok: true };
      }

      case "lobby.removeCustomBot": {
        const lcu = this.requireLcu();
        const teamId =
          params.teamId !== undefined
            ? (String(params.teamId) === "200" ? "200" : "100")
            : undefined;
        await lcu.removeCustomBot(
          String(params.botId ?? ""),
          params.championId !== undefined ? Number(params.championId) : undefined,
          teamId
        );
        if (lcu.isRestOnly()) {
          void this.pushFullSnapshotToPeers();
        }
        return { ok: true };
      }

      case "lobby.startCustomChampSelect": {
        const lcu = this.requireLcu();
        await lcu.startCustomChampSelect();
        if (lcu.isRestOnly()) {
          void this.pushFullSnapshotToPeers();
        }
        return { ok: true };
      }

      case "lobby.leave": {
        const lcu = this.requireLcu();
        await lcu.leaveLobby();
        return { ok: true };
      }

      case "lobby.playAgain": {
        const lcu = this.requireLcu();
        await lcu.playAgain();
        return { ok: true };
      }

      case "lobby.setRoles":
      case "lobby.setPositions": {
        const lcu = this.requireLcu();
        const first = String(
          params.firstPreference ?? params.first ?? "UNSELECTED"
        ) as PositionPreference;
        const second = String(
          params.secondPreference ?? params.second ?? "UNSELECTED"
        ) as PositionPreference;
        await lcu.setPositionPreferences(first, second);
        return { ok: true };
      }

      case "lobby.startQueue":
      case "lobby.startSearch": {
        const lcu = this.requireLcu();
        await lcu.startMatchmakingSearch();
        return { ok: true };
      }

      case "lobby.cancelQueue":
      case "lobby.stopSearch": {
        const lcu = this.requireLcu();
        await lcu.stopMatchmakingSearch();
        return { ok: true };
      }

      case "lobby.invite": {
        const lcu = this.requireLcu();
        await lcu.inviteToLobby(Number(params.toSummonerId ?? params.summonerId));
        return { ok: true };
      }

      case "lobby.kick": {
        const lcu = this.requireLcu();
        await lcu.kickLobbyMember(Number(params.summonerId));
        return { ok: true };
      }

      case "lobby.promote": {
        const lcu = this.requireLcu();
        await lcu.promoteLobbyMember(Number(params.summonerId));
        return { ok: true };
      }

      case "lobby.grantInvite": {
        const lcu = this.requireLcu();
        const grant = params.grant !== undefined ? Boolean(params.grant) : true;
        await lcu.setLobbyInvitePermission(Number(params.summonerId), grant);
        return { ok: true };
      }

      case "lobby.acceptInvitation": {
        const lcu = this.requireLcu();
        await lcu.respondReceivedInvitation(String(params.invitationId), true);
        return { ok: true };
      }

      case "lobby.declineInvitation": {
        const lcu = this.requireLcu();
        await lcu.respondReceivedInvitation(String(params.invitationId), false);
        return { ok: true };
      }

      case "lobby.respondInvite": {
        const lcu = this.requireLcu();
        await lcu.respondReceivedInvitation(
          String(params.invitationId),
          Boolean(params.accept)
        );
        return { ok: true };
      }

      // ---- Ready Check ----
      case "readyCheck.accept": {
        const lcu = this.requireLcu();
        this.clearAutoAcceptTimer();
        await lcu.acceptReadyCheck();
        return { ok: true };
      }

      case "readyCheck.decline": {
        const lcu = this.requireLcu();
        this.clearAutoAcceptTimer();
        await lcu.declineReadyCheck();
        return { ok: true };
      }

      // ---- Social & Chat ----
      case "social.setStatus": {
        const lcu = this.requireLcu();
        await lcu.setChatStatus({
          ...(typeof params.availability === "string"
            ? {
                availability: params.availability as
                  | "chat"
                  | "away"
                  | "dnd"
                  | "offline"
                  | "mobile",
              }
            : {}),
          ...(typeof params.statusMessage === "string"
            ? { statusMessage: params.statusMessage }
            : {}),
        });
        return { ok: true };
      }

      case "social.sendFriendRequest": {
        const lcu = this.requireLcu();
        await lcu.sendFriendRequest(
          String(params.gameName ?? ""),
          String(params.tagLine ?? "")
        );
        return { ok: true };
      }

      case "social.acceptFriendRequest": {
        const lcu = this.requireLcu();
        await lcu.respondFriendRequest(String(params.id), true);
        return { ok: true };
      }

      case "social.declineFriendRequest": {
        const lcu = this.requireLcu();
        await lcu.respondFriendRequest(String(params.id), false);
        return { ok: true };
      }

      case "social.respondFriendRequest": {
        const lcu = this.requireLcu();
        await lcu.respondFriendRequest(String(params.id), Boolean(params.accept));
        return { ok: true };
      }

      case "social.removeFriend": {
        const lcu = this.requireLcu();
        await lcu.removeFriend(String(params.id));
        return { ok: true };
      }

      case "social.blockPlayer": {
        const lcu = this.requireLcu();
        await lcu.blockPlayer({
          ...(params.summonerId !== undefined
            ? { summonerId: Number(params.summonerId) }
            : {}),
          ...(typeof params.puuid === "string" ? { puuid: params.puuid } : {}),
          ...(typeof params.id === "string" ? { id: params.id } : {}),
        });
        return { ok: true };
      }

      case "social.unblockPlayer": {
        const lcu = this.requireLcu();
        await lcu.unblockPlayer(String(params.id));
        return { ok: true };
      }

      case "social.getMessages": {
        const lcu = this.requireLcu();
        return lcu.getConversationMessages(String(params.conversationId));
      }

      case "social.sendMessage": {
        const lcu = this.requireLcu();
        const type = typeof params.type === "string" ? params.type : "chat";
        return lcu.sendConversationMessage(
          String(params.conversationId),
          String(params.body ?? ""),
          type
        );
      }

      case "social.openConversation": {
        const lcu = this.requireLcu();
        const friendId = String(params.friendId ?? params.id ?? "");
        const type = typeof params.type === "string" ? params.type : "chat";
        return lcu.createConversation(friendId, type);
      }

      // ---- Champion Select ----
      case "champSelect.hover":
      case "champSelect.hoverChampion": {
        const lcu = this.requireLcu();
        const actionType =
          params.actionType === "ban" || params.actionType === "pick"
            ? params.actionType
            : undefined;
        await lcu.hoverChampion(
          Number(params.actionId),
          Number(params.championId),
          actionType
        );
        return { ok: true };
      }

      case "champSelect.lock":
      case "champSelect.completeAction": {
        const lcu = this.requireLcu();
        const championId =
          params.championId !== undefined ? Number(params.championId) : undefined;
        const actionType =
          params.actionType === "ban" || params.actionType === "pick"
            ? params.actionType
            : method === "champSelect.lock"
              ? "pick"
              : undefined;
        const session = await lcu.completeChampSelectAction(
          Number(params.actionId),
          championId,
          actionType
        );
        if (lcu.isRestOnly()) {
          void this.pushFullSnapshotToPeers();
        }
        return { ok: true, session };
      }

      case "champSelect.ban": {
        const lcu = this.requireLcu();
        const actionId = Number(params.actionId);
        const championId = Number(params.championId);
        if (params.completed === false) {
          await lcu.hoverChampion(actionId, championId, "ban");
          return { ok: true };
        }
        const session = await lcu.completeChampSelectAction(
          actionId,
          championId,
          "ban"
        );
        if (lcu.isRestOnly()) {
          void this.pushFullSnapshotToPeers();
        }
        return { ok: true, session };
      }

      case "champSelect.declareIntent": {
        const lcu = this.requireLcu();
        const championId = Number(params.championId);
        const session = await lcu.getChampSelectSession();
        const localPickAction = session.actions
          .flat()
          .find(
            (a) =>
              a.actorCellId === session.localPlayerCellId &&
              a.type === "pick" &&
              !a.completed
          );
        if (localPickAction) {
          await lcu.hoverChampion(localPickAction.id, championId);
        } else {
          await lcu.request("PATCH", "/lol-champ-select/v1/session/my-selection", {
            championPickIntent: championId,
          });
        }
        return { ok: true };
      }

      case "champSelect.setSpells": {
        const lcu = this.requireLcu();
        await lcu.updateMySelection({
          spell1Id: Number(params.spell1Id),
          spell2Id: Number(params.spell2Id),
        });
        return { ok: true };
      }

      case "champSelect.setSkin": {
        const lcu = this.requireLcu();
        await lcu.updateMySelection({
          selectedSkinId: Number(params.skinId ?? params.selectedSkinId),
        });
        return { ok: true };
      }

      case "champSelect.setWardSkin": {
        const lcu = this.requireLcu();
        await lcu.updateMySelection({
          wardSkinId: Number(params.wardSkinId),
        });
        return { ok: true };
      }

      case "champSelect.updateMySelection": {
        const lcu = this.requireLcu();
        const patch: ChampSelectSelectionPatch = {};
        if (params.spell1Id !== undefined) patch.spell1Id = Number(params.spell1Id);
        if (params.spell2Id !== undefined) patch.spell2Id = Number(params.spell2Id);
        if (params.selectedSkinId !== undefined) {
          patch.selectedSkinId = Number(params.selectedSkinId);
        }
        if (params.wardSkinId !== undefined) {
          patch.wardSkinId = Number(params.wardSkinId);
        }
        await lcu.updateMySelection(patch);
        return { ok: true };
      }

      case "champSelect.reroll": {
        const lcu = this.requireLcu();
        await lcu.rerollChampSelect();
        return { ok: true };
      }

      case "champSelect.benchSwap": {
        const lcu = this.requireLcu();
        await lcu.swapBenchChampion(Number(params.championId));
        return { ok: true };
      }

      case "champSelect.requestTrade": {
        const lcu = this.requireLcu();
        await lcu.handleSwap("trade", Number(params.tradeId), "request");
        return { ok: true };
      }

      case "champSelect.acceptTrade": {
        const lcu = this.requireLcu();
        await lcu.handleSwap("trade", Number(params.tradeId), "accept");
        return { ok: true };
      }

      case "champSelect.declineTrade": {
        const lcu = this.requireLcu();
        await lcu.handleSwap("trade", Number(params.tradeId), "decline");
        return { ok: true };
      }

      case "champSelect.cancelTrade": {
        const lcu = this.requireLcu();
        await lcu.handleSwap("trade", Number(params.tradeId), "cancel");
        return { ok: true };
      }

      case "champSelect.requestPickOrderSwap": {
        const lcu = this.requireLcu();
        await lcu.handleSwap("pickOrder", Number(params.swapId), "request");
        return { ok: true };
      }

      case "champSelect.acceptPickOrderSwap": {
        const lcu = this.requireLcu();
        await lcu.handleSwap("pickOrder", Number(params.swapId), "accept");
        return { ok: true };
      }

      case "champSelect.declinePickOrderSwap": {
        const lcu = this.requireLcu();
        await lcu.handleSwap("pickOrder", Number(params.swapId), "decline");
        return { ok: true };
      }

      case "champSelect.requestPositionSwap": {
        const lcu = this.requireLcu();
        await lcu.handleSwap("position", Number(params.swapId), "request");
        return { ok: true };
      }

      case "champSelect.acceptPositionSwap": {
        const lcu = this.requireLcu();
        await lcu.handleSwap("position", Number(params.swapId), "accept");
        return { ok: true };
      }

      case "champSelect.declinePositionSwap": {
        const lcu = this.requireLcu();
        await lcu.handleSwap("position", Number(params.swapId), "decline");
        return { ok: true };
      }

      case "champSelect.swap": {
        const lcu = this.requireLcu();
        const kind = normalizeSwapKind(params.kind);
        const action = normalizeSwapAction(params.action);
        await lcu.handleSwap(kind, Number(params.id), action);
        return { ok: true };
      }

      case "champSelect.reportPlayer": {
        const lcu = this.requireLcu();
        const payload: ChampSelectReportPayload = {
          ...(params.offendedSummonerId !== undefined
            ? { offendedSummonerId: Number(params.offendedSummonerId) }
            : {}),
          ...(typeof params.offendedPuuid === "string"
            ? { offendedPuuid: params.offendedPuuid }
            : {}),
          categories: Array.isArray(params.categories)
            ? params.categories.map((c) => String(c))
            : [],
          ...(typeof params.comment === "string" ? { comment: params.comment } : {}),
          ...(params.gameId !== undefined ? { gameId: Number(params.gameId) } : {}),
        };
        await lcu.reportChampSelectPlayer(payload);
        return { ok: true };
      }

      case "champSelect.sendChat": {
        const lcu = this.requireLcu();
        let conversationId =
          typeof params.conversationId === "string" && params.conversationId.trim().length > 0
            ? params.conversationId.trim()
            : "";

        if (!conversationId) {
          let session: ChampSelectSession | null = null;
          try {
            session = await lcu.getChampSelectSession();
          } catch {
            session = null;
          }
          if (session?.chatDetails?.multiUserChatId) {
            conversationId = session.chatDetails.multiUserChatId;
          }
        }

        if (!conversationId) {
          const conversations: ChatConversation[] = await lcu.getConversations();
          const csConv = conversations.find((c) => c.type === "championSelect");
          if (csConv) {
            conversationId = csConv.id;
          }
        }

        if (!conversationId) {
          throw new Error("No active Champion Select chat conversation found");
        }

        const msg: ChatMessage = await lcu.sendConversationMessage(
          conversationId,
          String(params.body ?? ""),
          "groupchat"
        );
        return msg;
      }

      case "champSelect.dodge": {
        const lcu = this.requireLcu();
        try {
          await lcu.request(
            "POST",
            '/lol-login/v1/session/invoke?destination=lcdsServiceProxy&method=call&args=["","teambuilder-draft","quitV2",""]'
          );
        } catch {
          await lcu.leaveLobby();
        }
        return { ok: true };
      }

      // ---- Runes ----
      case "runes.getRecommended": {
        const lcu = this.requireLcu();
        return lcu.getRecommendedRunePages(
          Number(params.championId),
          typeof params.position === "string" && params.position.length > 0
            ? params.position
            : "MIDDLE",
          params.mapId !== undefined ? Number(params.mapId) : 11
        );
      }

      case "runes.setCurrentPage":
      case "runes.selectPage": {
        const lcu = this.requireLcu();
        await lcu.selectRunePage(Number(params.pageId));
        return { ok: true };
      }

      case "runes.createPage": {
        const lcu = this.requireLcu();
        const input: SaveRunePageInput = {
          name: String(params.name ?? "Custom Page"),
          primaryStyleId: Number(params.primaryStyleId),
          subStyleId: Number(params.subStyleId),
          selectedPerkIds: Array.isArray(params.selectedPerkIds)
            ? params.selectedPerkIds.map((p) => Number(p))
            : [],
          current: params.current !== undefined ? Boolean(params.current) : true,
        };
        return lcu.saveRunePage(input);
      }

      case "runes.updatePage": {
        const lcu = this.requireLcu();
        const input: SaveRunePageInput = {
          id: Number(params.pageId ?? params.id),
          name: String(params.name ?? "Custom Page"),
          primaryStyleId: Number(params.primaryStyleId),
          subStyleId: Number(params.subStyleId),
          selectedPerkIds: Array.isArray(params.selectedPerkIds)
            ? params.selectedPerkIds.map((p) => Number(p))
            : [],
          current: params.current !== undefined ? Boolean(params.current) : true,
        };
        return lcu.saveRunePage(input);
      }

      case "runes.savePage": {
        const lcu = this.requireLcu();
        const pageObj =
          params.page && typeof params.page === "object"
            ? (params.page as Record<string, unknown>)
            : params;
        const input: SaveRunePageInput = {
          ...(pageObj.id !== undefined ? { id: Number(pageObj.id) } : {}),
          name: String(pageObj.name ?? "Custom Page"),
          primaryStyleId: Number(pageObj.primaryStyleId),
          subStyleId: Number(pageObj.subStyleId),
          selectedPerkIds: Array.isArray(pageObj.selectedPerkIds)
            ? pageObj.selectedPerkIds.map((p) => Number(p))
            : [],
          current: pageObj.current !== undefined ? Boolean(pageObj.current) : true,
        };
        return lcu.saveRunePage(input);
      }

      case "runes.deletePage": {
        const lcu = this.requireLcu();
        await lcu.deleteRunePage(Number(params.pageId));
        return { ok: true };
      }

      case "runes.applyRecommended": {
        const lcu = this.requireLcu();
        const name =
          typeof params.name === "string" && params.name.trim().length > 0
            ? params.name.trim()
            : `Recommended (${String(params.position || "Auto")})`;
        const selectedPerkIds = Array.isArray(params.selectedPerkIds)
          ? params.selectedPerkIds.map((p) => Number(p))
          : [];

        const saved = await lcu.applyRecommendedRunePage({
          name,
          primaryStyleId: Number(params.primaryStyleId),
          subStyleId: Number(params.subStyleId),
          selectedPerkIds,
        });
        if (lcu.isRestOnly()) {
          void this.pushFullSnapshotToPeers();
        }
        return saved;
      }

      // ---- Cosmetics (Ward Skin & Emote Wheel) ----
      case "cosmetics.setWardSkin": {
        const lcu = this.requireLcu();
        const wardSkinId = Number(params.wardSkinId);
        await this.updateAccountLoadoutSlots(lcu, {
          WARD_SKIN_SLOT: { itemId: wardSkinId, inventoryType: "WARD_SKIN" },
        });
        // Also reflect in active Champ Select if currently in champ select
        try {
          await lcu.updateMySelection({ wardSkinId });
        } catch {
          // Not in champ select — account loadout update is sufficient
        }
        return { equippedWardSkinId: wardSkinId };
      }

      case "cosmetics.setEmoteSlot": {
        const lcu = this.requireLcu();
        const slot = String(params.slot) as EmoteWheelSlot;
        const loadoutKey = EMOTE_SLOT_TO_LOADOUT_KEY[slot];
        if (!loadoutKey) {
          throw new Error(`Invalid emote wheel slot: ${String(params.slot)}`);
        }
        const emoteId =
          params.emoteId === null || params.emoteId === undefined
            ? -1
            : Number(params.emoteId);
        const updatedLoadouts = await this.updateAccountLoadoutSlots(lcu, {
          [loadoutKey]: { itemId: emoteId, inventoryType: "EMOTE" },
        });
        const { emoteWheel } = extractCosmeticsFromLoadouts(updatedLoadouts);
        return { emoteWheel };
      }

      case "cosmetics.setEmoteWheel": {
        const lcu = this.requireLcu();
        const wheelInput =
          params.wheel && typeof params.wheel === "object"
            ? (params.wheel as Partial<Record<EmoteWheelSlot, number | null>>)
            : (params as Partial<Record<EmoteWheelSlot, number | null>>);

        const patchSlots: Record<string, { itemId: number; inventoryType: string }> = {};
        for (const slot of EMOTE_WHEEL_SLOTS) {
          if (slot in wheelInput) {
            const val = wheelInput[slot];
            const loadoutKey = EMOTE_SLOT_TO_LOADOUT_KEY[slot];
            patchSlots[loadoutKey] = {
              itemId: val === null || val === undefined ? -1 : Number(val),
              inventoryType: "EMOTE",
            };
          }
        }
        const updatedLoadouts = await this.updateAccountLoadoutSlots(lcu, patchSlots);
        const { emoteWheel } = extractCosmeticsFromLoadouts(updatedLoadouts);
        return { emoteWheel };
      }

      default:
        throw new Error(`Unsupported RPC method: ${method}`);
    }
  }

  private async updateAccountLoadoutSlots(
    lcu: LcuClient,
    slotPatch: Record<string, { itemId: number; inventoryType: string }>
  ): Promise<AccountLoadout[]> {
    const loadouts = await lcu.getAccountLoadouts();
    const target = loadouts[0];
    if (!target) {
      throw new Error("No LCU account loadout found");
    }

    const updatedPayload = {
      ...target,
      loadout: {
        ...target.loadout,
        ...slotPatch,
      },
    };
    const updated = await lcu.updateAccountLoadout(target.id, updatedPayload);
    return loadouts.map((l) => (l.id === target.id ? updated ?? updatedPayload : l));
  }

  // ---- LCU Lifecycle, Mock Mode & Auto-Accept Engine ----

  private clearAutoAcceptTimer(): void {
    if (this.autoAcceptTimer) {
      clearTimeout(this.autoAcceptTimer);
      this.autoAcceptTimer = null;
    }
  }

  private clearLoginReadinessTimer(): void {
    if (this.loginReadinessTimer) {
      clearInterval(this.loginReadinessTimer);
      this.loginReadinessTimer = null;
    }
  }

  private clearRestFallbackTimer(): void {
    if (this.restFallbackTimer) {
      clearInterval(this.restFallbackTimer);
      this.restFallbackTimer = null;
    }
  }

  private startRestFallbackPolling(client: LcuClient): void {
    this.clearRestFallbackTimer();
    if (
      this.stopped ||
      this.lcuClient !== client ||
      !client.isRestOnly()
    ) {
      return;
    }

    let inFlight = false;
    let lastFingerprint = "";

    const timer = setInterval(() => {
      if (this.stopped || this.lcuClient !== client || !client.isConnected()) {
        this.clearRestFallbackTimer();
        return;
      }
      if (client.isWsConnected()) {
        this.clearRestFallbackTimer();
        return;
      }
      if (inFlight) return;
      inFlight = true;

      void (async () => {
        const alive = await client.probeRestReachable();
        if (this.stopped || this.lcuClient !== client) return;
        if (!alive) {
          this.disconnectLcuClient();
          this.discoveryWatcher?.clearCurrent();
          this.broadcastBridgeStatus();
          return;
        }

        const [phase, summoner, readyCheck] = await Promise.all([
          client.getGameflowPhase().catch(() => this.lastGameflowPhase),
          client.getCurrentSummoner().catch(() => null),
          client.getReadyCheck().catch(() => null),
        ]);
        if (this.stopped || this.lcuClient !== client) return;

        const nextName = summoner
          ? summoner.gameName
            ? `${summoner.gameName}${summoner.tagLine ? `#${summoner.tagLine}` : ""}`
            : summoner.displayName
          : this.lastSummonerName;

        const phaseChanged = phase !== this.lastGameflowPhase;
        const nameChanged = nextName !== this.lastSummonerName;
        this.lastGameflowPhase = phase;
        if (nextName) {
          this.lastSummonerName = nextName;
        }

        if (readyCheck) {
          this.evaluateAutoAccept({
            uri: "/lol-matchmaking/v1/ready-check",
            eventType: "Update",
            data: readyCheck,
          });
        } else if (phase !== "ReadyCheck") {
          this.autoAcceptFiredForCurrentPopup = false;
          this.clearAutoAcceptTimer();
        }

        const fingerprint = JSON.stringify({
          phase,
          nextName,
          rcState: readyCheck?.state ?? null,
          rcResp: readyCheck?.playerResponse ?? null,
        });

        const activePhase =
          phase === "Lobby" ||
          phase === "Matchmaking" ||
          phase === "ReadyCheck" ||
          phase === "ChampSelect";

        if (phaseChanged || nameChanged || fingerprint !== lastFingerprint || activePhase) {
          lastFingerprint = fingerprint;
          await this.pushFullSnapshotToPeers();
        }
      })()
        .catch(() => {
          // Non-fatal REST fallback poll error
        })
        .finally(() => {
          inFlight = false;
        });
    }, REST_FALLBACK_POLL_INTERVAL_MS);

    timer.unref?.();
    this.restFallbackTimer = timer;
  }

  private startLoginReadinessPolling(client: LcuClient): void {
    this.clearLoginReadinessTimer();
    if (
      this.stopped ||
      this.lcuClient !== client ||
      !client.isConnected() ||
      (this.lastSummonerName !== null &&
        this.bootQueuesHydrated &&
        this.bootRankedHydrated)
    ) {
      return;
    }

    const intervalMs =
      this.options.loginReadinessIntervalMs ??
      DEFAULT_LOGIN_READINESS_INTERVAL_MS;
    let inFlight = false;
    let attempts = 0;
    const maxAttempts = 30;

    const timer = setInterval(() => {
      if (
        this.stopped ||
        this.lcuClient !== client ||
        !client.isConnected() ||
        attempts >= maxAttempts ||
        (this.lastSummonerName !== null &&
          this.bootQueuesHydrated &&
          this.bootRankedHydrated)
      ) {
        this.clearLoginReadinessTimer();
        return;
      }
      if (inFlight) return;
      inFlight = true;
      attempts += 1;

      void (async () => {
        let milestoneChanged = false;

        if (this.lastSummonerName === null) {
          const summoner = await client.getCurrentSummoner().catch(() => null);
          if (this.stopped || this.lcuClient !== client) return;
          if (summoner) {
            const name = summoner.gameName
              ? `${summoner.gameName}${summoner.tagLine ? `#${summoner.tagLine}` : ""}`
              : summoner.displayName;
            if (name) {
              this.lastSummonerName = name;
              milestoneChanged = true;
            }
          }
        }

        if (!this.bootQueuesHydrated) {
          const queues = await client.getGameQueues().catch(() => []);
          if (this.stopped || this.lcuClient !== client) return;
          if (queues.length > 0) {
            this.bootQueuesHydrated = true;
            milestoneChanged = true;
          }
        }

        if (!this.bootRankedHydrated) {
          const ranked = await client.getCurrentRankedStats().catch(() => null);
          if (this.stopped || this.lcuClient !== client) return;
          if (ranked) {
            this.bootRankedHydrated = true;
            milestoneChanged = true;
          }
        }

        if (milestoneChanged) {
          this.broadcastBridgeStatus();
          await this.pushFullSnapshotToPeers();
        }

        if (
          this.lastSummonerName !== null &&
          this.bootQueuesHydrated &&
          this.bootRankedHydrated
        ) {
          this.clearLoginReadinessTimer();
        }
      })()
        .catch(() => {
          // Riot Client still finishing startup; retry on next tick
        })
        .finally(() => {
          inFlight = false;
        });
    }, intervalMs);

    timer.unref?.();
    this.loginReadinessTimer = timer;
  }

  async pushFullSnapshotToPeers(): Promise<void> {
    if (this.stopped) return;
    const hasAuthenticatedLanPeers = Array.from(this.lanPeers.values()).some(
      (p) => p.authenticated
    );
    const hasRelayPeers =
      this.relayWs !== null &&
      this.relayWs.readyState === WebSocket.OPEN &&
      this.relayConnected &&
      (this.connectedRelayPeers > 0 || this.relayPeers.size > 0);

    if (!hasAuthenticatedLanPeers && !hasRelayPeers) {
      return;
    }

    this.stateSeq += 1;
    const snapshot = await this.getFullStateSnapshot();
    if (this.stopped) return;
    this.broadcastToPeers({
      kind: "state.snapshot",
      snapshot,
    });
  }

  private async handleLcuBecameConnected(client: LcuClient): Promise<void> {
    if (this.stopped || this.lcuClient !== client || !client.isConnected()) {
      return;
    }
    this.lcuStatusHint = null;
    if (client.isRestOnly()) {
      this.startRestFallbackPolling(client);
    } else {
      this.clearRestFallbackTimer();
    }
    await this.refreshCachedLcuMeta(client);
    if (this.stopped || this.lcuClient !== client || !client.isConnected()) {
      return;
    }
    await this.pushFullSnapshotToPeers();
    if (
      this.lcuClient === client &&
      (this.lastSummonerName === null ||
        !this.bootQueuesHydrated ||
        !this.bootRankedHydrated)
    ) {
      this.startLoginReadinessPolling(client);
    } else {
      this.clearLoginReadinessTimer();
    }
  }

  private handleLcuEvent(payload: WampEventPayload): void {
    if (
      payload.uri === "/lol-gameflow/v1/gameflow-phase" &&
      typeof payload.data === "string"
    ) {
      this.lastGameflowPhase = payload.data;
      if (payload.data !== "ReadyCheck") {
        this.autoAcceptFiredForCurrentPopup = false;
        this.clearAutoAcceptTimer();
      }
    }

    let summonerJustLoggedIn = false;
    if (
      payload.uri === "/lol-summoner/v1/current-summoner" &&
      payload.data &&
      typeof payload.data === "object"
    ) {
      const hadSummoner = this.lastSummonerName !== null;
      const rec = payload.data as Record<string, unknown>;
      if (typeof rec.gameName === "string" && rec.gameName.length > 0) {
        const tag = typeof rec.tagLine === "string" && rec.tagLine.length > 0 ? `#${rec.tagLine}` : "";
        this.lastSummonerName = `${rec.gameName}${tag}`;
      } else if (typeof rec.displayName === "string" && rec.displayName.length > 0) {
        this.lastSummonerName = rec.displayName;
      }
      if (!hadSummoner && this.lastSummonerName !== null) {
        summonerJustLoggedIn = true;
        this.clearLoginReadinessTimer();
      }
    }

    // Increment monotonic state sequence & stream event to all authenticated peers
    this.stateSeq += 1;
    this.broadcastToPeers({
      kind: "lcu.event",
      stateSeq: this.stateSeq,
      event: payload,
    });

    if (summonerJustLoggedIn) {
      void this.pushFullSnapshotToPeers();
    }

    // On-PC Auto-Accept Engine
    if (payload.uri === "/lol-matchmaking/v1/ready-check") {
      this.evaluateAutoAccept(payload);
    }
  }

  private evaluateAutoAccept(payload: WampEventPayload): void {
    if (payload.eventType === "Delete" || !payload.data || typeof payload.data !== "object") {
      this.autoAcceptFiredForCurrentPopup = false;
      this.clearAutoAcceptTimer();
      return;
    }

    const rc = payload.data as Record<string, unknown>;
    const state = typeof rc.state === "string" ? rc.state : "";
    const playerResponse = typeof rc.playerResponse === "string" ? rc.playerResponse : "";

    if (state === "InProgress" && playerResponse === "None") {
      if (!this.settings.autoAccept || this.autoAcceptFiredForCurrentPopup) {
        return;
      }

      this.autoAcceptFiredForCurrentPopup = true;
      this.clearAutoAcceptTimer();

      const delayMs = Math.max(0, this.settings.autoAcceptDelayMs);
      this.autoAcceptTimer = setTimeout(() => {
        this.autoAcceptTimer = null;
        if (!this.settings.autoAccept || this.stopped) return;
        const client = this.lcuClient;
        if (!client || !client.isConnected()) return;
        void client.acceptReadyCheck().catch(() => {
          // Ready check may have expired or been manually answered
        });
      }, delayMs);
    } else {
      this.autoAcceptFiredForCurrentPopup = false;
      this.clearAutoAcceptTimer();
    }
  }

  private disconnectLcuClient(): void {
    this.clearAutoAcceptTimer();
    this.clearLoginReadinessTimer();
    this.clearRestFallbackTimer();
    this.autoAcceptFiredForCurrentPopup = false;

    if (this.lcuClient) {
      const client = this.lcuClient;
      this.lcuClient = null;
      client.removeAllListeners();
      client.disconnect();
    }
    this.lcuCredentials = null;
    this.lastGameflowPhase = "None";
    this.lastSummonerName = null;
    this.bootQueuesHydrated = false;
    this.bootRankedHydrated = false;
  }

  private async connectLcuClient(credentials: LcuCredentials): Promise<void> {
    const run = (async () => {
      this.disconnectLcuClient();

      const client = new LcuClient(credentials);
      this.lcuClient = client;
      this.lcuCredentials = { ...credentials };

      let initialSyncPromise: Promise<void> | null = null;

      client.on("event", (payload: WampEventPayload) => {
        if (this.lcuClient !== client) return;
        this.handleLcuEvent(payload);
      });

      client.on("wsConnected", () => {
        if (this.lcuClient !== client) return;
        const wasRestFallback = this.restFallbackTimer !== null;
        this.clearRestFallbackTimer();
        if (wasRestFallback || this.lastSummonerName === null) {
          void this.handleLcuBecameConnected(client);
        }
      });

      client.on("connected", () => {
        if (this.lcuClient !== client) return;
        this.lcuStatusHint = null;
        this.broadcastBridgeStatus();
        const syncPromise = this.handleLcuBecameConnected(client);
        if (!initialSyncPromise) {
          initialSyncPromise = syncPromise;
        }
      });

      client.on("disconnected", () => {
        if (this.lcuClient !== client) return;
        this.clearAutoAcceptTimer();
        this.clearLoginReadinessTimer();
        this.clearRestFallbackTimer();
        this.autoAcceptFiredForCurrentPopup = false;
        this.broadcastBridgeStatus();
      });

      try {
        await client.connect();
        if (initialSyncPromise) {
          await initialSyncPromise;
        } else if (this.lcuClient === client) {
          await this.handleLcuBecameConnected(client);
        }
      } catch {
        // LCU may still be finishing startup; next watcher poll or forceRediscoverLcu will retry
      }
    })();

    this.connectingLcuPromise = run;
    try {
      await run;
    } finally {
      if (this.connectingLcuPromise === run) {
        this.connectingLcuPromise = null;
      }
    }
  }

  private async refreshCachedLcuMeta(client: LcuClient): Promise<void> {
    if (this.lcuClient !== client || !client.isConnected()) return;
    try {
      const [phase, summoner, queues, ranked] = await Promise.all([
        client.getGameflowPhase().catch(() => "None"),
        client.getCurrentSummoner().catch(() => null),
        client.getGameQueues().catch(() => []),
        client.getCurrentRankedStats().catch(() => null),
      ]);
      if (this.lcuClient !== client) return;
      this.lastGameflowPhase = phase;
      if (summoner) {
        this.lastSummonerName = summoner.gameName
          ? `${summoner.gameName}${summoner.tagLine ? `#${summoner.tagLine}` : ""}`
          : summoner.displayName;
      }
      if (queues.length > 0) {
        this.bootQueuesHydrated = true;
      }
      if (ranked) {
        this.bootRankedHydrated = true;
      }
    } catch {
      // Non-fatal metadata refresh
    }
  }

  private async startMockLcuMode(): Promise<void> {
    this.stopDiscoveryWatcher();
    this.disconnectLcuClient();

    if (!this.mockLcu) {
      this.mockLcu = new MockLcuServer();
    }
    const { credentials } = await this.mockLcu.start();
    this.isMockLcu = true;
    await this.connectLcuClient(credentials);
    this.broadcastBridgeStatus();
  }

  private async stopMockLcuMode(): Promise<void> {
    this.disconnectLcuClient();
    if (this.mockLcu) {
      const mock = this.mockLcu;
      this.mockLcu = null;
      await mock.stop();
    }
    this.isMockLcu = false;
  }

  private stopDiscoveryWatcher(): void {
    if (this.discoveryWatcher) {
      this.discoveryWatcher.removeAllListeners();
      this.discoveryWatcher.stop();
      this.discoveryWatcher = null;
    }
  }

  private startLiveDiscoveryMode(): void {
    this.stopDiscoveryWatcher();

    const watcher = new LcuDiscoveryWatcher({
      customInstallDir: this.settings.leagueInstallDir,
      customLockfilePath: this.options.customLockfilePath,
      ...(this.options.discoveryPollIntervalMs !== undefined
        ? { pollIntervalMs: this.options.discoveryPollIntervalMs }
        : {}),
    });
    this.discoveryWatcher = watcher;

    watcher.on("found", (creds: LcuCredentials) => {
      if (this.discoveryWatcher !== watcher || this.isMockLcu) return;
      const wasOffline = !this.isLcuConnected();
      void this.connectLcuClient(creds);
      const totalConnectedPeers = this.lanPeers.size + this.connectedRelayPeers;
      if (
        wasOffline &&
        this.config.autoOpenWithLeague &&
        totalConnectedPeers === 0
      ) {
        this.emit("autoActivate", this.getDashboardUrl());
      }
    });

    watcher.on("poll", (diag: DiscoveryDiagnostics) => {
      if (this.discoveryWatcher !== watcher || this.isMockLcu || this.stopped) {
        return;
      }
      const nextHint = this.isLcuConnected() ? null : diag.hint;
      if (nextHint !== this.lcuStatusHint) {
        this.lcuStatusHint = nextHint;
        this.broadcastBridgeStatus();
      }

      // Critical retry fix: if credentials were already discovered earlier (so "found"
      // did not re-fire because port/token stayed the same), but the initial LCU connect
      // failed while League was still booting, retry automatically on every poll!
      if (
        diag.credentials &&
        !this.isLcuConnected() &&
        !this.connectingLcuPromise
      ) {
        void this.connectLcuClient(diag.credentials);
      }
    });

    watcher.on("lost", () => {
      if (this.discoveryWatcher !== watcher || this.isMockLcu) return;
      this.disconnectLcuClient();
      this.broadcastBridgeStatus();
    });

    watcher.start();
  }

  private async ensureLcuCheckedRecently(): Promise<boolean> {
    if (this.isLcuConnected()) return true;
    const now = Date.now();
    if (now - this.lastForceRediscoverAt < ON_DEMAND_DISCOVERY_COOLDOWN_MS) {
      if (this.forceRediscoverPromise) {
        return this.forceRediscoverPromise;
      }
      if (this.connectingLcuPromise) {
        await this.connectingLcuPromise;
      }
      return this.isLcuConnected();
    }
    return this.forceRediscoverLcu();
  }

  async forceRediscoverLcu(): Promise<boolean> {
    if (this.stopped) return false;
    if (this.forceRediscoverPromise) {
      return this.forceRediscoverPromise;
    }

    const task = (async (): Promise<boolean> => {
      this.lastForceRediscoverAt = Date.now();
      if (this.isMockLcu && this.mockLcu) {
        if (!this.isLcuConnected()) {
          await this.connectLcuClient(this.mockLcu.getCredentials());
        }
        return this.isLcuConnected();
      }

      if (this.connectingLcuPromise) {
        await this.connectingLcuPromise;
        if (this.isLcuConnected()) {
          return true;
        }
      }

      if (this.discoveryWatcher) {
        const found = await this.discoveryWatcher.pollOnce();
        const diag = this.discoveryWatcher.getLastDiagnostics();
        this.lcuStatusHint = this.isLcuConnected() ? null : diag.hint;

        if (found && !this.isLcuConnected()) {
          await this.connectLcuClient(found);
        } else if (this.connectingLcuPromise) {
          await this.connectingLcuPromise;
        }
      }

      return this.isLcuConnected();
    })();

    this.forceRediscoverPromise = task;
    try {
      return await task;
    } finally {
      if (this.forceRediscoverPromise === task) {
        this.forceRediscoverPromise = null;
      }
    }
  }

  // ---- Public API ----

  isLcuConnected(): boolean {
    return Boolean(this.lcuClient && this.lcuClient.isConnected());
  }

  getLanPort(): number {
    return this.actualLanPort;
  }

  getDashboardUrl(): string {
    return `http://127.0.0.1:${this.actualDashboardPort}`;
  }

  getMockLcu(): MockLcuServer | null {
    return this.mockLcu;
  }

  getLcuClient(): LcuClient | null {
    return this.lcuClient;
  }

  getSessionCredentials(): SessionCredentials {
    return {
      ...this.session,
      secretKeyBytes: new Uint8Array(this.session.secretKeyBytes),
    };
  }

  getTunnelManager(): CloudflareTunnelManager | null {
    return this.tunnelManager;
  }

  getTunnelStatus(): TunnelStatus {
    if (!this.tunnelManager) {
      return { status: "idle" };
    }
    return this.tunnelManager.getStatus();
  }

  private ensureTunnelManager(): CloudflareTunnelManager {
    if (!this.tunnelManager) {
      const localPort =
        this.actualLanPort ||
        this.options.tunnelOptions?.localPort ||
        this.options.lanPort ||
        DEFAULT_LAN_PORT;
      const manager = new CloudflareTunnelManager({
        ...this.options.tunnelOptions,
        localPort,
      });
      manager.on("ready", (evt: TunnelReadyEvent) => {
        this.emit("tunnelReady", evt);
        // Push the fresh tunnel address to every connected phone so saved links self-heal
        this.broadcastBridgeStatus();
      });
      manager.on("error", (err: Error) => {
        if (this.listenerCount("tunnelError") > 0) {
          this.emit("tunnelError", err);
        }
      });
      this.tunnelManager = manager;
    }
    return this.tunnelManager;
  }

  async enableTunnel(): Promise<TunnelStatus> {
    if (this.stopped) {
      return this.getTunnelStatus();
    }
    const manager = this.ensureTunnelManager();
    try {
      await manager.start();
    } catch {
      // Error is captured in tunnelManager status and emitted via tunnelError
    }
    return manager.getStatus();
  }

  async disableTunnel(): Promise<TunnelStatus> {
    if (this.tunnelManager) {
      await this.tunnelManager.stop();
    }
    return this.getTunnelStatus();
  }

  getLanWsUrls(): string[] {
    const port = this.actualLanPort || (this.options.lanPort ?? DEFAULT_LAN_PORT);
    const ips = detectLanIpv4Addresses();
    const primaryLanUrl =
      ips.length > 0 ? `ws://${ips[0]}:${port}/ws` : `ws://127.0.0.1:${port}/ws`;

    const tunnelStatus = this.getTunnelStatus();
    if (tunnelStatus.status === "ready" && tunnelStatus.wssUrl) {
      return [tunnelStatus.wssUrl, primaryLanUrl];
    }
    return [primaryLanUrl];
  }

  getPairingPayload(): PairingPayload {
    const payload: PairingPayload = {
      lanUrls: this.getLanWsUrls(),
      roomId: this.session.roomId,
      pairingCode: this.session.pairingCode,
      secretKeyBase64Url: this.session.secretKeyBase64Url,
      bridgeName: this.bridgeName,
      pwaBaseUrl: this.pwaBaseUrl,
    };
    if (this.options.relayUrl && this.options.relayUrl.trim().length > 0) {
      payload.relayUrl = this.options.relayUrl.trim();
    }
    return payload;
  }

  getPairingUrl(): string {
    return buildCompactPairingUrl(this.getPairingPayload());
  }

  async getFullStateSnapshot(): Promise<FullStateSnapshot> {
    if (!this.lcuClient || !this.lcuClient.isConnected()) {
      return createOfflineSnapshot({
        stateSeq: this.stateSeq,
        bridgeName: this.bridgeName,
        isMockLcu: this.isMockLcu,
        settings: this.settings,
        lcuDiscoverySource: this.lcuCredentials?.source,
      });
    }

    const snapshot = await this.lcuClient.fetchFullStateSnapshot({
      stateSeq: this.stateSeq,
      bridgeName: this.bridgeName,
      isMockLcu: this.isMockLcu,
      settings: { ...this.settings },
    });

    this.lastGameflowPhase = snapshot.gameflowPhase;
    if (snapshot.summoner) {
      this.lastSummonerName = snapshot.summoner.gameName
        ? `${snapshot.summoner.gameName}${snapshot.summoner.tagLine ? `#${snapshot.summoner.tagLine}` : ""}`
        : snapshot.summoner.displayName;
    }

    return snapshot;
  }

  async refreshFirewallStatus(): Promise<boolean | null> {
    const checker = this.options.firewallChecker ?? checkWindowsFirewallRule;
    try {
      const allowed = await checker();
      this.firewallAllowed = allowed;
      return allowed;
    } catch {
      return this.firewallAllowed;
    }
  }

  async allowWindowsFirewall(): Promise<{
    ok: boolean;
    allowed: boolean;
    error?: string;
  }> {
    const ensurer = this.options.firewallEnsurer ?? ensureWindowsFirewallRule;
    const port =
      this.actualLanPort || this.options.lanPort || DEFAULT_LAN_PORT;
    try {
      const res = await ensurer({ port });
      this.firewallAllowed = res.allowed;
      return {
        ok: res.ok,
        allowed: res.allowed,
        ...(res.error ? { error: res.error } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        allowed: this.firewallAllowed === true,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  getDesktopIntegration(): DesktopIntegrationSettings {
    return {
      firstRunCompleted: this.config.firstRunCompleted,
      runOnWindowsStartup: this.config.runOnWindowsStartup,
      autoOpenWithLeague: this.config.autoOpenWithLeague,
    };
  }

  async setDesktopIntegration(update: {
    firstRunCompleted?: boolean;
    runOnWindowsStartup?: boolean;
    autoOpenWithLeague?: boolean;
  }): Promise<{
    ok: boolean;
    desktopIntegration: DesktopIntegrationSettings;
    registryApplied?: boolean;
    error?: string;
  }> {
    if (typeof update.firstRunCompleted === "boolean") {
      this.config.firstRunCompleted = update.firstRunCompleted;
    }
    if (typeof update.autoOpenWithLeague === "boolean") {
      this.config.autoOpenWithLeague = update.autoOpenWithLeague;
    }

    let registryApplied: boolean | undefined;
    let error: string | undefined;
    let ok = true;

    if (typeof update.runOnWindowsStartup === "boolean") {
      const setter =
        this.options.startupRegistrySetter ?? setWindowsStartupRegistry;
      const res = await setter(update.runOnWindowsStartup);
      registryApplied = res.applied;
      if (res.ok) {
        this.config.runOnWindowsStartup = update.runOnWindowsStartup;
      } else {
        ok = false;
        error = res.error ?? "Failed to update Windows startup setting";
      }
    }

    this.persistConfig();

    return {
      ok,
      desktopIntegration: this.getDesktopIntegration(),
      ...(registryApplied !== undefined ? { registryApplied } : {}),
      ...(error ? { error } : {}),
    };
  }

  getStatus(): BridgeStatusSummary {
    const connectedLanPeers = this.lanPeers.size;
    const pairedDevices: PairedDeviceSummary[] = this.config.pairedDevices.map(
      (d) => ({
        deviceId: d.deviceId,
        deviceName: d.deviceName,
        pairedAt: d.pairedAt,
      })
    );
    const desktopIntegration = this.getDesktopIntegration();

    return {
      bridgeName: this.bridgeName,
      bridgeVersion: RIFTLINK_VERSION,
      lcuConnected: this.isLcuConnected(),
      isMockLcu: this.isMockLcu,
      lcuDiscoverySource: this.lcuCredentials?.source ?? (this.isMockLcu ? "mock" : null),
      lcuStatusHint: this.isLcuConnected() ? null : this.lcuStatusHint,
      lcuPort: this.lcuCredentials?.port ?? null,
      gameflowPhase: this.lastGameflowPhase,
      summonerName: this.lastSummonerName,
      lanPort: this.actualLanPort,
      lanUrls: this.getLanWsUrls(),
      dashboardUrl: this.getDashboardUrl(),
      relayUrl: this.options.relayUrl?.trim() || null,
      relayConnected: this.relayConnected,
      pwaBaseUrl: this.pwaBaseUrl,
      tunnel: this.getTunnelStatus(),
      pairingCode: this.session.pairingCode,
      roomId: this.session.roomId,
      pairingUrl: this.getPairingUrl(),
      connectedLanPeers,
      connectedRelayPeers: this.connectedRelayPeers,
      totalConnectedPeers: connectedLanPeers + this.connectedRelayPeers,
      pairedDevices,
      settings: { ...this.settings },
      firstRunCompleted: desktopIntegration.firstRunCompleted,
      runOnWindowsStartup: desktopIntegration.runOnWindowsStartup,
      autoOpenWithLeague: desktopIntegration.autoOpenWithLeague,
      desktopIntegration,
      firewallAllowed: this.firewallAllowed,
      platform: process.platform,
      uptimeSec: Math.floor((Date.now() - this.startedAt) / 1000),
    };
  }

  setLeagueInstallDir(dir: string | null): BridgeSettings {
    const cleaned = typeof dir === "string" ? dir.trim() : "";
    if (cleaned.length > 0) {
      this.settings = {
        ...this.settings,
        leagueInstallDir: cleaned,
      };
      this.config.leagueInstallDir = cleaned;
    } else {
      const next: BridgeSettings = {
        autoAccept: this.settings.autoAccept,
        autoAcceptDelayMs: this.settings.autoAcceptDelayMs,
      };
      this.settings = next;
      delete this.config.leagueInstallDir;
    }

    this.persistConfig();

    if (this.discoveryWatcher) {
      this.discoveryWatcher.setCustomInstallDir(this.settings.leagueInstallDir);
    }

    this.broadcastBridgeStatus();
    return { ...this.settings };
  }

  setAutoAccept(enabled: boolean, delayMs?: number): BridgeSettings {
    const nextDelay =
      delayMs !== undefined
        ? clampDelayMs(delayMs, this.settings.autoAcceptDelayMs)
        : this.settings.autoAcceptDelayMs;

    this.settings = {
      ...this.settings,
      autoAccept: Boolean(enabled),
      autoAcceptDelayMs: nextDelay,
    };
    this.config.autoAccept = this.settings.autoAccept;
    this.config.autoAcceptDelayMs = this.settings.autoAcceptDelayMs;

    if (!this.settings.autoAccept) {
      this.clearAutoAcceptTimer();
    }

    this.persistConfig();
    this.broadcastBridgeStatus();
    return { ...this.settings };
  }

  async rotateSession(): Promise<SessionCredentials> {
    // Notify currently authenticated peers before tearing down connections
    this.broadcastToPeers({
      kind: "auth.revoked",
      reason: "Session key rotated by desktop bridge owner",
    });

    for (const peer of this.lanPeers.values()) {
      try {
        if (peer.ws.readyState === WebSocket.OPEN) {
          peer.ws.close(4001, "Session rotated");
        }
      } catch {
        peer.ws.terminate();
      }
    }
    this.lanPeers.clear();
    this.relayPeers.clear();

    this.session = generateSessionCredentials();
    this.config.pairedDevices = [];
    this.config.sessionCredentials = {
      roomId: this.session.roomId,
      pairingCode: this.session.pairingCode,
      secretKeyBase64Url: this.session.secretKeyBase64Url,
    };
    this.persistConfig();

    if (this.options.relayUrl && this.options.relayUrl.trim().length > 0 && !this.stopped) {
      this.relayOutboundSeq = 1;
      this.connectRelay();
    }

    return this.getSessionCredentials();
  }

  async toggleMockLcu(enable?: boolean): Promise<boolean> {
    const target = enable !== undefined ? enable : !this.isMockLcu;
    if (target === this.isMockLcu) {
      return this.isMockLcu;
    }

    if (target) {
      await this.startMockLcuMode();
    } else {
      await this.stopMockLcuMode();
      this.startLiveDiscoveryMode();
      this.broadcastBridgeStatus();
    }

    return this.isMockLcu;
  }

  async triggerMockAction(action: string): Promise<void> {
    if (!this.isMockLcu || !this.mockLcu) {
      throw new Error("Mock LCU is not active. Enable Mock LCU mode first.");
    }

    switch (action) {
      case "invite":
        this.mockLcu.triggerIncomingPartyInvite();
        return;
      case "ready-check":
        this.mockLcu.triggerReadyCheck();
        return;
      case "champ-select":
        this.mockLcu.enterChampSelect({ aram: false });
        return;
      case "champ-select-aram":
        this.mockLcu.enterChampSelect({ aram: true });
        return;
      case "swap":
        this.mockLcu.triggerIncomingSwapRequest("pickOrder");
        return;
      case "reset":
        this.mockLcu.resetToNone();
        return;
      default:
        throw new Error(`Unknown mock action: ${action}`);
    }
  }

  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.started = false;

    this.clearAutoAcceptTimer();
    this.clearLoginReadinessTimer();
    this.clearRestFallbackTimer();
    this.stopDiscoveryWatcher();
    this.disconnectLcuClient();
    this.disconnectRelaySocket();

    if (this.tunnelManager) {
      await this.tunnelManager.stop();
    }

    if (this.mockLcu) {
      const mock = this.mockLcu;
      this.mockLcu = null;
      await mock.stop();
    }

    for (const peer of this.lanPeers.values()) {
      try {
        if (
          peer.ws.readyState === WebSocket.OPEN ||
          peer.ws.readyState === WebSocket.CONNECTING
        ) {
          peer.ws.close(1001, "Bridge shutting down");
        }
      } catch {
        peer.ws.terminate();
      }
    }
    this.lanPeers.clear();

    if (this.wss) {
      const wss = this.wss;
      this.wss = null;
      await new Promise<void>((resolve) => {
        wss.close(() => resolve());
      });
    }

    if (this.extraDashboardServer) {
      const dash = this.extraDashboardServer;
      this.extraDashboardServer = null;
      await new Promise<void>((resolve) => {
        dash.close(() => resolve());
        dash.closeAllConnections?.();
      });
    }

    if (this.httpServer) {
      const srv = this.httpServer;
      this.httpServer = null;
      await new Promise<void>((resolve) => {
        srv.close(() => resolve());
        srv.closeAllConnections?.();
      });
    }
  }
}
