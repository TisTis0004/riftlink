import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type TunnelState =
  | "idle"
  | "downloading"
  | "starting"
  | "ready"
  | "error"
  | "stopped";

export interface TunnelStatus {
  status: TunnelState;
  httpsUrl?: string;
  wssUrl?: string;
  error?: string;
  binaryPath?: string;
}

export interface TunnelReadyEvent {
  httpsUrl: string;
  wssUrl: string;
}

export type TunnelSpawnFn = (
  command: string,
  args: readonly string[],
  options: SpawnOptions
) => ChildProcess;

export type TunnelFetchFn = (
  input: string | URL,
  init?: RequestInit
) => Promise<Response>;

export interface TunnelOptions {
  localPort: number;
  binDir?: string;
  binaryPath?: string;
  autoDownload?: boolean;
  startTimeoutMs?: number;
  spawnFn?: TunnelSpawnFn;
  fetchFn?: TunnelFetchFn;
  log?: (message: string) => void;
  platform?: NodeJS.Platform;
  arch?: string;
  /**
   * Verifies the public tunnel URL actually routes to the bridge before it is advertised
   * (fresh trycloudflare.com hostnames take several seconds to propagate).
   * Defaults to polling `<httpsUrl>/healthz` in production; skipped when `spawnFn` is injected
   * (unit tests) unless explicitly provided. Pass `null` to disable.
   */
  readinessProbe?: ((httpsUrl: string) => Promise<boolean>) | null;
  readinessTimeoutMs?: number;
}

const DEFAULT_START_TIMEOUT_MS = 45_000;
const DEFAULT_READINESS_TIMEOUT_MS = 30_000;
const READINESS_RETRY_INTERVAL_MS = 1_500;
const READINESS_REQUEST_TIMEOUT_MS = 4_000;
const STOP_TIMEOUT_MS = 3_000;
const STOP_SIGKILL_DELAY_MS = 2_000;
const RESTART_BACKOFF_MS = [5_000, 15_000, 30_000] as const;
const MAX_SCAN_BUFFER_CHARS = 8_192;

const TRYCLOUDFLARE_URL_RE = /https:\/\/([a-z0-9-]+)\.trycloudflare\.com/gi;

/**
 * Extracts a Cloudflare Quick Tunnel URL (`https://<subdomain>.trycloudflare.com`)
 * from cloudflared output, ignoring `https://api.trycloudflare.com`.
 */
export function parseTryCloudflareUrl(text: string): string | null {
  if (!text) return null;
  TRYCLOUDFLARE_URL_RE.lastIndex = 0;
  for (const match of text.matchAll(TRYCLOUDFLARE_URL_RE)) {
    const subdomain = (match[1] ?? "").toLowerCase();
    if (!subdomain || subdomain === "api") {
      continue;
    }
    return `https://${subdomain}.trycloudflare.com`;
  }
  return null;
}

/**
 * Returns the official Cloudflare `cloudflared` binary download URL for the
 * given Node.js platform and CPU architecture, or `null` if unsupported.
 */
export function cloudflaredDownloadUrl(
  platform: NodeJS.Platform,
  arch: string
): string | null {
  if (platform === "win32") {
    if (arch === "x64") {
      return "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe";
    }
    if (arch === "ia32") {
      return "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-386.exe";
    }
    return null;
  }

  if (platform === "linux") {
    if (arch === "x64") {
      return "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64";
    }
    if (arch === "arm64") {
      return "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64";
    }
    return null;
  }

  return null;
}

/**
 * Converts a tunnel HTTPS origin (`https://host`) to the bridge WebSocket URL
 * (`wss://host/ws`).
 */
export function toWssUrl(httpsUrl: string): string {
  const trimmed = httpsUrl.trim().replace(/\/+$/, "");
  if (/^https:\/\//i.test(trimmed)) {
    return `wss://${trimmed.slice("https://".length)}/ws`;
  }
  if (/^http:\/\//i.test(trimmed)) {
    return `ws://${trimmed.slice("http://".length)}/ws`;
  }
  return `${trimmed}/ws`;
}

export function resolveDefaultBinDir(
  platform: NodeJS.Platform = process.platform
): string {
  if (platform === "win32") {
    const appData =
      process.env.APPDATA && process.env.APPDATA.trim().length > 0
        ? process.env.APPDATA.trim()
        : path.join(os.homedir(), "AppData", "Roaming");
    return path.join(appData, "RiftLink", "bin");
  }
  const xdg =
    process.env.XDG_CONFIG_HOME && process.env.XDG_CONFIG_HOME.trim().length > 0
      ? process.env.XDG_CONFIG_HOME.trim()
      : path.join(os.homedir(), ".config");
  return path.join(xdg, "riftlink", "bin");
}

function isRegularFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

export class CloudflareTunnelManager extends EventEmitter {
  private readonly localPort: number;
  private readonly binDir: string;
  private readonly explicitBinaryPath?: string;
  private readonly autoDownload: boolean;
  private readonly startTimeoutMs: number;
  private readonly spawnFn: TunnelSpawnFn;
  private readonly fetchFn: TunnelFetchFn;
  private readonly log?: (message: string) => void;
  private readonly platform: NodeJS.Platform;
  private readonly arch: string;
  private readonly readinessProbe: ((httpsUrl: string) => Promise<boolean>) | null;
  private readonly readinessTimeoutMs: number;

  private status: TunnelState = "idle";
  private httpsUrl?: string;
  private wssUrl?: string;
  private error?: string;
  private binaryPath?: string;

  private child: ChildProcess | null = null;
  private active = false;
  private restartAttempt = 0;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private startTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private inFlightStart: Promise<TunnelReadyEvent> | null = null;

  constructor(options: TunnelOptions) {
    super();
    this.localPort = options.localPort;
    this.platform = options.platform ?? process.platform;
    this.arch = options.arch ?? process.arch;
    this.binDir = options.binDir ?? resolveDefaultBinDir(this.platform);
    this.explicitBinaryPath = options.binaryPath?.trim() || undefined;
    this.autoDownload = options.autoDownload ?? true;
    this.startTimeoutMs = options.startTimeoutMs ?? DEFAULT_START_TIMEOUT_MS;
    this.spawnFn =
      options.spawnFn ??
      ((command, args, spawnOptions) => spawn(command, [...args], spawnOptions));
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.log = options.log;
    this.readinessTimeoutMs =
      options.readinessTimeoutMs ?? DEFAULT_READINESS_TIMEOUT_MS;
    if (options.readinessProbe !== undefined) {
      this.readinessProbe = options.readinessProbe;
    } else if (options.spawnFn) {
      this.readinessProbe = null;
    } else {
      this.readinessProbe = async (httpsUrl: string) => {
        try {
          const res = await this.fetchFn(`${httpsUrl}/healthz`, {
            cache: "no-store",
            signal: AbortSignal.timeout(READINESS_REQUEST_TIMEOUT_MS),
          } as RequestInit);
          return res.ok;
        } catch {
          return false;
        }
      };
    }
  }

  private async waitForPublicReachability(
    httpsUrl: string,
    isStillRelevant: () => boolean
  ): Promise<void> {
    const probe = this.readinessProbe;
    if (!probe) return;
    const deadline = Date.now() + this.readinessTimeoutMs;
    while (isStillRelevant() && Date.now() < deadline) {
      if (await probe(httpsUrl)) {
        return;
      }
      await new Promise((r) => setTimeout(r, READINESS_RETRY_INTERVAL_MS));
    }
    // Advertise anyway after the deadline; phones retry automatically.
    this.log?.(`[tunnel] ${httpsUrl} not confirmed reachable yet; advertising anyway`);
  }

  getStatus(): TunnelStatus {
    return {
      status: this.status,
      ...(this.httpsUrl ? { httpsUrl: this.httpsUrl } : {}),
      ...(this.wssUrl ? { wssUrl: this.wssUrl } : {}),
      ...(this.error ? { error: this.error } : {}),
      ...(this.binaryPath ? { binaryPath: this.binaryPath } : {}),
    };
  }

  private emitSafeError(err: Error): void {
    if (this.listenerCount("error") > 0) {
      this.emit("error", err);
    }
  }

  private clearRestartTimer(): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  private clearStartTimeoutTimer(): void {
    if (this.startTimeoutTimer) {
      clearTimeout(this.startTimeoutTimer);
      this.startTimeoutTimer = null;
    }
  }

  async resolveBinary(): Promise<string> {
    if (this.explicitBinaryPath) {
      this.binaryPath = this.explicitBinaryPath;
      return this.explicitBinaryPath;
    }

    const exeName =
      this.platform === "win32" ? "cloudflared.exe" : "cloudflared";

    // 1. Check managed binDir
    const managedPath = path.join(this.binDir, exeName);
    if (isRegularFile(managedPath)) {
      this.binaryPath = managedPath;
      return managedPath;
    }

    // 2. Check PATH entries
    const pathEnv = process.env.PATH ?? "";
    for (const entry of pathEnv.split(path.delimiter)) {
      const trimmed = entry.trim().replace(/^"|"$/g, "");
      if (!trimmed) continue;
      const candidate = path.join(trimmed, exeName);
      if (isRegularFile(candidate)) {
        this.binaryPath = candidate;
        return candidate;
      }
    }

    // 3. Auto-download if enabled
    if (!this.autoDownload) {
      throw new Error(
        `cloudflared binary not found in ${this.binDir} or PATH (autoDownload is disabled)`
      );
    }

    const downloadUrl = cloudflaredDownloadUrl(this.platform, this.arch);
    if (!downloadUrl) {
      throw new Error(
        `Unsupported platform/arch for cloudflared auto-download: ${this.platform}/${this.arch}`
      );
    }

    this.status = "downloading";
    this.error = undefined;
    this.log?.(`[tunnel] Downloading cloudflared from ${downloadUrl}...`);

    fs.mkdirSync(this.binDir, { recursive: true });
    const tempPath = `${managedPath}.download`;

    try {
      const response = await this.fetchFn(downloadUrl);
      if (!response.ok) {
        throw new Error(
          `Failed to download cloudflared (HTTP ${response.status})`
        );
      }

      const data = Buffer.from(await response.arrayBuffer());
      if (data.length === 0) {
        throw new Error("Downloaded cloudflared binary is empty");
      }

      fs.writeFileSync(tempPath, data);
      fs.renameSync(tempPath, managedPath);

      if (this.platform !== "win32") {
        fs.chmodSync(managedPath, 0o755);
      }

      this.binaryPath = managedPath;
      this.log?.(`[tunnel] Downloaded cloudflared to ${managedPath}`);
      return managedPath;
    } catch (err) {
      try {
        if (fs.existsSync(tempPath)) {
          fs.unlinkSync(tempPath);
        }
      } catch {
        // Ignore cleanup error
      }
      throw err;
    }
  }

  async start(): Promise<TunnelReadyEvent> {
    if (this.status === "ready" && this.httpsUrl && this.wssUrl) {
      return { httpsUrl: this.httpsUrl, wssUrl: this.wssUrl };
    }
    if (this.inFlightStart) {
      return this.inFlightStart;
    }

    this.active = true;
    this.clearRestartTimer();

    const startPromise = this.runStartSequence();
    this.inFlightStart = startPromise;
    try {
      return await startPromise;
    } finally {
      if (this.inFlightStart === startPromise) {
        this.inFlightStart = null;
      }
    }
  }

  private async runStartSequence(): Promise<TunnelReadyEvent> {
    let binPath: string;
    try {
      binPath = await this.resolveBinary();
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (this.active) {
        this.status = "error";
        this.error = error.message;
        this.httpsUrl = undefined;
        this.wssUrl = undefined;
        this.emitSafeError(error);
      }
      throw error;
    }

    if (!this.active) {
      throw new Error("Tunnel stopped before startup completed");
    }

    return this.launchProcess(binPath, false);
  }

  private launchProcess(
    binPath: string,
    isAutoRestart: boolean
  ): Promise<TunnelReadyEvent> {
    this.clearStartTimeoutTimer();

    this.status = "starting";
    this.httpsUrl = undefined;
    this.wssUrl = undefined;
    this.error = undefined;

    const args = [
      "tunnel",
      "--url",
      `http://127.0.0.1:${this.localPort}`,
      "--no-autoupdate",
      "--protocol",
      "http2",
    ];

    this.log?.(`[tunnel] Starting ${binPath} ${args.join(" ")}`);

    return new Promise<TunnelReadyEvent>((resolve, reject) => {
      let child: ChildProcess;
      try {
        child = this.spawnFn(binPath, args, {
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        });
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        this.status = "error";
        this.error = error.message;
        this.emitSafeError(error);
        reject(error);
        return;
      }

      this.child = child;
      let settled = false;
      let becameReady = false;
      let announced = false;
      let timedOut = false;
      let exited = false;
      let scanBuffer = "";

      const failStart = (error: Error, shouldScheduleRestart: boolean) => {
        this.clearStartTimeoutTimer();
        if (this.active) {
          this.status = "error";
          this.error = error.message;
          this.httpsUrl = undefined;
          this.wssUrl = undefined;
          this.emitSafeError(error);
          if (shouldScheduleRestart) {
            this.scheduleAutoRestart(binPath);
          }
        }
        if (!settled) {
          settled = true;
          reject(error);
        }
      };

      const onOutput = (chunk: Buffer | string) => {
        if (becameReady || timedOut || !this.active) return;
        const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
        scanBuffer += text;
        if (scanBuffer.length > MAX_SCAN_BUFFER_CHARS) {
          scanBuffer = scanBuffer.slice(-MAX_SCAN_BUFFER_CHARS);
        }

        const httpsUrl = parseTryCloudflareUrl(scanBuffer);
        if (!httpsUrl) return;

        becameReady = true;
        this.clearStartTimeoutTimer();

        const stillRelevant = () =>
          this.active && this.child === child && !exited && !timedOut;

        const announceReady = () => {
          if (!stillRelevant()) return;
          announced = true;
          this.restartAttempt = 0;

          const wssUrl = toWssUrl(httpsUrl);
          this.httpsUrl = httpsUrl;
          this.wssUrl = wssUrl;
          this.status = "ready";
          this.error = undefined;

          const readyPayload: TunnelReadyEvent = { httpsUrl, wssUrl };
          this.log?.(`[tunnel] Ready: ${httpsUrl} (${wssUrl})`);
          this.emit("ready", readyPayload);

          if (!settled) {
            settled = true;
            resolve(readyPayload);
          }
        };

        if (this.readinessProbe) {
          void this.waitForPublicReachability(httpsUrl, stillRelevant).then(
            announceReady
          );
        } else {
          announceReady();
        }
      };

      child.stdout?.on("data", onOutput);
      child.stderr?.on("data", onOutput);

      this.startTimeoutTimer = setTimeout(() => {
        this.startTimeoutTimer = null;
        if (becameReady || exited || !this.active) return;
        timedOut = true;
        failStart(
          new Error(
            `Cloudflare Quick Tunnel timed out after ${this.startTimeoutMs}ms`
          ),
          false
        );
        this.terminateChildProcess(child);
      }, this.startTimeoutMs);
      this.startTimeoutTimer.unref?.();

      child.on("error", (err) => {
        if (this.child === child) {
          this.child = null;
        }
        if (timedOut || !this.active) return;
        const error = err instanceof Error ? err : new Error(String(err));
        failStart(error, isAutoRestart);
      });

      const onExit = (
        code: number | null,
        signal: NodeJS.Signals | null
      ) => {
        if (exited) return;
        exited = true;
        this.clearStartTimeoutTimer();

        if (this.child === child) {
          this.child = null;
        }

        if (!this.active || timedOut) {
          if (!settled) {
            settled = true;
            reject(new Error("Cloudflare Quick Tunnel stopped"));
          }
          return;
        }

        const reason =
          signal !== null
            ? `signal ${signal}`
            : `exit code ${code !== null ? code : "unknown"}`;

        if (announced) {
          this.httpsUrl = undefined;
          this.wssUrl = undefined;
          this.status = "error";
          this.error = `Cloudflare Quick Tunnel exited unexpectedly (${reason})`;
          this.log?.(`[tunnel] ${this.error}; scheduling restart...`);
          this.emit("disconnected", { code, signal });
          this.scheduleAutoRestart(binPath);
          return;
        }

        failStart(
          new Error(
            `cloudflared exited before tunnel became ready (${reason})`
          ),
          isAutoRestart
        );
      };

      child.once("exit", onExit);
      child.once("close", onExit);
    });
  }

  private scheduleAutoRestart(binPath: string): void {
    if (!this.active || this.restartTimer) return;

    const delayMs =
      RESTART_BACKOFF_MS[
        Math.min(this.restartAttempt, RESTART_BACKOFF_MS.length - 1)
      ];
    this.restartAttempt += 1;

    this.log?.(
      `[tunnel] Restarting Cloudflare Quick Tunnel in ${delayMs / 1000}s (attempt ${this.restartAttempt})...`
    );

    const timer = setTimeout(() => {
      this.restartTimer = null;
      if (!this.active) return;
      void this.launchProcess(binPath, true).catch(() => {
        // Error already recorded & next backoff scheduled in launchProcess
      });
    }, delayMs);
    timer.unref?.();
    this.restartTimer = timer;
  }

  private terminateChildProcess(child: ChildProcess): void {
    try {
      child.kill("SIGTERM");
    } catch {
      try {
        child.kill();
      } catch {
        // Ignore already-exited process errors
      }
    }
  }

  async stop(): Promise<void> {
    this.active = false;
    this.clearRestartTimer();
    this.clearStartTimeoutTimer();
    this.restartAttempt = 0;

    const child = this.child;
    this.child = null;

    const isStillRunning =
      child !== null &&
      (child.exitCode === null || child.exitCode === undefined) &&
      !child.killed;

    if (isStillRunning) {
      await new Promise<void>((resolve) => {
        let done = false;
        let forceKillTimer: ReturnType<typeof setTimeout> | null = null;
        let hardTimeoutTimer: ReturnType<typeof setTimeout> | null = null;

        const finish = () => {
          if (done) return;
          done = true;
          if (forceKillTimer) clearTimeout(forceKillTimer);
          if (hardTimeoutTimer) clearTimeout(hardTimeoutTimer);
          child.off("exit", finish);
          child.off("close", finish);
          resolve();
        };

        child.once("exit", finish);
        child.once("close", finish);

        forceKillTimer = setTimeout(() => {
          if (!done) {
            try {
              child.kill("SIGKILL");
            } catch {
              // ignore
            }
          }
        }, STOP_SIGKILL_DELAY_MS);
        forceKillTimer.unref?.();

        hardTimeoutTimer = setTimeout(finish, STOP_TIMEOUT_MS);
        hardTimeoutTimer.unref?.();

        this.terminateChildProcess(child);
      });
    }

    this.status = "stopped";
    this.httpsUrl = undefined;
    this.wssUrl = undefined;
    this.error = undefined;
  }
}
