#!/usr/bin/env node
/**
 * Zero-dependency PNG icon generator for RiftLink (PWA + iOS + Android mipmaps).
 * Uses Node's built-in `node:zlib` (deflateSync) + IEEE 802.3 CRC32 to render
 * crisp, anti-aliased Hextech crest PNG icons.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MOBILE_DIR = path.resolve(__dirname, "..");
const PUBLIC_ICONS_DIR = path.join(MOBILE_DIR, "public", "icons");
const ANDROID_RES_DIR = path.join(
  MOBILE_DIR,
  "android",
  "app",
  "src",
  "main",
  "res"
);

// Hextech palette (RGB 0..255)
const COLOR_BG = [1, 10, 19]; // #010A13
const COLOR_BG_GLOW = [12, 34, 58]; // subtle center radiance
const COLOR_GOLD = [200, 170, 110]; // #C8AA6E
const COLOR_GOLD_LIGHT = [240, 230, 210]; // #F0E6D2
const COLOR_CYAN = [10, 200, 185]; // #0AC8B9

// Precompute IEEE 802.3 CRC32 lookup table
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const lengthBuf = Buffer.alloc(4);
  lengthBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBytes, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lengthBuf, typeBytes, data, crcBuf]);
}

function encodePngRgba(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", compressed),
    makePngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/** Exact signed distance to a pointy-top regular hexagon with apothem r. */
function sdPointyHexagon(px, py, r) {
  let x = Math.abs(py);
  let y = Math.abs(px);
  const kx = -0.8660254037844386;
  const ky = 0.5;
  const kz = 0.5773502691896258;
  const dot = 2.0 * Math.min(kx * x + ky * y, 0.0);
  x -= dot * kx;
  y -= dot * ky;
  const clamped = clamp(x, -kz * r, kz * r);
  x -= clamped;
  y -= r;
  return Math.hypot(x, y) * (y < 0 ? -1 : 1);
}

/** Exact signed distance to an axis-aligned rounded box. */
function sdRoundedBox(px, py, halfW, halfH, radius) {
  const qx = Math.abs(px) - halfW + radius;
  const qy = Math.abs(py) - halfH + radius;
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
    Math.min(Math.max(qx, qy), 0) -
    radius
  );
}

/** Blend foreground straight-alpha RGBA onto premultiplied accumulator [r, g, b, a]. */
function blendOver(acc, fr, fg, fb, fa) {
  if (fa <= 0) return;
  const inv = 1 - fa;
  acc[0] = fr * fa + acc[0] * inv;
  acc[1] = fg * fa + acc[1] * inv;
  acc[2] = fb * fa + acc[2] * inv;
  acc[3] = fa + acc[3] * inv;
}

/**
 * Render a RiftLink Hextech crest icon into an RGBA Buffer.
 *
 * @param {number} size - Width and height in pixels
 * @param {"rounded" | "fullbleed" | "round" | "foreground"} variant
 * @param {number} crestScale - Crest scale factor relative to full icon size
 */
function renderHextechIcon(size, variant, crestScale) {
  const rgba = Buffer.alloc(size * size * 4);
  const half = size * 0.5;
  const invHalf = 1 / half;
  const aa = invHalf * 1.15; // ~1px smooth anti-aliasing in normalized [-1, 1] space

  // Crest geometry in normalized [-1, 1] coordinates scaled by crestScale
  const outerApothem = 0.625 * crestScale;
  const outerStroke = 0.105 * crestScale;
  const innerApothem = 0.395 * crestScale;
  const innerStroke = 0.062 * crestScale;
  const gemRadius = 0.168 * crestScale;
  const gemInnerRadius = 0.078 * crestScale;

  // Background mask geometry
  const cornerRadius = 0.375; // matches rx=36 on 192 / rx=96 on 512

  const acc = [0, 0, 0, 0];

  for (let py = 0; py < size; py++) {
    const ny = (py + 0.5 - half) * invHalf;
    for (let px = 0; px < size; px++) {
      const nx = (px + 0.5 - half) * invHalf;

      acc[0] = 0;
      acc[1] = 0;
      acc[2] = 0;
      acc[3] = 0;

      // 1. Background layer (omitted for transparent adaptive foreground)
      let bgMask = 1;
      if (variant === "rounded") {
        const dBox = sdRoundedBox(nx, ny, 1.0, 1.0, cornerRadius);
        bgMask = clamp(0.5 - dBox / aa, 0, 1);
      } else if (variant === "round") {
        const dCircle = Math.hypot(nx, ny) - 0.99;
        bgMask = clamp(0.5 - dCircle / aa, 0, 1);
      } else if (variant === "foreground") {
        bgMask = 0;
      }

      if (bgMask > 0) {
        const distCenter = Math.hypot(nx, ny);
        const glow = clamp(1 - distCenter / 1.15, 0, 1);
        const glowSq = glow * glow * 0.65;
        const br = COLOR_BG[0] + (COLOR_BG_GLOW[0] - COLOR_BG[0]) * glowSq;
        const bg = COLOR_BG[1] + (COLOR_BG_GLOW[1] - COLOR_BG[1]) * glowSq;
        const bb = COLOR_BG[2] + (COLOR_BG_GLOW[2] - COLOR_BG[2]) * glowSq;
        blendOver(acc, br, bg, bb, bgMask);
      }

      // 2. Subtle cyan aura inside inner hex crest
      const dInnerHex = sdPointyHexagon(nx, ny, innerApothem);
      const innerFillAlpha = clamp(0.5 - dInnerHex / aa, 0, 1) * 0.24;
      if (innerFillAlpha > 0) {
        blendOver(
          acc,
          COLOR_CYAN[0],
          COLOR_CYAN[1],
          COLOR_CYAN[2],
          innerFillAlpha
        );
      }

      // 3. Cyan inner hexagonal stroke
      const dInnerStroke = Math.abs(dInnerHex) - innerStroke * 0.5;
      const innerStrokeAlpha = clamp(0.5 - dInnerStroke / aa, 0, 1);
      if (innerStrokeAlpha > 0) {
        blendOver(
          acc,
          COLOR_CYAN[0],
          COLOR_CYAN[1],
          COLOR_CYAN[2],
          innerStrokeAlpha
        );
      }

      // 4. Gold outer hexagonal crest stroke (with subtle top-down metallic sheen)
      const dOuterHex = sdPointyHexagon(nx, ny, outerApothem);
      const dOuterStroke = Math.abs(dOuterHex) - outerStroke * 0.5;
      const outerStrokeAlpha = clamp(0.5 - dOuterStroke / aa, 0, 1);
      if (outerStrokeAlpha > 0) {
        const sheen = clamp(0.5 - ny * 0.45, 0, 1) * 0.32;
        const gr = COLOR_GOLD[0] + (COLOR_GOLD_LIGHT[0] - COLOR_GOLD[0]) * sheen;
        const gg = COLOR_GOLD[1] + (COLOR_GOLD_LIGHT[1] - COLOR_GOLD[1]) * sheen;
        const gb = COLOR_GOLD[2] + (COLOR_GOLD_LIGHT[2] - COLOR_GOLD[2]) * sheen;
        blendOver(acc, gr, gg, gb, outerStrokeAlpha);
      }

      // 5. Center gold Hextech gem + bright core facet
      const dGem = Math.hypot(nx, ny) - gemRadius;
      const gemAlpha = clamp(0.5 - dGem / aa, 0, 1);
      if (gemAlpha > 0) {
        const highlight = clamp(
          1 - Math.hypot(nx + 0.03 * crestScale, ny + 0.04 * crestScale) / (gemRadius * 1.25),
          0,
          1
        );
        const gr =
          COLOR_GOLD[0] + (COLOR_GOLD_LIGHT[0] - COLOR_GOLD[0]) * highlight * 0.5;
        const gg =
          COLOR_GOLD[1] + (COLOR_GOLD_LIGHT[1] - COLOR_GOLD[1]) * highlight * 0.5;
        const gb =
          COLOR_GOLD[2] + (COLOR_GOLD_LIGHT[2] - COLOR_GOLD[2]) * highlight * 0.5;
        blendOver(acc, gr, gg, gb, gemAlpha);

        // Crisp inner diamond facet
        const dFacet = (Math.abs(nx) + Math.abs(ny)) * 0.70710678 - gemInnerRadius;
        const facetAlpha = clamp(0.5 - dFacet / aa, 0, 1) * 0.45;
        if (facetAlpha > 0) {
          blendOver(
            acc,
            COLOR_GOLD_LIGHT[0],
            COLOR_GOLD_LIGHT[1],
            COLOR_GOLD_LIGHT[2],
            facetAlpha
          );
        }
      }

      // Clip crest inside rounded/round background mask if not foreground
      if (variant === "rounded" || variant === "round") {
        acc[0] *= bgMask;
        acc[1] *= bgMask;
        acc[2] *= bgMask;
        acc[3] *= bgMask;
      }

      // Convert premultiplied RGBA back to straight RGBA bytes
      const outOffset = (py * size + px) * 4;
      const a = clamp(acc[3], 0, 1);
      if (a > 0.0001) {
        rgba[outOffset] = Math.round(clamp(acc[0] / a, 0, 255));
        rgba[outOffset + 1] = Math.round(clamp(acc[1] / a, 0, 255));
        rgba[outOffset + 2] = Math.round(clamp(acc[2] / a, 0, 255));
        rgba[outOffset + 3] = Math.round(a * 255);
      } else {
        rgba[outOffset] = 0;
        rgba[outOffset + 1] = 0;
        rgba[outOffset + 2] = 0;
        rgba[outOffset + 3] = 0;
      }
    }
  }

  return rgba;
}

function writeIcon(filePath, size, variant, crestScale) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const rgba = renderHextechIcon(size, variant, crestScale);
  const png = encodePngRgba(size, size, rgba);
  fs.writeFileSync(filePath, png);
  console.log(
    `Generated ${path.relative(MOBILE_DIR, filePath)} (${size}x${size}, ${png.length} bytes)`
  );
}

function main() {
  // 1. PWA & iOS Home Screen PNG icons
  writeIcon(path.join(PUBLIC_ICONS_DIR, "icon-192.png"), 192, "rounded", 0.96);
  writeIcon(path.join(PUBLIC_ICONS_DIR, "icon-512.png"), 512, "rounded", 0.96);
  writeIcon(
    path.join(PUBLIC_ICONS_DIR, "icon-maskable-512.png"),
    512,
    "fullbleed",
    0.72
  );
  writeIcon(
    path.join(PUBLIC_ICONS_DIR, "apple-touch-icon.png"),
    180,
    "fullbleed",
    0.88
  );

  // 2. Android launcher mipmaps when Capacitor Android project exists
  if (fs.existsSync(ANDROID_RES_DIR)) {
    const densities = [
      { name: "mdpi", launcher: 48, foreground: 108 },
      { name: "hdpi", launcher: 72, foreground: 162 },
      { name: "xhdpi", launcher: 96, foreground: 216 },
      { name: "xxhdpi", launcher: 144, foreground: 324 },
      { name: "xxxhdpi", launcher: 192, foreground: 432 },
    ];

    for (const { name, launcher, foreground } of densities) {
      const dir = path.join(ANDROID_RES_DIR, `mipmap-${name}`);
      writeIcon(path.join(dir, "ic_launcher.png"), launcher, "rounded", 0.92);
      writeIcon(
        path.join(dir, "ic_launcher_round.png"),
        launcher,
        "round",
        0.84
      );
      writeIcon(
        path.join(dir, "ic_launcher_foreground.png"),
        foreground,
        "foreground",
        0.62
      );
    }
  }
}

main();
