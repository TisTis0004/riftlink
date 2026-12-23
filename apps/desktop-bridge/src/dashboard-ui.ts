import {
  PUBLISHED_APK_URL,
  PUBLISHED_PWA_URL,
  type BridgeSettings,
} from "@riftlink/shared";
import type { TunnelStatus } from "./tunnel.js";

export interface PairedDeviceSummary {
  deviceId: string;
  deviceName: string;
  pairedAt: string;
}

export interface BridgeStatusSummary {
  bridgeName: string;
  lcuConnected: boolean;
  isMockLcu: boolean;
  lcuDiscoverySource: string | null;
  lcuPort: number | null;
  gameflowPhase: string;
  summonerName: string | null;
  lanPort: number;
  lanUrls: string[];
  dashboardUrl: string;
  relayUrl: string | null;
  relayConnected: boolean;
  pwaBaseUrl: string | null;
  tunnel: TunnelStatus;
  pairingCode: string;
  roomId: string;
  pairingUrl: string;
  connectedLanPeers: number;
  connectedRelayPeers: number;
  totalConnectedPeers: number;
  pairedDevices: PairedDeviceSummary[];
  settings: BridgeSettings;
  platform: string;
  uptimeSec: number;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDiscoverySource(source: string | null, isMockLcu: boolean): string {
  if (isMockLcu || source === "mock") {
    return "Mock LCU Simulator";
  }
  switch (source) {
    case "powershell":
      return "PowerShell (LeagueClientUx.exe)";
    case "wmic":
      return "WMIC (LeagueClientUx.exe)";
    case "lockfile":
      return "Lockfile Fallback";
    case "ps":
      return "Process Table (ps)";
    default:
      return "Scanning for League Client...";
  }
}

export function renderDashboardHtml(status: BridgeStatusSummary): string {
  const safeBridgeName = escapeHtml(status.bridgeName);
  const safePairingCode = escapeHtml(status.pairingCode);
  const safePairingUrl = escapeHtml(status.pairingUrl);
  const safeInstallDir = escapeHtml(status.settings.leagueInstallDir ?? "");
  const safeDiscovery = escapeHtml(
    formatDiscoverySource(status.lcuDiscoverySource, status.isMockLcu)
  );
  const safePhase = escapeHtml(status.gameflowPhase || "None");
  const safeSummoner = escapeHtml(status.summonerName ?? "Not signed in");
  const safeRelayUrl = escapeHtml(status.relayUrl ?? "Direct LAN only (no relay configured)");
  const safeLanList =
    status.lanUrls.length > 0
      ? status.lanUrls.map((u) => `<code>${escapeHtml(u)}</code>`).join(" ")
      : "<code>127.0.0.1</code>";
  const isHttpPairingUrl =
    status.pairingUrl.startsWith("http://") || status.pairingUrl.startsWith("https://");
  const tunnel = status.tunnel ?? { status: "idle" as const };
  const tunnelEnabled =
    tunnel.status === "ready" ||
    tunnel.status === "starting" ||
    tunnel.status === "downloading";
  const tunnelBadgeColor =
    tunnel.status === "ready"
      ? "var(--green)"
      : tunnel.status === "starting" || tunnel.status === "downloading"
        ? "var(--amber)"
        : tunnel.status === "error"
          ? "var(--red)"
          : "var(--text-muted)";
  const safeTunnelState = escapeHtml(tunnel.status.toUpperCase());
  const safeTunnelWss = escapeHtml(tunnel.wssUrl ?? "");
  const safeTunnelError = escapeHtml(tunnel.error ?? "");
  const safePublishedPwaUrl = escapeHtml(PUBLISHED_PWA_URL);
  const safePublishedApkUrl = escapeHtml(PUBLISHED_APK_URL);

  const initialDevicesHtml =
    status.pairedDevices.length === 0
      ? `<div class="empty-state">No mobile devices paired yet. Scan the QR code with your phone to pair.</div>`
      : status.pairedDevices
          .map(
            (d) => `<div class="device-row">
              <div>
                <div class="device-name">${escapeHtml(d.deviceName)}</div>
                <div class="device-meta">${escapeHtml(d.deviceId)}</div>
              </div>
              <div class="device-meta">${escapeHtml(new Date(d.pairedAt).toLocaleString())}</div>
            </div>`
          )
          .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>RiftLink Companion Bridge — ${safeBridgeName}</title>
  <style>
    :root {
      --bg-obsidian: #010A13;
      --bg-card: #091428;
      --bg-card-alt: #0A1428;
      --bg-input: #050E1A;
      --gold: #C8AA6E;
      --gold-dim: #785A28;
      --gold-bright: #F0E6D2;
      --cyan: #0AC8B9;
      --cyan-dim: #005A82;
      --text-main: #F0E6D2;
      --text-muted: #A09B8C;
      --green: #2ECC71;
      --red: #E84057;
      --amber: #F1C40F;
    }

    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      min-height: 100vh;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      background:
        radial-gradient(circle at 12% 0%, rgba(10, 200, 185, 0.12), transparent 36%),
        radial-gradient(circle at 88% 10%, rgba(200, 170, 110, 0.14), transparent 38%),
        var(--bg-obsidian);
      color: var(--text-main);
      line-height: 1.45;
    }

    .container {
      max-width: 1120px;
      margin: 0 auto;
      padding: 24px 20px 56px;
    }

    .header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding-bottom: 18px;
      margin-bottom: 24px;
      border-bottom: 1px solid rgba(200, 170, 110, 0.35);
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 14px;
    }

    .emblem {
      width: 44px;
      height: 44px;
      border: 1.5px solid var(--gold);
      background: linear-gradient(135deg, rgba(10, 200, 185, 0.2), rgba(200, 170, 110, 0.15));
      display: grid;
      place-items: center;
      transform: rotate(45deg);
      border-radius: 6px;
      box-shadow: 0 0 18px rgba(10, 200, 185, 0.22);
      flex-shrink: 0;
    }

    .emblem span {
      transform: rotate(-45deg);
      font-weight: 800;
      letter-spacing: 1px;
      color: var(--gold-bright);
      font-size: 16px;
    }

    .brand-title {
      margin: 0;
      font-size: 22px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--gold-bright);
    }

    .brand-sub {
      font-size: 13px;
      color: var(--text-muted);
    }

    .header-meta {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    .pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 5px 12px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.04em;
      border: 1px solid rgba(200, 170, 110, 0.35);
      background: rgba(9, 20, 40, 0.85);
      color: var(--gold-bright);
    }

    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--text-muted);
      display: inline-block;
    }

    .dot.online {
      background: var(--green);
      box-shadow: 0 0 10px var(--green);
    }

    .dot.warn {
      background: var(--amber);
      box-shadow: 0 0 10px var(--amber);
    }

    .dot.cyan {
      background: var(--cyan);
      box-shadow: 0 0 10px var(--cyan);
    }

    .grid-2 {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 18px;
      margin-bottom: 18px;
    }

    @media (max-width: 840px) {
      .grid-2 {
        grid-template-columns: 1fr;
      }
    }

    .card {
      background: linear-gradient(180deg, rgba(10, 20, 40, 0.96), rgba(5, 14, 26, 0.96));
      border: 1px solid rgba(200, 170, 110, 0.4);
      border-radius: 8px;
      padding: 20px;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
      position: relative;
    }

    .card::before {
      content: "";
      position: absolute;
      inset: 0;
      border-radius: 8px;
      pointer-events: none;
      box-shadow: inset 0 1px 0 rgba(240, 230, 210, 0.08);
    }

    .card-title {
      margin: 0 0 14px;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--gold);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }

    .status-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 12px;
      padding: 7px 0;
      border-bottom: 1px solid rgba(200, 170, 110, 0.12);
      font-size: 13px;
    }

    .status-row:last-child {
      border-bottom: none;
    }

    .status-label {
      color: var(--text-muted);
      flex-shrink: 0;
    }

    .status-val {
      color: var(--text-main);
      font-weight: 600;
      text-align: right;
      word-break: break-all;
    }

    .pairing-grid {
      display: grid;
      grid-template-columns: 224px minmax(0, 1fr);
      gap: 22px;
      align-items: center;
    }

    @media (max-width: 700px) {
      .pairing-grid {
        grid-template-columns: 1fr;
        justify-items: center;
      }
    }

    .qr-frame {
      width: 220px;
      height: 220px;
      padding: 10px;
      border-radius: 8px;
      border: 2px solid var(--gold);
      background: #F0E6D2;
      box-shadow: 0 0 24px rgba(10, 200, 185, 0.22);
      display: grid;
      place-items: center;
    }

    .qr-frame img {
      width: 100%;
      height: 100%;
      display: block;
    }

    .pairing-code-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      background: var(--bg-input);
      border: 1px solid var(--cyan-dim);
      border-radius: 6px;
      padding: 12px 16px;
      margin-bottom: 14px;
    }

    .pairing-code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 32px;
      font-weight: 800;
      letter-spacing: 0.24em;
      color: var(--cyan);
      text-shadow: 0 0 14px rgba(10, 200, 185, 0.35);
    }

    .url-group {
      display: flex;
      gap: 8px;
      margin-top: 8px;
    }

    input[type="text"],
    input[type="number"] {
      width: 100%;
      padding: 10px 12px;
      border-radius: 5px;
      border: 1px solid rgba(200, 170, 110, 0.4);
      background: var(--bg-input);
      color: var(--text-main);
      font-size: 13px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      outline: none;
    }

    input:focus {
      border-color: var(--cyan);
      box-shadow: 0 0 0 2px rgba(10, 200, 185, 0.2);
    }

    button,
    .btn-link {
      appearance: none;
      border: 1px solid var(--gold);
      background: linear-gradient(180deg, #1E282D, #0F1A24);
      color: var(--gold-bright);
      padding: 9px 14px;
      border-radius: 5px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      cursor: pointer;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      transition: border-color 0.15s ease, background 0.15s ease, transform 0.08s ease;
      white-space: nowrap;
    }

    button:hover,
    .btn-link:hover {
      border-color: var(--cyan);
      background: linear-gradient(180deg, #102B3A, #0A1D2B);
    }

    button:active {
      transform: translateY(1px);
    }

    button.primary {
      border-color: var(--cyan);
      background: linear-gradient(180deg, rgba(10, 200, 185, 0.28), rgba(0, 90, 130, 0.45));
      color: #E9FFFD;
    }

    button.danger {
      border-color: rgba(232, 64, 87, 0.75);
      background: linear-gradient(180deg, rgba(232, 64, 87, 0.25), rgba(120, 20, 35, 0.45));
      color: #FFD9DE;
    }

    button.danger:hover {
      border-color: var(--red);
      background: linear-gradient(180deg, rgba(232, 64, 87, 0.4), rgba(140, 20, 35, 0.6));
    }

    button:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    .helper-text {
      margin: 6px 0 12px;
      font-size: 12px;
      color: var(--text-muted);
    }

    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
      background: rgba(10, 200, 185, 0.1);
      border: 1px solid rgba(10, 200, 185, 0.22);
      color: var(--cyan);
      padding: 2px 6px;
      border-radius: 4px;
    }

    .toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      margin-bottom: 14px;
    }

    .switch {
      position: relative;
      display: inline-block;
      width: 50px;
      height: 26px;
      flex-shrink: 0;
    }

    .switch input {
      opacity: 0;
      width: 0;
      height: 0;
    }

    .slider {
      position: absolute;
      cursor: pointer;
      inset: 0;
      background: #1C2733;
      border: 1px solid var(--gold-dim);
      border-radius: 26px;
      transition: 0.2s;
    }

    .slider::before {
      position: absolute;
      content: "";
      height: 18px;
      width: 18px;
      left: 3px;
      bottom: 3px;
      background: var(--gold-bright);
      border-radius: 50%;
      transition: 0.2s;
    }

    .switch input:checked + .slider {
      background: rgba(10, 200, 185, 0.35);
      border-color: var(--cyan);
    }

    .switch input:checked + .slider::before {
      transform: translateX(24px);
      background: var(--cyan);
    }

    .mock-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 12px;
    }

    .device-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-bottom: 14px;
      max-height: 200px;
      overflow-y: auto;
    }

    .device-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 12px;
      border-radius: 6px;
      background: var(--bg-input);
      border: 1px solid rgba(200, 170, 110, 0.2);
    }

    .device-name {
      font-size: 13px;
      font-weight: 700;
      color: var(--gold-bright);
    }

    .device-meta {
      font-size: 11px;
      color: var(--text-muted);
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }

    .empty-state {
      font-size: 12px;
      color: var(--text-muted);
      padding: 12px;
      border-radius: 6px;
      border: 1px dashed rgba(200, 170, 110, 0.28);
      text-align: center;
    }

    .toast {
      position: fixed;
      right: 20px;
      bottom: 20px;
      padding: 11px 16px;
      border-radius: 6px;
      background: #0B1F33;
      border: 1px solid var(--cyan);
      color: var(--gold-bright);
      font-size: 13px;
      font-weight: 600;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
      opacity: 0;
      transform: translateY(8px);
      pointer-events: none;
      transition: opacity 0.2s ease, transform 0.2s ease;
      z-index: 999;
    }

    .toast.show {
      opacity: 1;
      transform: translateY(0);
    }
  </style>
</head>
<body>
  <div class="container">
    <header class="header">
      <div class="brand">
        <div class="emblem"><span>RL</span></div>
        <div>
          <h1 class="brand-title">RiftLink Companion Bridge</h1>
          <div class="brand-sub"><span id="bridge-name">${safeBridgeName}</span> &bull; End-to-End Encrypted Local &amp; Cloud Bridge</div>
        </div>
      </div>
      <div class="header-meta">
        <span class="pill" id="pill-lcu">
          <span class="dot ${status.lcuConnected ? "online" : "warn"}" id="dot-lcu"></span>
          <span id="pill-lcu-text">${status.lcuConnected ? (status.isMockLcu ? "Mock LCU Connected" : "League Connected") : "Waiting for League"}</span>
        </span>
        <span class="pill" id="pill-peers">
          <span class="dot ${status.totalConnectedPeers > 0 ? "cyan" : ""}" id="dot-peers"></span>
          <span id="pill-peers-text">${status.totalConnectedPeers} Mobile Connected</span>
        </span>
      </div>
    </header>

    <!-- 2-Hop Live Status Cards -->
    <section class="grid-2">
      <div class="card">
        <h2 class="card-title">
          <span>Hop 1 &bull; PC &harr; League Client</span>
          <span id="hop1-badge" style="color:${status.lcuConnected ? "var(--green)" : "var(--amber)"}">${status.lcuConnected ? "ONLINE" : "SEARCHING"}</span>
        </h2>
        <div class="status-row">
          <span class="status-label">Discovery Source</span>
          <span class="status-val" id="lcu-source">${safeDiscovery}</span>
        </div>
        <div class="status-row">
          <span class="status-label">Summoner</span>
          <span class="status-val" id="lcu-summoner">${safeSummoner}</span>
        </div>
        <div class="status-row">
          <span class="status-label">Gameflow Phase</span>
          <span class="status-val" id="lcu-phase">${safePhase}</span>
        </div>
        <div class="status-row">
          <span class="status-label">LCU Port</span>
          <span class="status-val" id="lcu-port">${status.lcuPort ? String(status.lcuPort) : "—"}</span>
        </div>
      </div>

      <div class="card">
        <h2 class="card-title">
          <span>Hop 2 &bull; Phone &harr; LAN / Cloud Relay</span>
          <span id="hop2-badge" style="color:${status.totalConnectedPeers > 0 ? "var(--cyan)" : "var(--text-muted)"}">${status.totalConnectedPeers} ACTIVE</span>
        </h2>
        <div class="status-row">
          <span class="status-label">Connected Mobile Peers</span>
          <span class="status-val" id="peer-breakdown">${status.connectedLanPeers} LAN &bull; ${status.connectedRelayPeers} Relay</span>
        </div>
        <div class="status-row">
          <span class="status-label">LAN Endpoints</span>
          <span class="status-val" id="lan-urls">${safeLanList}</span>
        </div>
        <div class="status-row">
          <span class="status-label">Cloud Relay</span>
          <span class="status-val" id="relay-status">${status.relayUrl ? (status.relayConnected ? "Connected" : "Reconnecting...") : "Disabled"}</span>
        </div>
        <div class="status-row">
          <span class="status-label">Relay Endpoint</span>
          <span class="status-val" id="relay-url">${safeRelayUrl}</span>
        </div>
      </div>
    </section>

    <!-- QR & Universal Pairing -->
    <section class="card" style="margin-bottom: 18px;">
      <h2 class="card-title">
        <span>Pair Your Mobile Controller (Zero-Trust E2EE)</span>
        <span style="font-size:11px; color:var(--cyan);">256-bit Secret Key stays in #key= fragment</span>
      </h2>
      <div class="pairing-grid">
        <div class="qr-frame">
          <img id="qr-img" src="/api/qr.svg?v=${encodeURIComponent(status.roomId)}" alt="RiftLink Pairing QR Code" />
        </div>
        <div>
          <div class="helper-text" style="margin-top:0;">
            Scan this QR code with your phone camera or inside the RiftLink app, or enter the 6-character pairing code:
          </div>
          <div class="pairing-code-box">
            <div>
              <div style="font-size:11px; text-transform:uppercase; letter-spacing:0.1em; color:var(--text-muted);">Pairing Code</div>
              <div class="pairing-code" id="pairing-code">${safePairingCode}</div>
            </div>
            <button type="button" onclick="copyText(document.getElementById('pairing-code').textContent, 'Pairing code copied')">Copy Code</button>
          </div>
          <div style="font-size:12px; color:var(--text-muted);">Universal Pairing URL</div>
          <div class="url-group">
            <input id="pairing-url" type="text" readonly value="${safePairingUrl}" onclick="this.select()" />
            <button type="button" class="primary" onclick="copyText(document.getElementById('pairing-url').value, 'Pairing URL copied')">Copy URL</button>
            <a id="open-pwa-link" class="btn-link" href="${safePairingUrl}" target="_blank" rel="noopener noreferrer" style="${isHttpPairingUrl ? "" : "display:none;"}">Open</a>
          </div>
        </div>
      </div>
    </section>

    <!-- Windows Install Dir & Auto-Accept -->
    <section class="grid-2">
      <div class="card">
        <h2 class="card-title"><span>Windows League Install Path</span></h2>
        <p class="helper-text">
          RiftLink auto-detects <code>LeagueClientUx.exe</code> via PowerShell/WMIC. If League is on a custom drive (e.g. <code>D:\\Games\\Riot Games\\League of Legends</code>), set the folder containing <code>lockfile</code> for instant fallback discovery:
        </p>
        <form id="install-dir-form" onsubmit="saveInstallDir(event)">
          <div class="url-group">
            <input
              id="install-dir-input"
              type="text"
              placeholder="C:\\Riot Games\\League of Legends"
              value="${safeInstallDir}"
            />
            <button type="submit" class="primary">Save</button>
            <button type="button" onclick="clearInstallDir()">Clear</button>
          </div>
        </form>
      </div>

      <div class="card">
        <h2 class="card-title"><span>On-PC Auto-Accept Engine</span></h2>
        <div class="toggle-row">
          <div>
            <div style="font-weight:600; font-size:14px;">Auto-Accept Match Found</div>
            <div class="helper-text" style="margin:2px 0 0;">Runs locally on your PC — works even if your phone locks or disconnects.</div>
          </div>
          <label class="switch">
            <input id="auto-accept-toggle" type="checkbox" ${status.settings.autoAccept ? "checked" : ""} onchange="saveAutoAccept()" />
            <span class="slider"></span>
          </label>
        </div>
        <div style="display:flex; align-items:center; gap:10px;">
          <label for="auto-accept-delay" style="font-size:12px; color:var(--text-muted); white-space:nowrap;">Accept Delay (ms):</label>
          <input id="auto-accept-delay" type="number" min="0" max="10000" step="100" value="${status.settings.autoAcceptDelayMs}" style="max-width:130px;" />
          <button type="button" onclick="saveAutoAccept()">Apply Delay</button>
        </div>
      </div>
    </section>

    <!-- Paired Devices & Mock LCU -->
    <section class="grid-2">
      <div class="card">
        <h2 class="card-title">
          <span>Paired Devices &amp; Session Security</span>
          <span id="device-count" style="color:var(--text-muted);">${status.pairedDevices.length} paired</span>
        </h2>
        <div class="device-list" id="device-list">${initialDevicesHtml}</div>
        <button type="button" class="danger" onclick="rotateSession()">Rotate Secret Key &amp; Revoke All Devices</button>
      </div>

      <div class="card">
        <h2 class="card-title">
          <span>Mock LCU Demo &amp; Testing Controls</span>
          <span id="mock-badge" style="color:${status.isMockLcu ? "var(--cyan)" : "var(--text-muted)"}">${status.isMockLcu ? "MOCK ACTIVE" : "LIVE MODE"}</span>
        </h2>
        <p class="helper-text" style="margin-top:0;">
          Test the full mobile experience (Ready Check, Draft Champ Select, ARAM Bench, Trades &amp; Party Invites) without running League of Legends.
        </p>
        <div style="margin-bottom:10px;">
          <button type="button" id="btn-mock-toggle" class="primary" onclick="toggleMockLcu()">
            ${status.isMockLcu ? "Disable Mock LCU (Return to Live)" : "Enable Mock LCU Simulator"}
          </button>
        </div>
        <div class="mock-actions">
          <button type="button" class="mock-trigger-btn" onclick="triggerMock('invite')" ${status.isMockLcu ? "" : "disabled"}>Trigger Party Invite</button>
          <button type="button" class="mock-trigger-btn" onclick="triggerMock('ready-check')" ${status.isMockLcu ? "" : "disabled"}>Pop Match Found</button>
          <button type="button" class="mock-trigger-btn" onclick="triggerMock('champ-select')" ${status.isMockLcu ? "" : "disabled"}>Enter Champ Select</button>
          <button type="button" class="mock-trigger-btn" onclick="triggerMock('champ-select-aram')" ${status.isMockLcu ? "" : "disabled"}>Enter ARAM Select</button>
          <button type="button" class="mock-trigger-btn" onclick="triggerMock('swap')" ${status.isMockLcu ? "" : "disabled"}>Trigger Teammate Swap</button>
          <button type="button" class="mock-trigger-btn" onclick="triggerMock('reset')" ${status.isMockLcu ? "" : "disabled"}>Reset to Idle</button>
        </div>
      </div>
    </section>

    <!-- Remote Access (Cloudflare Tunnel) & Phone Install -->
    <section class="grid-2">
      <div class="card">
        <h2 class="card-title">
          <span>Remote Access (Cloudflare Tunnel)</span>
          <span id="tunnel-badge" style="color:${tunnelBadgeColor}">${safeTunnelState}</span>
        </h2>
        <div class="toggle-row">
          <div>
            <div style="font-weight:600; font-size:14px;">Zero-Config Quick Tunnel (WSS)</div>
            <div class="helper-text" style="margin:2px 0 0;">Control League from cellular or another Wi-Fi via an automatic <code>wss://*.trycloudflare.com</code> tunnel. Only encrypted WebSockets are reachable remotely — this dashboard stays localhost-only.</div>
          </div>
          <label class="switch">
            <input id="tunnel-toggle" type="checkbox" ${tunnelEnabled ? "checked" : ""} onchange="toggleTunnel()" />
            <span class="slider"></span>
          </label>
        </div>
        <div class="status-row">
          <span class="status-label">Tunnel Status</span>
          <span class="status-val" id="tunnel-status-text">${safeTunnelState}</span>
        </div>
        <div class="status-row">
          <span class="status-label">Live WSS Endpoint</span>
          <span class="status-val" id="tunnel-wss-url">${tunnel.wssUrl ? `<code>${safeTunnelWss}</code>` : "—"}</span>
        </div>
        <div id="tunnel-error-row" class="helper-text" style="color:var(--red); margin-top:8px; ${tunnel.error ? "" : "display:none;"}">${safeTunnelError}</div>
      </div>

      <div class="card">
        <h2 class="card-title"><span>Install on Your Phone</span></h2>
        <p class="helper-text" style="margin-top:0;">
          Open the hosted RiftLink Web App directly in your mobile browser (no App Store required), or install the native Android APK:
        </p>
        <div class="status-row">
          <span class="status-label">Mobile Web App (iOS &amp; Android)</span>
          <span class="status-val"><a class="btn-link" href="${safePublishedPwaUrl}" target="_blank" rel="noopener noreferrer">Open Web App</a></span>
        </div>
        <div class="helper-text" style="margin:6px 0 12px;">
          On iPhone Safari: open <code>${safePublishedPwaUrl}</code>, then tap <strong>Share &rarr; Add to Home Screen</strong> for a full-screen app icon.
        </div>
        <div class="status-row">
          <span class="status-label">Android Native App</span>
          <span class="status-val"><a class="btn-link" href="${safePublishedApkUrl}" target="_blank" rel="noopener noreferrer">Download RiftLink-Android.apk</a></span>
        </div>
      </div>
    </section>
  </div>

  <div id="toast" class="toast"></div>

  <script>
    let lastPairingUrl = ${JSON.stringify(status.pairingUrl)};
    let toastTimer = null;

    function showToast(message) {
      const el = document.getElementById("toast");
      el.textContent = message;
      el.classList.add("show");
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
    }

    async function copyText(text, label) {
      try {
        await navigator.clipboard.writeText(text);
        showToast(label || "Copied to clipboard");
      } catch {
        const ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        showToast(label || "Copied to clipboard");
      }
    }

    function formatSource(source, isMock) {
      if (isMock || source === "mock") return "Mock LCU Simulator";
      if (source === "powershell") return "PowerShell (LeagueClientUx.exe)";
      if (source === "wmic") return "WMIC (LeagueClientUx.exe)";
      if (source === "lockfile") return "Lockfile Fallback";
      if (source === "ps") return "Process Table (ps)";
      return "Scanning for League Client...";
    }

    function escapeHtmlJs(str) {
      return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    function applyStatus(s) {
      document.getElementById("bridge-name").textContent = s.bridgeName;

      const dotLcu = document.getElementById("dot-lcu");
      dotLcu.className = "dot " + (s.lcuConnected ? "online" : "warn");
      document.getElementById("pill-lcu-text").textContent = s.lcuConnected
        ? (s.isMockLcu ? "Mock LCU Connected" : "League Connected")
        : "Waiting for League";

      const dotPeers = document.getElementById("dot-peers");
      dotPeers.className = "dot " + (s.totalConnectedPeers > 0 ? "cyan" : "");
      document.getElementById("pill-peers-text").textContent = s.totalConnectedPeers + " Mobile Connected";

      const hop1 = document.getElementById("hop1-badge");
      hop1.textContent = s.lcuConnected ? "ONLINE" : "SEARCHING";
      hop1.style.color = s.lcuConnected ? "var(--green)" : "var(--amber)";

      document.getElementById("lcu-source").textContent = formatSource(s.lcuDiscoverySource, s.isMockLcu);
      document.getElementById("lcu-summoner").textContent = s.summonerName || "Not signed in";
      document.getElementById("lcu-phase").textContent = s.gameflowPhase || "None";
      document.getElementById("lcu-port").textContent = s.lcuPort ? String(s.lcuPort) : "—";

      const hop2 = document.getElementById("hop2-badge");
      hop2.textContent = s.totalConnectedPeers + " ACTIVE";
      hop2.style.color = s.totalConnectedPeers > 0 ? "var(--cyan)" : "var(--text-muted)";

      document.getElementById("peer-breakdown").textContent =
        s.connectedLanPeers + " LAN • " + s.connectedRelayPeers + " Relay";

      const lanEl = document.getElementById("lan-urls");
      lanEl.innerHTML = (s.lanUrls && s.lanUrls.length > 0)
        ? s.lanUrls.map((u) => "<code>" + escapeHtmlJs(u) + "</code>").join(" ")
        : "<code>127.0.0.1</code>";

      document.getElementById("relay-status").textContent = s.relayUrl
        ? (s.relayConnected ? "Connected" : "Reconnecting...")
        : "Disabled";
      document.getElementById("relay-url").textContent =
        s.relayUrl || "Direct LAN only (no relay configured)";

      document.getElementById("pairing-code").textContent = s.pairingCode;
      document.getElementById("pairing-url").value = s.pairingUrl;

      const openLink = document.getElementById("open-pwa-link");
      if (s.pairingUrl.startsWith("http://") || s.pairingUrl.startsWith("https://")) {
        openLink.href = s.pairingUrl;
        openLink.style.display = "";
      } else {
        openLink.style.display = "none";
      }

      if (s.pairingUrl !== lastPairingUrl) {
        lastPairingUrl = s.pairingUrl;
        document.getElementById("qr-img").src = "/api/qr.svg?v=" + encodeURIComponent(s.roomId + "-" + Date.now());
      }

      const installInput = document.getElementById("install-dir-input");
      if (document.activeElement !== installInput) {
        installInput.value = s.settings.leagueInstallDir || "";
      }

      const autoToggle = document.getElementById("auto-accept-toggle");
      autoToggle.checked = Boolean(s.settings.autoAccept);

      const delayInput = document.getElementById("auto-accept-delay");
      if (document.activeElement !== delayInput) {
        delayInput.value = String(s.settings.autoAcceptDelayMs);
      }

      const devices = s.pairedDevices || [];
      document.getElementById("device-count").textContent = devices.length + " paired";
      const listEl = document.getElementById("device-list");
      if (devices.length === 0) {
        listEl.innerHTML = '<div class="empty-state">No mobile devices paired yet. Scan the QR code with your phone to pair.</div>';
      } else {
        listEl.innerHTML = devices.map((d) =>
          '<div class="device-row">' +
            '<div><div class="device-name">' + escapeHtmlJs(d.deviceName) + '</div>' +
            '<div class="device-meta">' + escapeHtmlJs(d.deviceId) + '</div></div>' +
            '<div class="device-meta">' + escapeHtmlJs(new Date(d.pairedAt).toLocaleString()) + '</div>' +
          '</div>'
        ).join("");
      }

      const mockBadge = document.getElementById("mock-badge");
      mockBadge.textContent = s.isMockLcu ? "MOCK ACTIVE" : "LIVE MODE";
      mockBadge.style.color = s.isMockLcu ? "var(--cyan)" : "var(--text-muted)";

      const toggleBtn = document.getElementById("btn-mock-toggle");
      toggleBtn.textContent = s.isMockLcu
        ? "Disable Mock LCU (Return to Live)"
        : "Enable Mock LCU Simulator";

      document.querySelectorAll(".mock-trigger-btn").forEach((btn) => {
        btn.disabled = !s.isMockLcu;
      });

      const t = s.tunnel || { status: "idle" };
      const tState = String(t.status || "idle").toUpperCase();
      const tBadge = document.getElementById("tunnel-badge");
      tBadge.textContent = tState;
      tBadge.style.color =
        t.status === "ready"
          ? "var(--green)"
          : (t.status === "starting" || t.status === "downloading")
            ? "var(--amber)"
            : t.status === "error"
              ? "var(--red)"
              : "var(--text-muted)";

      document.getElementById("tunnel-status-text").textContent = tState;
      const tToggle = document.getElementById("tunnel-toggle");
      tToggle.checked = t.status === "ready" || t.status === "starting" || t.status === "downloading";

      const tWssEl = document.getElementById("tunnel-wss-url");
      tWssEl.innerHTML = t.wssUrl ? "<code>" + escapeHtmlJs(t.wssUrl) + "</code>" : "—";

      const tErrEl = document.getElementById("tunnel-error-row");
      if (t.error) {
        tErrEl.textContent = t.error;
        tErrEl.style.display = "";
      } else {
        tErrEl.textContent = "";
        tErrEl.style.display = "none";
      }
    }

    async function refreshStatus() {
      try {
        const res = await fetch("/api/status", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          applyStatus(data);
        }
      } catch {
        // Ignore transient polling errors
      }
    }

    async function saveInstallDir(event) {
      if (event) event.preventDefault();
      const val = document.getElementById("install-dir-input").value.trim();
      const res = await fetch("/api/config/install-dir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ installDir: val }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.status) applyStatus(data.status);
        showToast(val ? "League install path saved" : "League install path cleared");
      } else {
        showToast("Failed to save install path");
      }
    }

    async function clearInstallDir() {
      document.getElementById("install-dir-input").value = "";
      await saveInstallDir();
    }

    async function saveAutoAccept() {
      const enabled = document.getElementById("auto-accept-toggle").checked;
      const delayMs = Number(document.getElementById("auto-accept-delay").value) || 0;
      const res = await fetch("/api/settings/auto-accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled, delayMs }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.status) applyStatus(data.status);
        showToast(enabled ? "Auto-Accept enabled (" + delayMs + "ms)" : "Auto-Accept disabled");
      } else {
        showToast("Failed to update Auto-Accept");
      }
    }

    async function rotateSession() {
      if (!confirm("Rotate the 256-bit secret key and disconnect all paired phones?")) {
        return;
      }
      const res = await fetch("/api/rotate-session", { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        if (data.status) applyStatus(data.status);
        showToast("Secret key rotated & all devices revoked");
      } else {
        showToast("Failed to rotate session");
      }
    }

    async function toggleTunnel() {
      const enabled = document.getElementById("tunnel-toggle").checked;
      const res = await fetch("/api/tunnel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.status) applyStatus(data.status);
        showToast(enabled ? "Starting Cloudflare Quick Tunnel..." : "Cloudflare Quick Tunnel disabled");
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || "Failed to toggle Cloudflare Tunnel");
        setTimeout(refreshStatus, 250);
      }
    }

    async function toggleMockLcu() {
      const res = await fetch("/api/mock/toggle", { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        if (data.status) applyStatus(data.status);
        showToast(data.isMockLcu ? "Mock LCU Simulator enabled" : "Switched to live League discovery");
      } else {
        showToast("Failed to toggle Mock LCU");
      }
    }

    async function triggerMock(action) {
      const res = await fetch("/api/mock/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (res.ok) {
        showToast("Triggered Mock LCU action: " + action);
        setTimeout(refreshStatus, 250);
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || "Mock trigger failed");
      }
    }

    setInterval(refreshStatus, 2000);
  </script>
</body>
</html>`;
}
