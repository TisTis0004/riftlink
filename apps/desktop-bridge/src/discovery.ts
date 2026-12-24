import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as net from "node:net";
import * as path from "node:path";
import type { LcuCredentials } from "@riftlink/shared";

export type CommandRunner = (
  command: string,
  args: string[]
) => Promise<{ stdout: string; stderr: string; exitCode: number }>;

export interface FsAdapter {
  existsSync(p: string): boolean;
  readFileSync(p: string, enc: BufferEncoding): string;
  readdirSync?(p: string): string[];
}

export type PortVerifier = (port: number) => Promise<boolean>;

export interface DiscoveryOptions {
  platform?: NodeJS.Platform;
  customInstallDir?: string;
  customLockfilePath?: string;
  pollIntervalMs?: number;
  commandRunner?: CommandRunner;
  fsAdapter?: FsAdapter;
  env?: Record<string, string | undefined>;
  verifyPort?: PortVerifier;
}

export interface ProcessQueryEntry {
  processId: number;
  name?: string;
  executablePath?: string;
  commandLine?: string;
  lockfileContent?: string;
}

export interface LockfileReadEntry {
  path: string;
  content: string;
}

export interface PowerShellDiscoveryResult {
  processes: ProcessQueryEntry[];
  lockfiles: LockfileReadEntry[];
  leagueProcessRunning: boolean;
  accessDenied: boolean;
}

export interface DiscoveryDiagnostics {
  credentials: LcuCredentials | null;
  leagueProcessRunning: boolean;
  accessDenied: boolean;
  hint: string | null;
}

const DEFAULT_POLL_INTERVAL_MS = 1500;
const COMMAND_TIMEOUT_MS = 5_000;
const COMMAND_EXIT_DRAIN_MS = 250;
const COMMAND_MAX_BUFFER = 4 * 1024 * 1024;
const PORT_VERIFY_TIMEOUT_MS = 500;
const MAX_POLL_DURATION_MS = 12_000;

const cachedWindowsDiscoveredDirs = new Set<string>();
let windowsWarmupCompleted = false;

const WINDOWS_PRIMARY_DRIVES = ["C:", "D:", "E:", "F:", "G:"] as const;
const WINDOWS_EXTRA_DRIVES = [
  "H:",
  "I:",
  "J:",
  "K:",
  "L:",
  "M:",
  "N:",
  "O:",
  "P:",
  "Q:",
  "R:",
  "S:",
  "T:",
  "U:",
  "V:",
  "W:",
  "X:",
  "Y:",
  "Z:",
] as const;

const WINDOWS_INSTALL_SUBDIRS = [
  "\\Riot Games\\League of Legends",
  "\\Riot Games\\League of Legends (PBE)",
  "\\Games\\League of Legends",
  "\\Games\\Riot Games\\League of Legends",
  "\\League of Legends",
  "\\Program Files\\Riot Games\\League of Legends",
  "\\Program Files (x86)\\Riot Games\\League of Legends",
  "\\Epic Games\\LeagueOfLegends",
  "\\Program Files\\Epic Games\\LeagueOfLegends",
] as const;

const WINDOWS_FALLBACK_SUBPATHS = WINDOWS_INSTALL_SUBDIRS.map(
  (sub) => `${sub}\\lockfile`
);

export const WINDOWS_FALLBACK_LOCKFILES: readonly string[] =
  WINDOWS_FALLBACK_SUBPATHS.flatMap((subpath) =>
    WINDOWS_PRIMARY_DRIVES.map((drive) => `${drive}${subpath}`)
  );

const MACOS_FALLBACK_LOCKFILE =
  "/Applications/League of Legends.app/Contents/LoL/lockfile";

function escapePowerShellSingleQuoted(value: string): string {
  return value.replace(/'/g, "''");
}

export function buildUnifiedPowerShellScript(
  seedLockfiles: readonly string[] = []
): string {
  const seedArrayLiteral =
    seedLockfiles.length > 0
      ? `@(${seedLockfiles
          .map((lf) => `'${escapePowerShellSingleQuoted(lf)}'`)
          .join(",")})`
      : "@()";

  const subdirsLiteral = `@(${WINDOWS_INSTALL_SUBDIRS.map(
    (sub) => `'${escapePowerShellSingleQuoted(sub.replace(/^\\+/, ""))}'`
  ).join(",")})`;

  return [
    "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;",
    "$procs=@();$seenPid=@{};$seenLf=@{};$lfList=New-Object System.Collections.Generic.List[string];",
    "$leagueRunning=$false;$accessDenied=$false;",
    "function Add-Lf($lf){",
    "if(-not $lf){return};",
    "$t=$lf.Trim();if(-not $t){return};",
    "$k=$t.ToLowerInvariant();",
    "if(-not $seenLf.ContainsKey($k)){$seenLf[$k]=$true;$lfList.Add($t)}",
    "};",
    "function Add-Dir($d){",
    "if(-not $d){return};",
    "$c=$d.Trim().Trim('\"').TrimEnd('\\','/');",
    "if($c){Add-Lf (Join-Path $c 'lockfile')}",
    "};",
    "function Add-RiotSibling($exe){",
    "if(-not $exe){return};",
    "try{",
    "$rcDir=Split-Path $exe -Parent;",
    "$root=Split-Path $rcDir -Parent;",
    "if($root){Add-Dir (Join-Path $root 'League of Legends');Add-Dir (Join-Path $root 'League of Legends (PBE)')}",
    "}catch{}",
    "};",
    "function Read-Lf($lf){",
    "if(-not $lf){return $null};",
    "if(-not (Test-Path -LiteralPath $lf)){return $null};",
    "try{$sh=[System.IO.FileShare]::ReadWrite -bor [System.IO.FileShare]::Delete;",
    "$fs=[System.IO.File]::Open($lf,[System.IO.FileMode]::Open,[System.IO.FileAccess]::Read,$sh);",
    "$sr=New-Object System.IO.StreamReader($fs);",
    "try{return $sr.ReadToEnd()}finally{$sr.Close();$fs.Close()}",
    "}catch [System.UnauthorizedAccessException]{$script:accessDenied=$true;return $null}catch{};",
    "try{$fs=[System.IO.File]::Open($lf,[System.IO.FileMode]::Open,[System.IO.FileAccess]::Read,[System.IO.FileShare]::ReadWrite);",
    "$sr=New-Object System.IO.StreamReader($fs);",
    "try{return $sr.ReadToEnd()}finally{$sr.Close();$fs.Close()}",
    "}catch [System.UnauthorizedAccessException]{$script:accessDenied=$true;return $null}catch{};",
    "try{return (Get-Content -LiteralPath $lf -Raw -ErrorAction Stop)}",
    "catch [System.UnauthorizedAccessException]{$script:accessDenied=$true;return $null}catch{return $null}",
    "};",
    `foreach($s in ${seedArrayLiteral}){Add-Lf $s};`,
    "try{foreach($c in @(Get-CimInstance Win32_Process -Filter \"Name='LeagueClientUx.exe' OR Name='LeagueClient.exe' OR Name='LeagueClientUxRender.exe' OR Name='RiotClientServices.exe'\" -ErrorAction SilentlyContinue)){",
    "if(-not $c){continue};",
    "$n=[string]$c.Name;$ep=$c.ExecutablePath;$pidNum=[int]$c.ProcessId;",
    "if($n -like 'LeagueClient*'){$leagueRunning=$true;",
    "$seenPid[$pidNum]=$true;",
    "$lfC=$null;if($ep){$dir=Split-Path $ep -Parent;Add-Dir $dir;$lfC=Read-Lf (Join-Path $dir 'lockfile')};",
    "$procs+=[PSCustomObject]@{ProcessId=$pidNum;Name=$n;ExecutablePath=$ep;CommandLine=$c.CommandLine;LockfileContent=$lfC}",
    "}elseif($n -eq 'RiotClientServices.exe' -and $ep){Add-RiotSibling $ep}",
    "}}catch{};",
    "try{foreach($p in @(Get-Process -Name 'LeagueClientUx','LeagueClient','LeagueClientUxRender','RiotClientServices' -ErrorAction SilentlyContinue)){",
    "if(-not $p){continue};",
    "$n=[string]$p.ProcessName;$ep=$null;try{$ep=$p.Path}catch{};",
    "if($n -like 'LeagueClient*'){$leagueRunning=$true;",
    "if($ep){Add-Dir (Split-Path $ep -Parent)};",
    "if(-not $seenPid.ContainsKey([int]$p.Id)){$seenPid[[int]$p.Id]=$true;",
    "$lfC=$null;if($ep){$lfC=Read-Lf (Join-Path (Split-Path $ep -Parent) 'lockfile')};",
    "$procs+=[PSCustomObject]@{ProcessId=[int]$p.Id;Name=$n;ExecutablePath=$ep;CommandLine=$null;LockfileContent=$lfC}}",
    "}elseif($n -eq 'RiotClientServices' -and $ep){Add-RiotSibling $ep}",
    "}}catch{};",
    "foreach($rk in @(",
    "'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Riot Game league_of_legends*',",
    "'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Riot Game league_of_legends*',",
    "'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Riot Game league_of_legends*'",
    ")){try{foreach($it in @(Get-ItemProperty -Path $rk -ErrorAction SilentlyContinue)){",
    "if($it.InstallLocation){Add-Dir ([string]$it.InstallLocation)}",
    "}}catch{}};",
    "foreach($rk2 in @('HKCU:\\Software\\Riot Games, Inc\\League of Legends','HKLM:\\SOFTWARE\\WOW6432Node\\Riot Games, Inc\\League of Legends')){",
    "try{$it=Get-ItemProperty -Path $rk2 -ErrorAction SilentlyContinue;",
    "if($it){if($it.Location){Add-Dir ([string]$it.Location)};if($it.Path){Add-Dir ([string]$it.Path)}}",
    "}catch{}};",
    `try{$subs=${subdirsLiteral};foreach($drv in @(Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue)){`,
    "if($drv.Name -and $drv.Name.Length -eq 1){$root=$drv.Root;foreach($sub in $subs){Add-Dir (Join-Path $root $sub)}}",
    "}}catch{};",
    "$lockfiles=@();",
    "foreach($lf in $lfList){$c=Read-Lf $lf;if($c){$lockfiles+=[PSCustomObject]@{Path=$lf;Content=$c}}};",
    "[PSCustomObject]@{Processes=$procs;Lockfiles=$lockfiles;LeagueRunning=$leagueRunning;AccessDenied=$accessDenied}|ConvertTo-Json -Depth 4 -Compress",
  ].join("");
}

const defaultFsAdapter: FsAdapter = {
  existsSync: (p: string) => fs.existsSync(p),
  readFileSync: (p: string, enc: BufferEncoding) => fs.readFileSync(p, enc),
  readdirSync: (p: string) => fs.readdirSync(p),
};

function killProcessTreeSafe(pid: number | undefined): void {
  if (!pid || !Number.isSafeInteger(pid) || pid <= 0) return;
  if (process.platform === "win32") {
    try {
      const killer = spawn("taskkill.exe", ["/PID", String(pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
        detached: true,
      });
      killer.on("error", () => {});
      killer.unref();
    } catch {
      // Ignore taskkill errors
    }
  }
}

export const defaultCommandRunner: CommandRunner = (command, args) => {
  return new Promise((resolve) => {
    let settled = false;
    let stdout = "";
    let stderr = "";
    let exitDrainTimer: ReturnType<typeof setTimeout> | null = null;

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, args, {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      resolve({
        stdout: "",
        stderr: err instanceof Error ? err.message : String(err),
        exitCode: 1,
      });
      return;
    }

    const finish = (exitCode: number, overrideStderr?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutTimer);
      if (exitDrainTimer) {
        clearTimeout(exitDrainTimer);
        exitDrainTimer = null;
      }
      resolve({
        stdout,
        stderr: overrideStderr !== undefined ? overrideStderr : stderr,
        exitCode,
      });
    };

    const timeoutTimer = setTimeout(() => {
      if (settled) return;
      try {
        child.stdout?.destroy();
        child.stderr?.destroy();
      } catch {
        // Ignore stream destroy errors
      }
      try {
        child.kill();
      } catch {
        // Ignore kill errors
      }
      killProcessTreeSafe(child.pid);
      finish(124, stderr || `Command timed out after ${COMMAND_TIMEOUT_MS}ms`);
    }, COMMAND_TIMEOUT_MS);
    timeoutTimer.unref?.();

    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");

    child.stdout?.on("data", (chunk: string) => {
      if (stdout.length < COMMAND_MAX_BUFFER) {
        stdout += chunk;
      }
    });

    child.stderr?.on("data", (chunk: string) => {
      if (stderr.length < COMMAND_MAX_BUFFER) {
        stderr += chunk;
      }
    });

    child.on("error", (err) => {
      finish(1, stderr || err.message);
    });

    child.on("close", (code) => {
      finish(typeof code === "number" ? code : 1);
    });

    // On Windows, grandchild processes can hold inherited stdio handles open after
    // the parent exits; resolve cleanly after a brief drain window so polling never hangs.
    child.on("exit", (code) => {
      if (settled || exitDrainTimer) return;
      const exitCode = typeof code === "number" ? code : 1;
      exitDrainTimer = setTimeout(() => {
        try {
          child.stdout?.destroy();
          child.stderr?.destroy();
        } catch {
          // Ignore
        }
        finish(exitCode);
      }, COMMAND_EXIT_DRAIN_MS);
      exitDrainTimer.unref?.();
    });
  });
};

export function defaultVerifyPort(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
      resolve(false);
      return;
    }

    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };

    const socket = net.createConnection({ host: "127.0.0.1", port });
    socket.setTimeout(PORT_VERIFY_TIMEOUT_MS);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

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

function parseProcessItem(item: unknown): ProcessQueryEntry | null {
  if (!item || typeof item !== "object") return null;
  const record = item as Record<string, unknown>;
  const rawPid = record.ProcessId ?? record.processId;
  const pid =
    typeof rawPid === "number"
      ? rawPid
      : typeof rawPid === "string" && isStrictNonNegativeInt(rawPid.trim())
        ? Number.parseInt(rawPid.trim(), 10)
        : NaN;

  if (!Number.isSafeInteger(pid) || pid < 0) return null;

  const rawName = record.Name ?? record.name;
  const rawExec = record.ExecutablePath ?? record.executablePath;
  const rawCmd = record.CommandLine ?? record.commandLine;
  const rawLockfile = record.LockfileContent ?? record.lockfileContent;

  const entry: ProcessQueryEntry = { processId: pid };
  if (typeof rawName === "string" && rawName.trim().length > 0) {
    entry.name = rawName.trim();
  }
  if (typeof rawExec === "string" && rawExec.trim().length > 0) {
    entry.executablePath = rawExec.trim();
  }
  if (typeof rawCmd === "string" && rawCmd.trim().length > 0) {
    entry.commandLine = rawCmd.trim();
  }
  if (typeof rawLockfile === "string" && rawLockfile.trim().length > 0) {
    entry.lockfileContent = rawLockfile;
  }
  return entry;
}

/**
 * Parses unified PowerShell discovery JSON output, supporting BOTH:
 * - Enriched `{ Processes, Lockfiles, LeagueRunning, AccessDenied }` payloads
 * - Legacy single object or array of `ProcessQueryEntry` objects
 */
export function parsePowerShellDiscoveryOutput(
  stdout: string
): PowerShellDiscoveryResult {
  const empty: PowerShellDiscoveryResult = {
    processes: [],
    lockfiles: [],
    leagueProcessRunning: false,
    accessDenied: false,
  };
  if (typeof stdout !== "string") return empty;
  const cleaned = stripBom(stdout).trim();
  if (!cleaned) return empty;

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return empty;
  }

  // Enriched unified payload
  if (
    parsed &&
    typeof parsed === "object" &&
    !Array.isArray(parsed) &&
    ("Processes" in parsed ||
      "processes" in parsed ||
      "Lockfiles" in parsed ||
      "lockfiles" in parsed ||
      "LeagueRunning" in parsed ||
      "leagueRunning" in parsed)
  ) {
    const rec = parsed as Record<string, unknown>;
    const rawProcs = rec.Processes ?? rec.processes;
    const procItems = Array.isArray(rawProcs)
      ? rawProcs
      : rawProcs && typeof rawProcs === "object"
        ? [rawProcs]
        : [];

    const processes: ProcessQueryEntry[] = [];
    for (const item of procItems) {
      const entry = parseProcessItem(item);
      if (entry) processes.push(entry);
    }

    const rawLockfiles = rec.Lockfiles ?? rec.lockfiles;
    const lfItems = Array.isArray(rawLockfiles)
      ? rawLockfiles
      : rawLockfiles && typeof rawLockfiles === "object"
        ? [rawLockfiles]
        : [];

    const lockfiles: LockfileReadEntry[] = [];
    for (const item of lfItems) {
      if (!item || typeof item !== "object") continue;
      const lr = item as Record<string, unknown>;
      const lfPath = lr.Path ?? lr.path;
      const lfContent = lr.Content ?? lr.content;
      if (
        typeof lfPath === "string" &&
        lfPath.trim().length > 0 &&
        typeof lfContent === "string" &&
        lfContent.trim().length > 0
      ) {
        lockfiles.push({ path: lfPath.trim(), content: lfContent });
      }
    }

    const leagueRunningRaw = rec.LeagueRunning ?? rec.leagueRunning;
    const accessDeniedRaw = rec.AccessDenied ?? rec.accessDenied;

    return {
      processes,
      lockfiles,
      leagueProcessRunning:
        Boolean(leagueRunningRaw) || processes.length > 0,
      accessDenied: Boolean(accessDeniedRaw),
    };
  }

  // Legacy array or single ProcessQueryEntry object
  const items: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
  const processes: ProcessQueryEntry[] = [];
  for (const item of items) {
    const entry = parseProcessItem(item);
    if (entry) processes.push(entry);
  }

  return {
    processes,
    lockfiles: [],
    leagueProcessRunning: processes.length > 0,
    accessDenied: false,
  };
}

/**
 * Parses JSON output from PowerShell `Get-CimInstance ... | ConvertTo-Json -Compress`.
 * Handles BOM/whitespace and PowerShell's quirk of emitting a single object vs array.
 */
export function parsePowerShellCimOutput(stdout: string): ProcessQueryEntry[] {
  return parsePowerShellDiscoveryOutput(stdout).processes;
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

function normalizeWindowsInstallPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return "";
  if (/^[A-Za-z]:[\\/]/.test(trimmed) || trimmed.includes("\\")) {
    const normalized = trimmed.replace(/\//g, "\\");
    // Strip trailing backslashes unless it's a bare drive root like "C:\"
    return /^[A-Za-z]:\\+$/.test(normalized)
      ? `${normalized.slice(0, 2)}\\`
      : normalized.replace(/\\+$/, "");
  }
  return trimmed.replace(/\/+$/, "") || "/";
}

/**
 * Extracts `product_install_full_path` from Riot Client's
 * `league_of_legends.live.product_settings.yaml`, normalizing `/` -> `\` on Windows paths.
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

    const normalized = normalizeWindowsInstallPath(value);
    return normalized || null;
  }

  return null;
}

/**
 * Extracts candidate League of Legends install directories from Riot Client's
 * `C:\ProgramData\Riot Games\RiotClientInstalls.json`.
 */
export function parseRiotClientInstallsJson(content: string): string[] {
  if (typeof content !== "string") return [];
  const cleaned = stripBom(content).trim();
  if (!cleaned) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return [];
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return [];
  }

  const record = parsed as Record<string, unknown>;
  const priorityLeagueDirs: string[] = [];
  const otherAssociatedDirs: string[] = [];
  const derivedParentDirs: string[] = [];

  const maybeAddDerivedFromRiotClientExe = (exePath: unknown) => {
    if (typeof exePath !== "string" || exePath.trim().length === 0) return;
    const norm = normalizeWindowsInstallPath(exePath);
    if (!norm) return;
    const rcDir = path.win32.dirname(norm);
    const parentDir = path.win32.dirname(rcDir);
    if (parentDir && parentDir !== rcDir) {
      derivedParentDirs.push(path.win32.join(parentDir, "League of Legends"));
    }
  };

  if (
    record.associated_client &&
    typeof record.associated_client === "object" &&
    !Array.isArray(record.associated_client)
  ) {
    for (const [clientPath, riotClientExe] of Object.entries(
      record.associated_client as Record<string, unknown>
    )) {
      const norm = normalizeWindowsInstallPath(clientPath);
      if (norm) {
        const lower = norm.toLowerCase();
        if (lower.includes("league") || lower.endsWith("\\lol")) {
          priorityLeagueDirs.push(norm);
        } else {
          otherAssociatedDirs.push(norm);
        }
      }
      maybeAddDerivedFromRiotClientExe(riotClientExe);
    }
  }

  for (const key of ["rc_default", "rc_live", "rc_beta", "rc_esports"]) {
    maybeAddDerivedFromRiotClientExe(record[key]);
  }

  if (
    record.patchlines &&
    typeof record.patchlines === "object" &&
    !Array.isArray(record.patchlines)
  ) {
    for (const val of Object.values(record.patchlines as Record<string, unknown>)) {
      maybeAddDerivedFromRiotClientExe(val);
    }
  }

  const seen = new Set<string>();
  const results: string[] = [];
  for (const dir of [
    ...priorityLeagueDirs,
    ...derivedParentDirs,
    ...otherAssociatedDirs,
  ]) {
    const key = dir.toLowerCase();
    if (!dir || seen.has(key)) continue;
    seen.add(key);
    results.push(dir);
  }

  return results;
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

async function tryReadLockfileResilient(
  lockfilePath: string,
  fsAdapter: FsAdapter,
  isDefaultFs: boolean
): Promise<LcuCredentials | null> {
  let exists = false;
  try {
    exists = fsAdapter.existsSync(lockfilePath);
  } catch {
    return null;
  }
  if (!exists) return null;

  try {
    const content = fsAdapter.readFileSync(lockfilePath, "utf8");
    return parseLockfileContent(content, lockfilePath);
  } catch {
    // On Windows under Bun, fs.readFileSync can fail with EBUSY/EPERM when LeagueClient.exe
    // holds a write lock; try Bun.file().text() as a zero-subprocess fallback if available.
    if (isDefaultFs) {
      const bunGlobal = (
        globalThis as unknown as {
          Bun?: { file?: (p: string) => { text: () => Promise<string> } };
        }
      ).Bun;
      if (bunGlobal && typeof bunGlobal.file === "function") {
        try {
          const content = await bunGlobal.file(lockfilePath).text();
          return parseLockfileContent(content, lockfilePath);
        } catch {
          // Will fall through to PowerShell shared-read
        }
      }
    }
    return null;
  }
}

async function pickFirstAliveCredential(
  candidates: LcuCredentials[],
  verifyPort: PortVerifier
): Promise<LcuCredentials | null> {
  const checkedPorts = new Map<number, boolean>();
  for (const creds of candidates) {
    let alive = checkedPorts.get(creds.port);
    if (alive === undefined) {
      try {
        alive = await verifyPort(creds.port);
      } catch {
        alive = false;
      }
      checkedPorts.set(creds.port, alive);
    }
    if (alive) {
      return creds;
    }
  }
  return null;
}

async function resolvePowerShellResultToCredentials(
  result: PowerShellDiscoveryResult,
  fsAdapter: FsAdapter,
  verifyPort: PortVerifier
): Promise<LcuCredentials | null> {
  const candidates: LcuCredentials[] = [];

  // Pass 1: Live CommandLine args (highest authority — carries live port & token)
  for (const entry of result.processes) {
    if (!entry.commandLine) continue;
    const fallbackDir = entry.executablePath
      ? path.win32.dirname(entry.executablePath)
      : undefined;
    const creds = parseLeagueUxCommandLine(
      entry.commandLine,
      entry.processId,
      "powershell",
      fallbackDir
    );
    if (creds) candidates.push(creds);
  }

  // Pass 2: Shared-read LockfileContent attached directly to running League processes
  for (const entry of result.processes) {
    if (!entry.lockfileContent) continue;
    const lockfilePath = entry.executablePath
      ? path.win32.join(path.win32.dirname(entry.executablePath), "lockfile")
      : undefined;
    const creds = parseLockfileContent(entry.lockfileContent, lockfilePath);
    if (creds) candidates.push(creds);
  }

  // Pass 3: Shared-read Lockfiles discovered across default path, Registry, RiotClientServices,
  // Start Menu shortcuts, metadata, and all mounted drives (works even when Vanguard hides process paths!)
  for (const lf of result.lockfiles) {
    const creds = parseLockfileContent(lf.content, lf.path);
    if (creds) candidates.push(creds);
  }

  // Pass 4: Adjacent lockfile read via fsAdapter for any process with ExecutablePath
  for (const entry of result.processes) {
    if (!entry.executablePath) continue;
    const lockfilePath = path.win32.join(
      path.win32.dirname(entry.executablePath),
      "lockfile"
    );
    const creds = tryReadLockfile(lockfilePath, fsAdapter);
    if (creds) candidates.push(creds);
  }

  return pickFirstAliveCredential(candidates, verifyPort);
}

async function resolveWmicEntriesToCredentials(
  entries: ProcessQueryEntry[],
  fsAdapter: FsAdapter,
  verifyPort: PortVerifier
): Promise<LcuCredentials | null> {
  const candidates: LcuCredentials[] = [];

  for (const entry of entries) {
    if (!entry.commandLine) continue;
    const fallbackDir = entry.executablePath
      ? path.win32.dirname(entry.executablePath)
      : undefined;
    const creds = parseLeagueUxCommandLine(
      entry.commandLine,
      entry.processId,
      "wmic",
      fallbackDir
    );
    if (creds) candidates.push(creds);
  }

  for (const entry of entries) {
    if (!entry.executablePath) continue;
    const lockfilePath = path.win32.join(
      path.win32.dirname(entry.executablePath),
      "lockfile"
    );
    const creds = tryReadLockfile(lockfilePath, fsAdapter);
    if (creds) candidates.push(creds);
  }

  return pickFirstAliveCredential(candidates, verifyPort);
}

function collectWindowsMetadataAndCustomLockfiles(
  options: DiscoveryOptions,
  fsAdapter: FsAdapter,
  env: Record<string, string | undefined>
): string[] {
  const candidates: string[] = [];

  if (options.customInstallDir && options.customInstallDir.trim().length > 0) {
    const normalizedCustom = normalizeWindowsInstallPath(options.customInstallDir);
    if (normalizedCustom) {
      candidates.push(path.win32.join(normalizedCustom, "lockfile"));
    }
  }

  const programData =
    env.PROGRAMDATA || env.ProgramData || "C:\\ProgramData";

  // Riot Client product_settings.yaml for live, PBE, and any regional patchlines
  const metadataRoot = path.win32.join(programData, "Riot Games", "Metadata");
  const knownProductDirs = ["league_of_legends.live", "league_of_legends.pbe"];
  const discoveredProductDirs = [...knownProductDirs];

  if (typeof fsAdapter.readdirSync === "function") {
    try {
      if (fsAdapter.existsSync(metadataRoot)) {
        for (const entry of fsAdapter.readdirSync(metadataRoot)) {
          if (
            entry.toLowerCase().startsWith("league_of_legends") &&
            !discoveredProductDirs.some(
              (d) => d.toLowerCase() === entry.toLowerCase()
            )
          ) {
            discoveredProductDirs.push(entry);
          }
        }
      }
    } catch {
      // Ignore unreadable Metadata directory
    }
  }

  for (const productDir of discoveredProductDirs) {
    const productSettingsPath = path.win32.join(
      metadataRoot,
      productDir,
      `${productDir}.product_settings.yaml`
    );
    try {
      if (fsAdapter.existsSync(productSettingsPath)) {
        const yamlContent = fsAdapter.readFileSync(productSettingsPath, "utf8");
        const installPath = parseRiotProductSettingsYaml(yamlContent);
        if (installPath) {
          candidates.push(path.win32.join(installPath, "lockfile"));
        }
      }
    } catch {
      // Ignore unreadable Riot metadata file and continue
    }
  }

  // Riot Client RiotClientInstalls.json
  const installsJsonPath = path.win32.join(
    programData,
    "Riot Games",
    "RiotClientInstalls.json"
  );
  try {
    if (fsAdapter.existsSync(installsJsonPath)) {
      const jsonContent = fsAdapter.readFileSync(installsJsonPath, "utf8");
      const dirs = parseRiotClientInstallsJson(jsonContent);
      for (const dir of dirs) {
        candidates.push(path.win32.join(dir, "lockfile"));
      }
    }
  } catch {
    // Ignore unreadable RiotClientInstalls.json and continue
  }

  return candidates;
}

function collectWindowsFastLockfileCandidates(
  options: DiscoveryOptions,
  fsAdapter: FsAdapter,
  env: Record<string, string | undefined>
): { allCandidates: string[]; seedCandidates: string[] } {
  const priorityCandidates = collectWindowsMetadataAndCustomLockfiles(
    options,
    fsAdapter,
    env
  );

  // Include any custom install dirs previously learned from Registry/process scans
  const cachedLockfiles: string[] = [];
  if (!options.fsAdapter) {
    for (const dir of cachedWindowsDiscoveredDirs) {
      cachedLockfiles.push(path.win32.join(dir, "lockfile"));
    }
  }

  // Seed list for PowerShell stays compact while guaranteeing custom, metadata & C: default path
  const seedRaw = [
    ...priorityCandidates,
    ...cachedLockfiles,
    "C:\\Riot Games\\League of Legends\\lockfile",
  ];

  const allRaw: string[] = [
    ...priorityCandidates,
    ...cachedLockfiles,
    ...WINDOWS_FALLBACK_LOCKFILES,
  ];

  // Expand to additional mounted drives H:-Z: whenever their root exists
  for (const drive of WINDOWS_EXTRA_DRIVES) {
    let driveExists = false;
    try {
      driveExists = fsAdapter.existsSync(`${drive}\\`);
    } catch {
      driveExists = false;
    }
    if (!driveExists) continue;
    for (const subpath of WINDOWS_FALLBACK_SUBPATHS) {
      allRaw.push(`${drive}${subpath}`);
    }
  }

  const dedupe = (items: string[]): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of items) {
      const key = item.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
    return out;
  };

  return {
    allCandidates: dedupe(allRaw),
    seedCandidates: dedupe(seedRaw),
  };
}

function resolvePortVerifier(options: DiscoveryOptions): PortVerifier {
  if (options.verifyPort) {
    return options.verifyPort;
  }
  // When unit tests supply mocked fsAdapter/commandRunner or target a single explicit lockfile,
  // skip live TCP socket probing unless options.verifyPort is explicitly provided.
  if (
    options.fsAdapter ||
    options.commandRunner ||
    (options.customLockfilePath && options.customLockfilePath.trim().length > 0)
  ) {
    return async () => true;
  }
  return defaultVerifyPort;
}

async function runWindowsPowerShellDiscovery(
  commandRunner: CommandRunner,
  script: string,
  env: Record<string, string | undefined>,
  isDefaultRunner: boolean
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const psArgs = [
    "-NoLogo",
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
    "-Command",
    script,
  ];

  const primary = await commandRunner("powershell.exe", psArgs);
  if (primary.exitCode === 0 && primary.stdout.trim().length > 0) {
    return primary;
  }

  // Only try alternative PowerShell paths if primary failed to spawn or errored out
  const shouldFallbackExe =
    primary.exitCode !== 0 &&
    (isDefaultRunner || /ENOENT|not recognized|not found/i.test(primary.stderr));

  if (!shouldFallbackExe) {
    return primary;
  }

  const systemRoot = env.SystemRoot || env.WINDIR || "C:\\Windows";
  const fullWinPsPath = path.win32.join(
    systemRoot,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe"
  );

  for (const fallbackBin of [fullWinPsPath, "pwsh.exe"]) {
    const res = await commandRunner(fallbackBin, psArgs);
    if (res.exitCode === 0 && res.stdout.trim().length > 0) {
      return res;
    }
  }

  return primary;
}

async function checkLeagueRunningViaTasklist(
  commandRunner: CommandRunner
): Promise<boolean | null> {
  const res = await commandRunner("tasklist.exe", [
    "/NH",
    "/FO",
    "CSV",
    "/FI",
    "IMAGENAME eq LeagueClient*",
  ]);
  if (res.exitCode !== 0) {
    return null;
  }
  return res.stdout.toLowerCase().includes("leagueclient");
}

/**
 * Discovers running League of Legends LCU credentials along with actionable diagnostics
 * (e.g., whether League is currently starting up or blocked by Admin UAC permissions).
 */
export async function discoverLcuDiagnostics(
  options: DiscoveryOptions = {}
): Promise<DiscoveryDiagnostics> {
  const platform = options.platform ?? process.platform;
  const fsAdapter = options.fsAdapter ?? defaultFsAdapter;
  const isDefaultFs = !options.fsAdapter;
  const commandRunner = options.commandRunner ?? defaultCommandRunner;
  const isDefaultRunner = !options.commandRunner;
  const env = options.env ?? process.env;
  const verifyPort = resolvePortVerifier(options);

  // 0. Explicit lockfile override (e.g. Mock LCU or --lockfile CLI flag)
  if (options.customLockfilePath && options.customLockfilePath.trim().length > 0) {
    const creds = await tryReadLockfileResilient(
      options.customLockfilePath,
      fsAdapter,
      isDefaultFs
    );
    if (creds && (await verifyPort(creds.port))) {
      return {
        credentials: creds,
        leagueProcessRunning: true,
        accessDenied: false,
        hint: null,
      };
    }
    return {
      credentials: null,
      leagueProcessRunning: false,
      accessDenied: false,
      hint: null,
    };
  }

  if (platform === "win32") {
    // 1. Fast lockfile discovery FIRST (<5ms when readable & port is alive)
    const { allCandidates, seedCandidates } = collectWindowsFastLockfileCandidates(
      options,
      fsAdapter,
      env
    );
    let sawUnboundLockfile = false;
    for (const lockfilePath of allCandidates) {
      const creds = await tryReadLockfileResilient(
        lockfilePath,
        fsAdapter,
        isDefaultFs
      );
      if (creds) {
        if (await verifyPort(creds.port)) {
          if (isDefaultFs && creds.installDir) {
            cachedWindowsDiscoveredDirs.add(creds.installDir);
          }
          return {
            credentials: creds,
            leagueProcessRunning: true,
            accessDenied: false,
            hint: null,
          };
        }
        sawUnboundLockfile = true;
      }
    }

    // 1.5. Fast idle gate on real Windows (~20ms via native tasklist.exe):
    //      After initial warmup, avoid spawning PowerShell every 1.5s while League is closed.
    if (isDefaultRunner && windowsWarmupCompleted) {
      const tasklistHasLeague = await checkLeagueRunningViaTasklist(commandRunner);
      if (tasklistHasLeague === false) {
        return {
          credentials: null,
          leagueProcessRunning: false,
          accessDenied: false,
          hint: null,
        };
      }
    }

    // 2. Unified Windows PowerShell discovery:
    //    - Process CIM + Get-Process (LeagueClientUx, LeagueClient, LeagueClientUxRender, RiotClientServices)
    //    - Windows Registry Uninstall & Riot Games keys
    //    - All mounted filesystem drives
    //    - Shared-read FileShare.ReadWrite|Delete + Get-Content fallback on ALL candidate lockfiles
    const psScript = buildUnifiedPowerShellScript(seedCandidates);
    const psResult = await runWindowsPowerShellDiscovery(
      commandRunner,
      psScript,
      env,
      isDefaultRunner
    );

    if (isDefaultRunner) {
      windowsWarmupCompleted = true;
    }

    let leagueProcessRunning = false;
    let accessDenied = false;
    const psSucceeded = psResult.exitCode === 0;

    if (psSucceeded && psResult.stdout.trim().length > 0) {
      const parsed = parsePowerShellDiscoveryOutput(psResult.stdout);
      leagueProcessRunning = parsed.leagueProcessRunning;
      accessDenied = parsed.accessDenied;

      if (isDefaultFs) {
        for (const lf of parsed.lockfiles) {
          const dir = getDirname(lf.path);
          if (dir) cachedWindowsDiscoveredDirs.add(dir);
        }
        for (const proc of parsed.processes) {
          if (proc.executablePath) {
            const dir = getDirname(proc.executablePath);
            if (dir) cachedWindowsDiscoveredDirs.add(dir);
          }
        }
      }

      const creds = await resolvePowerShellResultToCredentials(
        parsed,
        fsAdapter,
        verifyPort
      );
      if (creds) {
        if (isDefaultFs && creds.installDir) {
          cachedWindowsDiscoveredDirs.add(creds.installDir);
        }
        return {
          credentials: creds,
          leagueProcessRunning: true,
          accessDenied: false,
          hint: null,
        };
      }
    }

    // 3. WMIC fallback ONLY when PowerShell itself failed (never on healthy empty PowerShell results)
    if (!psSucceeded) {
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
        if (entries.length > 0) {
          leagueProcessRunning = true;
        }
        const creds = await resolveWmicEntriesToCredentials(
          entries,
          fsAdapter,
          verifyPort
        );
        if (creds) {
          return {
            credentials: creds,
            leagueProcessRunning: true,
            accessDenied: false,
            hint: null,
          };
        }
      }
    }

    let hint: string | null = null;
    if (accessDenied && leagueProcessRunning) {
      hint =
        "League is running as Administrator — please run RiftLink as Administrator";
    } else if (leagueProcessRunning) {
      hint = "League of Legends detected — starting up...";
    }

    return {
      credentials: null,
      leagueProcessRunning,
      accessDenied,
      hint,
    };
  }

  // macOS & Linux support (local dev / testing)
  if (options.customInstallDir && options.customInstallDir.trim().length > 0) {
    const customLockfile = path.posix.join(
      options.customInstallDir.trim(),
      "lockfile"
    );
    const creds = tryReadLockfile(customLockfile, fsAdapter);
    if (creds && (await verifyPort(creds.port))) {
      return {
        credentials: creds,
        leagueProcessRunning: true,
        accessDenied: false,
        hint: null,
      };
    }
  }

  const psArgs =
    platform === "darwin"
      ? ["-A", "-ww", "-o", "pid=,command="]
      : ["-eo", "pid=,args="];
  const psOutput = await commandRunner("ps", psArgs);

  let nonWinLeagueRunning = false;
  if (psOutput.exitCode === 0 && psOutput.stdout.trim().length > 0) {
    const lines = psOutput.stdout.split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.includes("LeagueClientUx")) continue;
      nonWinLeagueRunning = true;
      const match = /^(\d+)\s+(.+)$/.exec(line);
      if (!match) continue;
      const pid = Number.parseInt(match[1], 10);
      const cmdLine = match[2];
      const creds = parseLeagueUxCommandLine(cmdLine, pid, "ps");
      if (creds && (await verifyPort(creds.port))) {
        return {
          credentials: creds,
          leagueProcessRunning: true,
          accessDenied: false,
          hint: null,
        };
      }
    }
  }

  if (platform === "darwin") {
    const macCreds = tryReadLockfile(MACOS_FALLBACK_LOCKFILE, fsAdapter);
    if (macCreds && (await verifyPort(macCreds.port))) {
      return {
        credentials: macCreds,
        leagueProcessRunning: true,
        accessDenied: false,
        hint: null,
      };
    }
  }

  return {
    credentials: null,
    leagueProcessRunning: nonWinLeagueRunning,
    accessDenied: false,
    hint: nonWinLeagueRunning
      ? "League of Legends detected — starting up..."
      : null,
  };
}

/**
 * Discovers running League of Legends LCU credentials on Windows (primary),
 * macOS, and Linux (dev/testing).
 */
export async function discoverLcuCredentials(
  options: DiscoveryOptions = {}
): Promise<LcuCredentials | null> {
  const diag = await discoverLcuDiagnostics(options);
  return diag.credentials;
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
 * - `"poll"` (`DiscoveryDiagnostics`) after every completed poll cycle
 */
export class LcuDiscoveryWatcher extends EventEmitter {
  private options: DiscoveryOptions;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly fsWatchers = new Map<string, fs.FSWatcher>();
  private readonly burstTimers = new Set<ReturnType<typeof setTimeout>>();
  private current: LcuCredentials | null = null;
  private lastDiagnostics: DiscoveryDiagnostics = {
    credentials: null,
    leagueProcessRunning: false,
    accessDenied: false,
    hint: null,
  };
  private running = false;
  private polling = false;
  private pollStartedAt = 0;

  constructor(options: DiscoveryOptions = {}) {
    super();
    this.options = { ...options };
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.refreshDirectoryWatchers();
    void this.pollOnce();
    const interval = this.options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.timer = setInterval(() => {
      this.refreshDirectoryWatchers();
      void this.pollOnce();
    }, interval);
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.clearBurstTimers();
    this.closeDirectoryWatchers();
  }

  private clearBurstTimers(): void {
    for (const t of this.burstTimers) {
      clearTimeout(t);
    }
    this.burstTimers.clear();
  }

  private closeDirectoryWatchers(): void {
    for (const watcher of this.fsWatchers.values()) {
      try {
        watcher.close();
      } catch {
        // Ignore close errors
      }
    }
    this.fsWatchers.clear();
  }

  private scheduleFsTriggerBurst(): void {
    if (!this.running) return;
    // Debounce burst checks: lockfile is created empty at t=0, populated by ~100ms,
    // and LCU TCP port typically binds within ~650ms–1600ms.
    this.clearBurstTimers();
    for (const delayMs of [100, 650, 1600]) {
      const t = setTimeout(() => {
        this.burstTimers.delete(t);
        if (this.running) {
          void this.pollOnce();
        }
      }, delayMs);
      t.unref?.();
      this.burstTimers.add(t);
    }
  }

  private collectWatchableDirs(): string[] {
    if (this.options.fsAdapter) {
      return [];
    }
    const platform = this.options.platform ?? process.platform;
    const env = this.options.env ?? process.env;
    const dirs: string[] = [];

    if (
      this.options.customLockfilePath &&
      this.options.customLockfilePath.trim().length > 0
    ) {
      dirs.push(getDirname(this.options.customLockfilePath.trim()));
    } else if (platform === "win32") {
      const { allCandidates } = collectWindowsFastLockfileCandidates(
        this.options,
        defaultFsAdapter,
        env
      );
      for (const candidate of allCandidates) {
        dirs.push(getDirname(candidate));
      }
    } else {
      if (
        this.options.customInstallDir &&
        this.options.customInstallDir.trim().length > 0
      ) {
        dirs.push(this.options.customInstallDir.trim());
      }
      if (platform === "darwin") {
        dirs.push(getDirname(MACOS_FALLBACK_LOCKFILE));
      }
    }

    const uniqueExisting: string[] = [];
    const seen = new Set<string>();
    for (const dir of dirs) {
      if (!dir) continue;
      const key = platform === "win32" ? dir.toLowerCase() : dir;
      if (seen.has(key)) continue;
      seen.add(key);
      try {
        if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
          uniqueExisting.push(dir);
        }
      } catch {
        // Ignore inaccessible candidate directory
      }
    }
    return uniqueExisting;
  }

  private refreshDirectoryWatchers(): void {
    if (!this.running || this.options.fsAdapter) return;
    const targetDirs = this.collectWatchableDirs();
    const platform = this.options.platform ?? process.platform;
    const targetKeys = new Set(
      targetDirs.map((d) => (platform === "win32" ? d.toLowerCase() : d))
    );

    // Close watchers for directories no longer targeted
    for (const [key, watcher] of this.fsWatchers.entries()) {
      if (!targetKeys.has(key)) {
        try {
          watcher.close();
        } catch {
          // Ignore
        }
        this.fsWatchers.delete(key);
      }
    }

    // Attach lightweight fs.watch to each existing League install directory
    for (const dir of targetDirs) {
      const key = platform === "win32" ? dir.toLowerCase() : dir;
      if (this.fsWatchers.has(key)) continue;
      try {
        const watcher = fs.watch(
          dir,
          { persistent: false },
          (_eventType, filename) => {
            if (!this.running) return;
            const name =
              typeof filename === "string" ? filename.toLowerCase() : "";
            if (!name || name === "lockfile" || name.includes("lockfile")) {
              this.scheduleFsTriggerBurst();
            }
          }
        );
        watcher.on("error", () => {
          try {
            watcher.close();
          } catch {
            // Ignore
          }
          this.fsWatchers.delete(key);
        });
        this.fsWatchers.set(key, watcher);
      } catch {
        // Ignore directories that cannot be watched on this OS/filesystem
      }
    }
  }

  setCustomInstallDir(dir?: string): void {
    this.options = {
      ...this.options,
      customInstallDir: dir && dir.trim().length > 0 ? dir.trim() : undefined,
    };
    if (this.running) {
      this.refreshDirectoryWatchers();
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
      this.refreshDirectoryWatchers();
      void this.pollOnce();
    }
  }

  getCurrent(): LcuCredentials | null {
    return this.current ? { ...this.current } : null;
  }

  getLastDiagnostics(): DiscoveryDiagnostics {
    return {
      ...this.lastDiagnostics,
      credentials: this.lastDiagnostics.credentials
        ? { ...this.lastDiagnostics.credentials }
        : null,
    };
  }

  clearCurrent(): void {
    this.current = null;
  }

  async pollOnce(): Promise<LcuCredentials | null> {
    if (this.polling) {
      // Watchdog: never stay permanently stuck even if a custom runner stalls
      if (Date.now() - this.pollStartedAt < MAX_POLL_DURATION_MS) {
        return this.getCurrent();
      }
    }
    this.polling = true;
    this.pollStartedAt = Date.now();
    try {
      const diagnostics = await discoverLcuDiagnostics(this.options);
      this.lastDiagnostics = diagnostics;
      const discovered = diagnostics.credentials;
      const previous = this.current;

      if (discovered && !areCredentialsEqual(previous, discovered)) {
        this.current = discovered;
        this.emit("found", { ...discovered });
      } else if (!discovered && previous !== null) {
        this.current = null;
        this.emit("lost");
      }

      this.emit("poll", this.getLastDiagnostics());

      return this.getCurrent();
    } finally {
      this.polling = false;
    }
  }
}
