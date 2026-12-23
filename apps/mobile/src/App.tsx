import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Settings,
  Swords,
  User,
  Users,
  X,
} from "lucide-react";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "./theme/hextech";
import { useRiftStore, type ActiveTab, type ToastMessage } from "./state/store";
import { useAssetsStore } from "./state/assets-store";
import { extractInitialPairingUrlFromWindow } from "./platform/adapters";
import { AmbientBackground } from "./components/AmbientBackground";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ConnectionBar } from "./components/ConnectionBar";
import { PartyInviteBanner } from "./components/PartyInviteBanner";
import { ReadyCheckModal } from "./components/ReadyCheckModal";
import { PairingScreen } from "./screens/PairingScreen";
import { ProfileScreen } from "./screens/ProfileScreen";
import { LobbyScreen } from "./screens/LobbyScreen";
import { SocialScreen } from "./screens/SocialScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { ChampSelectScreen } from "./screens/ChampSelectScreen";

const TRANSITION_STYLE_ID = "riftlink-screen-transition-css";

function ensureScreenTransitionStyles(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(TRANSITION_STYLE_ID)) return;

  const styleEl = document.createElement("style");
  styleEl.id = TRANSITION_STYLE_ID;
  styleEl.textContent = `
@keyframes riftlinkScreenEnter {
  from {
    opacity: 0;
    transform: translate3d(0, 6px, 0);
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}
@media (prefers-reduced-motion: reduce) {
  .riftlink-screen-enter {
    animation: none !important;
  }
}
`;
  document.head.appendChild(styleEl);
}

const WEB_SCREEN_ENTER_STYLE: ViewStyle | undefined =
  Platform.OS === "web"
    ? ({
        animationName: "riftlinkScreenEnter",
        animationDuration: "160ms",
        animationTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
        animationFillMode: "both",
      } as unknown as ViewStyle)
    : undefined;

function getToastAccent(type: ToastMessage["type"]): string {
  switch (type) {
    case "success":
      return HEXTECH.green;
    case "warning":
      return HEXTECH.amber;
    case "error":
      return HEXTECH.crimson;
    default:
      return HEXTECH.cyan;
  }
}

function renderToastIcon(type: ToastMessage["type"]): React.JSX.Element {
  const color = getToastAccent(type);
  switch (type) {
    case "success":
      return <CheckCircle2 size={16} color={color} />;
    case "warning":
      return <AlertTriangle size={16} color={color} />;
    case "error":
      return <AlertCircle size={16} color={color} />;
    default:
      return <Info size={16} color={color} />;
  }
}

const ToastStack: React.FC = () => {
  const toasts = useRiftStore((s) => s.toasts);
  const dismissToast = useRiftStore((s) => s.dismissToast);

  if (toasts.length === 0) {
    return null;
  }

  return (
    <View
      testID="toast-stack"
      pointerEvents="box-none"
      style={styles.toastStack}
    >
      {toasts.map((toast) => {
        const accent = getToastAccent(toast.type);
        return (
          <Pressable
            key={toast.id}
            testID={`toast-${toast.id}`}
            accessibilityRole="button"
            accessibilityLabel={`Dismiss notification: ${toast.title}`}
            onPress={() => dismissToast(toast.id)}
            style={[styles.toastCard, { borderLeftColor: accent }]}
          >
            <View style={styles.toastIconWrap}>{renderToastIcon(toast.type)}</View>
            <View style={styles.toastTextWrap}>
              <Text style={styles.toastTitle} numberOfLines={2}>
                {toast.title}
              </Text>
              {toast.body ? (
                <Text style={styles.toastBody} numberOfLines={3}>
                  {toast.body}
                </Text>
              ) : null}
            </View>
            <X size={14} color={HEXTECH.textMuted} />
          </Pressable>
        );
      })}
    </View>
  );
};

export function App(): React.JSX.Element {
  const connectionMode = useRiftStore((s) => s.connectionMode);
  const connectionError = useRiftStore((s) => s.connectionError);
  const pairingPayload = useRiftStore((s) => s.pairingPayload);
  const deviceToken = useRiftStore((s) => s.deviceToken);
  const summoner = useRiftStore((s) => s.summoner);
  const gameflowPhase = useRiftStore((s) => s.gameflowPhase);
  const champSelect = useRiftStore((s) => s.champSelect);
  const activeTab = useRiftStore((s) => s.activeTab);
  const setActiveTab = useRiftStore((s) => s.setActiveTab);
  const friendRequests = useRiftStore((s) => s.friendRequests);
  const conversations = useRiftStore((s) => s.conversations);

  const [peekingTabs, setPeekingTabs] = useState(false);

  // Hydrate CDN catalog, inject transition CSS, and bootstrap pairing / saved session
  useEffect(() => {
    ensureScreenTransitionStyles();
    void useAssetsStore.getState().hydrate();

    const initialPairingUrl = extractInitialPairingUrlFromWindow();
    if (initialPairingUrl) {
      void useRiftStore.getState().connectWithPairingInput(initialPairingUrl);
    } else {
      void useRiftStore.getState().restoreSavedSession();
    }
  }, []);

  // Keep paired shell open whenever user has a saved pairing, cached profile, or active connection
  const paired =
    connectionMode === "lan" ||
    connectionMode === "relay" ||
    connectionMode === "reconnecting" ||
    summoner !== null ||
    (pairingPayload !== null &&
      (deviceToken !== null ||
        (connectionMode !== "connecting" && connectionError === null)));

  const inChampSelect =
    gameflowPhase === "ChampSelect" && champSelect !== null;

  // Auto-open Champ Select whenever entering Champ Select or a new Champ Select game begins
  const prevInChampSelectRef = useRef(false);
  const prevChampSelectGameIdRef = useRef<number | null>(null);
  useEffect(() => {
    const currentGameId = champSelect?.gameId ?? null;
    if (
      inChampSelect &&
      (!prevInChampSelectRef.current ||
        prevChampSelectGameIdRef.current !== currentGameId)
    ) {
      setPeekingTabs(false);
    } else if (!inChampSelect) {
      setPeekingTabs(false);
    }
    prevInChampSelectRef.current = inChampSelect;
    prevChampSelectGameIdRef.current = currentGameId;
  }, [inChampSelect, champSelect?.gameId]);

  // If store activeTab explicitly switches to "champ-select", stop peeking tabs
  useEffect(() => {
    if (inChampSelect && activeTab === "champ-select") {
      setPeekingTabs(false);
    }
  }, [inChampSelect, activeTab]);

  // Social badge count: incoming friend requests + unread DM conversations
  const socialBadgeCount = useMemo(() => {
    const incomingRequests = friendRequests.filter(
      (req) => req.direction === "in" || req.direction === "inbound"
    ).length;
    const unreadChats = conversations
      .filter((conv) => conv.type === "chat")
      .reduce((sum, conv) => sum + Math.max(0, conv.unreadMessageCount || 0), 0);
    return incomingRequests + unreadChats;
  }, [friendRequests, conversations]);

  if (!paired) {
    return (
      <SafeAreaView testID="app-unpaired-shell" style={styles.root}>
        <AmbientBackground />
        <View style={styles.foreground}>
          <ErrorBoundary fallbackTitle="Pairing Error">
            <PairingScreen />
          </ErrorBoundary>
        </View>
        <ToastStack />
      </SafeAreaView>
    );
  }

  const showChampSelect = inChampSelect && !peekingTabs;

  const handleSelectNavTab = (tab: ActiveTab) => {
    if (inChampSelect) {
      setPeekingTabs(true);
    }
    setActiveTab(tab);
  };

  const handleReturnToChampSelect = () => {
    setPeekingTabs(false);
    setActiveTab("champ-select");
  };

  const renderActiveTabScreen = (): React.JSX.Element => {
    switch (activeTab) {
      case "profile":
        return <ProfileScreen />;
      case "social":
        return <SocialScreen />;
      case "settings":
        return <SettingsScreen />;
      case "play":
      case "cosmetics":
      case "champ-select":
      default:
        return <LobbyScreen />;
    }
  };

  const transitionKey = showChampSelect ? "champ-select" : activeTab;

  return (
    <SafeAreaView testID="app-paired-shell" style={styles.root}>
      <AmbientBackground />

      <View style={styles.foreground}>
        {/* Persistent Top Connection Status Bar */}
        <ConnectionBar
          onPressSettings={() => handleSelectNavTab("settings")}
        />

        {/* Persistent Party Invite Banner */}
        <PartyInviteBanner />

        {/* Main Content Stage */}
        <View style={styles.stage}>
          <ErrorBoundary
            fallbackTitle="Screen Error"
            onReset={() => setActiveTab("profile")}
          >
            <View
              key={transitionKey}
              style={[styles.stageTransition, WEB_SCREEN_ENTER_STYLE]}
            >
              {showChampSelect ? (
                <ChampSelectScreen onPeekTabs={() => setPeekingTabs(true)} />
              ) : (
                renderActiveTabScreen()
              )}
            </View>
          </ErrorBoundary>
        </View>

        {/* Bottom Hextech Navigation Bar (hidden while actively inside Champ Select) */}
        {!showChampSelect ? (
          <View testID="bottom-nav-bar" style={styles.navBar}>
            <Pressable
              testID="nav-tab-profile"
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === "profile" }}
              onPress={() => handleSelectNavTab("profile")}
              style={styles.navItem}
            >
              <User
                size={20}
                color={
                  activeTab === "profile" ? HEXTECH.gold : HEXTECH.textSecondary
                }
              />
              <Text
                style={[
                  styles.navLabel,
                  activeTab === "profile" && styles.navLabelActive,
                ]}
              >
                Profile
              </Text>
            </Pressable>

            <Pressable
              testID="nav-tab-lobby"
              accessibilityRole="tab"
              accessibilityState={{
                selected:
                  activeTab === "play" ||
                  activeTab === "cosmetics" ||
                  (activeTab === "champ-select" && !inChampSelect),
              }}
              onPress={() => handleSelectNavTab("play")}
              style={styles.navItem}
            >
              <Swords
                size={20}
                color={
                  activeTab === "play" || activeTab === "cosmetics"
                    ? HEXTECH.gold
                    : HEXTECH.textSecondary
                }
              />
              <Text
                style={[
                  styles.navLabel,
                  (activeTab === "play" || activeTab === "cosmetics") &&
                    styles.navLabelActive,
                ]}
              >
                Play
              </Text>
            </Pressable>

            {inChampSelect && peekingTabs ? (
              <Pressable
                testID="nav-tab-champ-select"
                accessibilityRole="button"
                accessibilityLabel="Return to Champion Select"
                onPress={handleReturnToChampSelect}
                style={({ pressed }: { pressed: boolean }) => [
                  styles.champSelectReturnBtn,
                  pressed && styles.champSelectReturnBtnPressed,
                ]}
              >
                <Swords size={16} color={HEXTECH.bg} />
                <Text style={styles.champSelectReturnText} numberOfLines={1}>
                  Draft
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              testID="nav-tab-social"
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === "social" }}
              onPress={() => handleSelectNavTab("social")}
              style={styles.navItem}
            >
              <View style={styles.navIconWrap}>
                <Users
                  size={20}
                  color={
                    activeTab === "social" ? HEXTECH.gold : HEXTECH.textSecondary
                  }
                />
                {socialBadgeCount > 0 ? (
                  <View testID="nav-social-badge" style={styles.navBadge}>
                    <Text style={styles.navBadgeText}>
                      {socialBadgeCount > 99 ? "99+" : socialBadgeCount}
                    </Text>
                  </View>
                ) : null}
              </View>
              <Text
                style={[
                  styles.navLabel,
                  activeTab === "social" && styles.navLabelActive,
                ]}
              >
                Social
              </Text>
            </Pressable>

            <Pressable
              testID="nav-tab-settings"
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === "settings" }}
              onPress={() => handleSelectNavTab("settings")}
              style={styles.navItem}
            >
              <Settings
                size={20}
                color={
                  activeTab === "settings" ? HEXTECH.gold : HEXTECH.textSecondary
                }
              />
              <Text
                style={[
                  styles.navLabel,
                  activeTab === "settings" && styles.navLabelActive,
                ]}
              >
                Settings
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {/* Global Top-Level Ready Check Overlay (pops from ANY screen) */}
      <ReadyCheckModal />

      {/* Global Non-Blocking Toast Stack */}
      <ToastStack />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    position: "relative",
    backgroundColor: HEXTECH.bg,
    width: "100%",
    height: "100%",
  },
  foreground: {
    flex: 1,
    zIndex: 1,
    backgroundColor: "transparent",
  },
  stage: {
    flex: 1,
    minHeight: 0,
    backgroundColor: "transparent",
  },
  stageTransition: {
    flex: 1,
    minHeight: 0,
    backgroundColor: "transparent",
  },
  navBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    backgroundColor: "rgba(9, 20, 40, 0.92)",
    borderTopWidth: 1,
    borderTopColor: HEXTECH.borderGold,
    paddingHorizontal: 6,
    paddingVertical: 6,
    minHeight: 60,
    gap: 4,
  },
  navItem: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    borderRadius: RADIUS.sm,
  },
  navIconWrap: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  navBadge: {
    position: "absolute",
    top: -6,
    right: -12,
    minWidth: 16,
    height: 16,
    borderRadius: RADIUS.pill,
    backgroundColor: HEXTECH.crimson,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  navBadgeText: {
    color: "#FFFFFF",
    fontSize: 9,
    fontWeight: "900",
  },
  navLabel: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "700",
  },
  navLabelActive: {
    color: HEXTECH.goldLight,
  },
  champSelectReturnBtn: {
    minHeight: 42,
    paddingHorizontal: 12,
    borderRadius: RADIUS.pill,
    backgroundColor: HEXTECH.cyan,
    borderWidth: 1.5,
    borderColor: HEXTECH.gold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  champSelectReturnBtnPressed: {
    backgroundColor: HEXTECH.gold,
  },
  champSelectReturnText: {
    color: HEXTECH.bg,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.4,
  },

  // Floating Toasts
  toastStack: {
    position: "absolute",
    top: 56,
    left: 12,
    right: 12,
    zIndex: 100,
    gap: 8,
    alignItems: "center",
  },
  toastCard: {
    width: "100%",
    maxWidth: 460,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: HEXTECH.surfaceElevated,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderLeftWidth: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  toastIconWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  toastTextWrap: {
    flex: 1,
  },
  toastTitle: {
    color: HEXTECH.goldLight,
    fontSize: 13,
    fontWeight: "800",
  },
  toastBody: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
});

export default App;
