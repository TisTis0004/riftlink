/**
 * Public distribution endpoints for RiftLink (GitHub repo, GitHub Pages PWA,
 * and GitHub Releases downloads). Shared by the mobile app (install banner)
 * and the desktop bridge (default QR code PWA target + dashboard share links).
 */
export const RIFTLINK_VERSION = "1.2.3";

export const PUBLISHED_GITHUB_OWNER = "TisTis0004";
export const PUBLISHED_GITHUB_REPO = "riftlink";

export const PUBLISHED_GITHUB_URL = `https://github.com/${PUBLISHED_GITHUB_OWNER}/${PUBLISHED_GITHUB_REPO}`;

/** GitHub Pages host is always lowercase; the repo path segment is case-sensitive. */
export const PUBLISHED_PWA_URL = `https://${PUBLISHED_GITHUB_OWNER.toLowerCase()}.github.io/${PUBLISHED_GITHUB_REPO}`;

export const PUBLISHED_RELEASES_URL = `${PUBLISHED_GITHUB_URL}/releases/latest`;

export const PUBLISHED_APK_URL = `${PUBLISHED_GITHUB_URL}/releases/latest/download/RiftLink-Android.apk`;

export const PUBLISHED_WINDOWS_SETUP_URL = `${PUBLISHED_GITHUB_URL}/releases/latest/download/RiftLink-Setup-Windows-x64.exe`;

export const PUBLISHED_WINDOWS_EXE_URL = `${PUBLISHED_GITHUB_URL}/releases/latest/download/riftlink-bridge-windows-x64.exe`;
