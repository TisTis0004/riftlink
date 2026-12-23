# RiftLink — League of Legends Remote Controller Architecture

## 1. Overview
**RiftLink** is a cross-platform mobile remote controller (Android, iOS, and installable Mobile Web PWA) paired via end-to-end encrypted QR code with a lightweight **Windows** desktop companion bridge for the League of Legends Client (**LCU API**: HTTPS REST + WAMP 1.0 WebSocket `OnJsonApiEvent`).

```text
+-----------------------+     E2EE (XSalsa20-Poly1305)     +----------------------------+
|  Mobile App / PWA     | <=========== LAN WS ===========> |  Windows Desktop Bridge    |
|  (Android/iOS/Web)    |                                  |  (riftlink-bridge.exe)     |
|  - Zustand WAMP Store | <== WSS ==> Cloud Relay <== WSS=>|  - PowerShell/WMIC/Lockfile|
|  - DDragon/CDragon CDN|             (Zero-Knowledge)     |  - Auto-Accept Engine      |
+-----------------------+                                  +-------------+--------------+
                                                                         | HTTPS + WSS WAMP 1.0
                                                                         | (self-signed TLS)
                                                                         v
                                                           +----------------------------+
                                                           | LeagueClientUx.exe (LCU)   |
                                                           | (or Mock LCU on Linux dev) |
                                                           +----------------------------+
```

## 2. Three-Track Modular Breakdown
- **Track 1 — Desktop LCU Bridge & Cloud Relay (`apps/desktop-bridge`, `apps/relay`):**
  - Windows-native discovery of `LeagueClientUx.exe` via PowerShell CIM (`Get-CimInstance Win32_Process`), `wmic` fallback, Riot Client `product_settings.yaml`, `C:\Riot Games\League of Legends\lockfile`, and a user-configurable install folder stored in `%APPDATA%\RiftLink\config.json`.
  - Self-signed HTTPS REST + WAMP 1.0 `[5, "OnJsonApiEvent"]` WebSocket wrapper (`lcu-client.ts`).
  - Built-in **Mock LCU Server** (`--mock-lcu`) simulating REST + WAMP 1.0 pushes for full Linux development, automated testing, and friend demos without League open.
  - Zero-knowledge Cloud WebSocket Relay (`apps/relay`) supporting room pairing, 6-character codes, heartbeat, rate limiting, and static PWA hosting.
- **Track 2 — Mobile App UI & Real-Time State (`apps/mobile`):**
  - Single React Native / Expo / React Native Web PWA codebase targeting Android APK (`eas.json`), iOS TestFlight (`eas.json`), and instant zero-install Mobile Web PWA (`dist-web/`).
  - WebSocket-first WAMP event reducer (zero polling), LAN-first with automatic Cloud Relay failover, exponential backoff, immediate `sync.fullState` rehydration on foreground, 2-hop connection bar, Match Found haptics/chime/notifications, Champ Select wake-lock, and optimistic UI mutations with rollback.
- **Track 3 — Shared Types, E2EE Protocol & Dynamic CDN (`packages/shared`):**
  - Zod + TypeScript schemas for all LCU REST/WAMP payloads and RPC commands.
  - TweetNaCl `secretbox` E2EE envelopes with random 24-byte nonces and monotonic sequence replay protection.
  - Live **Riot Data Dragon** (`versions.json`, champions, spells, runes, items, profile icons) + **CommunityDragon** (`ward-skins.json`, `summoner-emotes.json`, `/lol-game-data/assets/...` lowercase resolver, lane icons, rank emblems, chromas) with vector SVG fallbacks.

## 3. Security & QR Pairing Flow
1. On startup, the Windows Desktop Bridge generates a random `roomId`, human-friendly 6-char `pairingCode`, and 256-bit `secretKey`.
2. The Bridge renders a QR code containing a Universal Pairing URL:
   `https://<relay-or-pwa-host>/pair?relay=<wssUrl>&lan=<wsLanUrl>&room=<roomId>&code=<pairingCode>#key=<base64urlSecret>`
3. Because `#key=...` lives in the URL **hash fragment**, browsers never transmit it in HTTP requests, and the Cloud Relay never sees the encryption key — it only forwards opaque `{ type: "e2e", seq, nonce, box }` frames.
4. Once paired, the Bridge issues a persistent `deviceToken` over the encrypted channel so your phone reconnects seamlessly across Wi-Fi ↔ 5G switches without rescanning until revoked on Desktop.

## 4. Packaging, Deployment & Sharing with Friends
### A. Windows Desktop Companion (`.exe` & Installer)
- **Standalone Portable `.exe`:** Cross-compiled directly from Linux via `./scripts/pnpm --filter @riftlink/desktop-bridge build:binary` -> `apps/desktop-bridge/dist/bin/riftlink-bridge-windows-x64.exe`.
- **Windows Setup Installer (`RiftLink-Setup-Windows-x64.exe`):** Automated via `.github/workflows/build-windows.yml` on `windows-latest` using Inno Setup (`apps/desktop-bridge/installer/riftlink-setup.iss`), creating Start Menu & Desktop shortcuts.
- **Custom League Install Path:** Friends whose League is on `D:\Games\League of Legends` can either paste the folder directly in the Companion Web Dashboard (`http://127.0.0.1:47820/`) or pass `--install-dir "D:\Games\League of Legends"`.

### B. Cloud Relay + Zero-Install Mobile PWA
- Deploy `apps/relay` (with `apps/mobile/dist-web` copied into `/app/public`) to **Fly.io** (`fly deploy` with `apps/relay/fly.toml`), **Render**, or **Railway** using `apps/relay/Dockerfile`.
- Friends simply run `riftlink-bridge-windows-x64.exe`, point their iPhone/Android camera at the QR code, and RiftLink opens immediately in their mobile browser (with "Add to Home Screen" PWA support).
- For native Android APK or iOS TestFlight distribution, run `eas build --platform android --profile preview` or `eas build --platform ios --profile production` inside `apps/mobile`.
