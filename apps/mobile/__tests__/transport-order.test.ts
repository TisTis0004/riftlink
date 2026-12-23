import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeBase64Url, type PairingPayload } from "@riftlink/shared";
import {
  RiftLinkConnection,
  orderTransportCandidates,
  type WebSocketConstructorLike,
  type WebSocketLike,
} from "../src/transport/connection";

function createTestSecretKey(): string {
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    bytes[i] = i + 1;
  }
  return encodeBase64Url(bytes);
}

describe("orderTransportCandidates & HTTPS-smart transport probing", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("places wss:// URLs ahead of ws:// URLs when page is HTTPS", () => {
    const ordered = orderTransportCandidates(
      [
        "ws://192.168.1.20:39481/ws",
        "ws://10.0.0.5:39481/ws",
        "wss://demo-tunnel.trycloudflare.com/ws",
      ],
      true
    );

    expect(ordered).toEqual([
      "wss://demo-tunnel.trycloudflare.com/ws",
      "ws://192.168.1.20:39481/ws",
      "ws://10.0.0.5:39481/ws",
    ]);
  });

  it("prefers direct LAN ws:// ahead of wss:// when page is HTTP or native WebView", () => {
    const ordered = orderTransportCandidates(
      [
        "wss://demo-tunnel.trycloudflare.com/ws",
        "ws://192.168.1.20:39481/ws",
      ],
      false
    );

    expect(ordered).toEqual([
      "ws://192.168.1.20:39481/ws",
      "wss://demo-tunnel.trycloudflare.com/ws",
    ]);
  });

  it("trims whitespace, ignores blanks, and deduplicates URLs while preserving group order", () => {
    const ordered = orderTransportCandidates(
      [
        "  ",
        "ws://192.168.1.10:39481/ws ",
        "wss://first.trycloudflare.com/ws",
        "ws://192.168.1.10:39481/ws",
        "wss://second.trycloudflare.com/ws",
        "wss://first.trycloudflare.com/ws",
      ],
      true
    );

    expect(ordered).toEqual([
      "wss://first.trycloudflare.com/ws",
      "wss://second.trycloudflare.com/ws",
      "ws://192.168.1.10:39481/ws",
    ]);
  });

  it("translates SecurityError on insecure ws:// into a clear Cloudflare tunnel guidance error", async () => {
    const attemptedUrls: string[] = [];

    class SecurityBlockingWebSocket implements WebSocketLike {
      readonly readyState = 3;
      onopen: ((event: unknown) => void) | null = null;
      onmessage: ((event: { data: unknown }) => void) | null = null;
      onclose: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;

      constructor(url: string) {
        attemptedUrls.push(url);
        const err = new Error(
          "An insecure WebSocket connection may not be initiated from a page loaded over HTTPS."
        );
        err.name = "SecurityError";
        throw err;
      }

      send(): void {}
      close(): void {}
    }

    const conn = new RiftLinkConnection(
      {
        onStateChange: () => {},
        onSnapshot: () => {},
        onWampEvent: () => {},
        onBridgeStatus: () => {},
        onRevoked: () => {},
      },
      {
        WebSocketCtor:
          SecurityBlockingWebSocket as unknown as WebSocketConstructorLike,
        lanProbeTimeoutMs: 250,
      }
    );

    const payload: PairingPayload = {
      lanUrls: ["ws://192.168.1.44:39481/ws"],
      roomId: "room-1",
      pairingCode: "ABCDEF",
      secretKeyBase64Url: createTestSecretKey(),
    };

    await expect(conn.connect(payload, "dev-https-1")).rejects.toThrow(
      "Blocked insecure ws:// from HTTPS page; use Cloudflare tunnel wss://"
    );
    expect(attemptedUrls).toEqual(["ws://192.168.1.44:39481/ws"]);
  });

  it("uses 6000ms probe timeout for wss:// tunnels while keeping lanProbeTimeoutMs for ws:// URLs", async () => {
    vi.useFakeTimers();

    class HangingWebSocket implements WebSocketLike {
      readonly readyState = 0;
      onopen: ((event: unknown) => void) | null = null;
      onmessage: ((event: { data: unknown }) => void) | null = null;
      onclose: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      send(): void {}
      close(): void {}
    }

    const conn = new RiftLinkConnection(
      {
        onStateChange: () => {},
        onSnapshot: () => {},
        onWampEvent: () => {},
        onBridgeStatus: () => {},
        onRevoked: () => {},
      },
      {
        WebSocketCtor: HangingWebSocket as unknown as WebSocketConstructorLike,
        lanProbeTimeoutMs: 400,
      }
    );

    const payload: PairingPayload = {
      lanUrls: [
        "ws://192.168.1.44:39481/ws",
        "wss://hang-test.trycloudflare.com/ws",
      ],
      roomId: "room-2",
      pairingCode: "ABCDEF",
      secretKeyBase64Url: createTestSecretKey(),
    };

    const connectPromise = conn.connect(payload, "dev-timeout-1");
    // Attach rejection handler immediately so vitest never sees an unhandled rejection
    const settledError = connectPromise.then(
      () => null,
      (err: unknown) => (err instanceof Error ? err.message : String(err))
    );

    // Advance 400ms for ws:// probe + 5999ms into wss:// probe (should still be pending)
    await vi.advanceTimersByTimeAsync(400 + 5_500);
    // Advance the remaining 500ms so wss:// hits 6000ms
    await vi.advanceTimersByTimeAsync(600);

    const errMsg = await settledError;
    expect(errMsg).toContain("timed out after 400ms");
    expect(errMsg).toContain("timed out after 6000ms");
  });
});
