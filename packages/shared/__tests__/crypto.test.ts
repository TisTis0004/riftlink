import { describe, expect, it } from "vitest";
import nacl from "tweetnacl";
import {
  NONCE_BYTE_LENGTH,
  PAIRING_CODE_ALPHABET,
  PAIRING_CODE_LENGTH,
  ROOM_ID_BYTE_LENGTH,
  SECRET_KEY_BYTE_LENGTH,
  buildCompactPairingUrl,
  buildPairingUrl,
  decodeBase64Url,
  decodeSecretKey,
  decryptEnvelope,
  encodeBase64Url,
  encryptEnvelope,
  generateSessionCredentials,
  parsePairingInput,
  type E2EEnvelope,
  type PairingPayload,
} from "../src/index.js";

describe("@riftlink/shared crypto", () => {
  describe("Base64URL encoding and decoding", () => {
    it("round-trips arbitrary byte arrays without padding or URL-unsafe characters", () => {
      const sample = nacl.randomBytes(65);
      const encoded = encodeBase64Url(sample);
      expect(encoded).not.toMatch(/[+/=]/);
      expect(decodeBase64Url(encoded)).toEqual(sample);
    });

    it("handles empty inputs cleanly", () => {
      expect(encodeBase64Url(new Uint8Array(0))).toBe("");
      expect(decodeBase64Url("")).toEqual(new Uint8Array(0));
      expect(decodeBase64Url("   ")).toEqual(new Uint8Array(0));
    });

    it("rejects malformed Base64URL strings", () => {
      expect(() => decodeBase64Url("abc+def")).toThrow(/disallowed characters/i);
      expect(() => decodeBase64Url("abc/def")).toThrow(/disallowed characters/i);
      expect(() => decodeBase64Url("abc=")).toThrow(/disallowed characters/i);
      expect(() => decodeBase64Url("a")).toThrow(/illegal length/i);
    });
  });

  describe("generateSessionCredentials", () => {
    it("generates a 32-byte secret key, 6-char unambiguous pairing code, and 16-byte roomId", () => {
      const creds = generateSessionCredentials();

      expect(creds.secretKeyBytes).toBeInstanceOf(Uint8Array);
      expect(creds.secretKeyBytes.length).toBe(SECRET_KEY_BYTE_LENGTH);
      expect(SECRET_KEY_BYTE_LENGTH).toBe(32);

      const decodedKey = decodeSecretKey(creds.secretKeyBase64Url);
      expect(decodedKey).toEqual(creds.secretKeyBytes);

      const decodedRoom = decodeBase64Url(creds.roomId);
      expect(decodedRoom.length).toBe(ROOM_ID_BYTE_LENGTH);

      expect(creds.pairingCode).toHaveLength(PAIRING_CODE_LENGTH);
      expect(PAIRING_CODE_LENGTH).toBe(6);

      for (const ch of creds.pairingCode) {
        expect(PAIRING_CODE_ALPHABET).toContain(ch);
      }
      // Ambiguous characters (0, O, 1, I) must never appear
      expect(creds.pairingCode).not.toMatch(/[0O1I]/);
    });

    it("produces unique roomIds and secret keys across invocations", () => {
      const roomIds = new Set<string>();
      const keys = new Set<string>();
      for (let i = 0; i < 25; i++) {
        const creds = generateSessionCredentials();
        roomIds.add(creds.roomId);
        keys.add(creds.secretKeyBase64Url);
      }
      expect(roomIds.size).toBe(25);
      expect(keys.size).toBe(25);
    });
  });

  describe("encryptEnvelope & decryptEnvelope", () => {
    it("round-trips complex nested JSON payloads and preserves optional senderId", () => {
      const creds = generateSessionCredentials();
      const complexPayload = {
        kind: "rpc.res",
        id: "req-42",
        ok: true,
        data: {
          summoner: {
            gameName: "Faker",
            tagLine: "KR1",
            unicode: "페이커 ✨🔥",
            level: 512,
          },
          perks: [8010, 9111, 9104, 8014, 8139, 8135, 5008, 5008, 5001],
          flags: { autoAccept: true, nullable: null },
          nested: [{ a: 1, b: [true, false, "text"] }],
        },
      };

      const envelope = encryptEnvelope(
        creds.secretKeyBytes,
        1,
        complexPayload,
        "mobile-device-1"
      );

      expect(envelope.type).toBe("e2e");
      expect(envelope.seq).toBe(1);
      expect(envelope.senderId).toBe("mobile-device-1");
      expect(decodeBase64Url(envelope.nonce).length).toBe(NONCE_BYTE_LENGTH);
      expect(envelope.box.length).toBeGreaterThan(0);

      const decrypted = decryptEnvelope<typeof complexPayload>(
        creds.secretKeyBytes,
        envelope,
        0
      );
      expect(decrypted).toEqual(complexPayload);
    });

    it("omits senderId when not provided or empty", () => {
      const creds = generateSessionCredentials();
      const env1 = encryptEnvelope(creds.secretKeyBytes, 1, { ping: true });
      const env2 = encryptEnvelope(creds.secretKeyBytes, 2, { ping: true }, "");

      expect(env1.senderId).toBeUndefined();
      expect(env2.senderId).toBeUndefined();
      expect(decryptEnvelope(creds.secretKeyBytes, env1, 0)).toEqual({ ping: true });
      expect(decryptEnvelope(creds.secretKeyBytes, env2, 1)).toEqual({ ping: true });
    });

    it("uses a fresh random nonce for every encryption of the same payload", () => {
      const creds = generateSessionCredentials();
      const env1 = encryptEnvelope(creds.secretKeyBytes, 1, { same: "payload" });
      const env2 = encryptEnvelope(creds.secretKeyBytes, 1, { same: "payload" });

      expect(env1.nonce).not.toBe(env2.nonce);
      expect(env1.box).not.toBe(env2.box);
    });

    it("rejects replayed envelopes when seq <= lastSeenSeq", () => {
      const creds = generateSessionCredentials();
      const env5 = encryptEnvelope(creds.secretKeyBytes, 5, { msg: "fifth" });

      // Equal seq rejected
      expect(() => decryptEnvelope(creds.secretKeyBytes, env5, 5)).toThrow(
        /Replay detected/i
      );
      // Older seq rejected
      expect(() => decryptEnvelope(creds.secretKeyBytes, env5, 10)).toThrow(
        /Replay detected/i
      );
      // Strictly greater seq accepted
      expect(decryptEnvelope(creds.secretKeyBytes, env5, 4)).toEqual({
        msg: "fifth",
      });
    });

    it("rejects tampered ciphertext", () => {
      const creds = generateSessionCredentials();
      const envelope = encryptEnvelope(creds.secretKeyBytes, 1, { secret: "data" });

      const boxBytes = decodeBase64Url(envelope.box);
      boxBytes[boxBytes.length - 1] ^= 0xff;
      const tampered: E2EEnvelope = {
        ...envelope,
        box: encodeBase64Url(boxBytes),
      };

      expect(() => decryptEnvelope(creds.secretKeyBytes, tampered, 0)).toThrow(
        /Failed to authenticate or decrypt/i
      );
    });

    it("rejects truncated ciphertext shorter than authentication tag", () => {
      const creds = generateSessionCredentials();
      const envelope = encryptEnvelope(creds.secretKeyBytes, 1, { secret: "data" });
      const shortBox = encodeBase64Url(new Uint8Array(8));

      expect(() =>
        decryptEnvelope(creds.secretKeyBytes, { ...envelope, box: shortBox }, 0)
      ).toThrow(/shorter than authentication tag/i);
    });

    it("rejects tampered outer sequence number (seq binding check)", () => {
      const creds = generateSessionCredentials();
      const envelope = encryptEnvelope(creds.secretKeyBytes, 3, { action: "lock" });

      const tamperedSeq: E2EEnvelope = {
        ...envelope,
        seq: 4,
      };

      expect(() => decryptEnvelope(creds.secretKeyBytes, tamperedSeq, 3)).toThrow(
        /sequence tampering detected/i
      );
    });

    it("rejects decryption with the wrong secret key", () => {
      const sender = generateSessionCredentials();
      const attacker = generateSessionCredentials();
      const envelope = encryptEnvelope(sender.secretKeyBytes, 1, { hello: "world" });

      expect(() => decryptEnvelope(attacker.secretKeyBytes, envelope, 0)).toThrow(
        /Failed to authenticate or decrypt/i
      );
    });

    it("rejects invalid nonce length", () => {
      const creds = generateSessionCredentials();
      const envelope = encryptEnvelope(creds.secretKeyBytes, 1, { hello: "world" });

      const shortNonce = encodeBase64Url(nacl.randomBytes(16));
      const longNonce = encodeBase64Url(nacl.randomBytes(32));

      expect(() =>
        decryptEnvelope(creds.secretKeyBytes, { ...envelope, nonce: shortNonce }, 0)
      ).toThrow(/Invalid E2E nonce length/i);
      expect(() =>
        decryptEnvelope(creds.secretKeyBytes, { ...envelope, nonce: longNonce }, 0)
      ).toThrow(/Invalid E2E nonce length/i);
    });

    it("validates secret key length and sequence numbers in encryptEnvelope & decryptEnvelope", () => {
      const creds = generateSessionCredentials();
      const badKey = new Uint8Array(16);

      expect(() => encryptEnvelope(badKey, 1, {})).toThrow(/Invalid secret key/i);
      expect(() => encryptEnvelope(creds.secretKeyBytes, 0, {})).toThrow(
        /Invalid sequence number/i
      );
      expect(() => encryptEnvelope(creds.secretKeyBytes, -5, {})).toThrow(
        /Invalid sequence number/i
      );
      expect(() => encryptEnvelope(creds.secretKeyBytes, 1.5, {})).toThrow(
        /Invalid sequence number/i
      );

      const validEnv = encryptEnvelope(creds.secretKeyBytes, 1, { ok: true });
      expect(() => decryptEnvelope(badKey, validEnv, 0)).toThrow(
        /Invalid secret key/i
      );
      expect(() => decryptEnvelope(creds.secretKeyBytes, validEnv, -1)).toThrow(
        /Invalid lastSeenSeq/i
      );
      expect(() =>
        decryptEnvelope(creds.secretKeyBytes, { ...validEnv, seq: 0 }, 0)
      ).toThrow(/Invalid E2E envelope sequence number/i);
    });
  });

  describe("buildPairingUrl & parsePairingInput", () => {
    it("places secret key strictly in #key= hash fragment and never in pathname or query string", () => {
      const creds = generateSessionCredentials();
      const payload: PairingPayload = {
        pwaBaseUrl: "https://riftlink.app",
        relayUrl: "wss://relay.riftlink.app/ws",
        lanUrls: ["ws://192.168.1.42:49152", "ws://10.0.0.5:49152"],
        roomId: creds.roomId,
        pairingCode: creds.pairingCode,
        secretKeyBase64Url: creds.secretKeyBase64Url,
        bridgeName: "Gaming-PC",
      };

      const urlStr = buildPairingUrl(payload);
      const parsed = new URL(urlStr);

      expect(parsed.origin).toBe("https://riftlink.app");
      expect(parsed.pathname).toBe("/pair");
      // Secret key MUST NOT be in pathname or query string
      expect(parsed.pathname).not.toContain(creds.secretKeyBase64Url);
      expect(parsed.search).not.toContain(creds.secretKeyBase64Url);
      expect(parsed.searchParams.get("key")).toBeNull();
      expect(parsed.searchParams.get("secretKey")).toBeNull();
      // Secret key MUST live in #key=... hash fragment
      expect(parsed.hash).toBe(`#key=${creds.secretKeyBase64Url}`);

      // Public routing metadata in query params
      expect(parsed.searchParams.get("room")).toBe(creds.roomId);
      expect(parsed.searchParams.get("code")).toBe(creds.pairingCode);
      expect(parsed.searchParams.get("relay")).toBe("wss://relay.riftlink.app/ws");
      expect(parsed.searchParams.get("lan")).toBe(
        "ws://192.168.1.42:49152,ws://10.0.0.5:49152"
      );
      expect(parsed.searchParams.get("name")).toBe("Gaming-PC");

      // Round-trip back via parsePairingInput
      const roundTripped = parsePairingInput(urlStr);
      expect(roundTripped).toEqual(payload);
    });

    it("buildCompactPairingUrl produces ultra-short (<135 char) QR URLs and round-trips cleanly", () => {
      const creds = generateSessionCredentials();
      const compactUrl = buildCompactPairingUrl({
        pwaBaseUrl: "https://tistis0004.github.io/riftlink",
        lanUrls: [
          "wss://swift-gold-fox-42.trycloudflare.com/ws",
          "ws://192.168.1.50:47820/ws",
          "ws://172.24.160.1:47820/ws",
        ],
        roomId: creds.roomId,
        pairingCode: creds.pairingCode,
        secretKeyBase64Url: creds.secretKeyBase64Url,
        bridgeName: "DESKTOP-GAMING-RIG (RiftLink)",
      });

      expect(compactUrl.length).toBeLessThan(135);
      const parsedUrl = new URL(compactUrl);
      expect(parsedUrl.search).not.toContain(creds.secretKeyBase64Url);
      expect(parsedUrl.hash).toBe(`#k=${creds.secretKeyBase64Url}`);

      const decoded = parsePairingInput(compactUrl);
      expect(decoded.secretKeyBase64Url).toBe(creds.secretKeyBase64Url);
      expect(decoded.pairingCode).toBe(creds.pairingCode);
      expect(decoded.lanUrls).toEqual([
        "wss://swift-gold-fox-42.trycloudflare.com/ws",
        "ws://192.168.1.50:47820/ws",
      ]);
      expect(decoded.pwaBaseUrl).toBe("https://tistis0004.github.io/riftlink");
    });

    it("derives https/http pair base from relayUrl or falls back to riftlink://pair", () => {
      const creds = generateSessionCredentials();

      const fromWss = buildPairingUrl({
        relayUrl: "wss://relay.example.com:8443/ws",
        lanUrls: [],
        roomId: creds.roomId,
        pairingCode: creds.pairingCode,
        secretKeyBase64Url: creds.secretKeyBase64Url,
      });
      expect(fromWss.startsWith("https://relay.example.com:8443/pair?")).toBe(true);
      expect(new URL(fromWss).hash).toBe(`#key=${creds.secretKeyBase64Url}`);

      const fromWs = buildPairingUrl({
        relayUrl: "ws://192.168.1.10:8080/ws",
        lanUrls: [],
        roomId: creds.roomId,
        pairingCode: creds.pairingCode,
        secretKeyBase64Url: creds.secretKeyBase64Url,
      });
      expect(fromWs.startsWith("http://192.168.1.10:8080/pair?")).toBe(true);

      const customScheme = buildPairingUrl({
        lanUrls: ["ws://192.168.1.10:49152"],
        roomId: creds.roomId,
        pairingCode: creds.pairingCode,
        secretKeyBase64Url: creds.secretKeyBase64Url,
      });
      expect(customScheme.startsWith("riftlink://pair?")).toBe(true);
      expect(new URL(customScheme).search).not.toContain(creds.secretKeyBase64Url);
      expect(new URL(customScheme).hash).toBe(`#key=${creds.secretKeyBase64Url}`);
    });

    it("parses https://.../pair?...#key=..., riftlink://pair?...#key=..., and raw JSON strings", () => {
      const creds = generateSessionCredentials();

      // 1. HTTPS URL with subpath
      const httpsUrl = `https://play.riftlink.gg/app/pair?relay=${encodeURIComponent(
        "wss://relay.riftlink.gg/ws"
      )}&lan=${encodeURIComponent("ws://192.168.0.2:49152")}&room=${
        creds.roomId
      }&code=${creds.pairingCode.toLowerCase()}&name=DeskPC#key=${
        creds.secretKeyBase64Url
      }`;
      const fromHttps = parsePairingInput(httpsUrl);
      expect(fromHttps).toEqual({
        pwaBaseUrl: "https://play.riftlink.gg/app",
        relayUrl: "wss://relay.riftlink.gg/ws",
        lanUrls: ["ws://192.168.0.2:49152"],
        roomId: creds.roomId,
        pairingCode: creds.pairingCode,
        secretKeyBase64Url: creds.secretKeyBase64Url,
        bridgeName: "DeskPC",
      });

      // 2. riftlink:// deep link
      const deepLink = `riftlink://pair?room=${creds.roomId}&code=${creds.pairingCode}&lan=ws%3A%2F%2F10.0.0.2%3A49152#key=${creds.secretKeyBase64Url}`;
      const fromDeepLink = parsePairingInput(deepLink);
      expect(fromDeepLink).toEqual({
        lanUrls: ["ws://10.0.0.2:49152"],
        roomId: creds.roomId,
        pairingCode: creds.pairingCode,
        secretKeyBase64Url: creds.secretKeyBase64Url,
      });
      expect(fromDeepLink.pwaBaseUrl).toBeUndefined();

      // 3. Raw JSON string (with secretKeyBase64Url)
      const jsonInput = JSON.stringify({
        pwaBaseUrl: "https://riftlink.app",
        relayUrl: "wss://relay.riftlink.app/ws",
        lanUrls: ["ws://192.168.1.9:49152"],
        roomId: creds.roomId,
        pairingCode: creds.pairingCode.toLowerCase(),
        secretKeyBase64Url: creds.secretKeyBase64Url,
        bridgeName: "HomeRig",
      });
      expect(parsePairingInput(jsonInput)).toEqual({
        pwaBaseUrl: "https://riftlink.app",
        relayUrl: "wss://relay.riftlink.app/ws",
        lanUrls: ["ws://192.168.1.9:49152"],
        roomId: creds.roomId,
        pairingCode: creds.pairingCode,
        secretKeyBase64Url: creds.secretKeyBase64Url,
        bridgeName: "HomeRig",
      });

      // 4. Raw JSON string using `key` shorthand alias
      const jsonAliasInput = JSON.stringify({
        roomId: creds.roomId,
        pairingCode: creds.pairingCode,
        key: creds.secretKeyBase64Url,
      });
      expect(parsePairingInput(jsonAliasInput)).toEqual({
        lanUrls: [],
        roomId: creds.roomId,
        pairingCode: creds.pairingCode,
        secretKeyBase64Url: creds.secretKeyBase64Url,
      });
    });

    it("rejects invalid pairing inputs, missing #key fragment, and malformed keys", () => {
      const creds = generateSessionCredentials();
      const shortKey = encodeBase64Url(new Uint8Array(16));

      expect(() => parsePairingInput("")).toThrow(/empty/i);
      expect(() => parsePairingInput("not-a-valid-url")).toThrow(
        /Invalid pairing input/i
      );
      expect(() =>
        parsePairingInput(
          `ftp://example.com/pair?room=${creds.roomId}&code=${creds.pairingCode}#key=${creds.secretKeyBase64Url}`
        )
      ).toThrow(/Unsupported pairing URL protocol/i);

      // Missing #key fragment entirely (even if key is mistakenly in query string)
      expect(() =>
        parsePairingInput(
          `https://riftlink.app/pair?room=${creds.roomId}&code=${creds.pairingCode}&key=${creds.secretKeyBase64Url}`
        )
      ).toThrow(/missing secret key in #key=/i);

      // Short / invalid key in #key fragment
      expect(() =>
        parsePairingInput(
          `https://riftlink.app/pair?room=${creds.roomId}&code=${creds.pairingCode}#key=${shortKey}`
        )
      ).toThrow(/Invalid secret key length/i);

      // Missing room or code
      expect(() =>
        parsePairingInput(
          `https://riftlink.app/pair?code=${creds.pairingCode}#key=${creds.secretKeyBase64Url}`
        )
      ).toThrow(/missing required 'room'/i);
      expect(() =>
        parsePairingInput(
          `https://riftlink.app/pair?room=${creds.roomId}#key=${creds.secretKeyBase64Url}`
        )
      ).toThrow(/missing required 'code'/i);

      // Malformed JSON or missing JSON fields
      expect(() => parsePairingInput("{bad json")).toThrow(/Invalid pairing JSON/i);
      expect(() =>
        parsePairingInput(JSON.stringify({ roomId: creds.roomId, pairingCode: creds.pairingCode }))
      ).toThrow(/missing 'secretKeyBase64Url'/i);
      expect(() =>
        parsePairingInput(
          JSON.stringify({
            roomId: creds.roomId,
            pairingCode: creds.pairingCode,
            secretKeyBase64Url: shortKey,
          })
        )
      ).toThrow(/Invalid secret key length/i);
    });

    it("rejects buildPairingUrl when required credentials are missing or invalid", () => {
      const creds = generateSessionCredentials();
      expect(() =>
        buildPairingUrl({
          lanUrls: [],
          roomId: "",
          pairingCode: creds.pairingCode,
          secretKeyBase64Url: creds.secretKeyBase64Url,
        })
      ).toThrow(/roomId is required/i);

      expect(() =>
        buildPairingUrl({
          lanUrls: [],
          roomId: creds.roomId,
          pairingCode: "",
          secretKeyBase64Url: creds.secretKeyBase64Url,
        })
      ).toThrow(/pairingCode is required/i);

      expect(() =>
        buildPairingUrl({
          lanUrls: [],
          roomId: creds.roomId,
          pairingCode: creds.pairingCode,
          secretKeyBase64Url: encodeBase64Url(new Uint8Array(8)),
        })
      ).toThrow(/Invalid secret key length/i);
    });
  });
});
