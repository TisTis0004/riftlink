import nacl from "tweetnacl";
import naclUtil from "tweetnacl-util";
import type { E2EEnvelope } from "./protocol.js";

export const PAIRING_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const PAIRING_CODE_LENGTH = 6;
export const ROOM_ID_BYTE_LENGTH = 16;
export const SECRET_KEY_BYTE_LENGTH = nacl.secretbox.keyLength; // 32 bytes
export const NONCE_BYTE_LENGTH = nacl.secretbox.nonceLength; // 24 bytes

export interface SessionCredentials {
  roomId: string;
  pairingCode: string;
  secretKeyBase64Url: string;
  secretKeyBytes: Uint8Array;
}

export interface PairingPayload {
  pwaBaseUrl?: string;
  relayUrl?: string;
  lanUrls: string[];
  roomId: string;
  pairingCode: string;
  secretKeyBase64Url: string;
  bridgeName?: string;
}

/**
 * Pure Base64URL encoder (RFC 4648 §5, unpadded) that works in Node, Bun,
 * React Native, and browsers without depending on Node's Buffer.
 */
export function encodeBase64Url(bytes: Uint8Array): string {
  return naclUtil
    .encodeBase64(bytes)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

/**
 * Pure Base64URL decoder (RFC 4648 §5) that works in Node, Bun,
 * React Native, and browsers without depending on Node's Buffer.
 */
export function decodeBase64Url(input: string): Uint8Array {
  if (typeof input !== "string") {
    throw new Error("Invalid Base64URL input: expected string");
  }
  const normalized = input.trim();
  if (normalized.length === 0) {
    return new Uint8Array(0);
  }
  if (!/^[A-Za-z0-9_-]+$/.test(normalized)) {
    throw new Error("Invalid Base64URL input: contains disallowed characters");
  }
  const rem = normalized.length % 4;
  if (rem === 1) {
    throw new Error("Invalid Base64URL input: illegal length");
  }
  const base64 = normalized
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(normalized.length + ((4 - rem) % 4), "=");
  return naclUtil.decodeBase64(base64);
}

/**
 * Generates fresh E2EE session credentials:
 * - roomId: 16 random bytes (Base64URL)
 * - pairingCode: 6 unambiguous uppercase alphanumeric characters
 * - secretKeyBytes / secretKeyBase64Url: 32 random bytes for TweetNaCl secretbox
 */
export function generateSessionCredentials(): SessionCredentials {
  const roomBytes = nacl.randomBytes(ROOM_ID_BYTE_LENGTH);
  const codeBytes = nacl.randomBytes(PAIRING_CODE_LENGTH);
  const secretKeyBytes = nacl.randomBytes(SECRET_KEY_BYTE_LENGTH);

  let pairingCode = "";
  for (let i = 0; i < PAIRING_CODE_LENGTH; i++) {
    // PAIRING_CODE_ALPHABET has length 32 (power of 2), so & 0x1f is unbiased.
    pairingCode += PAIRING_CODE_ALPHABET[codeBytes[i] & 0x1f];
  }

  return {
    roomId: encodeBase64Url(roomBytes),
    pairingCode,
    secretKeyBase64Url: encodeBase64Url(secretKeyBytes),
    secretKeyBytes,
  };
}

/**
 * Decodes a Base64URL-encoded 256-bit TweetNaCl secretbox key and validates
 * its exact 32-byte length.
 */
export function decodeSecretKey(base64Url: string): Uint8Array {
  if (typeof base64Url !== "string" || base64Url.trim().length === 0) {
    throw new Error("Secret key is required");
  }
  const bytes = decodeBase64Url(base64Url);
  if (bytes.length !== SECRET_KEY_BYTE_LENGTH) {
    throw new Error(
      `Invalid secret key length: expected ${SECRET_KEY_BYTE_LENGTH} bytes, got ${bytes.length}`
    );
  }
  return bytes;
}

interface AuthenticatedInnerFrame {
  seq: number;
  payload: unknown;
}

/**
 * Encrypts an arbitrary JSON-serializable payload into a TweetNaCl secretbox
 * E2EEnvelope with a fresh 24-byte random nonce and authenticated sequence binding.
 */
export function encryptEnvelope(
  secretKey: Uint8Array,
  seq: number,
  payload: unknown,
  senderId?: string
): E2EEnvelope {
  if (!(secretKey instanceof Uint8Array) || secretKey.length !== SECRET_KEY_BYTE_LENGTH) {
    throw new Error(
      `Invalid secret key: expected ${SECRET_KEY_BYTE_LENGTH}-byte Uint8Array`
    );
  }
  if (!Number.isSafeInteger(seq) || seq < 1) {
    throw new Error(`Invalid sequence number: expected positive safe integer, got ${seq}`);
  }

  const nonce = nacl.randomBytes(NONCE_BYTE_LENGTH);
  const inner: AuthenticatedInnerFrame = { seq, payload };
  const plaintext = naclUtil.decodeUTF8(JSON.stringify(inner));
  const box = nacl.secretbox(plaintext, nonce, secretKey);

  const envelope: E2EEnvelope = {
    type: "e2e",
    seq,
    nonce: encodeBase64Url(nonce),
    box: encodeBase64Url(box),
  };

  if (senderId !== undefined && senderId.length > 0) {
    envelope.senderId = senderId;
  }

  return envelope;
}

/**
 * Authenticates, checks replay protection (when lastSeenSeq is provided),
 * and decrypts an E2EEnvelope using TweetNaCl secretbox.
 */
export function decryptEnvelope<T = unknown>(
  secretKey: Uint8Array,
  envelope: E2EEnvelope,
  lastSeenSeq?: number
): T {
  if (!(secretKey instanceof Uint8Array) || secretKey.length !== SECRET_KEY_BYTE_LENGTH) {
    throw new Error(
      `Invalid secret key: expected ${SECRET_KEY_BYTE_LENGTH}-byte Uint8Array`
    );
  }
  if (!envelope || envelope.type !== "e2e") {
    throw new Error("Invalid E2E envelope: expected type 'e2e'");
  }
  if (!Number.isSafeInteger(envelope.seq) || envelope.seq < 1) {
    throw new Error(`Invalid E2E envelope sequence number: ${String(envelope.seq)}`);
  }
  if (lastSeenSeq !== undefined) {
    if (!Number.isSafeInteger(lastSeenSeq) || lastSeenSeq < 0) {
      throw new Error(`Invalid lastSeenSeq: ${String(lastSeenSeq)}`);
    }
    if (envelope.seq <= lastSeenSeq) {
      throw new Error(
        `Replay detected: envelope seq ${envelope.seq} is not greater than lastSeenSeq ${lastSeenSeq}`
      );
    }
  }

  const nonce = decodeBase64Url(envelope.nonce);
  if (nonce.length !== NONCE_BYTE_LENGTH) {
    throw new Error(
      `Invalid E2E nonce length: expected ${NONCE_BYTE_LENGTH} bytes, got ${nonce.length}`
    );
  }

  const box = decodeBase64Url(envelope.box);
  if (box.length < nacl.secretbox.overheadLength) {
    throw new Error("Invalid E2E ciphertext: box is shorter than authentication tag");
  }

  const opened = nacl.secretbox.open(box, nonce, secretKey);
  if (!opened) {
    throw new Error(
      "Failed to authenticate or decrypt E2E envelope (wrong key or tampered ciphertext)"
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(naclUtil.encodeUTF8(opened));
  } catch (err) {
    throw new Error(
      `Failed to parse decrypted E2E payload JSON: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("seq" in parsed) ||
    (parsed as AuthenticatedInnerFrame).seq !== envelope.seq
  ) {
    throw new Error(
      `E2E envelope sequence tampering detected: outer seq ${envelope.seq} does not match authenticated seq`
    );
  }

  return (parsed as AuthenticatedInnerFrame).payload as T;
}

/**
 * Builds a Universal Pairing URL where public routing metadata lives in the
 * query string and the 256-bit secret key lives strictly in the `#key=` hash
 * fragment so browsers never send it over HTTP.
 */
export function buildPairingUrl(payload: PairingPayload): string {
  const roomId = payload.roomId?.trim();
  const pairingCode = payload.pairingCode?.trim().toUpperCase();
  const secretKeyBase64Url = payload.secretKeyBase64Url?.trim();

  if (!roomId) {
    throw new Error("Cannot build pairing URL: roomId is required");
  }
  if (!pairingCode) {
    throw new Error("Cannot build pairing URL: pairingCode is required");
  }
  // Validate exact 32-byte key before embedding.
  decodeSecretKey(secretKeyBase64Url);

  let base: string;
  if (payload.pwaBaseUrl && payload.pwaBaseUrl.trim().length > 0) {
    const cleanBase = payload.pwaBaseUrl.trim().replace(/\/+$/, "");
    base = cleanBase.endsWith("/pair") ? cleanBase : `${cleanBase}/pair`;
  } else if (payload.relayUrl && payload.relayUrl.trim().length > 0) {
    try {
      const relayParsed = new URL(payload.relayUrl.trim());
      const httpProtocol = relayParsed.protocol === "ws:" ? "http:" : "https:";
      base = `${httpProtocol}//${relayParsed.host}/pair`;
    } catch {
      base = "riftlink://pair";
    }
  } else {
    base = "riftlink://pair";
  }

  const params = new URLSearchParams();
  if (payload.relayUrl && payload.relayUrl.trim().length > 0) {
    params.set("relay", payload.relayUrl.trim());
  }
  const cleanLanUrls = (payload.lanUrls ?? [])
    .map((u) => u.trim())
    .filter((u) => u.length > 0);
  if (cleanLanUrls.length > 0) {
    params.set("lan", cleanLanUrls.join(","));
  }
  params.set("room", roomId);
  params.set("code", pairingCode);
  if (payload.bridgeName && payload.bridgeName.trim().length > 0) {
    params.set("name", payload.bridgeName.trim());
  }

  return `${base}?${params.toString()}#key=${secretKeyBase64Url}`;
}

const DEFAULT_BRIDGE_LAN_PORT = 47820;
const TRYCLOUDFLARE_WS_RE = /^wss:\/\/([a-z0-9-]+)\.trycloudflare\.com\/ws\/?$/i;
const DIRECT_WS_LAN_RE = /^ws:\/\/([^/:]+)(?::(\d+))?\/ws\/?$/i;

/**
 * Builds an ultra-compact v2 Universal Pairing URL optimized for low-density,
 * fast-scanning QR codes (< 130 chars for tunnel + LAN) while keeping the
 * 256-bit secret key strictly in the `#k=` hash fragment.
 *
 * Fully backwards-compatible with `parsePairingInput`.
 */
export function buildCompactPairingUrl(payload: PairingPayload): string {
  const roomId = payload.roomId?.trim();
  const pairingCode = payload.pairingCode?.trim().toUpperCase();
  const secretKeyBase64Url = payload.secretKeyBase64Url?.trim();

  if (!roomId) {
    throw new Error("Cannot build pairing URL: roomId is required");
  }
  if (!pairingCode) {
    throw new Error("Cannot build pairing URL: pairingCode is required");
  }
  decodeSecretKey(secretKeyBase64Url);

  let base: string;
  if (payload.pwaBaseUrl && payload.pwaBaseUrl.trim().length > 0) {
    const cleanBase = payload.pwaBaseUrl.trim().replace(/\/+$/, "");
    base = cleanBase.endsWith("/pair") ? cleanBase.slice(0, -"/pair".length) + "/" : `${cleanBase}/`;
  } else if (payload.relayUrl && payload.relayUrl.trim().length > 0) {
    try {
      const relayParsed = new URL(payload.relayUrl.trim());
      const httpProtocol = relayParsed.protocol === "ws:" ? "http:" : "https:";
      base = `${httpProtocol}//${relayParsed.host}/`;
    } catch {
      base = "riftlink://pair";
    }
  } else {
    base = "riftlink://pair";
  }

  const params = new URLSearchParams();
  let tunnelSubdomain: string | null = null;
  let compactLan: string | null = null;
  const extraUrls: string[] = [];

  for (const rawUrl of payload.lanUrls ?? []) {
    const trimmed = rawUrl.trim();
    if (!trimmed) continue;

    const cfMatch = TRYCLOUDFLARE_WS_RE.exec(trimmed);
    if (cfMatch && !tunnelSubdomain) {
      tunnelSubdomain = cfMatch[1].toLowerCase();
      continue;
    }

    const lanMatch = DIRECT_WS_LAN_RE.exec(trimmed);
    if (lanMatch && !compactLan) {
      const host = lanMatch[1];
      const port = lanMatch[2] ? Number.parseInt(lanMatch[2], 10) : DEFAULT_BRIDGE_LAN_PORT;
      compactLan = port === DEFAULT_BRIDGE_LAN_PORT ? host : `${host}:${port}`;
      continue;
    }

    if (!tunnelSubdomain && !compactLan) {
      extraUrls.push(trimmed);
    }
  }

  if (tunnelSubdomain) {
    params.set("t", tunnelSubdomain);
  }
  if (compactLan) {
    params.set("l", compactLan);
  }
  if (extraUrls.length > 0) {
    params.set("lan", extraUrls.join(","));
  }
  if (payload.relayUrl && payload.relayUrl.trim().length > 0) {
    params.set("relay", payload.relayUrl.trim());
    params.set("r", roomId);
  }
  params.set("c", pairingCode);

  return `${base}?${params.toString()}#k=${secretKeyBase64Url}`;
}

/**
 * Parses a RiftLink pairing string from any supported format:
 * - Compact v2: https://<host>/?t=<subd>&l=<ip>&c=<code>#k=<secret>
 * - Legacy v1:  https://<host>/pair?lan=...&room=...&code=...#key=<secret>
 * - Deep link:  riftlink://pair?...#key=<secret> (or #k=<secret>)
 * - Raw JSON PairingPayload string
 */
export function parsePairingInput(input: string): PairingPayload {
  if (typeof input !== "string" || input.trim().length === 0) {
    throw new Error("Pairing input is empty");
  }

  const trimmed = input.trim();

  if (trimmed.startsWith("{")) {
    let raw: unknown;
    try {
      raw = JSON.parse(trimmed);
    } catch (err) {
      throw new Error(
        `Invalid pairing JSON: ${err instanceof Error ? err.message : String(err)}`
      );
    }

    if (typeof raw !== "object" || raw === null) {
      throw new Error("Invalid pairing JSON: expected an object");
    }

    const obj = raw as Record<string, unknown>;
    const roomId = typeof obj.roomId === "string" ? obj.roomId.trim() : "";
    const pairingCode =
      typeof obj.pairingCode === "string" ? obj.pairingCode.trim().toUpperCase() : "";
    const secretKeyBase64Url =
      typeof obj.secretKeyBase64Url === "string"
        ? obj.secretKeyBase64Url.trim()
        : typeof obj.secretKey === "string"
          ? obj.secretKey.trim()
          : typeof obj.key === "string"
            ? obj.key.trim()
            : "";

    if (!roomId) {
      throw new Error("Pairing JSON is missing 'roomId'");
    }
    if (!pairingCode) {
      throw new Error("Pairing JSON is missing 'pairingCode'");
    }
    if (!secretKeyBase64Url) {
      throw new Error("Pairing JSON is missing 'secretKeyBase64Url'");
    }
    decodeSecretKey(secretKeyBase64Url);

    const lanUrls = Array.isArray(obj.lanUrls)
      ? obj.lanUrls
          .filter((item): item is string => typeof item === "string")
          .map((s) => s.trim())
          .filter((s) => s.length > 0)
      : [];

    const result: PairingPayload = {
      lanUrls,
      roomId,
      pairingCode,
      secretKeyBase64Url,
    };

    if (typeof obj.pwaBaseUrl === "string" && obj.pwaBaseUrl.trim().length > 0) {
      result.pwaBaseUrl = obj.pwaBaseUrl.trim();
    }
    if (typeof obj.relayUrl === "string" && obj.relayUrl.trim().length > 0) {
      result.relayUrl = obj.relayUrl.trim();
    }
    if (typeof obj.bridgeName === "string" && obj.bridgeName.trim().length > 0) {
      result.bridgeName = obj.bridgeName.trim();
    }

    return result;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    throw new Error(
      "Invalid pairing input: expected an https://, http://, riftlink:// URL, or JSON payload"
    );
  }

  if (
    parsedUrl.protocol !== "https:" &&
    parsedUrl.protocol !== "http:" &&
    parsedUrl.protocol !== "riftlink:"
  ) {
    throw new Error(
      `Unsupported pairing URL protocol '${parsedUrl.protocol}': expected https:, http:, or riftlink:`
    );
  }

  const hashContent = parsedUrl.hash.replace(/^#/, "");
  const hashParams = new URLSearchParams(hashContent);
  const secretKeyBase64Url = (
    hashParams.get("key") ??
    hashParams.get("k") ??
    ""
  ).trim();

  if (!secretKeyBase64Url) {
    throw new Error("Pairing URL is missing secret key in #key=... hash fragment");
  }
  decodeSecretKey(secretKeyBase64Url);

  const pairingCode = (
    parsedUrl.searchParams.get("code") ??
    parsedUrl.searchParams.get("c") ??
    ""
  )
    .trim()
    .toUpperCase();
  const explicitRoomId = (
    parsedUrl.searchParams.get("room") ??
    parsedUrl.searchParams.get("r") ??
    ""
  ).trim();
  const relayUrl = parsedUrl.searchParams.get("relay")?.trim() ?? "";
  const tunnelSubdomain = parsedUrl.searchParams.get("t")?.trim().toLowerCase() ?? "";
  const compactLanParam = parsedUrl.searchParams.get("l")?.trim() ?? "";
  const lanParam = parsedUrl.searchParams.get("lan") ?? "";
  const bridgeName = parsedUrl.searchParams.get("name")?.trim() ?? "";

  const lanUrls: string[] = [];
  if (tunnelSubdomain && /^[a-z0-9-]+$/i.test(tunnelSubdomain)) {
    lanUrls.push(`wss://${tunnelSubdomain}.trycloudflare.com/ws`);
  }
  if (compactLanParam) {
    for (const part of compactLanParam.split(",")) {
      const cleaned = part.trim();
      if (!cleaned) continue;
      if (cleaned.startsWith("ws://") || cleaned.startsWith("wss://")) {
        lanUrls.push(cleaned);
      } else if (cleaned.includes(":")) {
        lanUrls.push(`ws://${cleaned}/ws`);
      } else {
        lanUrls.push(`ws://${cleaned}:${DEFAULT_BRIDGE_LAN_PORT}/ws`);
      }
    }
  }
  for (const part of lanParam.split(",")) {
    const cleaned = part.trim();
    if (cleaned.length > 0 && !lanUrls.includes(cleaned)) {
      lanUrls.push(cleaned);
    }
  }

  const hasCompactDirectEndpoint = tunnelSubdomain.length > 0 || compactLanParam.length > 0;
  const resolvedCode = pairingCode || (hasCompactDirectEndpoint ? "DIRECT" : "");
  const resolvedRoomId =
    explicitRoomId ||
    (resolvedCode && (hasCompactDirectEndpoint || parsedUrl.searchParams.has("c"))
      ? `room-${resolvedCode.toLowerCase()}`
      : "");

  if (!resolvedRoomId) {
    throw new Error("Pairing URL is missing required 'room' query parameter");
  }
  if (!resolvedCode) {
    throw new Error("Pairing URL is missing required 'code' query parameter");
  }

  const result: PairingPayload = {
    lanUrls,
    roomId: resolvedRoomId,
    pairingCode: resolvedCode,
    secretKeyBase64Url,
  };

  if (parsedUrl.protocol === "https:" || parsedUrl.protocol === "http:") {
    const cleanPath = parsedUrl.pathname.replace(/\/pair\/?$/, "").replace(/\/+$/, "");
    result.pwaBaseUrl = `${parsedUrl.origin}${cleanPath}`;
  }
  if (relayUrl.length > 0) {
    result.relayUrl = relayUrl;
  }
  if (bridgeName.length > 0) {
    result.bridgeName = bridgeName;
  }

  return result;
}
