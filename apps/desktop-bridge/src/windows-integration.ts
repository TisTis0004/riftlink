import { execFile, spawn, type ChildProcess } from "node:child_process";
import type { CommandRunner } from "./discovery.js";

export const WINDOWS_RUN_REGISTRY_KEY =
  "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
export const WINDOWS_RUN_VALUE_NAME = "RiftLink";
export const WINDOWS_FIREWALL_RULE_NAME = "RiftLink Desktop Bridge";

const REG_COMMAND_TIMEOUT_MS = 8_000;

const defaultRegCommandRunner: CommandRunner = (command, args) => {
  return new Promise((resolve) => {
    try {
      execFile(
        command,
        args,
        {
          windowsHide: true,
          timeout: REG_COMMAND_TIMEOUT_MS,
          encoding: "utf8",
        },
        (error, stdout, stderr) => {
          if (error) {
            const exitCode = typeof error.code === "number" ? error.code : 1;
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

export interface SetWindowsStartupOptions {
  exePath?: string;
  platform?: NodeJS.Platform;
  commandRunner?: CommandRunner;
}

export interface SetWindowsStartupResult {
  ok: boolean;
  applied: boolean;
  error?: string;
}

/**
 * Adds or removes RiftLink from the current user's Windows Startup registry key
 * (`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`) launching with `--minimized`.
 * Safe no-op (`{ ok: true, applied: false }`) on non-Windows platforms.
 */
export async function setWindowsStartupRegistry(
  enabled: boolean,
  options: SetWindowsStartupOptions = {}
): Promise<SetWindowsStartupResult> {
  const platform = options.platform ?? process.platform;
  if (platform !== "win32") {
    return { ok: true, applied: false };
  }

  const commandRunner = options.commandRunner ?? defaultRegCommandRunner;
  const exePath = (options.exePath ?? process.execPath).trim();

  if (enabled) {
    if (!exePath) {
      return {
        ok: false,
        applied: false,
        error: "Cannot register Windows startup entry: executable path is empty",
      };
    }

    const commandValue = `"${exePath}" --minimized`;
    const res = await commandRunner("reg.exe", [
      "add",
      WINDOWS_RUN_REGISTRY_KEY,
      "/v",
      WINDOWS_RUN_VALUE_NAME,
      "/t",
      "REG_SZ",
      "/d",
      commandValue,
      "/f",
    ]);

    if (res.exitCode === 0) {
      return { ok: true, applied: true };
    }

    return {
      ok: false,
      applied: false,
      error:
        res.stderr.trim() ||
        res.stdout.trim() ||
        "Failed to add Windows startup registry entry",
    };
  }

  const res = await commandRunner("reg.exe", [
    "delete",
    WINDOWS_RUN_REGISTRY_KEY,
    "/v",
    WINDOWS_RUN_VALUE_NAME,
    "/f",
  ]);

  if (res.exitCode === 0) {
    return { ok: true, applied: true };
  }

  const combined = `${res.stderr}\n${res.stdout}`.toLowerCase();
  if (
    combined.includes("unable to find") ||
    combined.includes("cannot find") ||
    combined.includes("not found")
  ) {
    return { ok: true, applied: true };
  }

  return {
    ok: false,
    applied: false,
    error:
      res.stderr.trim() ||
      res.stdout.trim() ||
      "Failed to delete Windows startup registry entry",
  };
}

const WINDOWS_TRAY_SCRIPT = [
  "Add-Type -AssemblyName System.Windows.Forms;",
  "Add-Type -AssemblyName System.Drawing;",
  "$url = $env:RIFTLINK_DASHBOARD_URL;",
  "$icon = [System.Drawing.SystemIcons]::Application;",
  "try { $exe = $env:RIFTLINK_EXE_PATH; if ($exe -and (Test-Path -LiteralPath $exe)) { $extracted = [System.Drawing.Icon]::ExtractAssociatedIcon($exe); if ($extracted) { $icon = $extracted } } } catch {};",
  "$notify = New-Object System.Windows.Forms.NotifyIcon;",
  "$notify.Icon = $icon;",
  "$notify.Text = 'RiftLink';",
  "$notify.Visible = $true;",
  "$menu = New-Object System.Windows.Forms.ContextMenuStrip;",
  "$openItem = $menu.Items.Add('Open RiftLink');",
  "$openItem.Add_Click({ if ($url) { try { Start-Process $url } catch {} } });",
  "$quitItem = $menu.Items.Add('Quit RiftLink');",
  "$quitItem.Add_Click({ $notify.Visible = $false; $notify.Dispose(); [Console]::Out.WriteLine('QUIT'); [Console]::Out.Flush(); [System.Windows.Forms.Application]::Exit() });",
  "$notify.ContextMenuStrip = $menu;",
  "$notify.Add_DoubleClick({ if ($url) { try { Start-Process $url } catch {} } });",
  "[System.Windows.Forms.Application]::Run();",
].join(" ");

export interface WindowsSystemTrayOptions {
  dashboardUrl: string;
  onQuit?: () => void;
  platform?: NodeJS.Platform;
  exePath?: string;
  spawnFn?: typeof spawn;
}

export interface WindowsSystemTrayHandle {
  stop: () => void;
}

/**
 * Starts a lightweight hidden Windows System Tray (`NotifyIcon`) with
 * "Open RiftLink" and "Quit RiftLink" context menu items.
 * Safe no-op on Linux/macOS.
 */
export function startWindowsSystemTray(
  options: WindowsSystemTrayOptions
): WindowsSystemTrayHandle {
  const platform = options.platform ?? process.platform;
  if (platform !== "win32") {
    return { stop: () => {} };
  }

  const spawnImpl = options.spawnFn ?? spawn;
  let child: ChildProcess | null = null;
  let stopped = false;

  try {
    child = spawnImpl(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-STA",
        "-WindowStyle",
        "Hidden",
        "-Command",
        WINDOWS_TRAY_SCRIPT,
      ],
      {
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
        env: {
          ...process.env,
          RIFTLINK_DASHBOARD_URL: options.dashboardUrl,
          RIFTLINK_EXE_PATH: options.exePath ?? process.execPath,
        },
      }
    );

    let buffer = "";
    child.stdout?.on("data", (chunk: Buffer | string) => {
      buffer += typeof chunk === "string" ? chunk : chunk.toString("utf8");
      if (buffer.includes("QUIT")) {
        buffer = "";
        if (!stopped) {
          stopped = true;
          options.onQuit?.();
        }
      }
    });

    child.on("error", () => {
      // Non-fatal if PowerShell / WinForms is unavailable
    });
  } catch {
    return { stop: () => {} };
  }

  return {
    stop: () => {
      if (stopped && !child) return;
      stopped = true;
      if (child) {
        const proc = child;
        child = null;
        try {
          if (!proc.killed) {
            proc.kill();
          }
        } catch {
          // Ignore kill errors during shutdown
        }
      }
    },
  };
}

export interface WindowsFirewallOptions {
  port?: number;
  exePath?: string;
  platform?: NodeJS.Platform;
  commandRunner?: CommandRunner;
}

export interface EnsureWindowsFirewallResult {
  ok: boolean;
  allowed: boolean;
  alreadyAllowed?: boolean;
  error?: string;
}

/**
 * Unprivileged check for whether an inbound Windows Defender Firewall allow rule
 * exists for RiftLink (`WINDOWS_FIREWALL_RULE_NAME`).
 * Returns `null` on non-Windows platforms.
 */
export async function checkWindowsFirewallRule(
  options: WindowsFirewallOptions = {}
): Promise<boolean | null> {
  const platform = options.platform ?? process.platform;
  if (platform !== "win32") {
    return null;
  }

  const commandRunner = options.commandRunner ?? defaultRegCommandRunner;
  const res = await commandRunner("netsh.exe", [
    "advfirewall",
    "firewall",
    "show",
    "rule",
    `name=${WINDOWS_FIREWALL_RULE_NAME}`,
  ]);
  return res.exitCode === 0;
}

/**
 * Ensures Windows Defender Firewall allows inbound TCP connections to RiftLink
 * across Private, Public, and Domain profiles (single UAC prompt if not yet allowed).
 * Safe no-op on non-Windows platforms.
 */
export async function ensureWindowsFirewallRule(
  options: WindowsFirewallOptions = {}
): Promise<EnsureWindowsFirewallResult> {
  const platform = options.platform ?? process.platform;
  if (platform !== "win32") {
    return { ok: true, allowed: true, alreadyAllowed: true };
  }

  const commandRunner = options.commandRunner ?? defaultRegCommandRunner;
  const existing = await checkWindowsFirewallRule({ platform, commandRunner });
  if (existing === true) {
    return { ok: true, allowed: true, alreadyAllowed: true };
  }

  const port =
    typeof options.port === "number" &&
    Number.isInteger(options.port) &&
    options.port > 0 &&
    options.port <= 65535
      ? options.port
      : 47820;
  const exePath = (options.exePath ?? process.execPath).trim();
  const safeRule = WINDOWS_FIREWALL_RULE_NAME.replace(/"/g, "");
  const safeExe = exePath.replace(/"/g, "");

  const cmdSteps = [
    `netsh advfirewall firewall delete rule name="${safeRule}" >nul 2>&1`,
    `netsh advfirewall firewall add rule name="${safeRule}" dir=in action=allow protocol=TCP localport=${port} enable=yes profile=any`,
  ];
  if (safeExe.length > 0) {
    cmdSteps.push(
      `netsh advfirewall firewall add rule name="${safeRule}" dir=in action=allow program="${safeExe}" enable=yes profile=any`
    );
  }

  const cmdArg = `/c ${cmdSteps.join(" & ")}`;
  const psEscaped = cmdArg.replace(/'/g, "''");
  const psScript = `Start-Process -FilePath 'cmd.exe' -ArgumentList '${psEscaped}' -Verb RunAs -WindowStyle Hidden -Wait`;

  const res = await commandRunner("powershell.exe", [
    "-NoLogo",
    "-NoProfile",
    "-NonInteractive",
    "-WindowStyle",
    "Hidden",
    "-Command",
    psScript,
  ]);

  if (res.exitCode !== 0) {
    return {
      ok: false,
      allowed: false,
      error:
        res.stderr.trim() ||
        res.stdout.trim() ||
        "Windows Firewall permission was cancelled or failed",
    };
  }

  const verified = await checkWindowsFirewallRule({ platform, commandRunner });
  return {
    ok: verified === true,
    allowed: verified === true,
    ...(verified !== true
      ? { error: "Could not confirm Windows Firewall rule was added" }
      : {}),
  };
}
