# RiftLink — League of Legends Remote Controller

A cross-platform mobile companion (**iPhone**, **Android**, and installable Mobile Web App) paired via end-to-end encrypted QR code with a lightweight **Windows** desktop companion bridge for the League of Legends Client (**LCU API**: HTTPS REST + WAMP 1.0 `OnJsonApiEvent`), plus a built-in **Mock LCU Server** for full Linux development and testing.

---

## 1. Install on Your Phone (iPhone & Android)

### Option A — Instant Home Screen App (iPhone & Android — Zero App Store Needed)
Open **[https://tistis0004.github.io/riftlink](https://tistis0004.github.io/riftlink)** on your phone (or just point your phone camera at the Desktop Bridge QR code!):
- **iPhone / iPad (Safari):** Tap **Share (↑)** → **Add to Home Screen** → **Add**.
- **Android (Chrome):** Tap the **"Install RiftLink to Home Screen"** button right inside the app.

### Option B — Native Android `.apk`
Download **[`RiftLink-Android.apk`](https://github.com/TisTis0004/riftlink/releases/latest/download/RiftLink-Android.apk)** directly from [GitHub Releases](https://github.com/TisTis0004/riftlink/releases/latest), tap the downloaded file, and allow installation from your browser. *(Supports both sub-2ms local Wi-Fi LAN `ws://` and encrypted `wss://` 5G/LTE tunnels!)*

---

## 2. Install on Your Windows PC
1. Download **[`RiftLink-Setup-Windows-x64.exe`](https://github.com/TisTis0004/riftlink/releases/latest/download/RiftLink-Setup-Windows-x64.exe)** (Windows Installer) or **[`riftlink-bridge-windows-x64.exe`](https://github.com/TisTis0004/riftlink/releases/latest/download/riftlink-bridge-windows-x64.exe)** (portable single-file executable) from [GitHub Releases](https://github.com/TisTis0004/riftlink/releases/latest).
2. Run RiftLink on Windows:
   - Automatically discovers `LeagueClientUx.exe` via PowerShell CIM (`Get-CimInstance Win32_Process`), `wmic`, Riot Client `product_settings.yaml`, `C:\Riot Games\League of Legends\lockfile`, or a custom League install path set in the local Companion Dashboard (`http://127.0.0.1:47820/`).
   - Automatically starts a **free, zero-config Cloudflare Quick Tunnel (`wss://*.trycloudflare.com`)** so your phone stays connected even off home Wi-Fi (5G/LTE) with zero port forwarding or cloud hosting fees.
   - Generates a scannable QR code pointing straight to **[https://tistis0004.github.io/riftlink](https://tistis0004.github.io/riftlink)** with a 256-bit XSalsa20-Poly1305 encryption key kept strictly in the `#key=` URL hash fragment.
3. Scan the QR code on your phone to pair!

Optional Windows CLI flags:
```powershell
.\riftlink-bridge-windows-x64.exe --install-dir "D:\Games\League of Legends" --auto-accept
.\riftlink-bridge-windows-x64.exe --no-tunnel                       # LAN-only mode
.\riftlink-bridge-windows-x64.exe --relay wss://your-relay.fly.dev/ws # Custom Cloud Relay
.\riftlink-bridge-windows-x64.exe --mock-lcu                         # Demo/test without League open
```

---

## Features
- **Profile & Analytics (OP.gg Style):** Summoner header, Ranked Solo/Flex CommunityDragon emblems & LP, 20-game performance analytics strip, and expandable 10-player match scoreboards.
- **Lobby & Matchmaking:** Dynamic game modes fetched live from LCU, Primary/Secondary lane selection, friend invites, kick/promote leader, incoming party invite banners, and live queue timers.
- **Social & Friends:** Grouped presence list, real-time DM chat, Riot ID friend requests (`Name#TAG`), remove, and block/unblock.
- **Match Found & On-PC Auto-Accept:** Full-screen countdown modal with haptics/chime/notifications plus desktop-side Auto-Accept that triggers even if your phone locks.
- **Real-Time Champion Select & Loadouts:** Auto-opens with screen wake-lock, live 5v5 draft board, role-filtered champion grid, hover/ban/lock-in, pick-order/lane/champion swaps, ARAM bench & reroll, reporting, team chat, and slide-up bottom sheets for **Summoner Spells (`D ↔ F`)**, **Recommended & Custom Runes Builder**, **Skins & Chromas (Owned vs Locked)**, and **Ward Skins & 9-Slot Emote Wheel**.
- **Dynamic CDN Assets:** Automatically pulls & caches imagery from Riot **Data Dragon** (`versions.json`) and **CommunityDragon** with skeleton loaders and offline SVG fallbacks.
- **End-to-End Encrypted & Localhost-Protected:** TweetNaCl `secretbox` E2EE with replay protection; the local Companion Dashboard (`http://127.0.0.1:47820/`) blocks any proxied/non-local requests (`403`) so secrets never leak over tunnels.

---

## Development & Testing (Linux with Mock LCU Server)
```bash
# Typecheck and run all automated tests (Shared, Relay, Windows Bridge + Mock LCU, Mobile UI E2E)
./scripts/pnpm -r typecheck
./scripts/pnpm -r test

# Build Mobile PWA & Windows/Linux standalone binaries
./scripts/pnpm --filter @riftlink/mobile build:web
./scripts/pnpm --filter @riftlink/desktop-bridge build:binary

# Run compiled Linux binary with Mock LCU simulator + self-test
./apps/desktop-bridge/dist/bin/riftlink-bridge-linux-x64 --mock-lcu --with-local-relay --self-test
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the complete architecture, E2EE pairing protocol, and self-hosted Cloud Relay (`apps/relay`) deployment guide.
