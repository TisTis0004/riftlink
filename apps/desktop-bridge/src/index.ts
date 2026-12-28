import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import { createRelayServer, type RelayServerInstance } from "@riftlink/relay";
import {
  DesktopBridge,
  detectLanIpv4Addresses,
  isTrustedLocalRequest,
  loadBridgeConfig,
  resolveDefaultConfigPath,
  saveBridgeConfig,
  type BridgeConfig,
  type DesktopBridgeOptions,
  type PairedDeviceRecord,
} from "./bridge-core.js";
import {
  renderDashboardHtml,
  type BridgeStatusSummary,
  type DesktopIntegrationSettings,
  type PairedDeviceSummary,
} from "./dashboard-ui.js";
import {
  CloudflareTunnelManager,
  cloudflaredDownloadUrl,
  parseTryCloudflareUrl,
  toWssUrl,
  type TunnelOptions,
  type TunnelReadyEvent,
  type TunnelStatus,
} from "./tunnel.js";
import {
  WINDOWS_FIREWALL_RULE_NAME,
  WINDOWS_RUN_REGISTRY_KEY,
  WINDOWS_RUN_VALUE_NAME,
  checkWindowsFirewallRule,
  ensureWindowsFirewallRule,
  setWindowsStartupRegistry,
  startWindowsSystemTray,
  type EnsureWindowsFirewallResult,
  type SetWindowsStartupOptions,
  type SetWindowsStartupResult,
  type WindowsFirewallOptions,
  type WindowsSystemTrayHandle,
  type WindowsSystemTrayOptions,
} from "./windows-integration.js";

export {
  CloudflareTunnelManager,
  DesktopBridge,
  WINDOWS_FIREWALL_RULE_NAME,
  WINDOWS_RUN_REGISTRY_KEY,
  WINDOWS_RUN_VALUE_NAME,
  checkWindowsFirewallRule,
  cloudflaredDownloadUrl,
  detectLanIpv4Addresses,
  ensureWindowsFirewallRule,
  isTrustedLocalRequest,
  loadBridgeConfig,
  parseTryCloudflareUrl,
  resolveDefaultConfigPath,
  saveBridgeConfig,
  renderDashboardHtml,
  setWindowsStartupRegistry,
  startWindowsSystemTray,
  toWssUrl,
  type BridgeConfig,
  type BridgeStatusSummary,
  type DesktopBridgeOptions,
  type DesktopIntegrationSettings,
  type EnsureWindowsFirewallResult,
  type PairedDeviceRecord,
  type PairedDeviceSummary,
  type SetWindowsStartupOptions,
  type SetWindowsStartupResult,
  type TunnelOptions,
  type TunnelReadyEvent,
  type TunnelStatus,
  type WindowsFirewallOptions,
  type WindowsSystemTrayHandle,
  type WindowsSystemTrayOptions,
};

export interface CliArgs {
  mockLcu: boolean;
  relayUrl?: string;
  pwaBaseUrl?: string;
  port: number;
  installDir?: string;
  lockfilePath?: string;
  bridgeName?: string;
  autoAccept?: boolean;
  headless: boolean;
  noOpen: boolean;
  minimized: boolean;
  noTunnel: boolean;
  selfTest: boolean;
  withLocalRelay: boolean;
  help: boolean;
}

export function parseCliArgs(argv: string[]): CliArgs {
  const parsed: CliArgs = {
    mockLcu: false,
    port: 47820,
    headless: false,
    noOpen: false,
    minimized: false,
    noTunnel: false,
    selfTest: false,
    withLocalRelay: false,
    help: false,
  };

  const readValue = (flag: string, current: string, nextIndex: number): [string, number] => {
    const eqIdx = current.indexOf("=");
    if (eqIdx !== -1) {
      return [current.slice(eqIdx + 1), nextIndex - 1];
    }
    if (nextIndex >= argv.length) {
      throw new Error(`Flag ${flag} requires a value`);
    }
    return [argv[nextIndex], nextIndex];
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      parsed.help = true;
    } else if (arg === "--mock-lcu") {
      parsed.mockLcu = true;
    } else if (arg === "--headless") {
      parsed.headless = true;
    } else if (arg === "--no-open") {
      parsed.noOpen = true;
    } else if (arg === "--minimized") {
      parsed.minimized = true;
    } else if (arg === "--no-tunnel") {
      parsed.noTunnel = true;
    } else if (arg === "--self-test") {
      parsed.selfTest = true;
    } else if (arg === "--with-local-relay") {
      parsed.withLocalRelay = true;
    } else if (arg === "--auto-accept") {
      parsed.autoAccept = true;
    } else if (arg === "--relay" || arg.startsWith("--relay=")) {
      const [val, nextI] = readValue("--relay", arg, i + 1);
      parsed.relayUrl = val;
      i = nextI;
    } else if (arg === "--pwa-url" || arg.startsWith("--pwa-url=")) {
      const [val, nextI] = readValue("--pwa-url", arg, i + 1);
      parsed.pwaBaseUrl = val;
      i = nextI;
    } else if (arg === "--port" || arg.startsWith("--port=")) {
      const [val, nextI] = readValue("--port", arg, i + 1);
      const portNum = Number.parseInt(val, 10);
      if (!Number.isInteger(portNum) || portNum < 0 || portNum > 65535) {
        throw new Error(`Invalid --port value: "${val}"`);
      }
      parsed.port = portNum;
      i = nextI;
    } else if (arg === "--install-dir" || arg.startsWith("--install-dir=")) {
      const [val, nextI] = readValue("--install-dir", arg, i + 1);
      parsed.installDir = val;
      i = nextI;
    } else if (arg === "--lockfile" || arg.startsWith("--lockfile=")) {
      const [val, nextI] = readValue("--lockfile", arg, i + 1);
      parsed.lockfilePath = val;
      i = nextI;
    } else if (arg === "--bridge-name" || arg.startsWith("--bridge-name=")) {
      const [val, nextI] = readValue("--bridge-name", arg, i + 1);
      parsed.bridgeName = val;
      i = nextI;
    }
  }

  return parsed;
}

function printUsage(): void {
  console.log(`
RiftLink Desktop Companion Bridge

Usage:
  riftlink-bridge [options]

Options:
  --port <num>           LAN HTTP + WebSocket port (default: 47820)
  --relay <wsUrl>        Cloud Relay WebSocket URL (e.g. wss://relay.example.com/ws)
  --pwa-url <httpsUrl>   Hosted Mobile PWA base URL for universal pairing links
  --install-dir <path>   Custom League of Legends install folder (lockfile fallback)
  --lockfile <path>      Explicit League of Legends lockfile path
  --bridge-name <name>   Custom display name for this PC
  --mock-lcu             Run built-in Mock LCU Simulator (no League install required)
  --with-local-relay     Start an embedded local Relay on port 8787 (serves mobile web if built)
  --auto-accept          Enable On-PC Auto-Accept on startup
  --no-tunnel            Disable automatic Cloudflare Quick Tunnel (LAN-only mode)
  --minimized            Start quietly in the Windows system tray without opening browser on boot
  --headless             Do not auto-open browser dashboard
  --no-open              Alias for --headless (skip opening browser)
  --self-test            Run automated end-to-end self-test in mock mode and exit
  -h, --help             Show this help message
`);
}

function openBrowserUrl(url: string): void {
  try {
    let child;
    if (process.platform === "win32") {
      child = spawn("cmd.exe", ["/c", "start", "", url], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
    } else if (process.platform === "darwin") {
      child = spawn("open", [url], {
        detached: true,
        stdio: "ignore",
      });
    } else {
      child = spawn("xdg-open", [url], {
        detached: true,
        stdio: "ignore",
      });
    }
    child.on("error", () => {
      // Ignore failures in headless / restricted environments
    });
    child.unref();
  } catch {
    // Non-fatal
  }
}

function httpGetText(url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer | string) => {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk);
      });
      res.on("end", () => {
        resolve({
          status: res.statusCode ?? 0,
          body: Buffer.concat(chunks).toString("utf8"),
        });
      });
    });
    req.on("error", reject);
    req.setTimeout(5000, () => {
      req.destroy(new Error(`HTTP GET timed out: ${url}`));
    });
  });
}

function findMobileWebDistDir(): string | undefined {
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
    // ignore in bundled CJS
  }
  for (const dir of candidates) {
    if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
      return dir;
    }
  }
  return undefined;
}

async function runSelfTest(): Promise<number> {
  const bridge = new DesktopBridge({
    lanPort: 0,
    mockLcu: true,
    disableConfigPersistence: true,
    bridgeName: "RiftLink Self-Test Bridge",
  });

  try {
    await bridge.start();
    const dashUrl = bridge.getDashboardUrl();

    const statusRes = await httpGetText(`${dashUrl}/api/status`);
    if (statusRes.status !== 200) {
      throw new Error(`Expected /api/status HTTP 200, got ${statusRes.status}`);
    }
    const statusJson = JSON.parse(statusRes.body) as BridgeStatusSummary;
    if (!statusJson.lcuConnected || !statusJson.isMockLcu) {
      throw new Error(
        `Expected Mock LCU to be connected in self-test, got lcuConnected=${String(statusJson.lcuConnected)}`
      );
    }

    const qrRes = await httpGetText(`${dashUrl}/api/qr.svg`);
    if (qrRes.status !== 200 || !qrRes.body.includes("<svg")) {
      throw new Error(`Expected valid SVG from /api/qr.svg, got HTTP ${qrRes.status}`);
    }

    const htmlRes = await httpGetText(`${dashUrl}/`);
    if (htmlRes.status !== 200 || !htmlRes.body.includes("RiftLink")) {
      throw new Error(`Expected dashboard HTML from /, got HTTP ${htmlRes.status}`);
    }

    const snapshot = await bridge.getFullStateSnapshot();
    if (!snapshot.lcuConnected || !snapshot.summoner) {
      throw new Error("Expected FullStateSnapshot with connected Mock LCU and summoner profile");
    }

    // Verify 0-indexed Champion Select Ban & Pick Lock-In end-to-end inside the compiled binary
    const mockLcu = bridge.getMockLcu();
    const lcuClient = bridge.getLcuClient();
    if (!mockLcu || !lcuClient) {
      throw new Error("Expected active MockLcuServer and LcuClient in self-test");
    }
    mockLcu.enterChampSelect({ zeroIndexedActions: true });
    await lcuClient.hoverChampion(0, 84, "ban");
    const afterBan = await lcuClient.completeChampSelectAction(0, 84, "ban");
    const banAction = afterBan.actions.flat().find((a) => a.id === 0);
    if (!banAction?.completed || !afterBan.bans.myTeamBans.includes(84)) {
      throw new Error("Self-test failed: 0-indexed Ban action did not complete");
    }
    await lcuClient.hoverChampion(10, 103, "pick");
    const afterPick = await lcuClient.completeChampSelectAction(10, 103, "pick");
    const pickAction = afterPick.actions.flat().find((a) => a.id === 10);
    if (!pickAction?.completed || afterPick.timer.phase !== "FINALIZATION") {
      throw new Error("Self-test failed: Pick Lock-In action did not complete");
    }
    mockLcu.resetToNone();

    console.log(
      `[self-test] Status OK | Version=${snapshot.bridgeVersion ?? "unknown"} | LCU=${snapshot.summoner.gameName}#${snapshot.summoner.tagLine} | Queues=${snapshot.queues.length} | RunePages=${snapshot.runePages.length} | ChampSelectBanLock=OK`
    );
    console.log("SELF_TEST_OK");
    return 0;
  } catch (err) {
    console.error(
      `SELF_TEST_FAILED: ${err instanceof Error ? err.message : String(err)}`
    );
    return 1;
  } finally {
    await bridge.stop();
  }
}

export async function runCli(argv: string[] = process.argv.slice(2)): Promise<void> {
  let args: CliArgs;
  try {
    args = parseCliArgs(argv);
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    printUsage();
    process.exit(1);
  }

  if (args.help) {
    printUsage();
    process.exit(0);
  }

  if (args.selfTest) {
    const code = await runSelfTest();
    process.exit(code);
  }

  let localRelay: RelayServerInstance | null = null;
  let effectiveRelayUrl = args.relayUrl;
  let effectivePwaUrl = args.pwaBaseUrl;

  if (args.withLocalRelay) {
    const staticDir = findMobileWebDistDir();
    localRelay = await createRelayServer({
      host: "0.0.0.0",
      port: 8787,
      ...(staticDir ? { staticDir } : {}),
    });
    const lanIp = detectLanIpv4Addresses()[0] ?? "127.0.0.1";
    if (!effectiveRelayUrl) {
      effectiveRelayUrl = `ws://${lanIp}:${localRelay.port}/ws`;
    }
    if (!effectivePwaUrl && staticDir) {
      effectivePwaUrl = `http://${lanIp}:${localRelay.port}`;
    }
    console.log(
      `[RiftLink] Embedded Local Relay running at ws://${lanIp}:${localRelay.port}/ws${
        staticDir ? ` (serving Mobile PWA from ${staticDir})` : ""
      }`
    );
  }

  const bridge = new DesktopBridge({
    bridgeName: args.bridgeName,
    lanPort: args.port,
    relayUrl: effectiveRelayUrl,
    pwaBaseUrl: effectivePwaUrl,
    mockLcu: args.mockLcu,
    customInstallDir: args.installDir,
    customLockfilePath: args.lockfilePath,
    enableTunnel: !args.noTunnel,
    ...(args.autoAccept !== undefined ? { autoAccept: args.autoAccept } : {}),
  });

  const bannerState: {
    printed: boolean;
    pendingReady: TunnelReadyEvent | null;
  } = {
    printed: false,
    pendingReady: null,
  };

  const printTunnelReadyUpdate = async (evt: TunnelReadyEvent) => {
    const updatedStatus = bridge.getStatus();
    const updatedPairingUrl = updatedStatus.pairingUrl;
    const updatedQr = await QRCode.toString(updatedPairingUrl, {
      type: "terminal",
      small: true,
    });
    console.log("\n============================================================");
    console.log("  CLOUDFLARE QUICK TUNNEL READY (REMOTE ACCESS ACTIVE)");
    console.log("============================================================\n");
    console.log(updatedQr);
    console.log(`  Tunnel WSS   : ${evt.wssUrl}`);
    console.log(`  Pairing Code : ${updatedStatus.pairingCode}`);
    console.log(`  Pairing URL  : ${updatedPairingUrl}`);
    console.log("============================================================\n");
  };

  bridge.on("tunnelReady", (evt: TunnelReadyEvent) => {
    if (!bannerState.printed) {
      bannerState.pendingReady = evt;
      return;
    }
    void printTunnelReadyUpdate(evt).catch(() => {});
  });

  bridge.on("tunnelError", (err: Error) => {
    console.warn(
      `[RiftLink] Warning: Cloudflare Quick Tunnel unavailable (${err.message}). Continuing in LAN-only mode.`
    );
  });

  if (!args.headless && !args.selfTest) {
    bridge.on("autoActivate", (url: string) => {
      openBrowserUrl(url);
    });
  }

  await bridge.start();

  const status = bridge.getStatus();
  const pairingUrl = status.pairingUrl;
  const terminalQr = await QRCode.toString(pairingUrl, {
    type: "terminal",
    small: true,
  });

  const tunnelLine = args.noTunnel
    ? "Disabled (--no-tunnel, LAN-only)"
    : status.tunnel.status === "ready" && status.tunnel.wssUrl
      ? `Ready (${status.tunnel.wssUrl})`
      : status.tunnel.status === "error"
        ? `Unavailable (${status.tunnel.error ?? "LAN-only fallback"})`
        : "Starting Cloudflare Quick Tunnel (use --no-tunnel for LAN-only)...";

  console.log("\n============================================================");
  console.log("  RIFTLINK DESKTOP COMPANION BRIDGE");
  console.log("============================================================\n");
  console.log(terminalQr);
  console.log(`  Pairing Code : ${status.pairingCode}`);
  console.log(`  Dashboard    : ${status.dashboardUrl}`);
  console.log(`  LAN WS URLs  : ${status.lanUrls.join(", ")}`);
  console.log(`  Tunnel       : ${tunnelLine}`);
  if (status.relayUrl) {
    console.log(`  Cloud Relay  : ${status.relayUrl}`);
  }
  console.log(`  Pairing URL  : ${pairingUrl}`);
  console.log(
    `  LCU Mode     : ${
      status.isMockLcu
        ? "Mock LCU Simulator (ACTIVE)"
        : status.lcuConnected
          ? `Connected (${status.lcuDiscoverySource ?? "live"})`
          : "Live Discovery (waiting for League of Legends...)"
    }`
  );
  console.log("\n  Press Ctrl+C to stop the bridge.\n");

  bannerState.printed = true;
  if (
    bannerState.pendingReady &&
    status.tunnel.wssUrl !== bannerState.pendingReady.wssUrl
  ) {
    const evt = bannerState.pendingReady;
    bannerState.pendingReady = null;
    await printTunnelReadyUpdate(evt);
  }

  let shuttingDown = false;
  let tray: WindowsSystemTrayHandle | null = null;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[RiftLink] Received ${signal}, shutting down cleanly...`);
    try {
      tray?.stop();
      await bridge.stop();
      if (localRelay) {
        await localRelay.close();
      }
    } finally {
      process.exit(0);
    }
  };

  if (process.platform === "win32" && !args.selfTest) {
    tray = startWindowsSystemTray({
      dashboardUrl: status.dashboardUrl,
      onQuit: () => {
        void shutdown("TRAY_QUIT");
      },
    });
  }

  if (!args.headless && !args.noOpen && !args.minimized) {
    openBrowserUrl(status.dashboardUrl);
  }

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

function isCliEntrypoint(): boolean {
  if (process.env.RIFTLINK_NO_AUTORUN === "1") {
    return false;
  }
  if (typeof require !== "undefined" && typeof module !== "undefined") {
    return require.main === module;
  }
  try {
    if (
      typeof import.meta !== "undefined" &&
      typeof import.meta.url === "string" &&
      process.argv[1]
    ) {
      return (
        path.resolve(fileURLToPath(import.meta.url)) ===
        path.resolve(process.argv[1])
      );
    }
  } catch {
    return false;
  }
  return false;
}

if (isCliEntrypoint()) {
  void runCli().catch((err) => {
    console.error(
      `[RiftLink] Fatal error: ${err instanceof Error ? err.stack ?? err.message : String(err)}`
    );
    process.exit(1);
  });
}
