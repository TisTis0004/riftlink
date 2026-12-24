import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DesktopBridge,
  loadBridgeConfig,
} from "../src/bridge-core.js";
import type { BridgeStatusSummary } from "../src/dashboard-ui.js";
import type { CommandRunner } from "../src/discovery.js";
import { parseCliArgs } from "../src/index.js";
import { MockLcuServer } from "../src/mock-lcu.js";
import {
  WINDOWS_FIREWALL_RULE_NAME,
  WINDOWS_RUN_REGISTRY_KEY,
  WINDOWS_RUN_VALUE_NAME,
  checkWindowsFirewallRule,
  ensureWindowsFirewallRule,
  setWindowsStartupRegistry,
  startWindowsSystemTray,
} from "../src/windows-integration.js";

describe("Windows Startup Registry & System Tray Integration", () => {
  const tempDirs: string[] = [];
  let bridge: DesktopBridge | null = null;
  let mockLcu: MockLcuServer | null = null;

  afterEach(async () => {
    if (bridge) {
      await bridge.stop();
      bridge = null;
    }
    if (mockLcu) {
      await mockLcu.stop();
      mockLcu = null;
    }
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it("invokes reg.exe add with quoted exePath --minimized when enabling Windows startup", async () => {
    const calls: Array<{ command: string; args: string[] }> = [];
    const runner: CommandRunner = vi.fn(async (command, args) => {
      calls.push({ command, args });
      return { stdout: "The operation completed successfully.", stderr: "", exitCode: 0 };
    });

    const result = await setWindowsStartupRegistry(true, {
      platform: "win32",
      exePath: "C:\\Program Files\\RiftLink\\RiftLink.exe",
      commandRunner: runner,
    });

    expect(result).toEqual({ ok: true, applied: true });
    expect(calls).toEqual([
      {
        command: "reg.exe",
        args: [
          "add",
          WINDOWS_RUN_REGISTRY_KEY,
          "/v",
          WINDOWS_RUN_VALUE_NAME,
          "/t",
          "REG_SZ",
          "/d",
          '"C:\\Program Files\\RiftLink\\RiftLink.exe" --minimized',
          "/f",
        ],
      },
    ]);
  });

  it("invokes reg.exe delete when disabling Windows startup and tolerates already-absent entry", async () => {
    const calls: Array<{ command: string; args: string[] }> = [];
    const runner: CommandRunner = vi.fn(async (command, args) => {
      calls.push({ command, args });
      return {
        stdout: "",
        stderr:
          "ERROR: The system was unable to find the specified registry key or value.",
        exitCode: 1,
      };
    });

    const result = await setWindowsStartupRegistry(false, {
      platform: "win32",
      commandRunner: runner,
    });

    expect(result).toEqual({ ok: true, applied: true });
    expect(calls).toEqual([
      {
        command: "reg.exe",
        args: [
          "delete",
          WINDOWS_RUN_REGISTRY_KEY,
          "/v",
          WINDOWS_RUN_VALUE_NAME,
          "/f",
        ],
      },
    ]);
  });

  it("returns safe no-op on non-Windows platforms for registry and system tray", async () => {
    const runner: CommandRunner = vi.fn(async () => ({
      stdout: "",
      stderr: "",
      exitCode: 0,
    }));

    const regResult = await setWindowsStartupRegistry(true, {
      platform: "linux",
      commandRunner: runner,
    });
    expect(regResult).toEqual({ ok: true, applied: false });
    expect(runner).not.toHaveBeenCalled();

    const tray = startWindowsSystemTray({
      dashboardUrl: "http://127.0.0.1:47820",
      platform: "linux",
    });
    expect(() => tray.stop()).not.toThrow();
  });

  it("spawns hidden PowerShell tray icon on win32, handles QUIT menu click, and kills on stop()", () => {
    const fakeChild = new EventEmitter() as EventEmitter & {
      stdout: EventEmitter;
      killed: boolean;
      kill: ReturnType<typeof vi.fn>;
    };
    fakeChild.stdout = new EventEmitter();
    fakeChild.killed = false;
    fakeChild.kill = vi.fn(() => {
      fakeChild.killed = true;
      return true;
    });

    const spawnCalls: Array<{ cmd: string; args: readonly string[]; env?: NodeJS.ProcessEnv }> = [];
    const onQuit = vi.fn();

    const tray = startWindowsSystemTray({
      dashboardUrl: "http://127.0.0.1:47820",
      platform: "win32",
      onQuit,
      spawnFn: ((cmd: string, args: readonly string[], opts?: { env?: NodeJS.ProcessEnv }) => {
        spawnCalls.push({ cmd, args, env: opts?.env });
        return fakeChild as unknown as ChildProcess;
      }) as unknown as typeof import("node:child_process").spawn,
    });

    expect(spawnCalls).toHaveLength(1);
    expect(spawnCalls[0].cmd).toBe("powershell.exe");
    expect(spawnCalls[0].args).toContain("-STA");
    expect(spawnCalls[0].env?.RIFTLINK_DASHBOARD_URL).toBe("http://127.0.0.1:47820");

    fakeChild.stdout.emit("data", Buffer.from("QUIT\r\n"));
    expect(onQuit).toHaveBeenCalledTimes(1);

    tray.stop();
    expect(fakeChild.kill).toHaveBeenCalledTimes(1);
  });

  it("persists firstRunCompleted, runOnWindowsStartup, and autoOpenWithLeague via POST /api/settings/desktop-integration", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "riftlink-cfg-"));
    tempDirs.push(tmpDir);
    const configPath = path.join(tmpDir, "config.json");

    const startupCalls: boolean[] = [];
    bridge = new DesktopBridge({
      bridgeName: "StartupPersistPC",
      lanPort: 0,
      mockLcu: true,
      enableTunnel: false,
      configPath,
      startupRegistrySetter: async (enabled) => {
        startupCalls.push(enabled);
        return { ok: true, applied: true };
      },
    });
    await bridge.start();

    const dashUrl = bridge.getDashboardUrl();

    // Defaults: firstRunCompleted=false, runOnWindowsStartup=false, autoOpenWithLeague=true
    const initialStatus = bridge.getStatus();
    expect(initialStatus.firstRunCompleted).toBe(false);
    expect(initialStatus.runOnWindowsStartup).toBe(false);
    expect(initialStatus.autoOpenWithLeague).toBe(true);
    expect(initialStatus.desktopIntegration).toEqual({
      firstRunCompleted: false,
      runOnWindowsStartup: false,
      autoOpenWithLeague: true,
    });

    // Dashboard HTML opens first-run welcome modal initially
    const initialHtml = await (await fetch(`${dashUrl}/`)).text();
    expect(initialHtml).toContain('id="first-run-modal" class="modal-backdrop open"');

    // Save preferences via POST /api/settings/desktop-integration
    const postRes = await fetch(`${dashUrl}/api/settings/desktop-integration`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        firstRunCompleted: true,
        runOnWindowsStartup: true,
        autoOpenWithLeague: false,
      }),
    });
    expect(postRes.status).toBe(200);
    const postJson = (await postRes.json()) as {
      ok: boolean;
      desktopIntegration: BridgeStatusSummary["desktopIntegration"];
      status: BridgeStatusSummary;
    };
    expect(postJson.ok).toBe(true);
    expect(postJson.desktopIntegration).toEqual({
      firstRunCompleted: true,
      runOnWindowsStartup: true,
      autoOpenWithLeague: false,
    });
    expect(startupCalls).toEqual([true]);

    // Reload persisted config from disk and confirm exact persistence
    const reloaded = loadBridgeConfig(configPath);
    expect(reloaded.firstRunCompleted).toBe(true);
    expect(reloaded.runOnWindowsStartup).toBe(true);
    expect(reloaded.autoOpenWithLeague).toBe(false);

    // Dashboard HTML no longer opens first-run modal
    const updatedHtml = await (await fetch(`${dashUrl}/`)).text();
    expect(updatedHtml).not.toContain('id="first-run-modal" class="modal-backdrop open"');
  });

  it("emits autoActivate when League launches while autoOpenWithLeague is enabled and no phone is connected", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "riftlink-autoopen-"));
    tempDirs.push(tmpDir);
    const lockfilePath = path.join(tmpDir, "lockfile");

    bridge = new DesktopBridge({
      bridgeName: "AutoOpenPC",
      lanPort: 0,
      mockLcu: false,
      disableConfigPersistence: true,
      enableTunnel: false,
      customLockfilePath: lockfilePath,
      discoveryPollIntervalMs: 60,
    });

    const activatedUrls: string[] = [];
    bridge.on("autoActivate", (url: string) => activatedUrls.push(url));

    await bridge.start();
    expect(activatedUrls).toHaveLength(0);

    // Launch a MockLcuServer and write its lockfile to the watched path
    mockLcu = new MockLcuServer();
    const started = await mockLcu.start();
    fs.writeFileSync(
      lockfilePath,
      `LeagueClient:${started.pid}:${started.port}:${started.password}:https`,
      "utf8"
    );

    await vi.waitFor(
      () => {
        expect(activatedUrls).toHaveLength(1);
      },
      { timeout: 5000 }
    );
    expect(activatedUrls[0]).toBe(bridge.getDashboardUrl());
  });

  it("parses --minimized flag in CLI args", () => {
    const args = parseCliArgs(["--minimized", "--port", "47821"]);
    expect(args.minimized).toBe(true);
    expect(args.headless).toBe(false);
    expect(args.port).toBe(47821);
  });

  it("checks and creates Windows Defender Firewall allow rule via netsh and elevated Start-Process", async () => {
    let rulePresent = false;
    const calls: Array<{ command: string; args: string[] }> = [];
    const runner: CommandRunner = vi.fn(async (command, args) => {
      calls.push({ command, args });
      if (command === "netsh.exe" && args.includes("show")) {
        return {
          stdout: rulePresent ? `Rule Name: ${WINDOWS_FIREWALL_RULE_NAME}` : "",
          stderr: rulePresent ? "" : "No rules match the specified criteria.",
          exitCode: rulePresent ? 0 : 1,
        };
      }
      if (command === "powershell.exe") {
        rulePresent = true;
        return { stdout: "", stderr: "", exitCode: 0 };
      }
      return { stdout: "", stderr: "unexpected", exitCode: 1 };
    });

    expect(
      await checkWindowsFirewallRule({ platform: "linux", commandRunner: runner })
    ).toBeNull();
    expect(
      await checkWindowsFirewallRule({ platform: "win32", commandRunner: runner })
    ).toBe(false);

    const ensured = await ensureWindowsFirewallRule({
      platform: "win32",
      port: 47820,
      exePath: "C:\\Program Files\\RiftLink\\riftlink-bridge-windows-x64.exe",
      commandRunner: runner,
    });
    expect(ensured).toEqual({ ok: true, allowed: true });

    const psCall = calls.find((c) => c.command === "powershell.exe");
    expect(psCall).toBeDefined();
    const psScript = psCall!.args[psCall!.args.length - 1];
    expect(psScript).toContain("localport=47820");
    expect(psScript).toContain("profile=any");
    expect(psScript).toContain("-Verb RunAs");

    // Subsequent call short-circuits when rule already exists
    const already = await ensureWindowsFirewallRule({
      platform: "win32",
      commandRunner: runner,
    });
    expect(already).toEqual({ ok: true, allowed: true, alreadyAllowed: true });
  });

  it("exposes firewallAllowed status and POST /api/settings/firewall endpoint on DesktopBridge", async () => {
    let allowed = false;
    bridge = new DesktopBridge({
      bridgeName: "FirewallBridgePC",
      lanPort: 0,
      mockLcu: true,
      disableConfigPersistence: true,
      enableTunnel: false,
      firewallChecker: async () => allowed,
      firewallEnsurer: async () => {
        allowed = true;
        return { ok: true, allowed: true };
      },
    });
    await bridge.start();
    await bridge.refreshFirewallStatus();

    const dashUrl = bridge.getDashboardUrl();
    const before = (await (await fetch(`${dashUrl}/api/status`)).json()) as BridgeStatusSummary;
    expect(before.firewallAllowed).toBe(false);

    const postRes = await fetch(`${dashUrl}/api/settings/firewall`, { method: "POST" });
    expect(postRes.status).toBe(200);
    const postJson = (await postRes.json()) as {
      ok: boolean;
      firewallAllowed: boolean;
      status: BridgeStatusSummary;
    };
    expect(postJson.ok).toBe(true);
    expect(postJson.firewallAllowed).toBe(true);
    expect(postJson.status.firewallAllowed).toBe(true);
  });
});
