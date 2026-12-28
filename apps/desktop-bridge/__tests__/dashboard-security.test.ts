import http, { type IncomingMessage } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { DesktopBridge, isTrustedLocalRequest } from "../src/bridge-core.js";

function sendRawHttpRequest(options: {
  port: number;
  method: "GET" | "POST";
  path: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{ status: number; body: string; contentType: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: options.port,
        method: options.method,
        path: options.path,
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer | string) => {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk);
        });
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
            contentType: String(res.headers["content-type"] ?? ""),
          });
        });
      }
    );
    req.on("error", reject);
    if (options.body !== undefined) {
      req.write(options.body);
    }
    req.end();
  });
}

function makeFakeReq(overrides: {
  remoteAddress?: string;
  method?: string;
  headers?: Record<string, string>;
}): IncomingMessage {
  return {
    method: overrides.method ?? "GET",
    headers: overrides.headers ?? { host: "127.0.0.1:47820" },
    socket: {
      remoteAddress: overrides.remoteAddress ?? "127.0.0.1",
    },
  } as unknown as IncomingMessage;
}

describe("isTrustedLocalRequest unit checks", () => {
  it("accepts loopback remoteAddress with 127.0.0.1, localhost, or [::1] Host header", () => {
    expect(
      isTrustedLocalRequest(
        makeFakeReq({
          remoteAddress: "127.0.0.1",
          headers: { host: "127.0.0.1:47820" },
        })
      )
    ).toBe(true);

    expect(
      isTrustedLocalRequest(
        makeFakeReq({
          remoteAddress: "::1",
          headers: { host: "localhost:47820" },
        })
      )
    ).toBe(true);

    expect(
      isTrustedLocalRequest(
        makeFakeReq({
          remoteAddress: "::ffff:127.0.0.1",
          headers: { host: "[::1]:47820" },
        })
      )
    ).toBe(true);
  });

  it("rejects non-loopback remoteAddress", () => {
    expect(
      isTrustedLocalRequest(
        makeFakeReq({
          remoteAddress: "192.168.1.42",
          headers: { host: "127.0.0.1:47820" },
        })
      )
    ).toBe(false);
  });

  it("rejects all Cloudflare and reverse-proxy headers", () => {
    for (const header of [
      "cf-connecting-ip",
      "cf-ray",
      "cdn-loop",
      "x-forwarded-for",
      "x-forwarded-host",
      "forwarded",
    ]) {
      expect(
        isTrustedLocalRequest(
          makeFakeReq({
            headers: {
              host: "127.0.0.1:47820",
              [header]: "203.0.113.10",
            },
          })
        )
      ).toBe(false);
    }
  });

  it("rejects non-local Host headers (DNS rebinding / trycloudflare tunnel)", () => {
    expect(
      isTrustedLocalRequest(
        makeFakeReq({ headers: { host: "evil.trycloudflare.com" } })
      )
    ).toBe(false);
    expect(
      isTrustedLocalRequest(
        makeFakeReq({ headers: { host: "127.0.0.1.attacker.com:47820" } })
      )
    ).toBe(false);
    expect(isTrustedLocalRequest(makeFakeReq({ headers: {} }))).toBe(false);
  });

  it("validates Origin header on POST requests", () => {
    expect(
      isTrustedLocalRequest(
        makeFakeReq({
          method: "POST",
          headers: {
            host: "127.0.0.1:47820",
            origin: "http://127.0.0.1:47820",
          },
        })
      )
    ).toBe(true);

    expect(
      isTrustedLocalRequest(
        makeFakeReq({
          method: "POST",
          headers: {
            host: "127.0.0.1:47820",
            origin: "http://localhost:47820",
          },
        })
      )
    ).toBe(true);

    expect(
      isTrustedLocalRequest(
        makeFakeReq({
          method: "POST",
          headers: {
            host: "127.0.0.1:47820",
            origin: "https://evil.trycloudflare.com",
          },
        })
      )
    ).toBe(false);

    expect(
      isTrustedLocalRequest(
        makeFakeReq({
          method: "POST",
          headers: {
            host: "127.0.0.1:47820",
            origin: "null",
          },
        })
      )
    ).toBe(false);
  });
});

describe("DesktopBridge localhost-only dashboard HTTP security", () => {
  let bridge: DesktopBridge | null = null;

  afterEach(async () => {
    if (bridge) {
      await bridge.stop();
      bridge = null;
    }
  });

  async function startBridge(): Promise<number> {
    bridge = new DesktopBridge({
      bridgeName: "SecTestBridge",
      lanPort: 0,
      mockLcu: true,
      disableConfigPersistence: true,
      enableTunnel: false,
    });
    await bridge.start();
    return bridge.getLanPort();
  }

  it("returns 403 on /, /api/status, /api/qr.svg, POST /api/rotate-session, and POST /api/tunnel for proxied or tunneled Host requests", async () => {
    const port = await startBridge();
    const expectedError = {
      error: "Dashboard is only available locally on this PC",
    };

    const untrustedHeaderSets: Array<Record<string, string>> = [
      { host: `127.0.0.1:${port}`, "cf-connecting-ip": "198.51.100.7" },
      { host: `127.0.0.1:${port}`, "cf-ray": "8c1234567890abcd-SJC" },
      { host: `127.0.0.1:${port}`, "x-forwarded-for": "198.51.100.7" },
      { host: "evil.trycloudflare.com" },
    ];

    const protectedRoutes: Array<{
      method: "GET" | "POST";
      path: string;
      body?: string;
    }> = [
      { method: "GET", path: "/" },
      { method: "GET", path: "/api/status" },
      { method: "GET", path: "/api/qr.svg" },
      { method: "POST", path: "/api/rotate-session" },
      {
        method: "POST",
        path: "/api/tunnel",
        body: JSON.stringify({ enabled: false }),
      },
      {
        method: "POST",
        path: "/api/settings/desktop-integration",
        body: JSON.stringify({ firstRunCompleted: true }),
      },
    ];

    for (const headers of untrustedHeaderSets) {
      for (const route of protectedRoutes) {
        const res = await sendRawHttpRequest({
          port,
          method: route.method,
          path: route.path,
          headers: {
            ...headers,
            ...(route.body ? { "content-type": "application/json" } : {}),
          },
          body: route.body,
        });
        expect(res.status).toBe(403);
        expect(JSON.parse(res.body)).toEqual(expectedError);
      }
    }

    // Cross-origin POST with evil Origin must also return 403
    const evilOriginRes = await sendRawHttpRequest({
      port,
      method: "POST",
      path: "/api/rotate-session",
      headers: {
        host: `127.0.0.1:${port}`,
        origin: "https://evil.example",
      },
    });
    expect(evilOriginRes.status).toBe(403);
    expect(JSON.parse(evilOriginRes.body)).toEqual(expectedError);
  });

  it("allows legitimate 127.0.0.1:<port> requests and keeps /healthz public even with proxy headers and tunneled Host", async () => {
    const port = await startBridge();
    const localHost = `127.0.0.1:${port}`;

    // Legitimate local GETs return 200
    const rootRes = await sendRawHttpRequest({
      port,
      method: "GET",
      path: "/",
      headers: { host: localHost },
    });
    expect(rootRes.status).toBe(200);
    expect(rootRes.body).toContain("Mobile Data Access");
    expect(rootRes.body).toContain("Copy Pairing Link");
    expect(rootRes.body).toContain("Advanced Options");
    expect(rootRes.body).toContain("End-to-end encrypted &amp; private");

    const statusRes = await sendRawHttpRequest({
      port,
      method: "GET",
      path: "/api/status",
      headers: { host: localHost },
    });
    expect(statusRes.status).toBe(200);
    expect(JSON.parse(statusRes.body)).toMatchObject({
      bridgeName: "SecTestBridge",
      tunnel: { status: "idle" },
    });

    const qrRes = await sendRawHttpRequest({
      port,
      method: "GET",
      path: "/api/qr.svg",
      headers: { host: localHost },
    });
    expect(qrRes.status).toBe(200);
    expect(qrRes.body).toContain("<svg");

    // Legitimate local POST /api/tunnel { enabled: false } returns 200
    const tunnelDisableRes = await sendRawHttpRequest({
      port,
      method: "POST",
      path: "/api/tunnel",
      headers: {
        host: localHost,
        origin: `http://${localHost}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ enabled: false }),
    });
    expect(tunnelDisableRes.status).toBe(200);
    expect(JSON.parse(tunnelDisableRes.body)).toMatchObject({
      ok: true,
      tunnel: { status: "idle" },
    });

    // Public /healthz remains accessible through Cloudflare Quick Tunnel!
    const healthRes = await sendRawHttpRequest({
      port,
      method: "GET",
      path: "/healthz",
      headers: {
        host: "public-demo.trycloudflare.com",
        "cf-connecting-ip": "203.0.113.99",
        "cf-ray": "8cabcdef12345678-LAX",
        "x-forwarded-for": "203.0.113.99",
      },
    });
    expect(healthRes.status).toBe(200);
    expect(JSON.parse(healthRes.body)).toMatchObject({
      ok: true,
      service: "riftlink-bridge",
    });
  });
});
