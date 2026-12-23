import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import {
  decodeSecretKey,
  decryptEnvelope,
  encryptEnvelope,
  generateSessionCredentials,
  type E2EEnvelope,
  type RelayControlFrame,
} from "@riftlink/shared";
import { createRelayServer, type RelayServerInstance } from "../src/server.js";

interface TestWsClient {
  ws: WebSocket;
  sendJson: (payload: unknown) => void;
  nextMessage: (timeoutMs?: number) => Promise<RelayControlFrame>;
  waitForMessage: (
    predicate: (frame: RelayControlFrame) => boolean,
    timeoutMs?: number
  ) => Promise<RelayControlFrame>;
  waitForClose: (timeoutMs?: number) => Promise<{ code: number; reason: string }>;
  close: () => Promise<void>;
}

async function connectWs(
  url: string,
  headers?: Record<string, string>
): Promise<TestWsClient> {
  const ws = new WebSocket(url, { headers });
  const queue: RelayControlFrame[] = [];
  const waiters: Array<{
    predicate: (frame: RelayControlFrame) => boolean;
    resolve: (frame: RelayControlFrame) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  let closeInfo: { code: number; reason: string } | null = null;
  const closeWaiters: Array<(info: { code: number; reason: string }) => void> = [];

  ws.on("message", (raw) => {
    const text =
      typeof raw === "string"
        ? raw
        : Buffer.isBuffer(raw)
          ? raw.toString("utf8")
          : Buffer.concat(raw as Buffer[]).toString("utf8");
    const parsed = JSON.parse(text) as RelayControlFrame;

    const waiterIdx = waiters.findIndex((w) => w.predicate(parsed));
    if (waiterIdx !== -1) {
      const [waiter] = waiters.splice(waiterIdx, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(parsed);
      return;
    }
    queue.push(parsed);
  });

  ws.on("close", (code, reasonBuf) => {
    closeInfo = { code, reason: reasonBuf.toString("utf8") };
    while (closeWaiters.length > 0) {
      const cb = closeWaiters.shift()!;
      cb(closeInfo);
    }
  });

  await new Promise<void>((resolve, reject) => {
    const onOpen = () => {
      ws.off("error", onError);
      resolve();
    };
    const onError = (err: Error) => {
      ws.off("open", onOpen);
      reject(err);
    };
    ws.once("open", onOpen);
    ws.once("error", onError);
  });

  function waitForMessage(
    predicate: (frame: RelayControlFrame) => boolean,
    timeoutMs = 3000
  ): Promise<RelayControlFrame> {
    const existingIdx = queue.findIndex(predicate);
    if (existingIdx !== -1) {
      const [frame] = queue.splice(existingIdx, 1);
      return Promise.resolve(frame);
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = waiters.findIndex((w) => w.resolve === resolve);
        if (idx !== -1) waiters.splice(idx, 1);
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for relay frame`));
      }, timeoutMs);

      waiters.push({ predicate, resolve, reject, timer });
    });
  }

  function nextMessage(timeoutMs = 3000): Promise<RelayControlFrame> {
    return waitForMessage(() => true, timeoutMs);
  }

  function waitForClose(timeoutMs = 3000): Promise<{ code: number; reason: string }> {
    if (closeInfo) return Promise.resolve(closeInfo);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for WS close`));
      }, timeoutMs);
      closeWaiters.push((info) => {
        clearTimeout(timer);
        resolve(info);
      });
    });
  }

  async function close(): Promise<void> {
    if (ws.readyState === WebSocket.CLOSED) return;
    const closed = waitForClose(2000).catch(() => ({ code: 1000, reason: "" }));
    ws.close();
    await closed;
  }

  return {
    ws,
    sendJson: (payload: unknown) => {
      ws.send(JSON.stringify(payload));
    },
    nextMessage,
    waitForMessage,
    waitForClose,
    close,
  };
}

function rawHttpRequest(
  port: number,
  reqPath: string,
  method = "GET"
): Promise<{ statusCode: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: reqPath,
        method,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer | string) => {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
        });
        res.on("end", () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      }
    );
    req.on("error", reject);
    req.end();
  });
}

describe("@riftlink/relay server", () => {
  const servers: RelayServerInstance[] = [];
  const tempDirs: string[] = [];
  const openClients: TestWsClient[] = [];

  async function startServer(
    opts: Parameters<typeof createRelayServer>[0] = {}
  ): Promise<RelayServerInstance> {
    const srv = await createRelayServer({ port: 0, host: "127.0.0.1", ...opts });
    servers.push(srv);
    return srv;
  }

  async function openWs(
    url: string,
    headers?: Record<string, string>
  ): Promise<TestWsClient> {
    const client = await connectWs(url, headers);
    openClients.push(client);
    return client;
  }

  afterEach(async () => {
    while (openClients.length > 0) {
      const c = openClients.pop()!;
      await c.close();
    }
    while (servers.length > 0) {
      const s = servers.pop()!;
      await s.close();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  describe("HTTP endpoints, SPA static serving, MIME types & security", () => {
    it("serves /healthz for GET and HEAD and rejects POST with 405", async () => {
      const srv = await startServer();

      const getRes = await fetch(`${srv.httpUrl}/healthz`);
      expect(getRes.status).toBe(200);
      expect(getRes.headers.get("content-type")).toContain("application/json");
      expect(getRes.headers.get("cache-control")).toBe("no-store");
      const json = (await getRes.json()) as Record<string, unknown>;
      expect(json).toMatchObject({
        ok: true,
        service: "riftlink-relay",
        rooms: 0,
        bridges: 0,
        mobiles: 0,
      });
      expect(typeof json.uptimeSec).toBe("number");

      const headRes = await fetch(`${srv.httpUrl}/healthz`, { method: "HEAD" });
      expect(headRes.status).toBe(200);
      expect(await headRes.text()).toBe("");

      const postRes = await fetch(`${srv.httpUrl}/healthz`, { method: "POST" });
      expect(postRes.status).toBe(405);
    });

    it("serves SPA static assets with correct MIME types, /pair fallback to index.html, and rejects path traversal with 403", async () => {
      const staticDir = fs.mkdtempSync(path.join(os.tmpdir(), "riftlink-relay-static-"));
      tempDirs.push(staticDir);

      fs.mkdirSync(path.join(staticDir, "assets"), { recursive: true });
      fs.writeFileSync(
        path.join(staticDir, "index.html"),
        "<!doctype html><html><body>RiftLink PWA</body></html>",
        "utf8"
      );
      fs.writeFileSync(
        path.join(staticDir, "assets", "app.js"),
        "console.log('riftlink');",
        "utf8"
      );
      fs.writeFileSync(
        path.join(staticDir, "assets", "styles.css"),
        "body { background: #010A13; }",
        "utf8"
      );
      fs.writeFileSync(
        path.join(staticDir, "manifest.webmanifest"),
        JSON.stringify({ name: "RiftLink" }),
        "utf8"
      );
      fs.writeFileSync(
        path.join(staticDir, "logo.svg"),
        "<svg xmlns='http://www.w3.org/2000/svg'></svg>",
        "utf8"
      );
      fs.writeFileSync(
        path.join(staticDir, "manifest.json"),
        JSON.stringify({ short_name: "RiftLink" }),
        "utf8"
      );

      const srv = await startServer({ staticDir });

      // Root HTML
      const rootRes = await fetch(`${srv.httpUrl}/`);
      expect(rootRes.status).toBe(200);
      expect(rootRes.headers.get("content-type")).toBe("text/html; charset=utf-8");
      expect(rootRes.headers.get("cache-control")).toBe("no-cache");
      expect(rootRes.headers.get("x-content-type-options")).toBe("nosniff");
      expect(await rootRes.text()).toContain("RiftLink PWA");

      // SPA fallback on /pair (and deep SPA routes without asset extension)
      const pairRes = await fetch(`${srv.httpUrl}/pair?room=abc&code=XYZ123`);
      expect(pairRes.status).toBe(200);
      expect(pairRes.headers.get("content-type")).toBe("text/html; charset=utf-8");
      expect(await pairRes.text()).toContain("RiftLink PWA");

      const nestedSpaRes = await fetch(`${srv.httpUrl}/champ-select/runes`);
      expect(nestedSpaRes.status).toBe(200);
      expect(await nestedSpaRes.text()).toContain("RiftLink PWA");

      // Static MIME types & cache headers
      const jsRes = await fetch(`${srv.httpUrl}/assets/app.js`);
      expect(jsRes.status).toBe(200);
      expect(jsRes.headers.get("content-type")).toBe(
        "application/javascript; charset=utf-8"
      );
      expect(jsRes.headers.get("cache-control")).toContain("immutable");

      const cssRes = await fetch(`${srv.httpUrl}/assets/styles.css`);
      expect(cssRes.status).toBe(200);
      expect(cssRes.headers.get("content-type")).toBe("text/css; charset=utf-8");

      const svgRes = await fetch(`${srv.httpUrl}/logo.svg`);
      expect(svgRes.status).toBe(200);
      expect(svgRes.headers.get("content-type")).toBe("image/svg+xml");

      const webmanifestRes = await fetch(`${srv.httpUrl}/manifest.webmanifest`);
      expect(webmanifestRes.status).toBe(200);
      expect(webmanifestRes.headers.get("content-type")).toBe(
        "application/manifest+json; charset=utf-8"
      );

      const manifestJsonRes = await fetch(`${srv.httpUrl}/manifest.json`);
      expect(manifestJsonRes.status).toBe(200);
      expect(manifestJsonRes.headers.get("content-type")).toBe(
        "application/json; charset=utf-8"
      );
      expect(manifestJsonRes.headers.get("cache-control")).toBe("no-cache");

      // Missing asset with extension returns 404 (not SPA index.html)
      const missingAssetRes = await fetch(`${srv.httpUrl}/assets/does-not-exist.js`);
      expect(missingAssetRes.status).toBe(404);

      // Path traversal rejection (403) via raw HTTP path and URL-encoded traversal
      const rawTraversal = await rawHttpRequest(srv.port, "/../../etc/passwd");
      expect(rawTraversal.statusCode).toBe(403);
      expect(rawTraversal.body).toBe("Forbidden");

      const encodedTraversal = await rawHttpRequest(
        srv.port,
        "/%2e%2e/%2e%2e/etc/passwd"
      );
      expect(encodedTraversal.statusCode).toBe(403);
      expect(encodedTraversal.body).toBe("Forbidden");

      // Null byte rejected with 400
      const nullByteRes = await rawHttpRequest(srv.port, "/index.html%00.png");
      expect(nullByteRes.statusCode).toBe(400);
    });
  });

  describe("WebSocket room registration, joining & peerStatus lifecycle", () => {
    it("handles bridge register, mobile join, case-insensitive joinByCode, and peerStatus transitions on connect/disconnect", async () => {
      const srv = await startServer();
      const creds = generateSessionCredentials();

      const bridge = await openWs(srv.wsUrl);
      bridge.sendJson({
        type: "relay.register",
        roomId: creds.roomId,
        pairingCode: creds.pairingCode.toLowerCase(),
        publicMeta: { bridgeName: "Gaming-PC" },
      });

      const registered = await bridge.nextMessage();
      expect(registered).toEqual({
        type: "relay.registered",
        roomId: creds.roomId,
        pairingCode: creds.pairingCode.toUpperCase(),
      });
      expect(srv.getRoomStats()).toEqual({
        roomCount: 1,
        bridgeClients: 1,
        mobileClients: 0,
      });

      // Mobile 1 joins by roomId
      const mobile1 = await openWs(srv.wsUrl);
      mobile1.sendJson({ type: "relay.join", roomId: creds.roomId });

      const joined1 = await mobile1.waitForMessage((f) => f.type === "relay.joined");
      expect(joined1).toEqual({
        type: "relay.joined",
        roomId: creds.roomId,
        bridgeOnline: true,
        bridgeName: "Gaming-PC",
      });

      const m1PeerStatus = await mobile1.waitForMessage(
        (f) => f.type === "relay.peerStatus"
      );
      expect(m1PeerStatus).toEqual({
        type: "relay.peerStatus",
        bridgeOnline: true,
        mobileCount: 1,
      });

      const bridgePeerStatus1 = await bridge.waitForMessage(
        (f) => f.type === "relay.peerStatus"
      );
      expect(bridgePeerStatus1).toEqual({
        type: "relay.peerStatus",
        bridgeOnline: true,
        mobileCount: 1,
      });

      // Mobile 2 joins by lowercase pairingCode (case-insensitive)
      const mobile2 = await openWs(srv.wsUrl);
      mobile2.sendJson({
        type: "relay.joinByCode",
        pairingCode: `  ${creds.pairingCode.toLowerCase()}  `,
      });

      const joined2 = await mobile2.waitForMessage((f) => f.type === "relay.joined");
      expect(joined2).toEqual({
        type: "relay.joined",
        roomId: creds.roomId,
        bridgeOnline: true,
        bridgeName: "Gaming-PC",
      });

      const bridgePeerStatus2 = await bridge.waitForMessage(
        (f) => f.type === "relay.peerStatus" && f.mobileCount === 2
      );
      expect(bridgePeerStatus2).toEqual({
        type: "relay.peerStatus",
        bridgeOnline: true,
        mobileCount: 2,
      });

      const m1PeerStatus2 = await mobile1.waitForMessage(
        (f) => f.type === "relay.peerStatus" && f.mobileCount === 2
      );
      expect(m1PeerStatus2).toEqual({
        type: "relay.peerStatus",
        bridgeOnline: true,
        mobileCount: 2,
      });

      expect(srv.getRoomStats()).toEqual({
        roomCount: 1,
        bridgeClients: 1,
        mobileClients: 2,
      });

      // Disconnect Mobile 2 -> bridge & mobile1 see mobileCount drop to 1
      await mobile2.close();
      const bridgeAfterM2Leave = await bridge.waitForMessage(
        (f) => f.type === "relay.peerStatus" && f.mobileCount === 1
      );
      expect(bridgeAfterM2Leave).toEqual({
        type: "relay.peerStatus",
        bridgeOnline: true,
        mobileCount: 1,
      });

      const m1AfterM2Leave = await mobile1.waitForMessage(
        (f) => f.type === "relay.peerStatus" && f.mobileCount === 1
      );
      expect(m1AfterM2Leave).toEqual({
        type: "relay.peerStatus",
        bridgeOnline: true,
        mobileCount: 1,
      });

      // Disconnect Bridge -> mobile1 receives bridgeOnline: false
      await bridge.close();
      const m1BridgeOffline = await mobile1.waitForMessage(
        (f) => f.type === "relay.peerStatus" && f.bridgeOnline === false
      );
      expect(m1BridgeOffline).toEqual({
        type: "relay.peerStatus",
        bridgeOnline: false,
        mobileCount: 1,
      });

      // Bridge reconnects to the same room -> mobile1 receives bridgeOnline: true
      const bridgeReconnected = await openWs(srv.wsUrl);
      bridgeReconnected.sendJson({
        type: "relay.register",
        roomId: creds.roomId,
        pairingCode: creds.pairingCode,
        publicMeta: { bridgeName: "Gaming-PC" },
      });
      await bridgeReconnected.waitForMessage((f) => f.type === "relay.registered");

      const m1BridgeBackOnline = await mobile1.waitForMessage(
        (f) => f.type === "relay.peerStatus" && f.bridgeOnline === true
      );
      expect(m1BridgeBackOnline).toEqual({
        type: "relay.peerStatus",
        bridgeOnline: true,
        mobileCount: 1,
      });
    });

    it("forwards opaque zero-knowledge E2E frames both directions and returns BRIDGE_OFFLINE when bridge disconnects", async () => {
      const srv = await startServer();
      const creds = generateSessionCredentials();
      const keyBytes = decodeSecretKey(creds.secretKeyBase64Url);

      const bridge = await openWs(srv.wsUrl);
      bridge.sendJson({
        type: "relay.register",
        roomId: creds.roomId,
        pairingCode: creds.pairingCode,
      });
      await bridge.waitForMessage((f) => f.type === "relay.registered");

      const mobile = await openWs(srv.wsUrl);
      mobile.sendJson({ type: "relay.join", roomId: creds.roomId });
      await mobile.waitForMessage((f) => f.type === "relay.joined");

      // Mobile -> Bridge encrypted frame
      const m2bEnvelope = encryptEnvelope(
        keyBytes,
        1,
        { kind: "ping", ts: 123456789 },
        "mobile-device-1"
      );
      mobile.sendJson(m2bEnvelope);

      const receivedAtBridge = (await bridge.waitForMessage(
        (f) => f.type === "e2e"
      )) as E2EEnvelope;
      expect(receivedAtBridge).toEqual(m2bEnvelope);
      expect(decryptEnvelope(keyBytes, receivedAtBridge, 0)).toEqual({
        kind: "ping",
        ts: 123456789,
      });

      // Bridge -> Mobile encrypted frame (even opaque ciphertext never decrypted by relay)
      const b2mEnvelope = encryptEnvelope(keyBytes, 1, {
        kind: "pong",
        ts: 123456789,
      });
      bridge.sendJson(b2mEnvelope);

      const receivedAtMobile = (await mobile.waitForMessage(
        (f) => f.type === "e2e"
      )) as E2EEnvelope;
      expect(receivedAtMobile).toEqual(b2mEnvelope);
      expect(decryptEnvelope(keyBytes, receivedAtMobile, 0)).toEqual({
        kind: "pong",
        ts: 123456789,
      });

      // Disconnect bridge -> mobile sending E2E gets BRIDGE_OFFLINE
      await bridge.close();
      await mobile.waitForMessage(
        (f) => f.type === "relay.peerStatus" && f.bridgeOnline === false
      );

      const offlineEnvelope = encryptEnvelope(keyBytes, 2, {
        kind: "ping",
        ts: 999,
      });
      mobile.sendJson(offlineEnvelope);

      const offlineError = await mobile.waitForMessage(
        (f) => f.type === "relay.error"
      );
      expect(offlineError).toEqual({
        type: "relay.error",
        code: "BRIDGE_OFFLINE",
        message: "Desktop Bridge is currently offline",
      });
    });

    it("returns ROOM_NOT_FOUND for unknown rooms/codes and enforces sliding-window RATE_LIMITED on relay.joinByCode", async () => {
      const srv = await startServer({ maxJoinCodeAttemptsPerMin: 3 });

      const client = await openWs(srv.wsUrl, {
        "x-forwarded-for": "203.0.113.10",
      });

      // Unknown roomId via relay.join
      client.sendJson({ type: "relay.join", roomId: "nonexistent-room-id" });
      expect(await client.nextMessage()).toMatchObject({
        type: "relay.error",
        code: "ROOM_NOT_FOUND",
      });

      // 3 invalid joinByCode attempts return ROOM_NOT_FOUND
      for (let i = 0; i < 3; i++) {
        client.sendJson({ type: "relay.joinByCode", pairingCode: `ZZZZZ${i}` });
        const err = await client.nextMessage();
        expect(err).toMatchObject({
          type: "relay.error",
          code: "ROOM_NOT_FOUND",
        });
      }

      // 4th attempt within the 1-minute window is RATE_LIMITED
      client.sendJson({ type: "relay.joinByCode", pairingCode: "ZZZZZ9" });
      const rateLimited = await client.nextMessage();
      expect(rateLimited).toMatchObject({
        type: "relay.error",
        code: "RATE_LIMITED",
      });

      // Different IP is tracked independently and not rate-limited
      const otherIpClient = await openWs(srv.wsUrl, {
        "x-forwarded-for": "203.0.113.42",
      });
      otherIpClient.sendJson({ type: "relay.joinByCode", pairingCode: "NOPE99" });
      const otherErr = await otherIpClient.nextMessage();
      expect(otherErr).toMatchObject({
        type: "relay.error",
        code: "ROOM_NOT_FOUND",
      });
    });

    it("rejects malformed JSON, invalid frames, and unregistered E2E frames cleanly", async () => {
      const srv = await startServer();
      const client = await openWs(srv.wsUrl);

      client.ws.send("{not valid json");
      expect(await client.nextMessage()).toMatchObject({
        type: "relay.error",
        code: "INVALID_JSON",
      });

      client.sendJson({ type: "unknown.op" });
      expect(await client.nextMessage()).toMatchObject({
        type: "relay.error",
        code: "INVALID_FRAME",
      });

      const creds = generateSessionCredentials();
      const env = encryptEnvelope(creds.secretKeyBytes, 1, { kind: "ping", ts: 1 });
      client.sendJson(env);
      expect(await client.nextMessage()).toMatchObject({
        type: "relay.error",
        code: "NOT_IN_ROOM",
      });
    });
  });
});
