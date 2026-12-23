import http, { type IncomingMessage, type ServerResponse } from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { parseRelayControlFrame, type RelayControlFrame } from "@riftlink/shared";

export interface RelayServerOptions {
  port?: number;
  host?: string;
  staticDir?: string;
  heartbeatIntervalMs?: number;
  maxJoinCodeAttemptsPerMin?: number;
  roomIdleTtlMs?: number;
}

export interface RelayRoomStats {
  roomCount: number;
  mobileClients: number;
  bridgeClients: number;
}

export interface RelayServerInstance {
  port: number;
  wsUrl: string;
  httpUrl: string;
  getRoomStats: () => RelayRoomStats;
  close: () => Promise<void>;
}

interface Room {
  roomId: string;
  pairingCode: string;
  bridgeName?: string;
  bridge: WebSocket | null;
  mobiles: Set<WebSocket>;
  lastActivityAt: number;
}

interface ClientMeta {
  role: "unregistered" | "bridge" | "mobile";
  roomId: string | null;
  isAlive: boolean;
  remoteIp: string;
}

const DEFAULT_PORT = 8787;
const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_HEARTBEAT_INTERVAL_MS = 30_000;
const DEFAULT_MAX_JOIN_CODE_ATTEMPTS_PER_MIN = 30;
const DEFAULT_ROOM_IDLE_TTL_MS = 30 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_WS_PAYLOAD_BYTES = 8 * 1024 * 1024;

const MIME_TYPES: Record<string, string> = {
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
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function sendFrame(ws: WebSocket, frame: RelayControlFrame): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(frame));
  }
}

function rawDataToString(data: RawData): string {
  if (typeof data === "string") {
    return data;
  }
  if (Buffer.isBuffer(data)) {
    return data.toString("utf8");
  }
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString("utf8");
  }
  return Buffer.from(data).toString("utf8");
}

function extractClientIp(req: IncomingMessage): string {
  const flyIp = req.headers["fly-client-ip"];
  if (typeof flyIp === "string" && flyIp.trim().length > 0) {
    return flyIp.trim();
  }
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim().length > 0) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) {
      return first;
    }
  }
  return req.socket.remoteAddress ?? "unknown";
}

function isPathContained(rootDir: string, candidatePath: string): boolean {
  const relative = path.relative(rootDir, candidatePath);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function formatHostForUrl(host: string): string {
  if (host === "0.0.0.0" || host === "::" || host === "") {
    return "127.0.0.1";
  }
  if (host.includes(":") && !host.startsWith("[")) {
    return `[${host}]`;
  }
  return host;
}

export async function createRelayServer(
  options: RelayServerOptions = {},
): Promise<RelayServerInstance> {
  const requestedPort = options.port ?? DEFAULT_PORT;
  const listenHost = options.host ?? DEFAULT_HOST;
  const heartbeatIntervalMs = Math.max(
    100,
    options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS,
  );
  const maxJoinCodeAttemptsPerMin = Math.max(
    1,
    options.maxJoinCodeAttemptsPerMin ?? DEFAULT_MAX_JOIN_CODE_ATTEMPTS_PER_MIN,
  );
  const roomIdleTtlMs = Math.max(
    50,
    options.roomIdleTtlMs ?? DEFAULT_ROOM_IDLE_TTL_MS,
  );

  const resolvedStaticDir = options.staticDir
    ? path.resolve(options.staticDir)
    : null;

  const startedAt = Date.now();
  const rooms = new Map<string, Room>();
  const pairingCodeToRoomId = new Map<string, string>();
  const clients = new Map<WebSocket, ClientMeta>();
  const joinCodeAttemptsByIp = new Map<string, number[]>();

  function isBridgeOnline(room: Room): boolean {
    return room.bridge !== null && room.bridge.readyState === WebSocket.OPEN;
  }

  function getRoomStats(): RelayRoomStats {
    let mobileClients = 0;
    let bridgeClients = 0;
    for (const room of rooms.values()) {
      if (isBridgeOnline(room)) {
        bridgeClients += 1;
      }
      mobileClients += room.mobiles.size;
    }
    return {
      roomCount: rooms.size,
      mobileClients,
      bridgeClients,
    };
  }

  function broadcastPeerStatus(
    room: Room,
    targets: { bridge: boolean; mobiles: boolean } = { bridge: true, mobiles: true },
  ): void {
    const frame: RelayControlFrame = {
      type: "relay.peerStatus",
      bridgeOnline: isBridgeOnline(room),
      mobileCount: room.mobiles.size,
    };
    const serialized = JSON.stringify(frame);

    if (targets.bridge && room.bridge && room.bridge.readyState === WebSocket.OPEN) {
      room.bridge.send(serialized);
    }
    if (targets.mobiles) {
      for (const mobile of room.mobiles) {
        if (mobile.readyState === WebSocket.OPEN) {
          mobile.send(serialized);
        }
      }
    }
  }

  function detachClientFromCurrentRoom(ws: WebSocket, meta: ClientMeta): void {
    if (!meta.roomId) {
      meta.role = "unregistered";
      return;
    }

    const room = rooms.get(meta.roomId);
    const previousRole = meta.role;
    meta.roomId = null;
    meta.role = "unregistered";

    if (!room) {
      return;
    }

    room.lastActivityAt = Date.now();

    if (previousRole === "bridge" && room.bridge === ws) {
      room.bridge = null;
      broadcastPeerStatus(room, { bridge: false, mobiles: true });
    } else if (previousRole === "mobile" && room.mobiles.delete(ws)) {
      broadcastPeerStatus(room, { bridge: true, mobiles: true });
    }
  }

  function checkAndRecordJoinCodeAttempt(remoteIp: string): boolean {
    const now = Date.now();
    const cutoff = now - RATE_LIMIT_WINDOW_MS;
    const existing = joinCodeAttemptsByIp.get(remoteIp);
    const recent = existing ? existing.filter((ts) => ts > cutoff) : [];

    if (recent.length >= maxJoinCodeAttemptsPerMin) {
      joinCodeAttemptsByIp.set(remoteIp, recent);
      return false;
    }

    recent.push(now);
    joinCodeAttemptsByIp.set(remoteIp, recent);
    return true;
  }

  function joinRoomAsMobile(ws: WebSocket, meta: ClientMeta, room: Room): void {
    if (meta.roomId !== null && (meta.roomId !== room.roomId || meta.role !== "mobile")) {
      detachClientFromCurrentRoom(ws, meta);
    }

    room.mobiles.add(ws);
    room.lastActivityAt = Date.now();
    meta.role = "mobile";
    meta.roomId = room.roomId;

    const joinedFrame: RelayControlFrame = {
      type: "relay.joined",
      roomId: room.roomId,
      bridgeOnline: isBridgeOnline(room),
      ...(room.bridgeName !== undefined ? { bridgeName: room.bridgeName } : {}),
    };
    sendFrame(ws, joinedFrame);
    broadcastPeerStatus(room, { bridge: true, mobiles: true });
  }

  function handleWsMessage(ws: WebSocket, raw: RawData): void {
    const meta = clients.get(ws);
    if (!meta) {
      return;
    }
    meta.isAlive = true;

    const rawText = rawDataToString(raw);
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      sendFrame(ws, {
        type: "relay.error",
        code: "INVALID_JSON",
        message: "Malformed JSON frame",
      });
      return;
    }

    let frame: RelayControlFrame;
    try {
      frame = parseRelayControlFrame(parsedJson);
    } catch {
      sendFrame(ws, {
        type: "relay.error",
        code: "INVALID_FRAME",
        message: "Invalid relay protocol frame",
      });
      return;
    }

    switch (frame.type) {
      case "relay.register": {
        const normalizedCode = frame.pairingCode.trim().toUpperCase();
        if (meta.roomId !== null && (meta.roomId !== frame.roomId || meta.role !== "bridge")) {
          detachClientFromCurrentRoom(ws, meta);
        }

        let room = rooms.get(frame.roomId);
        if (!room) {
          room = {
            roomId: frame.roomId,
            pairingCode: normalizedCode,
            bridgeName: frame.publicMeta?.bridgeName,
            bridge: null,
            mobiles: new Set<WebSocket>(),
            lastActivityAt: Date.now(),
          };
          rooms.set(frame.roomId, room);
        } else {
          if (
            room.pairingCode !== normalizedCode &&
            pairingCodeToRoomId.get(room.pairingCode) === room.roomId
          ) {
            pairingCodeToRoomId.delete(room.pairingCode);
          }
          room.pairingCode = normalizedCode;
          if (frame.publicMeta?.bridgeName !== undefined) {
            room.bridgeName = frame.publicMeta.bridgeName;
          }
          room.lastActivityAt = Date.now();
        }

        pairingCodeToRoomId.set(normalizedCode, room.roomId);

        const previousBridge = room.bridge;
        if (previousBridge && previousBridge !== ws) {
          const prevMeta = clients.get(previousBridge);
          if (prevMeta) {
            prevMeta.roomId = null;
            prevMeta.role = "unregistered";
          }
          if (
            previousBridge.readyState === WebSocket.OPEN ||
            previousBridge.readyState === WebSocket.CONNECTING
          ) {
            previousBridge.close(4001, "Replaced by newer bridge connection");
          }
        }

        room.bridge = ws;
        meta.role = "bridge";
        meta.roomId = room.roomId;

        sendFrame(ws, {
          type: "relay.registered",
          roomId: room.roomId,
          pairingCode: room.pairingCode,
        });

        if (room.mobiles.size > 0) {
          broadcastPeerStatus(room, { bridge: false, mobiles: true });
        }
        return;
      }

      case "relay.join": {
        const room = rooms.get(frame.roomId);
        if (!room) {
          sendFrame(ws, {
            type: "relay.error",
            code: "ROOM_NOT_FOUND",
            message: "Room not found",
          });
          return;
        }
        joinRoomAsMobile(ws, meta, room);
        return;
      }

      case "relay.joinByCode": {
        if (!checkAndRecordJoinCodeAttempt(meta.remoteIp)) {
          sendFrame(ws, {
            type: "relay.error",
            code: "RATE_LIMITED",
            message: "Too many pairing code attempts. Please try again later.",
          });
          return;
        }

        const normalizedCode = frame.pairingCode.trim().toUpperCase();
        const roomId = pairingCodeToRoomId.get(normalizedCode);
        const room = roomId ? rooms.get(roomId) : undefined;
        if (!room) {
          sendFrame(ws, {
            type: "relay.error",
            code: "ROOM_NOT_FOUND",
            message: "Pairing code not found or expired",
          });
          return;
        }
        joinRoomAsMobile(ws, meta, room);
        return;
      }

      case "e2e": {
        // Zero-knowledge forwarding: never inspect or decrypt `frame.box`.
        if (!meta.roomId || meta.role === "unregistered") {
          sendFrame(ws, {
            type: "relay.error",
            code: "NOT_IN_ROOM",
            message: "Client must register or join a room before sending encrypted frames",
          });
          return;
        }

        const room = rooms.get(meta.roomId);
        if (!room) {
          sendFrame(ws, {
            type: "relay.error",
            code: "ROOM_NOT_FOUND",
            message: "Room no longer exists",
          });
          return;
        }

        room.lastActivityAt = Date.now();

        if (meta.role === "bridge") {
          for (const mobile of room.mobiles) {
            if (mobile.readyState === WebSocket.OPEN) {
              mobile.send(rawText);
            }
          }
          return;
        }

        if (meta.role === "mobile") {
          if (!room.bridge || room.bridge.readyState !== WebSocket.OPEN) {
            sendFrame(ws, {
              type: "relay.error",
              code: "BRIDGE_OFFLINE",
              message: "Desktop Bridge is currently offline",
            });
            return;
          }
          room.bridge.send(rawText);
          return;
        }
        return;
      }

      case "relay.registered":
      case "relay.joined":
      case "relay.peerStatus":
      case "relay.error": {
        sendFrame(ws, {
          type: "relay.error",
          code: "UNSUPPORTED_FRAME",
          message: `Frame type '${frame.type}' is server-to-client only`,
        });
        return;
      }
    }
  }

  async function serveStaticFile(
    req: IncomingMessage,
    res: ServerResponse,
    staticRoot: string,
    rawPathname: string,
  ): Promise<void> {
    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(rawPathname);
    } catch {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Bad Request");
      return;
    }

    if (decodedPath.includes("\0")) {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Bad Request");
      return;
    }

    const relativeRequested = decodedPath.replace(/^\/+/, "");
    const candidatePath = path.resolve(staticRoot, relativeRequested || "index.html");

    if (!isPathContained(staticRoot, candidatePath)) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Forbidden");
      return;
    }

    let fileToServe: string | null = null;

    try {
      const stat = await fsp.stat(candidatePath);
      if (stat.isFile()) {
        fileToServe = candidatePath;
      } else if (stat.isDirectory()) {
        const nestedIndex = path.join(candidatePath, "index.html");
        try {
          const nestedStat = await fsp.stat(nestedIndex);
          if (nestedStat.isFile()) {
            fileToServe = nestedIndex;
          }
        } catch {
          // Fall through to SPA fallback below.
        }
      }
    } catch {
      // File not found directly; consider SPA fallback below.
    }

    if (!fileToServe) {
      const hasAssetExtension = path.extname(decodedPath).length > 0;
      if (!hasAssetExtension) {
        const spaIndex = path.join(staticRoot, "index.html");
        try {
          const spaStat = await fsp.stat(spaIndex);
          if (spaStat.isFile()) {
            fileToServe = spaIndex;
          }
        } catch {
          // index.html not present
        }
      }
    }

    if (!fileToServe || !isPathContained(staticRoot, fileToServe)) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }

    const ext = path.extname(fileToServe).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
    const isHtmlOrManifest =
      ext === ".html" ||
      path.basename(fileToServe) === "manifest.json" ||
      path.basename(fileToServe) === "sw.js";
    const cacheControl = isHtmlOrManifest
      ? "no-cache"
      : "public, max-age=31536000, immutable";

    try {
      const content = await fsp.readFile(fileToServe);
      res.writeHead(200, {
        "Content-Type": contentType,
        "Content-Length": content.byteLength,
        "Cache-Control": cacheControl,
        "X-Content-Type-Options": "nosniff",
      });
      if (req.method === "HEAD") {
        res.end();
      } else {
        res.end(content);
      }
    } catch {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Internal Server Error");
    }
  }

  function hasExistingStaticDir(): boolean {
    if (!resolvedStaticDir) {
      return false;
    }
    try {
      return fs.statSync(resolvedStaticDir).isDirectory();
    } catch {
      return false;
    }
  }

  const httpServer = http.createServer((req, res) => {
    const rawUrl = req.url ?? "/";
    const rawPathname = rawUrl.split("?")[0] ?? "/";
    const method = req.method ?? "GET";

    if (rawPathname === "/healthz") {
      if (method !== "GET" && method !== "HEAD") {
        res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Method Not Allowed");
        return;
      }
      const stats = getRoomStats();
      const payload = {
        ok: true,
        service: "riftlink-relay",
        rooms: stats.roomCount,
        bridges: stats.bridgeClients,
        mobiles: stats.mobileClients,
        uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
      };
      if (method === "HEAD") {
        const serialized = JSON.stringify(payload);
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Length": Buffer.byteLength(serialized),
        });
        res.end();
        return;
      }
      sendJson(res, 200, payload);
      return;
    }

    if (method !== "GET" && method !== "HEAD") {
      res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Method Not Allowed");
      return;
    }

    if (resolvedStaticDir && hasExistingStaticDir()) {
      void serveStaticFile(req, res, resolvedStaticDir, rawPathname);
      return;
    }

    if (rawPathname === "/") {
      sendJson(res, 200, {
        ok: true,
        service: "riftlink-relay",
        wsPath: "/ws",
      });
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
  });

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });

  wss.on("connection", (ws, req) => {
    const meta: ClientMeta = {
      role: "unregistered",
      roomId: null,
      isAlive: true,
      remoteIp: extractClientIp(req),
    };
    clients.set(ws, meta);

    ws.on("pong", () => {
      meta.isAlive = true;
      if (meta.roomId) {
        const room = rooms.get(meta.roomId);
        if (room) {
          room.lastActivityAt = Date.now();
        }
      }
    });

    ws.on("message", (data) => {
      handleWsMessage(ws, data);
    });

    ws.on("close", () => {
      const existing = clients.get(ws);
      clients.delete(ws);
      if (existing) {
        detachClientFromCurrentRoom(ws, existing);
      }
    });

    ws.on("error", () => {
      // Handled gracefully; subsequent 'close' event cleans up room state.
    });
  });

  httpServer.on("upgrade", (req, socket, head) => {
    let pathname = "/";
    try {
      pathname = new URL(req.url ?? "/", "http://localhost").pathname;
    } catch {
      socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    if (pathname !== "/ws" && pathname !== "/ws/" && pathname !== "/") {
      socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  const heartbeatTimer = setInterval(() => {
    for (const [ws, meta] of clients.entries()) {
      if (!meta.isAlive) {
        ws.terminate();
        continue;
      }
      meta.isAlive = false;
      try {
        ws.ping();
      } catch {
        ws.terminate();
      }
    }
  }, heartbeatIntervalMs);
  heartbeatTimer.unref();

  const evictionIntervalMs = Math.min(Math.max(Math.floor(roomIdleTtlMs / 2), 50), 60_000);
  const evictionTimer = setInterval(() => {
    const now = Date.now();

    for (const [roomId, room] of rooms.entries()) {
      const hasBridge = room.bridge !== null && room.bridge.readyState === WebSocket.OPEN;
      if (!hasBridge && room.mobiles.size === 0 && now - room.lastActivityAt >= roomIdleTtlMs) {
        rooms.delete(roomId);
        if (pairingCodeToRoomId.get(room.pairingCode) === roomId) {
          pairingCodeToRoomId.delete(room.pairingCode);
        }
      }
    }

    const rateCutoff = now - RATE_LIMIT_WINDOW_MS;
    for (const [ip, timestamps] of joinCodeAttemptsByIp.entries()) {
      const recent = timestamps.filter((ts) => ts > rateCutoff);
      if (recent.length === 0) {
        joinCodeAttemptsByIp.delete(ip);
      } else {
        joinCodeAttemptsByIp.set(ip, recent);
      }
    }
  }, evictionIntervalMs);
  evictionTimer.unref();

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      httpServer.off("listening", onListening);
      clearInterval(heartbeatTimer);
      clearInterval(evictionTimer);
      reject(err);
    };
    const onListening = () => {
      httpServer.off("error", onError);
      resolve();
    };
    httpServer.once("error", onError);
    httpServer.once("listening", onListening);
    httpServer.listen(requestedPort, listenHost);
  });

  const address = httpServer.address() as AddressInfo;
  const actualPort = address.port;
  const publicHost = formatHostForUrl(listenHost);
  const httpUrl = `http://${publicHost}:${actualPort}`;
  const wsUrl = `ws://${publicHost}:${actualPort}/ws`;

  let closePromise: Promise<void> | null = null;

  async function close(): Promise<void> {
    if (closePromise) {
      return closePromise;
    }

    closePromise = (async () => {
      clearInterval(heartbeatTimer);
      clearInterval(evictionTimer);

      for (const ws of clients.keys()) {
        try {
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
            ws.close(1001, "Server shutting down");
          }
        } catch {
          ws.terminate();
        }
      }

      await new Promise<void>((resolve) => {
        wss.close(() => resolve());
      });

      for (const ws of clients.keys()) {
        if (ws.readyState !== WebSocket.CLOSED) {
          ws.terminate();
        }
      }

      clients.clear();
      rooms.clear();
      pairingCodeToRoomId.clear();
      joinCodeAttemptsByIp.clear();

      await new Promise<void>((resolve, reject) => {
        httpServer.close((err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        });
        httpServer.closeAllConnections?.();
      });
    })();

    return closePromise;
  }

  return {
    port: actualPort,
    wsUrl,
    httpUrl,
    getRoomStats,
    close,
  };
}
