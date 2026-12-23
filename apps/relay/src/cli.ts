import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRelayServer } from "./server.js";

interface CliConfig {
  port: number;
  host: string;
  staticDir?: string;
  heartbeatIntervalMs?: number;
  maxJoinCodeAttemptsPerMin?: number;
  roomIdleTtlMs?: number;
}

function parsePositiveInt(value: string | undefined): number | undefined {
  if (!value) {
    return undefined;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return undefined;
  }
  return parsed;
}

function resolveDefaultStaticDir(): string | undefined {
  const currentFile = fileURLToPath(import.meta.url);
  const currentDir = path.dirname(currentFile);
  const candidates = [
    path.resolve(currentDir, "../../mobile/dist-web"),
    path.resolve(process.cwd(), "../mobile/dist-web"),
    path.resolve(process.cwd(), "apps/mobile/dist-web"),
  ];

  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isDirectory()) {
        return candidate;
      }
    } catch {
      // Candidate does not exist; continue checking.
    }
  }
  return undefined;
}

function parseCliConfig(argv: string[], env: NodeJS.ProcessEnv): CliConfig {
  let port = parsePositiveInt(env.PORT) ?? 8787;
  let host = env.HOST?.trim() || "0.0.0.0";
  let staticDirExplicit: string | undefined = env.STATIC_DIR?.trim() || undefined;
  let disableStatic = staticDirExplicit?.toLowerCase() === "none";

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if ((arg === "--port" || arg === "-p") && argv[i + 1]) {
      const parsed = parsePositiveInt(argv[i + 1]);
      if (parsed !== undefined) {
        port = parsed;
      }
      i += 1;
    } else if (arg?.startsWith("--port=")) {
      const parsed = parsePositiveInt(arg.slice("--port=".length));
      if (parsed !== undefined) {
        port = parsed;
      }
    } else if ((arg === "--host" || arg === "-h") && argv[i + 1]) {
      host = argv[i + 1]!;
      i += 1;
    } else if (arg?.startsWith("--host=")) {
      host = arg.slice("--host=".length);
    } else if (arg === "--static-dir" && argv[i + 1]) {
      staticDirExplicit = argv[i + 1]!;
      disableStatic = false;
      i += 1;
    } else if (arg?.startsWith("--static-dir=")) {
      staticDirExplicit = arg.slice("--static-dir=".length);
      disableStatic = false;
    } else if (arg === "--no-static") {
      disableStatic = true;
      staticDirExplicit = undefined;
    }
  }

  let staticDir: string | undefined;
  if (!disableStatic) {
    if (staticDirExplicit) {
      staticDir = path.resolve(staticDirExplicit);
    } else {
      staticDir = resolveDefaultStaticDir();
    }
  }

  return {
    port,
    host,
    staticDir,
    heartbeatIntervalMs: parsePositiveInt(env.HEARTBEAT_INTERVAL_MS),
    maxJoinCodeAttemptsPerMin: parsePositiveInt(env.MAX_JOIN_CODE_ATTEMPTS_PER_MIN),
    roomIdleTtlMs: parsePositiveInt(env.ROOM_IDLE_TTL_MS),
  };
}

async function main(): Promise<void> {
  const config = parseCliConfig(process.argv.slice(2), process.env);
  const relay = await createRelayServer({
    port: config.port,
    host: config.host,
    staticDir: config.staticDir,
    heartbeatIntervalMs: config.heartbeatIntervalMs,
    maxJoinCodeAttemptsPerMin: config.maxJoinCodeAttemptsPerMin,
    roomIdleTtlMs: config.roomIdleTtlMs,
  });

  const staticActive =
    config.staticDir !== undefined &&
    fs.existsSync(config.staticDir) &&
    fs.statSync(config.staticDir).isDirectory();

  console.log(`[riftlink-relay] Listening on ${config.host}:${relay.port}`);
  console.log(`[riftlink-relay] HTTP URL:      ${relay.httpUrl}`);
  console.log(`[riftlink-relay] WebSocket URL: ${relay.wsUrl}`);
  console.log(`[riftlink-relay] Healthcheck:   ${relay.httpUrl}/healthz`);
  if (staticActive && config.staticDir) {
    console.log(`[riftlink-relay] Serving PWA:   ${config.staticDir}`);
  } else {
    console.log(`[riftlink-relay] Static PWA:    disabled (WebSocket relay only)`);
  }

  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`[riftlink-relay] Received ${signal}, shutting down gracefully...`);

    const forceTimer = setTimeout(() => {
      console.error("[riftlink-relay] Forced shutdown after timeout");
      process.exit(1);
    }, 5_000);
    forceTimer.unref();

    relay
      .close()
      .then(() => {
        clearTimeout(forceTimer);
        console.log("[riftlink-relay] Shutdown complete");
        process.exit(0);
      })
      .catch((err: unknown) => {
        clearTimeout(forceTimer);
        console.error("[riftlink-relay] Error during shutdown:", err);
        process.exit(1);
      });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err: unknown) => {
  console.error("[riftlink-relay] Fatal startup error:", err);
  process.exit(1);
});
