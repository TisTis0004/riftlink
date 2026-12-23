import { describe, expect, it } from "vitest";
import {
  BridgeSettingsSchema,
  E2EEnvelopeSchema,
  LcuCredentialsSchema,
  RelayControlFrameSchema,
  WampEventPayloadSchema,
  parseE2EEnvelope,
  parseRelayControlFrame,
} from "../src/index.js";

describe("@riftlink/shared protocol & Zod schemas", () => {
  describe("RelayControlFrameSchema", () => {
    it("accepts all 8 valid relay control frame variants", () => {
      const validFrames = [
        {
          type: "relay.register",
          roomId: "room-abc-123",
          pairingCode: "K7M2P9",
          publicMeta: { bridgeName: "Main-Desktop" },
        },
        {
          type: "relay.register",
          roomId: "room-abc-123",
          pairingCode: "K7M2P9",
        },
        {
          type: "relay.registered",
          roomId: "room-abc-123",
          pairingCode: "K7M2P9",
        },
        {
          type: "relay.join",
          roomId: "room-abc-123",
        },
        {
          type: "relay.joinByCode",
          pairingCode: "K7M2P9",
        },
        {
          type: "relay.joined",
          roomId: "room-abc-123",
          bridgeOnline: true,
          bridgeName: "Main-Desktop",
        },
        {
          type: "relay.joined",
          roomId: "room-abc-123",
          bridgeOnline: false,
        },
        {
          type: "relay.peerStatus",
          bridgeOnline: true,
          mobileCount: 0,
        },
        {
          type: "relay.peerStatus",
          bridgeOnline: true,
          mobileCount: 2,
        },
        {
          type: "relay.error",
          code: "ROOM_NOT_FOUND",
          message: "No active bridge for that pairing code",
        },
        {
          type: "e2e",
          seq: 1,
          nonce: "dGVzdC1ub25jZQ",
          box: "dGVzdC1ib3g",
          senderId: "bridge-1",
        },
        {
          type: "e2e",
          seq: 42,
          nonce: "dGVzdC1ub25jZQ",
          box: "dGVzdC1ib3g",
        },
      ] as const;

      for (const frame of validFrames) {
        const result = RelayControlFrameSchema.safeParse(frame);
        expect(result.success).toBe(true);
        expect(parseRelayControlFrame(frame)).toEqual(frame);
      }
    });

    it("rejects malformed relay control frames cleanly", () => {
      const invalidFrames: unknown[] = [
        null,
        undefined,
        "relay.join",
        {},
        { type: "relay.unknown", roomId: "room-1" },
        // register: pairingCode too short (< 4) or too long (> 16)
        { type: "relay.register", roomId: "room-1", pairingCode: "AB" },
        {
          type: "relay.register",
          roomId: "room-1",
          pairingCode: "ABCDEFGHIJKLMNOPQ",
        },
        // register: empty roomId or empty bridgeName
        { type: "relay.register", roomId: "", pairingCode: "ABCD12" },
        {
          type: "relay.register",
          roomId: "room-1",
          pairingCode: "ABCD12",
          publicMeta: { bridgeName: "" },
        },
        // registered: missing pairingCode
        { type: "relay.registered", roomId: "room-1" },
        // join: missing roomId or > 128 chars
        { type: "relay.join", roomId: "" },
        { type: "relay.join", roomId: "x".repeat(129) },
        // joinByCode: pairingCode too short
        { type: "relay.joinByCode", pairingCode: "123" },
        // joined: non-boolean bridgeOnline
        { type: "relay.joined", roomId: "room-1", bridgeOnline: "yes" },
        // peerStatus: negative or fractional mobileCount
        { type: "relay.peerStatus", bridgeOnline: true, mobileCount: -1 },
        { type: "relay.peerStatus", bridgeOnline: true, mobileCount: 1.5 },
        // error: empty code or missing message
        { type: "relay.error", code: "", message: "bad" },
        { type: "relay.error", code: "ERR" },
        // e2e: non-positive seq or empty nonce/box
        { type: "e2e", seq: 0, nonce: "abc", box: "def" },
        { type: "e2e", seq: -3, nonce: "abc", box: "def" },
        { type: "e2e", seq: 1.2, nonce: "abc", box: "def" },
        { type: "e2e", seq: 1, nonce: "", box: "def" },
        { type: "e2e", seq: 1, nonce: "abc", box: "" },
      ];

      for (const frame of invalidFrames) {
        const parsed = RelayControlFrameSchema.safeParse(frame);
        expect(parsed.success).toBe(false);
        expect(() => parseRelayControlFrame(frame)).toThrow();
      }
    });
  });

  describe("E2EEnvelopeSchema", () => {
    it("validates well-formed E2E envelopes and rejects malformed ones", () => {
      const valid = {
        type: "e2e" as const,
        seq: 7,
        nonce: "nonceBase64Url",
        box: "ciphertextBase64Url",
        senderId: "phone-1",
      };
      expect(parseE2EEnvelope(valid)).toEqual(valid);

      expect(
        E2EEnvelopeSchema.safeParse({
          type: "e2e",
          seq: 1,
          nonce: "n",
          box: "b",
        }).success
      ).toBe(true);

      expect(
        E2EEnvelopeSchema.safeParse({
          type: "plain",
          seq: 1,
          nonce: "n",
          box: "b",
        }).success
      ).toBe(false);

      expect(
        E2EEnvelopeSchema.safeParse({
          type: "e2e",
          seq: 1,
          nonce: "n",
          box: "b",
          senderId: "",
        }).success
      ).toBe(false);
    });
  });

  describe("BridgeSettingsSchema", () => {
    it("accepts valid bridge settings at boundary values", () => {
      expect(
        BridgeSettingsSchema.safeParse({
          autoAccept: false,
          autoAcceptDelayMs: 0,
        }).success
      ).toBe(true);

      expect(
        BridgeSettingsSchema.safeParse({
          autoAccept: true,
          autoAcceptDelayMs: 15000,
          leagueInstallDir: "C:\\Riot Games\\League of Legends",
        }).success
      ).toBe(true);
    });

    it("rejects out-of-range or non-integer autoAcceptDelayMs and wrong types", () => {
      expect(
        BridgeSettingsSchema.safeParse({
          autoAccept: true,
          autoAcceptDelayMs: -1,
        }).success
      ).toBe(false);

      expect(
        BridgeSettingsSchema.safeParse({
          autoAccept: true,
          autoAcceptDelayMs: 15001,
        }).success
      ).toBe(false);

      expect(
        BridgeSettingsSchema.safeParse({
          autoAccept: true,
          autoAcceptDelayMs: 1500.5,
        }).success
      ).toBe(false);

      expect(
        BridgeSettingsSchema.safeParse({
          autoAccept: "true",
          autoAcceptDelayMs: 1000,
        }).success
      ).toBe(false);
    });
  });

  describe("LcuCredentialsSchema", () => {
    it("accepts valid LCU credentials across supported protocols and sources", () => {
      const valid = {
        pid: 12345,
        port: 54321,
        password: "secret-remoting-token",
        protocol: "https" as const,
        source: "lockfile" as const,
        installDir: "/Applications/League of Legends.app",
      };
      expect(LcuCredentialsSchema.parse(valid)).toEqual(valid);

      for (const source of ["powershell", "wmic", "lockfile", "mock", "ps"] as const) {
        expect(
          LcuCredentialsSchema.safeParse({
            pid: 0,
            port: 1,
            password: "",
            protocol: "http",
            source,
          }).success
        ).toBe(true);
      }
    });

    it("rejects invalid ports, negative pid, unsupported protocol, or unknown source", () => {
      expect(
        LcuCredentialsSchema.safeParse({
          pid: -1,
          port: 443,
          password: "pw",
          protocol: "https",
        }).success
      ).toBe(false);

      expect(
        LcuCredentialsSchema.safeParse({
          pid: 100,
          port: 0,
          password: "pw",
          protocol: "https",
        }).success
      ).toBe(false);

      expect(
        LcuCredentialsSchema.safeParse({
          pid: 100,
          port: 65536,
          password: "pw",
          protocol: "https",
        }).success
      ).toBe(false);

      expect(
        LcuCredentialsSchema.safeParse({
          pid: 100,
          port: 50000,
          password: "pw",
          protocol: "wss",
        }).success
      ).toBe(false);

      expect(
        LcuCredentialsSchema.safeParse({
          pid: 100,
          port: 50000,
          password: "pw",
          protocol: "https",
          source: "registry",
        }).success
      ).toBe(false);
    });
  });

  describe("WampEventPayloadSchema", () => {
    it("accepts Create, Update, and Delete WAMP payloads with arbitrary data", () => {
      for (const eventType of ["Create", "Update", "Delete"] as const) {
        const payload = {
          uri: "/lol-gameflow/v1/gameflow-phase",
          eventType,
          data: eventType === "Delete" ? null : { phase: "ChampSelect" },
        };
        expect(WampEventPayloadSchema.parse(payload)).toEqual(payload);
      }
    });

    it("rejects invalid WAMP eventType or missing uri", () => {
      expect(
        WampEventPayloadSchema.safeParse({
          uri: "/lol-lobby/v2/lobby",
          eventType: "Patch",
          data: {},
        }).success
      ).toBe(false);

      expect(
        WampEventPayloadSchema.safeParse({
          eventType: "Update",
          data: {},
        }).success
      ).toBe(false);
    });
  });
});
