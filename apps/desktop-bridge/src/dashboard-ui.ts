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

export interface DesktopIntegrationSettings {
  firstRunCompleted: boolean;
  runOnWindowsStartup: boolean;
  autoOpenWithLeague: boolean;
}

export interface BridgeStatusSummary {
  bridgeName: string;
  bridgeVersion?: string;
  lcuConnected: boolean;
  isMockLcu: boolean;
  lcuDiscoverySource: string | null;
  lcuStatusHint?: string | null;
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
  firstRunCompleted: boolean;
  runOnWindowsStartup: boolean;
  autoOpenWithLeague: boolean;
  desktopIntegration: DesktopIntegrationSettings;
  firewallAllowed?: boolean | null;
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

function formatLeagueStatusText(status: BridgeStatusSummary): string {
  if (!status.lcuConnected) {
    return status.lcuStatusHint?.trim() || "Waiting for League...";
  }
  if (status.summonerName) {
    return `Connected \u2014 ${status.summonerName}`;
  }
  return status.isMockLcu ? "Connected \u2014 Demo" : "Connected";
}

function formatPhoneStatusText(totalPeers: number): string {
  if (totalPeers <= 0) return "Ready to pair";
  if (totalPeers === 1) return "Connected";
  return `${totalPeers} Connected`;
}

function formatMobileDataStatus(tunnel: TunnelStatus): {
  text: string;
  dotClass: string;
  enabled: boolean;
} {
  if (tunnel.status === "ready") {
    return { text: "Active", dotClass: "online", enabled: true };
  }
  if (tunnel.status === "starting" || tunnel.status === "downloading") {
    return { text: "Starting...", dotClass: "warn", enabled: true };
  }
  return { text: "Wi-Fi Only", dotClass: "", enabled: false };
}

export function renderDashboardHtml(status: BridgeStatusSummary): string {
  const safeBridgeName = escapeHtml(status.bridgeName);
  const safeInstallDir = escapeHtml(status.settings.leagueInstallDir ?? "");
  const safeLeagueText = escapeHtml(formatLeagueStatusText(status));
  const safePhoneText = escapeHtml(
    formatPhoneStatusText(status.totalConnectedPeers)
  );
  const tunnel = status.tunnel ?? { status: "idle" as const };
  const mobileData = formatMobileDataStatus(tunnel);
  const safePublishedPwaUrl = escapeHtml(PUBLISHED_PWA_URL);
  const safePublishedApkUrl = escapeHtml(PUBLISHED_APK_URL);

  const integration: DesktopIntegrationSettings = status.desktopIntegration ?? {
    firstRunCompleted: Boolean(status.firstRunCompleted),
    runOnWindowsStartup: Boolean(status.runOnWindowsStartup),
    autoOpenWithLeague:
      status.autoOpenWithLeague !== undefined
        ? Boolean(status.autoOpenWithLeague)
        : true,
  };

  const showFirstRunModal = !integration.firstRunCompleted;

  const initialDevicesHtml =
    status.pairedDevices.length === 0
      ? `<div class="empty-state">No phones paired yet.</div>`
      : status.pairedDevices
          .map(
            (d) => `<div class="device-row">
              <div class="device-name">${escapeHtml(d.deviceName)}</div>
              <div class="device-meta">${escapeHtml(new Date(d.pairedAt).toLocaleDateString())}</div>
            </div>`
          )
          .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>RiftLink &mdash; ${safeBridgeName}</title>
  <style>
    :root {
      --bg-obsidian: #010A13;
      --bg-card: #091428;
      --bg-input: #050E1A;
      --gold: #C8AA6E;
      --gold-dim: #785A28;
      --gold-bright: #F0E6D2;
      --cyan: #0AC8B9;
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
        radial-gradient(circle at 20% 0%, rgba(10, 200, 185, 0.11), transparent 40%),
        radial-gradient(circle at 80% 10%, rgba(200, 170, 110, 0.13), transparent 42%),
        var(--bg-obsidian);
      color: var(--text-main);
      line-height: 1.5;
    }

    .container {
      max-width: 680px;
      margin: 0 auto;
      padding: 28px 20px 64px;
    }

    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      margin-bottom: 22px;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 14px;
    }

    .emblem {
      width: 42px;
      height: 42px;
      border: 1.5px solid var(--gold);
      background: linear-gradient(135deg, rgba(10, 200, 185, 0.2), rgba(200, 170, 110, 0.15));
      display: grid;
      place-items: center;
      transform: rotate(45deg);
      border-radius: 6px;
      box-shadow: 0 0 18px rgba(10, 200, 185, 0.2);
      flex-shrink: 0;
    }

    .emblem span {
      transform: rotate(-45deg);
      font-weight: 800;
      letter-spacing: 1px;
      color: var(--gold-bright);
      font-size: 15px;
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

    .status-strip {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
      margin-bottom: 20px;
    }

    @media (max-width: 620px) {
      .status-strip {
        grid-template-columns: 1fr;
      }
    }

    .status-badge {
      background: linear-gradient(180deg, rgba(10, 20, 40, 0.94), rgba(5, 14, 26, 0.94));
      border: 1px solid rgba(200, 170, 110, 0.32);
      border-radius: 10px;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .status-badge-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--text-muted);
    }

    .status-badge-val {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 14px;
      font-weight: 600;
      color: var(--gold-bright);
      min-height: 22px;
      word-break: break-word;
    }

    .dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--text-muted);
      display: inline-block;
      flex-shrink: 0;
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

    .firewall-callout {
      display: none;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: 12px 16px;
      margin-bottom: 18px;
      border-radius: 10px;
      background: rgba(241, 196, 15, 0.1);
      border: 1px solid rgba(241, 196, 15, 0.42);
    }

    .firewall-callout.visible {
      display: flex;
      flex-wrap: wrap;
    }

    .firewall-callout-text {
      font-size: 13px;
      color: var(--gold-bright);
    }

    .firewall-callout-sub {
      font-size: 12px;
      color: var(--text-muted);
    }

    .card {
      background: linear-gradient(180deg, rgba(10, 20, 40, 0.96), rgba(5, 14, 26, 0.96));
      border: 1px solid rgba(200, 170, 110, 0.38);
      border-radius: 12px;
      padding: 24px;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
      margin-bottom: 18px;
    }

    .qr-hero {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      padding: 28px 24px;
    }

    .qr-heading {
      margin: 0 0 6px;
      font-size: 19px;
      font-weight: 700;
      color: var(--gold-bright);
    }

    .qr-subheading {
      margin: 0 0 22px;
      font-size: 14px;
      color: var(--text-muted);
    }

    .qr-frame {
      width: 320px;
      height: 320px;
      max-width: 100%;
      aspect-ratio: 1 / 1;
      padding: 12px;
      border-radius: 14px;
      background: #FFFFFF;
      border: 3px solid #FFFFFF;
      box-shadow: 0 12px 36px rgba(0, 0, 0, 0.55), 0 0 26px rgba(10, 200, 185, 0.18);
      display: grid;
      place-items: center;
      margin-bottom: 20px;
    }

    .qr-frame img {
      width: 100%;
      height: 100%;
      display: block;
      image-rendering: pixelated;
    }

    .qr-privacy {
      margin: 12px 0 0;
      font-size: 12px;
      color: var(--text-muted);
    }

    .card-title {
      margin: 0 0 16px;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--gold);
    }

    .pref-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 12px 0;
      border-bottom: 1px solid rgba(200, 170, 110, 0.14);
    }

    .pref-row:first-of-type {
      padding-top: 2px;
    }

    .pref-row:last-of-type {
      border-bottom: none;
      padding-bottom: 2px;
    }

    .pref-title {
      font-size: 14px;
      font-weight: 600;
      color: var(--gold-bright);
    }

    .pref-desc {
      font-size: 12px;
      color: var(--text-muted);
      margin-top: 2px;
    }

    .switch {
      position: relative;
      display: inline-block;
      width: 48px;
      height: 26px;
      flex-shrink: 0;
    }

    .switch.small {
      width: 38px;
      height: 20px;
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

    .switch.small .slider::before {
      height: 14px;
      width: 14px;
      left: 2px;
      bottom: 2px;
    }

    .switch input:checked + .slider {
      background: rgba(10, 200, 185, 0.35);
      border-color: var(--cyan);
    }

    .switch input:checked + .slider::before {
      transform: translateX(22px);
      background: var(--cyan);
    }

    .switch.small input:checked + .slider::before {
      transform: translateX(18px);
    }

    button,
    .btn-link {
      appearance: none;
      border: 1px solid var(--gold);
      background: linear-gradient(180deg, #1E282D, #0F1A24);
      color: var(--gold-bright);
      padding: 10px 18px;
      border-radius: 7px;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.04em;
      cursor: pointer;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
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
      background: linear-gradient(180deg, rgba(10, 200, 185, 0.3), rgba(0, 90, 130, 0.48));
      color: #E9FFFD;
    }

    button.ghost {
      border-color: rgba(200, 170, 110, 0.3);
      background: transparent;
      color: var(--text-muted);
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

    button.mini-scan {
      padding: 2px 8px;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      border-radius: 5px;
      border-color: rgba(200, 170, 110, 0.45);
      background: rgba(10, 200, 185, 0.12);
      color: var(--gold-bright);
    }

    button:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    details.advanced-panel {
      background: linear-gradient(180deg, rgba(10, 20, 40, 0.8), rgba(5, 14, 26, 0.85));
      border: 1px solid rgba(200, 170, 110, 0.25);
      border-radius: 10px;
      padding: 14px 18px;
    }

    details.advanced-panel summary {
      cursor: pointer;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--text-muted);
      list-style: none;
      display: flex;
      align-items: center;
      justify-content: space-between;
      user-select: none;
    }

    details.advanced-panel summary::-webkit-details-marker {
      display: none;
    }

    details.advanced-panel summary::after {
      content: "+";
      font-size: 18px;
      color: var(--gold);
    }

    details.advanced-panel[open] summary::after {
      content: "\u2212";
    }

    .advanced-body {
      margin-top: 16px;
      padding-top: 16px;
      border-top: 1px solid rgba(200, 170, 110, 0.16);
      display: flex;
      flex-direction: column;
      gap: 20px;
    }

    .adv-block-title {
      font-size: 13px;
      font-weight: 700;
      color: var(--gold);
      margin: 0 0 6px;
    }

    .adv-desc {
      font-size: 12px;
      color: var(--text-muted);
      margin: 0 0 10px;
    }

    .input-row {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }

    input[type="text"] {
      flex: 1 1 240px;
      padding: 10px 12px;
      border-radius: 6px;
      border: 1px solid rgba(200, 170, 110, 0.35);
      background: var(--bg-input);
      color: var(--text-main);
      font-size: 13px;
      outline: none;
    }

    input[type="text"]:focus {
      border-color: var(--cyan);
      box-shadow: 0 0 0 2px rgba(10, 200, 185, 0.18);
    }

    .device-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-bottom: 12px;
    }

    .device-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 9px 12px;
      border-radius: 6px;
      background: var(--bg-input);
      border: 1px solid rgba(200, 170, 110, 0.18);
    }

    .device-name {
      font-size: 13px;
      font-weight: 600;
      color: var(--gold-bright);
    }

    .device-meta {
      font-size: 12px;
      color: var(--text-muted);
    }

    .empty-state {
      font-size: 12px;
      color: var(--text-muted);
      padding: 10px 12px;
      border-radius: 6px;
      border: 1px dashed rgba(200, 170, 110, 0.25);
    }

    .mock-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 10px;
    }

    .phone-links {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }

    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(1, 10, 19, 0.82);
      backdrop-filter: blur(6px);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 20px;
      z-index: 1000;
    }

    .modal-backdrop.open {
      display: flex;
    }

    .modal-card {
      width: 100%;
      max-width: 460px;
      background: linear-gradient(180deg, #0B1930, #050E1A);
      border: 1px solid var(--gold);
      border-radius: 14px;
      padding: 26px;
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.7);
    }

    .modal-title {
      margin: 0 0 6px;
      font-size: 20px;
      color: var(--gold-bright);
    }

    .modal-sub {
      margin: 0 0 18px;
      font-size: 13px;
      color: var(--text-muted);
    }

    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 10px;
      margin-top: 22px;
    }

    .toast {
      position: fixed;
      right: 20px;
      bottom: 20px;
      padding: 11px 16px;
      border-radius: 8px;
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
      z-index: 1100;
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
          <h1 class="brand-title">RiftLink</h1>
          <div class="brand-sub" id="bridge-name">${safeBridgeName}</div>
        </div>
      </div>
    </header>

    <!-- Simple Status Badges -->
    <section class="status-strip">
      <div class="status-badge">
        <div class="status-badge-head">
          <span>League of Legends</span>
          <button
            type="button"
            id="btn-scan-lcu"
            class="mini-scan"
            style="${status.lcuConnected ? "display:none" : ""}"
            onclick="scanForLeague()"
          >Scan</button>
        </div>
        <div class="status-badge-val">
          <span class="dot ${status.lcuConnected ? "online" : "warn"}" id="dot-lcu"></span>
          <span id="league-status-text">${safeLeagueText}</span>
        </div>
      </div>

      <div class="status-badge">
        <div class="status-badge-head"><span>Phone</span></div>
        <div class="status-badge-val">
          <span class="dot ${status.totalConnectedPeers > 0 ? "cyan" : ""}" id="dot-phone"></span>
          <span id="phone-status-text">${safePhoneText}</span>
        </div>
      </div>

      <div class="status-badge">
        <div class="status-badge-head">
          <span>Mobile Data Access</span>
          <label class="switch small" title="Toggle Mobile Data Access">
            <input id="tunnel-toggle" type="checkbox" ${mobileData.enabled ? "checked" : ""} onchange="toggleTunnel()" />
            <span class="slider"></span>
          </label>
        </div>
        <div class="status-badge-val">
          <span class="dot ${mobileData.dotClass}" id="dot-mobile-data"></span>
          <span id="mobile-data-text">${escapeHtml(mobileData.text)}</span>
        </div>
      </div>
    </section>

    <!-- Windows Firewall Helper Banner (shown only on Windows if port 47820 isn't allowed yet) -->
    <div
      id="firewall-callout"
      class="firewall-callout ${status.platform === "win32" && status.firewallAllowed === false ? "visible" : ""}"
    >
      <div>
        <div class="firewall-callout-text">Allow phones on your Wi-Fi to connect directly</div>
        <div class="firewall-callout-sub">Windows Firewall may block direct Wi-Fi pairing until you allow RiftLink once.</div>
      </div>
      <button type="button" id="btn-allow-firewall" class="primary" onclick="allowWindowsFirewall()">Allow Local Wi-Fi</button>
    </div>

    <!-- Centerpiece High-Contrast QR Pairing Card -->
    <section class="card qr-hero">
      <h2 class="qr-heading">Scan with your phone to pair</h2>
      <p class="qr-subheading">Point your phone camera at this QR code to control League from anywhere.</p>
      <div class="qr-frame">
        <img id="qr-img" src="/api/qr.svg?v=${encodeURIComponent(status.roomId)}" alt="RiftLink Pairing QR Code" />
      </div>
      <button type="button" class="primary" onclick="copyPairingLink()">Copy Pairing Link</button>
      <p class="qr-privacy">End-to-end encrypted &amp; private</p>
    </section>

    <!-- Preferences Card -->
    <section class="card">
      <h2 class="card-title">Preferences</h2>

      <div class="pref-row">
        <div>
          <div class="pref-title">Auto-Accept Matches</div>
          <div class="pref-desc">Automatically accept match popups even if your phone is locked.</div>
        </div>
        <label class="switch">
          <input id="auto-accept-toggle" type="checkbox" ${status.settings.autoAccept ? "checked" : ""} onchange="saveAutoAccept()" />
          <span class="slider"></span>
        </label>
      </div>

      <div class="pref-row">
        <div>
          <div class="pref-title">Run automatically on Windows startup (minimized to system tray)</div>
          <div class="pref-desc">Starts quietly in the background whenever you sign in to Windows.</div>
        </div>
        <label class="switch">
          <input id="startup-toggle" type="checkbox" ${integration.runOnWindowsStartup ? "checked" : ""} onchange="saveDesktopPreferences()" />
          <span class="slider"></span>
        </label>
      </div>

      <div class="pref-row">
        <div>
          <div class="pref-title">Auto-open when League of Legends launches</div>
          <div class="pref-desc">Brings up this QR code automatically when League opens and no phone is connected.</div>
        </div>
        <label class="switch">
          <input id="auto-open-toggle" type="checkbox" ${integration.autoOpenWithLeague ? "checked" : ""} onchange="saveDesktopPreferences()" />
          <span class="slider"></span>
        </label>
      </div>
    </section>

    <!-- Collapsible Advanced Options -->
    <details class="advanced-panel">
      <summary>Advanced Options</summary>
      <div class="advanced-body">
        <div>
          <div class="adv-block-title">Custom League Install Folder</div>
          <p class="adv-desc">Only needed if RiftLink cannot automatically find your League of Legends folder.</p>
          <form id="install-dir-form" onsubmit="saveInstallDir(event)">
            <div class="input-row">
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

        <div>
          <div class="adv-block-title">Paired Phones &amp; Reset Pairing</div>
          <div class="device-list" id="device-list">${initialDevicesHtml}</div>
          <button type="button" class="danger" onclick="rotateSession()">Reset Pairing &amp; Disconnect All Phones</button>
        </div>

        <div>
          <div class="adv-block-title">Demo Simulator</div>
          <p class="adv-desc">Try RiftLink features without opening League of Legends.</p>
          <div>
            <button type="button" id="btn-mock-toggle" onclick="toggleMockLcu()">
              ${status.isMockLcu ? "Disable Demo Simulator" : "Enable Demo Simulator"}
            </button>
          </div>
          <div class="mock-actions">
            <button type="button" class="mock-trigger-btn" onclick="triggerMock('invite')" ${status.isMockLcu ? "" : "disabled"}>Party Invite</button>
            <button type="button" class="mock-trigger-btn" onclick="triggerMock('ready-check')" ${status.isMockLcu ? "" : "disabled"}>Match Found</button>
            <button type="button" class="mock-trigger-btn" onclick="triggerMock('champ-select')" ${status.isMockLcu ? "" : "disabled"}>Champ Select</button>
            <button type="button" class="mock-trigger-btn" onclick="triggerMock('champ-select-aram')" ${status.isMockLcu ? "" : "disabled"}>ARAM Select</button>
            <button type="button" class="mock-trigger-btn" onclick="triggerMock('swap')" ${status.isMockLcu ? "" : "disabled"}>Teammate Swap</button>
            <button type="button" class="mock-trigger-btn" onclick="triggerMock('reset')" ${status.isMockLcu ? "" : "disabled"}>Reset</button>
          </div>
        </div>

        <div>
          <div class="adv-block-title">Get RiftLink on Your Phone</div>
          <div class="phone-links">
            <a class="btn-link" href="${safePublishedPwaUrl}" target="_blank" rel="noopener noreferrer">Open Mobile Web App</a>
            <a class="btn-link" href="${safePublishedApkUrl}" target="_blank" rel="noopener noreferrer">Download Android App</a>
          </div>
        </div>
      </div>
    </details>
  </div>

  <!-- First-Run Welcome Modal -->
  <div id="first-run-modal" class="modal-backdrop ${showFirstRunModal ? "open" : ""}" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
    <div class="modal-card">
      <h2 id="welcome-title" class="modal-title">Welcome to RiftLink</h2>
      <p class="modal-sub">Choose how you would like RiftLink to run on your PC. You can change these anytime in Preferences.</p>

      <div class="pref-row">
        <div>
          <div class="pref-title">Run on Windows startup (minimized to system tray)</div>
          <div class="pref-desc">Always ready in the background when you turn on your PC.</div>
        </div>
        <label class="switch">
          <input id="modal-startup-toggle" type="checkbox" ${integration.runOnWindowsStartup ? "checked" : "checked"} />
          <span class="slider"></span>
        </label>
      </div>

      <div class="pref-row">
        <div>
          <div class="pref-title">Auto-open when League of Legends launches</div>
          <div class="pref-desc">Pop open the QR code automatically when League starts.</div>
        </div>
        <label class="switch">
          <input id="modal-auto-open-toggle" type="checkbox" ${integration.autoOpenWithLeague ? "checked" : ""} />
          <span class="slider"></span>
        </label>
      </div>

      <div class="modal-actions">
        <button type="button" class="ghost" onclick="skipFirstRun()">Skip for now</button>
        <button type="button" class="primary" onclick="saveFirstRun()">Save &amp; Continue</button>
      </div>
    </div>
  </div>

  <div id="toast" class="toast"></div>

  <script>
    let lastPairingUrl = ${JSON.stringify(status.pairingUrl)};
    let firstRunDismissed = ${JSON.stringify(integration.firstRunCompleted)};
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

    function copyPairingLink() {
      copyText(lastPairingUrl, "Pairing link copied");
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
      const leagueText = !s.lcuConnected
        ? (s.lcuStatusHint || "Waiting for League...")
        : s.summonerName
          ? "Connected \u2014 " + s.summonerName
          : (s.isMockLcu ? "Connected \u2014 Demo" : "Connected");
      document.getElementById("league-status-text").textContent = leagueText;
      const scanBtn = document.getElementById("btn-scan-lcu");
      if (scanBtn) {
        scanBtn.style.display = s.lcuConnected ? "none" : "";
      }

      const fwCallout = document.getElementById("firewall-callout");
      if (fwCallout) {
        const needsFirewall = s.platform === "win32" && s.firewallAllowed === false;
        fwCallout.classList.toggle("visible", needsFirewall);
      }

      const dotPhone = document.getElementById("dot-phone");
      dotPhone.className = "dot " + (s.totalConnectedPeers > 0 ? "cyan" : "");
      const phoneText = s.totalConnectedPeers <= 0
        ? "Ready to pair"
        : s.totalConnectedPeers === 1
          ? "Connected"
          : s.totalConnectedPeers + " Connected";
      document.getElementById("phone-status-text").textContent = phoneText;

      const t = s.tunnel || { status: "idle" };
      const dotMobileData = document.getElementById("dot-mobile-data");
      const mobileDataText = document.getElementById("mobile-data-text");
      const tunnelToggle = document.getElementById("tunnel-toggle");
      if (t.status === "ready") {
        dotMobileData.className = "dot online";
        mobileDataText.textContent = "Active";
        tunnelToggle.checked = true;
      } else if (t.status === "starting" || t.status === "downloading") {
        dotMobileData.className = "dot warn";
        mobileDataText.textContent = "Starting...";
        tunnelToggle.checked = true;
      } else {
        dotMobileData.className = "dot";
        mobileDataText.textContent = "Wi-Fi Only";
        tunnelToggle.checked = false;
      }

      if (s.pairingUrl && s.pairingUrl !== lastPairingUrl) {
        lastPairingUrl = s.pairingUrl;
        document.getElementById("qr-img").src =
          "/api/qr.svg?v=" + encodeURIComponent(s.roomId + "-" + Date.now());
      }

      document.getElementById("auto-accept-toggle").checked = Boolean(s.settings && s.settings.autoAccept);

      const di = s.desktopIntegration || {
        firstRunCompleted: Boolean(s.firstRunCompleted),
        runOnWindowsStartup: Boolean(s.runOnWindowsStartup),
        autoOpenWithLeague: s.autoOpenWithLeague !== undefined ? Boolean(s.autoOpenWithLeague) : true,
      };
      document.getElementById("startup-toggle").checked = Boolean(di.runOnWindowsStartup);
      document.getElementById("auto-open-toggle").checked = Boolean(di.autoOpenWithLeague);

      if (di.firstRunCompleted || firstRunDismissed) {
        firstRunDismissed = true;
        document.getElementById("first-run-modal").classList.remove("open");
      }

      const installInput = document.getElementById("install-dir-input");
      if (document.activeElement !== installInput) {
        installInput.value = (s.settings && s.settings.leagueInstallDir) || "";
      }

      const devices = s.pairedDevices || [];
      const listEl = document.getElementById("device-list");
      if (devices.length === 0) {
        listEl.innerHTML = '<div class="empty-state">No phones paired yet.</div>';
      } else {
        listEl.innerHTML = devices.map((d) =>
          '<div class="device-row">' +
            '<div class="device-name">' + escapeHtmlJs(d.deviceName) + '</div>' +
            '<div class="device-meta">' + escapeHtmlJs(new Date(d.pairedAt).toLocaleDateString()) + '</div>' +
          '</div>'
        ).join("");
      }

      const toggleBtn = document.getElementById("btn-mock-toggle");
      toggleBtn.textContent = s.isMockLcu
        ? "Disable Demo Simulator"
        : "Enable Demo Simulator";

      document.querySelectorAll(".mock-trigger-btn").forEach((btn) => {
        btn.disabled = !s.isMockLcu;
      });
    }

    async function allowWindowsFirewall() {
      const btn = document.getElementById("btn-allow-firewall");
      if (btn) btn.disabled = true;
      try {
        const res = await fetch("/api/settings/firewall", { method: "POST" });
        const data = await res.json().catch(() => ({}));
        if (data.status) applyStatus(data.status);
        if (res.ok && data.firewallAllowed) {
          showToast("Windows Firewall updated — Wi-Fi pairing ready");
        } else {
          showToast(data.error || "Could not update Windows Firewall");
        }
      } catch {
        showToast("Could not update Windows Firewall");
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    async function scanForLeague() {
      const btn = document.getElementById("btn-scan-lcu");
      if (btn) btn.disabled = true;
      try {
        const res = await fetch("/api/lcu/reconnect", { method: "POST" });
        if (res.ok) {
          const data = await res.json();
          if (data.status) applyStatus(data.status);
          if (data.lcuConnected) {
            showToast("Connected to League of Legends");
          } else {
            showToast(
              (data.status && data.status.lcuStatusHint) ||
                "League of Legends not detected yet"
            );
          }
        } else {
          showToast("Scan failed");
        }
      } catch {
        showToast("Scan failed");
      } finally {
        if (btn) btn.disabled = false;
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

    async function saveAutoAccept() {
      const enabled = document.getElementById("auto-accept-toggle").checked;
      const res = await fetch("/api/settings/auto-accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.status) applyStatus(data.status);
        showToast(enabled ? "Auto-Accept enabled" : "Auto-Accept disabled");
      } else {
        showToast("Failed to update Auto-Accept");
      }
    }

    async function saveDesktopPreferences() {
      const runOnWindowsStartup = document.getElementById("startup-toggle").checked;
      const autoOpenWithLeague = document.getElementById("auto-open-toggle").checked;
      const res = await fetch("/api/settings/desktop-integration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runOnWindowsStartup, autoOpenWithLeague }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.status) applyStatus(data.status);
        showToast("Preferences saved");
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || "Failed to save preferences");
        setTimeout(refreshStatus, 250);
      }
    }

    async function saveFirstRun() {
      const runOnWindowsStartup = document.getElementById("modal-startup-toggle").checked;
      const autoOpenWithLeague = document.getElementById("modal-auto-open-toggle").checked;
      firstRunDismissed = true;
      document.getElementById("first-run-modal").classList.remove("open");
      const res = await fetch("/api/settings/desktop-integration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstRunCompleted: true,
          runOnWindowsStartup,
          autoOpenWithLeague,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.status) applyStatus(data.status);
        showToast("Preferences saved");
      } else {
        showToast("Could not save startup preference");
      }
    }

    async function skipFirstRun() {
      firstRunDismissed = true;
      document.getElementById("first-run-modal").classList.remove("open");
      const res = await fetch("/api/settings/desktop-integration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ firstRunCompleted: true }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.status) applyStatus(data.status);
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
        showToast(enabled ? "Enabling Mobile Data Access..." : "Switched to Wi-Fi Only");
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || "Failed to update Mobile Data Access");
        setTimeout(refreshStatus, 250);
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
        showToast(val ? "League folder saved" : "League folder cleared");
      } else {
        showToast("Failed to save League folder");
      }
    }

    async function clearInstallDir() {
      document.getElementById("install-dir-input").value = "";
      await saveInstallDir();
    }

    async function rotateSession() {
      if (!confirm("Reset pairing and disconnect all paired phones?")) {
        return;
      }
      const res = await fetch("/api/rotate-session", { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        if (data.status) applyStatus(data.status);
        showToast("Pairing reset & all phones disconnected");
      } else {
        showToast("Failed to reset pairing");
      }
    }

    async function toggleMockLcu() {
      const res = await fetch("/api/mock/toggle", { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        if (data.status) applyStatus(data.status);
        showToast(data.isMockLcu ? "Demo Simulator enabled" : "Demo Simulator disabled");
      } else {
        showToast("Failed to toggle Demo Simulator");
      }
    }

    async function triggerMock(action) {
      const res = await fetch("/api/mock/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (res.ok) {
        showToast("Demo event triggered");
        setTimeout(refreshStatus, 250);
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || "Demo trigger failed");
      }
    }

    setInterval(refreshStatus, 2000);
  </script>
</body>
</html>`;
}
