import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Github,
  Monitor,
  Share2,
  Smartphone,
} from "lucide-react";
import {
  PUBLISHED_APK_URL,
  PUBLISHED_GITHUB_URL,
  PUBLISHED_PWA_URL,
  PUBLISHED_WINDOWS_SETUP_URL,
} from "@riftlink/shared";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";
import { useRiftStore } from "../state/store";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export interface InstallAppBannerProps {
  variant?: "compact" | "full";
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
  };
}

interface IosNavigator extends Navigator {
  standalone?: boolean;
}

const TINT = {
  bgInput: "#050E1B",
  cyanSoft: "rgba(10, 200, 185, 0.14)",
  goldSoft: "rgba(200, 170, 110, 0.14)",
} as const;

let capturedDeferredPrompt: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<
  (ev: BeforeInstallPromptEvent | null) => void
>();

function notifyPromptListeners(ev: BeforeInstallPromptEvent | null): void {
  capturedDeferredPrompt = ev;
  for (const listener of promptListeners) {
    listener(ev);
  }
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("beforeinstallprompt", (event: Event) => {
    event.preventDefault();
    notifyPromptListeners(event as BeforeInstallPromptEvent);
  });
  window.addEventListener("appinstalled", () => {
    notifyPromptListeners(null);
  });
}

export function isRunningStandaloneOrNative(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const cap = (window as CapacitorWindow).Capacitor;
  if (cap?.isNativePlatform?.() === true) {
    return true;
  }
  try {
    if (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches
    ) {
      return true;
    }
  } catch {
    // Ignore matchMedia errors
  }
  if (typeof navigator !== "undefined") {
    if ((navigator as IosNavigator).standalone === true) {
      return true;
    }
  }
  return false;
}

export function detectIosBrowser(): { isIos: boolean; isNonSafariIos: boolean } {
  if (typeof navigator === "undefined") {
    return { isIos: false, isNonSafariIos: false };
  }
  const ua = navigator.userAgent || "";
  const platform = navigator.platform || "";
  const maxTouchPoints = navigator.maxTouchPoints ?? 0;

  const isIosDevice =
    /iPhone|iPad|iPod/i.test(ua) ||
    (platform === "MacIntel" && maxTouchPoints > 1);

  if (!isIosDevice) {
    return { isIos: false, isNonSafariIos: false };
  }

  const isNonSafariIos = /CriOS|FxiOS|EdgiOS/i.test(ua);
  return { isIos: true, isNonSafariIos };
}

function openExternalUrl(url: string): void {
  if (typeof window !== "undefined" && typeof window.open === "function") {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

export function InstallAppBanner({
  variant = "compact",
}: InstallAppBannerProps): React.JSX.Element | null {
  const pushToast = useRiftStore((s) => s.pushToast);

  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(capturedDeferredPrompt);
  const [installingPwa, setInstallingPwa] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    const onPromptUpdate = (ev: BeforeInstallPromptEvent | null) => {
      setDeferredPrompt(ev);
    };
    promptListeners.add(onPromptUpdate);
    setDeferredPrompt(capturedDeferredPrompt);

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      notifyPromptListeners(event as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      notifyPromptListeners(null);
    };

    if (typeof window !== "undefined") {
      window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.addEventListener("appinstalled", handleAppInstalled);
    }

    return () => {
      promptListeners.delete(onPromptUpdate);
      if (typeof window !== "undefined") {
        window.removeEventListener(
          "beforeinstallprompt",
          handleBeforeInstallPrompt
        );
        window.removeEventListener("appinstalled", handleAppInstalled);
      }
    };
  }, []);

  const standaloneOrNative = isRunningStandaloneOrNative();
  const { isIos, isNonSafariIos } = useMemo(() => detectIosBrowser(), []);

  const handleInstallPwa = useCallback(async () => {
    if (!deferredPrompt) return;
    setInstallingPwa(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        notifyPromptListeners(null);
        pushToast?.("RiftLink installed to Home Screen", "success");
      }
    } catch {
      // Ignore user cancel or unsupported prompt errors
    } finally {
      setInstallingPwa(false);
    }
  }, [deferredPrompt, pushToast]);

  const handleSharePwaUrl = useCallback(async () => {
    try {
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function"
      ) {
        await navigator.share({
          title: "RiftLink — League Remote Controller",
          text: "Control League of Legends queue, ready check, and champ select from your phone.",
          url: PUBLISHED_PWA_URL,
        });
        return;
      }
    } catch {
      // Fall back to clipboard copy if share was cancelled or unsupported
    }

    try {
      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === "function"
      ) {
        await navigator.clipboard.writeText(PUBLISHED_PWA_URL);
        setCopiedUrl(true);
        pushToast?.("Copied RiftLink PWA URL", "success");
        setTimeout(() => setCopiedUrl(false), 2000);
        return;
      }
    } catch {
      // Ignore clipboard failures
    }

    openExternalUrl(PUBLISHED_PWA_URL);
  }, [pushToast]);

  if (variant === "compact" && standaloneOrNative) {
    return null;
  }

  return (
    <View style={styles.wrapper} testID={`install-app-banner-${variant}`}>
      {/* Phone Install Card */}
      {!standaloneOrNative || variant === "full" ? (
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Smartphone size={18} color={HEXTECH.gold} />
            <Text style={styles.cardTitle}>INSTALL RIFTLINK ON YOUR PHONE</Text>
          </View>

          <Text style={styles.cardDesc}>
            {standaloneOrNative
              ? "RiftLink is running as an installed app. You can also download the native Android APK below."
              : "Add RiftLink to your Home Screen for full-screen one-tap access, or install the native Android APK."}
          </Text>

          {deferredPrompt ? (
            <Pressable
              onPress={() => void handleInstallPwa()}
              disabled={installingPwa}
              style={({ pressed }: { pressed: boolean }) => [
                styles.primaryBtn,
                pressed && styles.pressedOpacity,
              ]}
              testID="install-pwa-btn"
              accessibilityRole="button"
              accessibilityLabel="Install RiftLink to Home Screen"
            >
              <Download size={18} color={HEXTECH.bg} />
              <Text style={styles.primaryBtnText}>
                {installingPwa
                  ? "Installing..."
                  : "Install RiftLink to Home Screen"}
              </Text>
            </Pressable>
          ) : null}

          {isIos ? (
            <View style={styles.iosBox} testID="ios-install-steps">
              <Text style={styles.iosTitle}>iPhone / iPad Home Screen</Text>
              <Text style={styles.iosStepText}>
                Tap Share (↑) → Add to Home Screen
              </Text>
              {isNonSafariIos ? (
                <Text style={styles.iosSafariNote}>
                  Open in Safari to install
                </Text>
              ) : null}
            </View>
          ) : null}

          <Pressable
            onPress={() => openExternalUrl(PUBLISHED_APK_URL)}
            style={({ pressed }: { pressed: boolean }) => [
              styles.apkBtn,
              pressed && styles.pressedOpacity,
            ]}
            testID="install-apk-btn"
            accessibilityRole="button"
            accessibilityLabel="Download Android App (.apk)"
          >
            <Download size={17} color={HEXTECH.cyan} />
            <Text style={styles.apkBtnText}>Download Android App (.apk)</Text>
            <ExternalLink size={14} color={HEXTECH.cyan} />
          </Pressable>
        </View>
      ) : null}

      {/* Share with Friends Card (full variant for Settings) */}
      {variant === "full" ? (
        <View style={styles.card} testID="share-with-friends-card">
          <View style={styles.cardHeader}>
            <Share2 size={18} color={HEXTECH.cyan} />
            <Text style={styles.cardTitle}>SHARE WITH FRIENDS</Text>
          </View>

          <Text style={styles.cardDesc}>
            Send friends the web app link or direct downloads for Android and Windows PC.
          </Text>

          <View style={styles.urlBox}>
            <Text style={styles.urlLabel}>MOBILE WEB APP (PWA)</Text>
            <Text style={styles.urlValue} selectable>
              {PUBLISHED_PWA_URL}
            </Text>
            <Pressable
              onPress={() => void handleSharePwaUrl()}
              style={({ pressed }: { pressed: boolean }) => [
                styles.shareBtn,
                pressed && styles.pressedOpacity,
              ]}
              testID="share-pwa-url-btn"
              accessibilityRole="button"
              accessibilityLabel="Share or Copy RiftLink Web App Link"
            >
              {copiedUrl ? (
                <Check size={16} color={HEXTECH.bg} />
              ) : (
                <Copy size={16} color={HEXTECH.bg} />
              )}
              <Text style={styles.shareBtnText}>
                {copiedUrl ? "COPIED LINK" : "SHARE / COPY PWA LINK"}
              </Text>
            </Pressable>
          </View>

          <View style={styles.linksList}>
            <Pressable
              onPress={() => openExternalUrl(PUBLISHED_APK_URL)}
              style={({ pressed }: { pressed: boolean }) => [
                styles.linkRow,
                pressed && styles.pressedOpacity,
              ]}
              testID="share-apk-link"
              accessibilityRole="button"
            >
              <Smartphone size={16} color={HEXTECH.cyan} />
              <View style={styles.linkTextCol}>
                <Text style={styles.linkTitle}>Android APK Download</Text>
                <Text style={styles.linkUrl} numberOfLines={1}>
                  {PUBLISHED_APK_URL}
                </Text>
              </View>
              <ExternalLink size={15} color={HEXTECH.textSecondary} />
            </Pressable>

            <Pressable
              onPress={() => openExternalUrl(PUBLISHED_WINDOWS_SETUP_URL)}
              style={({ pressed }: { pressed: boolean }) => [
                styles.linkRow,
                pressed && styles.pressedOpacity,
              ]}
              testID="share-windows-setup-link"
              accessibilityRole="button"
            >
              <Monitor size={16} color={HEXTECH.gold} />
              <View style={styles.linkTextCol}>
                <Text style={styles.linkTitle}>Windows PC Bridge Installer</Text>
                <Text style={styles.linkUrl} numberOfLines={1}>
                  {PUBLISHED_WINDOWS_SETUP_URL}
                </Text>
              </View>
              <ExternalLink size={15} color={HEXTECH.textSecondary} />
            </Pressable>

            <Pressable
              onPress={() => openExternalUrl(PUBLISHED_GITHUB_URL)}
              style={({ pressed }: { pressed: boolean }) => [
                styles.linkRow,
                pressed && styles.pressedOpacity,
              ]}
              testID="share-github-link"
              accessibilityRole="button"
            >
              <Github size={16} color={HEXTECH.goldLight} />
              <View style={styles.linkTextCol}>
                <Text style={styles.linkTitle}>GitHub Repository</Text>
                <Text style={styles.linkUrl} numberOfLines={1}>
                  {PUBLISHED_GITHUB_URL}
                </Text>
              </View>
              <ExternalLink size={15} color={HEXTECH.textSecondary} />
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: 14,
  },
  card: {
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    borderRadius: RADIUS.lg,
    padding: 15,
    gap: 11,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  cardTitle: {
    flex: 1,
    color: HEXTECH.goldLight,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
  cardDesc: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  primaryBtn: {
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.gold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 14,
  },
  primaryBtnText: {
    color: HEXTECH.bg,
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
  apkBtn: {
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: TINT.cyanSoft,
    borderWidth: 1,
    borderColor: HEXTECH.cyan,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 14,
  },
  apkBtnText: {
    color: HEXTECH.cyan,
    fontSize: 13,
    fontWeight: "800",
  },
  iosBox: {
    backgroundColor: TINT.goldSoft,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    borderRadius: RADIUS.md,
    padding: 12,
    gap: 4,
  },
  iosTitle: {
    color: HEXTECH.gold,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  iosStepText: {
    color: HEXTECH.goldLight,
    fontSize: 13,
    fontWeight: "700",
  },
  iosSafariNote: {
    color: HEXTECH.amber,
    fontSize: 12,
    fontWeight: "700",
    marginTop: 2,
  },
  urlBox: {
    backgroundColor: TINT.bgInput,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.md,
    padding: 12,
    gap: 8,
  },
  urlLabel: {
    color: HEXTECH.textSecondary,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1,
  },
  urlValue: {
    color: HEXTECH.cyan,
    fontSize: 12,
    fontFamily: "monospace",
  },
  shareBtn: {
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.gold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 14,
  },
  shareBtnText: {
    color: HEXTECH.bg,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  linksList: {
    gap: 8,
  },
  linkRow: {
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  linkTextCol: {
    flex: 1,
    gap: 2,
  },
  linkTitle: {
    color: HEXTECH.goldLight,
    fontSize: 13,
    fontWeight: "700",
  },
  linkUrl: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontFamily: "monospace",
  },
  pressedOpacity: {
    opacity: 0.78,
  },
});

export default InstallAppBanner;
