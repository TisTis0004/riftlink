import type { ChildProcess, SpawnOptions } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PUBLISHED_PWA_URL, parsePairingInput } from "@riftlink/shared";
import { DesktopBridge } from "../src/bridge-core.js";
import {
  CloudflareTunnelManager,
  cloudflaredDownloadUrl,
  parseTryCloudflareUrl,
  toWssUrl,
  type TunnelReadyEvent,
} from "../src/tunnel.js";

interface FakeChildProcess extends EventEmitter {
  stdout: EventEmitter;
  stderr: EventEmitter;
  killed: boolean;
  exitCode: number | null;
  kill: ReturnType<typeof vi.fn>;
}

function createFakeChild(autoEmitExitOnKill = true): FakeChildProcess {
  const child = new EventEmitter() as FakeChildProcess;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.killed = false;
  child.exitCode = null;
  child.kill = vi.fn((signal?: NodeJS.Signals | number) => {
    child.killed = true;
    if (autoEmitExitOnKill && child.exitCode === null) {
      child.exitCode = 0;
      child.emit("exit", 0, typeof signal === "string" ? signal : "SIGTERM");
    }
    return true;
  });
  return child;
}

describe("Cloudflare Quick Tunnel helpers", () => {
  it("parseTryCloudflareUrl extracts valid tunnel URLs and ignores api.trycloudflare.com", () => {
    expect(
      parseTryCloudflareUrl("2026-01-01 INF Requesting new quick Tunnel on https://api.trycloudflare.com...")
    ).toBeNull();

    const banner = [
      "2026-01-01 INF Requesting new quick Tunnel on https://api.trycloudflare.com",
      "+--------------------------------------------------------------------------------------------+",
      "|  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |",
      "|  https://hextech-rift-42.trycloudflare.com                                                 |",
      "+--------------------------------------------------------------------------------------------+",
    ].join("\n");

    expect(parseTryCloudflareUrl(banner)).toBe(
      "https://hextech-rift-42.trycloudflare.com"
    );
    expect(parseTryCloudflareUrl("no url in this log line")).toBeNull();
  });

  it("cloudflaredDownloadUrl returns exact URLs for supported platforms/archs and null otherwise", () => {
    expect(cloudflaredDownloadUrl("win32", "x64")).toBe(
      "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
    );
    expect(cloudflaredDownloadUrl("win32", "ia32")).toBe(
      "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-386.exe"
    );
    expect(cloudflaredDownloadUrl("linux", "x64")).toBe(
      "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64"
    );
    expect(cloudflaredDownloadUrl("linux", "arm64")).toBe(
      "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64"
    );
    expect(cloudflaredDownloadUrl("darwin", "arm64")).toBeNull();
    expect(cloudflaredDownloadUrl("linux", "ia32")).toBeNull();
    expect(cloudflaredDownloadUrl("win32", "arm64")).toBeNull();
  });

  it("toWssUrl converts https:// origin to wss://.../ws", () => {
    expect(toWssUrl("https://rift-demo-99.trycloudflare.com")).toBe(
      "wss://rift-demo-99.trycloudflare.com/ws"
    );
    expect(toWssUrl("https://rift-demo-99.trycloudflare.com/")).toBe(
      "wss://rift-demo-99.trycloudflare.com/ws"
    );
  });
});

describe("CloudflareTunnelManager lifecycle", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.useRealTimers();
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it("spawns cloudflared, scans stderr for trycloudflare URL, emits ready, and stops cleanly", async () => {
    const fakeChild = createFakeChild();
    const spawnCalls: Array<{
      command: string;
      args: readonly string[];
      options: SpawnOptions;
    }> = [];

    const manager = new CloudflareTunnelManager({
      localPort: 47820,
      binaryPath: "/fake/bin/cloudflared",
      spawnFn: (command, args, options) => {
        spawnCalls.push({ command, args, options });
        return fakeChild as unknown as ChildProcess;
      },
    });

    const readyEvents: TunnelReadyEvent[] = [];
    manager.on("ready", (evt: TunnelReadyEvent) => readyEvents.push(evt));

    const startPromise = manager.start();
    await Promise.resolve();

    expect(spawnCalls).toHaveLength(1);
    expect(spawnCalls[0].command).toBe("/fake/bin/cloudflared");
    expect(spawnCalls[0].args).toEqual([
      "tunnel",
      "--url",
      "http://127.0.0.1:47820",
      "--no-autoupdate",
      "--protocol",
      "http2",
    ]);
    expect(spawnCalls[0].options.windowsHide).toBe(true);
    expect(manager.getStatus().status).toBe("starting");

    // First emit api.trycloudflare.com — must be ignored
    fakeChild.stderr.emit(
      "data",
      Buffer.from("INF Requesting tunnel from https://api.trycloudflare.com\n")
    );
    expect(manager.getStatus().status).toBe("starting");

    // Emit tunnel URL split across two chunks
    fakeChild.stderr.emit("data", Buffer.from("INF Visit https://summoner-"));
    fakeChild.stderr.emit("data", Buffer.from("bridge-77.trycloudflare.com now\n"));

    const result = await startPromise;
    expect(result).toEqual({
      httpsUrl: "https://summoner-bridge-77.trycloudflare.com",
      wssUrl: "wss://summoner-bridge-77.trycloudflare.com/ws",
    });
    expect(readyEvents).toEqual([result]);
    expect(manager.getStatus()).toMatchObject({
      status: "ready",
      httpsUrl: "https://summoner-bridge-77.trycloudflare.com",
      wssUrl: "wss://summoner-bridge-77.trycloudflare.com/ws",
      binaryPath: "/fake/bin/cloudflared",
    });

    await manager.stop();
    expect(fakeChild.kill).toHaveBeenCalled();
    expect(manager.getStatus().status).toBe("stopped");
    expect(manager.getStatus().wssUrl).toBeUndefined();
  });

  it("auto-downloads cloudflared into binDir using injected fetchFn when missing", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "riftlink-tunnel-dl-"));
    tempDirs.push(tmpDir);

    const fetchedUrls: string[] = [];
    const manager = new CloudflareTunnelManager({
      localPort: 47820,
      binDir: tmpDir,
      platform: "linux",
      arch: "x64",
      autoDownload: true,
      fetchFn: async (input) => {
        fetchedUrls.push(String(input));
        return new Response(Buffer.from("#!/bin/sh\necho fake-cloudflared\n"), {
          status: 200,
        });
      },
    });

    const originalPath = process.env.PATH;
    process.env.PATH = "";
    let resolved: string;
    try {
      resolved = await manager.resolveBinary();
    } finally {
      process.env.PATH = originalPath;
    }

    expect(fetchedUrls).toEqual([
      "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64",
    ]);
    expect(resolved).toBe(path.join(tmpDir, "cloudflared"));
    expect(fs.existsSync(resolved)).toBe(true);
    expect(fs.existsSync(`${resolved}.download`)).toBe(false);
    if (process.platform !== "win32") {
      const mode = fs.statSync(resolved).mode & 0o777;
      expect(mode & 0o111).not.toBe(0);
    }
  });

  it("kills child, sets error status, and emits error on start timeout", async () => {
    vi.useFakeTimers();
    const fakeChild = createFakeChild();
    const manager = new CloudflareTunnelManager({
      localPort: 47820,
      binaryPath: "/fake/bin/cloudflared",
      startTimeoutMs: 5_000,
      spawnFn: () => fakeChild as unknown as ChildProcess,
    });

    const errors: Error[] = [];
    manager.on("error", (err: Error) => errors.push(err));

    const startPromise = manager.start();
    const caught = startPromise.catch((err: Error) => err);

    await vi.advanceTimersByTimeAsync(5_000);

    const err = await caught;
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/timed out/i);
    expect(fakeChild.kill).toHaveBeenCalled();
    expect(manager.getStatus().status).toBe("error");
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toMatch(/timed out/i);

    await manager.stop();
  });

  it("auto-restarts on unexpected exit with 5s, 15s, 30s backoff and cancels on stop()", async () => {
    vi.useFakeTimers();
    const children: FakeChildProcess[] = [];

    const manager = new CloudflareTunnelManager({
      localPort: 47820,
      binaryPath: "/fake/bin/cloudflared",
      startTimeoutMs: 60_000,
      spawnFn: () => {
        const child = createFakeChild();
        children.push(child);
        return child as unknown as ChildProcess;
      },
    });
    manager.on("error", () => {
      // swallow expected restart error events
    });

    const startPromise = manager.start();
    await Promise.resolve();
    expect(children).toHaveLength(1);
    children[0].stderr.emit(
      "data",
      Buffer.from("https://first-run-1.trycloudflare.com\n")
    );
    await startPromise;
    expect(manager.getStatus().status).toBe("ready");

    // 1st unexpected exit -> schedules restart after 5s
    children[0].exitCode = 1;
    children[0].emit("exit", 1, null);

    await vi.advanceTimersByTimeAsync(4_999);
    expect(children).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(children).toHaveLength(2);

    // 2nd child exits before ready -> schedules restart after 15s
    children[1].exitCode = 1;
    children[1].emit("exit", 1, null);

    await vi.advanceTimersByTimeAsync(14_999);
    expect(children).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(children).toHaveLength(3);

    // 3rd child exits before ready -> schedules restart after 30s
    children[2].exitCode = 1;
    children[2].emit("exit", 1, null);

    await vi.advanceTimersByTimeAsync(29_999);
    expect(children).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(children).toHaveLength(4);

    // 4th child recovers -> ready!
    children[3].stderr.emit(
      "data",
      Buffer.from("https://recovered-tunnel-4.trycloudflare.com\n")
    );
    expect(manager.getStatus()).toMatchObject({
      status: "ready",
      wssUrl: "wss://recovered-tunnel-4.trycloudflare.com/ws",
    });

    // stop() disables restart and kills current child
    await manager.stop();
    expect(manager.getStatus().status).toBe("stopped");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(children).toHaveLength(4);
  });
});

describe("DesktopBridge + CloudflareTunnelManager integration", () => {
  let bridge: DesktopBridge | null = null;

  afterEach(async () => {
    if (bridge) {
      await bridge.stop();
      bridge = null;
    }
  });

  it("prepends wss://*.trycloudflare.com/ws first in getPairingPayload().lanUrls and defaults pwaBaseUrl to PUBLISHED_PWA_URL", async () => {
    const fakeChild = createFakeChild();
    let spawnedArgs: readonly string[] = [];

    bridge = new DesktopBridge({
      bridgeName: "TunnelTestPC",
      lanPort: 0,
      mockLcu: true,
      disableConfigPersistence: true,
      enableTunnel: true,
      tunnelOptions: {
        binaryPath: "/fake/cloudflared",
        spawnFn: (_cmd, args) => {
          spawnedArgs = args;
          return fakeChild as unknown as ChildProcess;
        },
      },
    });

    const readyPromise = new Promise<TunnelReadyEvent>((resolve) => {
      bridge!.once("tunnelReady", resolve);
    });

    await bridge.start();

    // Verify tunnel points at the actual ephemeral LAN port
    const lanPort = bridge.getLanPort();
    expect(spawnedArgs).toContain(`http://127.0.0.1:${lanPort}`);

    // Emit tunnel URL on stderr
    fakeChild.stderr.emit(
      "data",
      Buffer.from("|  https://arcane-bridge-88.trycloudflare.com  |\n")
    );

    const readyEvt = await readyPromise;
    expect(readyEvt.wssUrl).toBe("wss://arcane-bridge-88.trycloudflare.com/ws");

    const payload = bridge.getPairingPayload();
    expect(payload.pwaBaseUrl).toBe(PUBLISHED_PWA_URL);
    expect(payload.lanUrls.length).toBeGreaterThanOrEqual(2);
    expect(payload.lanUrls[0]).toBe("wss://arcane-bridge-88.trycloudflare.com/ws");
    expect(payload.lanUrls[1]).toMatch(/^ws:\/\/.+:\d+\/ws$/);

    const pairingUrl = bridge.getPairingUrl();
    expect(pairingUrl.startsWith(`${PUBLISHED_PWA_URL}/?`)).toBe(true);
    expect(pairingUrl).toContain("#k=");
    expect(pairingUrl.length).toBeLessThan(135);
    const parsed = parsePairingInput(pairingUrl);
    expect(parsed.lanUrls[0]).toBe("wss://arcane-bridge-88.trycloudflare.com/ws");
    expect(bridge.getStatus().tunnel).toMatchObject({
      status: "ready",
      httpsUrl: "https://arcane-bridge-88.trycloudflare.com",
      wssUrl: "wss://arcane-bridge-88.trycloudflare.com/ws",
    });

    await bridge.stop();
    expect(fakeChild.kill).toHaveBeenCalled();
    bridge = null;
  });

  it("waits for readinessProbe (/healthz) to return true before emitting ready", async () => {
    const fakeChild = createFakeChild();
    let probeCalls = 0;
    let readyFired = false;

    const manager = new CloudflareTunnelManager({
      localPort: 47820,
      binaryPath: "/fake/bin/cloudflared",
      spawnFn: () => fakeChild as unknown as ChildProcess,
      readinessTimeoutMs: 5_000,
      readinessProbe: async (url) => {
        probeCalls += 1;
        expect(url).toBe("https://dns-warmup-11.trycloudflare.com");
        // Succeed on second probe attempt
        return probeCalls >= 2;
      },
    });
    manager.on("ready", () => {
      readyFired = true;
    });

    const startPromise = manager.start();
    await Promise.resolve();

    fakeChild.stderr.emit(
      "data",
      Buffer.from("INF https://dns-warmup-11.trycloudflare.com\n")
    );

    // Immediately after first probe returns false, tunnel must still be "starting"
    await Promise.resolve();
    expect(readyFired).toBe(false);
    expect(manager.getStatus().status).toBe("starting");

    const evt = await startPromise;
    expect(probeCalls).toBeGreaterThanOrEqual(2);
    expect(readyFired).toBe(true);
    expect(evt.wssUrl).toBe("wss://dns-warmup-11.trycloudflare.com/ws");

    await manager.stop();
  });
});
