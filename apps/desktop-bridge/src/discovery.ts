import { execFile } from "node:child_process";
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as path from "node:path";
import type { LcuCredentials } from "@riftlink/shared";

export type CommandRunner = (
  command: string,
  args: string[]
) => Promise<{ stdout: string; stderr: string; exitCode: number }>;

export interface FsAdapter {
  existsSync(p: string): boolean;
  readFileSync(p: string, enc: BufferEncoding): string;
}

export interface DiscoveryOptions {
  platform?: NodeJS.Platform;
  customInstallDir?: string;
  customLockfilePath?: string;
  pollIntervalMs?: number;
  commandRunner?: CommandRunner;
  fsAdapter?: FsAdapter;
  env?: Record<string, string | undefined>;
}

export interface ProcessQueryEntry {
  processId: number;
  executablePath?: string;
  commandLine?: string;
}

const DEFAULT_POLL_INTERVAL_MS = 2000;
const COMMAND_TIMEOUT_MS = 5000;
const COMMAND_MAX_BUFFER = 4 * 1024 * 1024;

const WINDOWS_FALLBACK_LOCKFILES = [
  "C:\\Riot Games\\League of Legends\\lockfile",
  "D:\\Riot Games\\League of Legends\\lockfile",
  "E:\\Riot Games\\League of Legends\\lockfile",
] as const;

const MACOS_FALLBACK_LOCKFILE =
  "/Applications/League of Legends.app/Contents/LoL/lockfile";

const POWERSHELL_CIM_SCRIPT =
  'Get-CimInstance Win32_Process -Filter "Name = \'LeagueClientUx.exe\'" | Select-Object ProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress';

const defaultFsAdapter: FsAdapter = {
  existsSync: (p: string) => fs.existsSync(p),
  readFileSync: (p: string, enc: BufferEncoding) => fs.readFileSync(p, enc),
};

const defaultCommandRunner: CommandRunner = (command, args) => {
  return new Promise((resolve) => {
    try {
      execFile(
        command,
        args,
        {
          windowsHide: true,
          timeout: COMMAND_TIMEOUT_MS,
          maxBuffer: COMMAND_MAX_BUFFER,
          encoding: "utf8",
        },
        (error, stdout, stderr) => {
          if (error) {
            const exitCode =
              typeof error.code === "number" ? error.code : 1;
            resolve({
              stdout: typeof stdout === "string" ? stdout : "",
              stderr:
                typeof stderr === "string" && stderr.length > 0
                  ? stderr
                  : error.message,
              exitCode,
            });
            return;
          }
          resolve({
            stdout: typeof stdout === "string" ? stdout : "",
            stderr: typeof stderr === "string" ? stderr : "",
            exitCode: 0,
          });
        }
      );
    } catch (err) {
      resolve({
        stdout: "",
        stderr: err instanceof Error ? err.message : String(err),
        exitCode: 1,
      });
    }
  });
};

function stripBom(raw: string): string {
  return raw.replace(/^\uFEFF/, "");
}

function getDirname(filePath: string): string {
  if (/^[A-Za-z]:[\\/]/.test(filePath) || filePath.includes("\\")) {
    return path.win32.dirname(filePath);
  }
  return path.posix.dirname(filePath);
}

function isStrictNonNegativeInt(value: string): boolean {
  return /^\d+$/.test(value);
}

/**
 * Parses Riot LCU lockfile contents: `name:pid:port:password:protocol`.
 * Handles UTF-8 BOM, CRLF, whitespace, and returns null for 0-byte or partial writes.
 */
export function parseLockfileContent(
  raw: string,
  sourcePath?: string
): LcuCredentials | null {
  if (typeof raw !== "string") return null;
  const trimmed = stripBom(raw).trim();
  if (!trimmed) return null;

  const firstLine = trimmed.split(/\r?\n/)[0]?.trim() ?? "";
  const parts = firstLine.split(":");
  if (parts.length !== 5) return null;

  const [name, pidRaw, portRaw, password, protocolRaw] = parts;
  if (!name || !password) return null;
  if (!isStrictNonNegativeInt(pidRaw) || !isStrictNonNegativeInt(portRaw)) {
    return null;
  }

  const pid = Number.parseInt(pidRaw, 10);
  const port = Number.parseInt(portRaw, 10);
  if (!Number.isSafeInteger(pid) || pid < 0) return null;
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) return null;

  const protocol = protocolRaw.toLowerCase();
  if (protocol !== "https" && protocol !== "http") return null;

  const credentials: LcuCredentials = {
    pid,
    port,
    password,
    protocol,
    source: "lockfile",
  };

  if (sourcePath) {
    credentials.installDir = getDirname(sourcePath);
  }

  return credentials;
}

/**
 * Parses `LeagueClientUx.exe` / `LeagueClientUx` command-line arguments to extract
 * `--app-port`, `--remoting-auth-token`, and optional `--install-directory`.
 */
export function parseLeagueUxCommandLine(
  cmdLine: string,
  pid?: number,
  source?: LcuCredentials["source"],
  installDir?: string
): LcuCredentials | null {
  if (typeof cmdLine !== "string" || cmdLine.trim().length === 0) {
    return null;
  }

  const portMatch = /--app-port="?(\d+)"?/.exec(cmdLine);
  const tokenMatch = /--remoting-auth-token="?([A-Za-z0-9_=-]+)"?/.exec(cmdLine);
  if (!portMatch || !tokenMatch) {
    return null;
  }

  const port = Number.parseInt(portMatch[1], 10);
  const password = tokenMatch[1];
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535 || !password) {
    return null;
  }

  let resolvedPid = pid;
  if (resolvedPid === undefined) {
    const pidMatch = /--app-pid="?(\d+)"?/.exec(cmdLine);
    resolvedPid = pidMatch ? Number.parseInt(pidMatch[1], 10) : 0;
  }
  if (!Number.isSafeInteger(resolvedPid) || resolvedPid < 0) {
    resolvedPid = 0;
  }

  // Handle all 3 quoting patterns:
  // 1) "--install-directory=C:\Riot Games\League of Legends"
  // 2) --install-directory="C:\Riot Games\League of Legends"
  // 3) --install-directory=C:\RiotGames\LoL
  let resolvedInstallDir = installDir;
  const wholeQuotedDir = /"--install-directory=([^"]+)"/.exec(cmdLine);
  const valueQuotedDir = /--install-directory="([^"]+)"/.exec(cmdLine);
  const unquotedDir = /--install-directory=([^\s"]+)/.exec(cmdLine);

  const parsedDir =
    wholeQuotedDir?.[1] ?? valueQuotedDir?.[1] ?? unquotedDir?.[1];
  if (parsedDir && parsedDir.trim().length > 0) {
    resolvedInstallDir = parsedDir.trim();
  }

  const result: LcuCredentials = {
    pid: resolvedPid,
    port,
    password,
    protocol: "https",
  };

  if (source) {
    result.source = source;
  }
  if (resolvedInstallDir) {
    result.installDir = resolvedInstallDir;
  }

  return result;
}

/**
 * Parses JSON output from PowerShell `Get-CimInstance ... | ConvertTo-Json -Compress`.
 * Handles BOM/whitespace and PowerShell's quirk of emitting a single object vs array.
 */
export function parsePowerShellCimOutput(stdout: string): ProcessQueryEntry[] {
  if (typeof stdout !== "string") return [];
  const cleaned = stripBom(stdout).trim();
  if (!cleaned) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return [];
  }

  const items: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
  const results: ProcessQueryEntry[] = [];

  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const rawPid = record.ProcessId ?? record.processId;
    const pid =
      typeof rawPid === "number"
        ? rawPid
        : typeof rawPid === "string" && isStrictNonNegativeInt(rawPid.trim())
          ? Number.parseInt(rawPid.trim(), 10)
          : NaN;

    if (!Number.isSafeInteger(pid) || pid < 0) continue;

    const rawExec = record.ExecutablePath ?? record.executablePath;
    const rawCmd = record.CommandLine ?? record.commandLine;

    const entry: ProcessQueryEntry = { processId: pid };
    if (typeof rawExec === "string" && rawExec.trim().length > 0) {
      entry.executablePath = rawExec.trim();
    }
    if (typeof rawCmd === "string" && rawCmd.trim().length > 0) {
      entry.commandLine = rawCmd.trim();
    }
    results.push(entry);
  }

  return results;
}

function parseWmicValueFormat(lines: string[]): ProcessQueryEntry[] {
  const results: ProcessQueryEntry[] = [];
  let current: {
    processId?: number;
    executablePath?: string;
    commandLine?: string;
  } | null = null;

  const flush = () => {
    if (current && current.processId !== undefined) {
      const entry: ProcessQueryEntry = { processId: current.processId };
      if (current.executablePath) entry.executablePath = current.executablePath;
      if (current.commandLine) entry.commandLine = current.commandLine;
      results.push(entry);
    }
    current = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flush();
      continue;
    }

    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;

    const key = line.slice(0, eqIndex).trim().toLowerCase();
    const value = line.slice(eqIndex + 1).trim();

    if (
      key !== "commandline" &&
      key !== "executablepath" &&
      key !== "processid"
    ) {
      continue;
    }

    if (!current) {
      current = {};
    } else if (
      (key === "commandline" && current.commandLine !== undefined) ||
      (key === "executablepath" && current.executablePath !== undefined) ||
      (key === "processid" && current.processId !== undefined)
    ) {
      flush();
      current = {};
    }

    if (key === "commandline" && value.length > 0) {
      current.commandLine = value;
    } else if (key === "executablepath" && value.length > 0) {
      current.executablePath = value;
    } else if (key === "processid" && isStrictNonNegativeInt(value)) {
      current.processId = Number.parseInt(value, 10);
    }
  }

  flush();
  return results;
}

function parseWmicCsvFormat(lines: string[]): ProcessQueryEntry[] {
  const nonEmpty = lines.map((l) => l.trim()).filter((l) => l.length > 0);
  if (nonEmpty.length < 2) return [];

  const headerIndex = nonEmpty.findIndex((line) => {
    const lower = line.toLowerCase();
    return (
      lower.includes(",") &&
      (lower.includes("processid") ||
        lower.includes("commandline") ||
        lower.includes("executablepath"))
    );
  });

  if (headerIndex === -1) return [];

  const headers = nonEmpty[headerIndex]
    .split(",")
    .map((h) => h.trim().toLowerCase());
  const cmdIdx = headers.indexOf("commandline");
  const execIdx = headers.indexOf("executablepath");
  const pidIdx = headers.indexOf("processid");
  const colCount = headers.length;

  const results: ProcessQueryEntry[] = [];

  for (let i = headerIndex + 1; i < nonEmpty.length; i++) {
    const line = nonEmpty[i];
    if (!line) continue;

    const rawParts = line.split(",");
    if (rawParts.length < colCount) continue;

    // Reconstruct columns safely even when CommandLine itself contains commas.
    let cols: string[];
    if (rawParts.length === colCount) {
      cols = rawParts;
    } else if (cmdIdx !== -1) {
      const rightCount = colCount - 1 - cmdIdx;
      const leftCols = rawParts.slice(0, cmdIdx);
      const rightCols =
        rightCount > 0 ? rawParts.slice(rawParts.length - rightCount) : [];
      const cmdCol = rawParts
        .slice(cmdIdx, rawParts.length - rightCount)
        .join(",");
      cols = [...leftCols, cmdCol, ...rightCols];
    } else {
      cols = rawParts.slice(0, colCount);
    }

    const pidRaw = pidIdx !== -1 ? (cols[pidIdx]?.trim() ?? "") : "";
    if (!isStrictNonNegativeInt(pidRaw)) continue;

    const entry: ProcessQueryEntry = {
      processId: Number.parseInt(pidRaw, 10),
    };

    if (execIdx !== -1) {
      const execVal = cols[execIdx]?.trim();
      if (execVal) entry.executablePath = execVal;
    }
    if (cmdIdx !== -1) {
      const cmdVal = cols[cmdIdx]?.trim();
      if (cmdVal) entry.commandLine = cmdVal;
    }

    results.push(entry);
  }

  return results;
}

/**
 * Parses output from Windows `wmic PROCESS ... GET CommandLine,ExecutablePath,ProcessId`
 * in BOTH `/FORMAT:CSV` and `/VALUE` formats, safely handling CRLF and commas in CommandLine.
 */
export function parseWmicCsvOutput(stdout: string): ProcessQueryEntry[] {
  if (typeof stdout !== "string") return [];
  const cleaned = stripBom(stdout);
  if (!cleaned.trim()) return [];

  const lines = cleaned.split(/\r?\n/);

  // Detect /VALUE format if lines look like Key=Value for WMIC fields
  const looksLikeValueFormat = lines.some((l) =>
    /^(CommandLine|ExecutablePath|ProcessId)=/i.test(l.trim())
  );

  if (looksLikeValueFormat) {
    return parseWmicValueFormat(lines);
  }

  return parseWmicCsvFormat(lines);
}

/**
 * Extracts `product_install_full_path` from Riot Client's
 * `league_of_legends.live.product_settings.yaml`.
 */
export function parseRiotProductSettingsYaml(content: string): string | null {
  if (typeof content !== "string") return null;
  const cleaned = stripBom(content);
  const lines = cleaned.split(/\r?\n/);

  for (const rawLine of lines) {
    const match = /^\s*product_install_full_path\s*:\s*(.+?)\s*$/.exec(rawLine);
    if (!match) continue;

    let value = match[1].trim();
    if (!value) return null;

    if (value.startsWith('"')) {
      const closingQuote = value.indexOf('"', 1);
      if (closingQuote !== -1) {
        value = value
          .slice(1, closingQuote)
          .replace(/\\\\/g, "\\")
          .replace(/\\"/g, '"');
      } else {
        value = value.slice(1);
      }
    } else if (value.startsWith("'")) {
      const closingQuote = value.indexOf("'", 1);
      if (closingQuote !== -1) {
        value = value.slice(1, closingQuote).replace(/''/g, "'");
      } else {
        value = value.slice(1);
      }
    } else {
      // Strip trailing YAML inline comment if unquoted
      const commentIdx = value.indexOf(" #");
      if (commentIdx !== -1) {
        value = value.slice(0, commentIdx).trim();
      }
    }

    return value.trim() || null;
  }

  return null;
}

function tryReadLockfile(
  lockfilePath: string,
  fsAdapter: FsAdapter
): LcuCredentials | null {
  try {
    if (!fsAdapter.existsSync(lockfilePath)) {
      return null;
    }
    const content = fsAdapter.readFileSync(lockfilePath, "utf8");
    return parseLockfileContent(content, lockfilePath);
  } catch {
    return null;
  }
}

function resolveEntriesToCredentials(
  entries: ProcessQueryEntry[],
  source: "powershell" | "wmic",
  fsAdapter: FsAdapter
): LcuCredentials | null {
  // First pass: check CommandLine args directly
  for (const entry of entries) {
    if (!entry.commandLine) continue;
    const fallbackDir = entry.executablePath
      ? path.win32.dirname(entry.executablePath)
      : undefined;
    const creds = parseLeagueUxCommandLine(
      entry.commandLine,
      entry.processId,
      source,
      fallbackDir
    );
    if (creds) return creds;
  }

  // Second pass: UAC-elevated Admin League while Bridge runs as standard user
  // yields empty CommandLine but often still exposes ExecutablePath -> check adjacent lockfile!
  for (const entry of entries) {
    if (!entry.executablePath) continue;
    const lockfilePath = path.win32.join(
      path.win32.dirname(entry.executablePath),
      "lockfile"
    );
    const creds = tryReadLockfile(lockfilePath, fsAdapter);
    if (creds) return creds;
  }

  return null;
}

/**
 * Discovers running League of Legends LCU credentials on Windows (primary),
 * macOS, and Linux (dev/testing).
 */
export async function discoverLcuCredentials(
  options: DiscoveryOptions = {}
): Promise<LcuCredentials | null> {
  const platform = options.platform ?? process.platform;
  const fsAdapter = options.fsAdapter ?? defaultFsAdapter;
  const commandRunner = options.commandRunner ?? defaultCommandRunner;
  const env = options.env ?? process.env;

  // 0. Explicit lockfile override (e.g. Mock LCU or CLI flag)
  if (options.customLockfilePath) {
    const creds = tryReadLockfile(options.customLockfilePath, fsAdapter);
    if (creds) return creds;
  }

  if (platform === "win32") {
    // 1. Primary Windows method: PowerShell CIM
    const psResult = await commandRunner("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-Command",
      POWERSHELL_CIM_SCRIPT,
    ]);

    if (psResult.exitCode === 0 && psResult.stdout.trim().length > 0) {
      const entries = parsePowerShellCimOutput(psResult.stdout);
      const creds = resolveEntriesToCredentials(
        entries,
        "powershell",
        fsAdapter
      );
      if (creds) return creds;
    }

    // 2. WMIC fallback (older Windows systems or restricted PowerShell)
    const wmicResult = await commandRunner("wmic", [
      "PROCESS",
      "WHERE",
      "name='LeagueClientUx.exe'",
      "GET",
      "CommandLine,ExecutablePath,ProcessId",
      "/VALUE",
    ]);

    if (wmicResult.exitCode === 0 && wmicResult.stdout.trim().length > 0) {
      const entries = parseWmicCsvOutput(wmicResult.stdout);
      const creds = resolveEntriesToCredentials(entries, "wmic", fsAdapter);
      if (creds) return creds;
    }

    // 3. Lockfile fallback priority list
    const candidates: string[] = [];

    if (options.customInstallDir && options.customInstallDir.trim().length > 0) {
      candidates.push(
        path.win32.join(options.customInstallDir.trim(), "lockfile")
      );
    }

    const programData =
      env.PROGRAMDATA || env.ProgramData || "C:\\ProgramData";
    const productSettingsPath = path.win32.join(
      programData,
      "Riot Games",
      "Metadata",
      "league_of_legends.live",
      "league_of_legends.live.product_settings.yaml"
    );

    try {
      if (fsAdapter.existsSync(productSettingsPath)) {
        const yamlContent = fsAdapter.readFileSync(productSettingsPath, "utf8");
        const installPath = parseRiotProductSettingsYaml(yamlContent);
        if (installPath) {
          const normalizedInstall = installPath.replace(/\//g, "\\");
          candidates.push(path.win32.join(normalizedInstall, "lockfile"));
        }
      }
    } catch {
      // Ignore unreadable Riot metadata file and continue to drive fallbacks
    }

    for (const fallback of WINDOWS_FALLBACK_LOCKFILES) {
      candidates.push(fallback);
    }

    const seen = new Set<string>();
    for (const lockfilePath of candidates) {
      const key = lockfilePath.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      const creds = tryReadLockfile(lockfilePath, fsAdapter);
      if (creds) return creds;
    }

    return null;
  }

  // macOS & Linux support (local dev / testing)
  if (options.customInstallDir && options.customInstallDir.trim().length > 0) {
    const customLockfile = path.posix.join(
      options.customInstallDir.trim(),
      "lockfile"
    );
    const creds = tryReadLockfile(customLockfile, fsAdapter);
    if (creds) return creds;
  }

  const psArgs =
    platform === "darwin"
      ? ["-A", "-ww", "-o", "pid=,command="]
      : ["-eo", "pid=,args="];
  const psOutput = await commandRunner("ps", psArgs);

  if (psOutput.exitCode === 0 && psOutput.stdout.trim().length > 0) {
    const lines = psOutput.stdout.split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.includes("LeagueClientUx")) continue;
      const match = /^(\d+)\s+(.+)$/.exec(line);
      if (!match) continue;
      const pid = Number.parseInt(match[1], 10);
      const cmdLine = match[2];
      const creds = parseLeagueUxCommandLine(cmdLine, pid, "ps");
      if (creds) return creds;
    }
  }

  if (platform === "darwin") {
    const macCreds = tryReadLockfile(MACOS_FALLBACK_LOCKFILE, fsAdapter);
    if (macCreds) return macCreds;
  }

  return null;
}

function areCredentialsEqual(
  a: LcuCredentials | null,
  b: LcuCredentials | null
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.port === b.port &&
    a.password === b.password &&
    a.pid === b.pid &&
    a.protocol === b.protocol
  );
}

/**
 * Periodically polls for League of Legends LCU credentials and emits:
 * - `"found"` (`LcuCredentials`) on initial discovery or whenever port/token/pid changes
 * - `"lost"` when the client disappears
 */
export class LcuDiscoveryWatcher extends EventEmitter {
  private options: DiscoveryOptions;
  private timer: ReturnType<typeof setInterval> | null = null;
  private current: LcuCredentials | null = null;
  private running = false;
  private polling = false;

  constructor(options: DiscoveryOptions = {}) {
    super();
    this.options = { ...options };
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.pollOnce();
    const interval = this.options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.timer = setInterval(() => {
      void this.pollOnce();
    }, interval);
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  setCustomInstallDir(dir?: string): void {
    this.options = {
      ...this.options,
      customInstallDir: dir && dir.trim().length > 0 ? dir.trim() : undefined,
    };
    if (this.running) {
      void this.pollOnce();
    }
  }

  setCustomLockfilePath(lockfilePath?: string): void {
    this.options = {
      ...this.options,
      customLockfilePath:
        lockfilePath && lockfilePath.trim().length > 0
          ? lockfilePath.trim()
          : undefined,
    };
    if (this.running) {
      void this.pollOnce();
    }
  }

  getCurrent(): LcuCredentials | null {
    return this.current ? { ...this.current } : null;
  }

  async pollOnce(): Promise<LcuCredentials | null> {
    if (this.polling) {
      return this.getCurrent();
    }
    this.polling = true;
    try {
      const discovered = await discoverLcuCredentials(this.options);
      const previous = this.current;

      if (discovered && !areCredentialsEqual(previous, discovered)) {
        this.current = discovered;
        this.emit("found", { ...discovered });
      } else if (!discovered && previous !== null) {
        this.current = null;
        this.emit("lost");
      }

      return this.getCurrent();
    } finally {
      this.polling = false;
    }
  }
}
