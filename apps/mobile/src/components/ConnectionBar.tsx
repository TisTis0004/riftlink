import React, { useEffect } from "react";
import { Platform, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { RefreshCw, Settings } from "lucide-react";
import type { GameflowPhase } from "@riftlink/shared";
import { useRiftStore } from "../state/store";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";

const SYNC_PULSE_STYLE_ID = "riftlink-sync-pulse-css";

function ensureSyncPulseCss(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(SYNC_PULSE_STYLE_ID)) return;
  const styleEl = document.createElement("style");
  styleEl.id = SYNC_PULSE_STYLE_ID;
  styleEl.textContent = `
@keyframes riftlinkSyncPulse {
  0%, 100% {
    box-shadow: 0 0 0 0 rgba(10, 200, 185, 0.55);
  }
  50% {
    box-shadow: 0 0 0 6px rgba(10, 200, 185, 0);
  }
}
`;
  document.head.appendChild(styleEl);
}

const WEB_SYNC_PULSE_STYLE: ViewStyle | undefined =
  Platform.OS === "web"
    ? ({
        animationName: "riftlinkSyncPulse",
        animationDuration: "1.6s",
        animationTimingFunction: "ease-in-out",
        animationIterationCount: "infinite",
      } as unknown as ViewStyle)
    : undefined;

export interface ConnectionBarProps {
  onPressSettings?: () => void;
  testID?: string;
}

function getActivePhaseLabel(
  phase: GameflowPhase,
  isMockLcu: boolean
): string {
  switch (phase) {
    case "None":
      return isMockLcu ? "Demo Mode" : "League Ready";
    case "Lobby":
      return "In Lobby";
    case "Matchmaking":
      return "Finding Match";
    case "ReadyCheck":
      return "Match Found";
    case "ChampSelect":
      return "Champion Select";
    case "GameStart":
      return "Launching Game";
    case "InProgress":
      return "In Game";
    case "Reconnect":
      return "Reconnect";
    case "WaitingForStats":
    case "PreEndOfGame":
    case "EndOfGame":
      return "Post-Game";
    case "CheckedIntoTournament":
      return "Clash";
    case "FailedToLaunch":
      return "Launch Failed";
    default:
      return isMockLcu ? "Demo Mode" : "League Ready";
  }
}

export const ConnectionBar: React.FC<ConnectionBarProps> = ({
  onPressSettings,
  testID = "connection-bar",
}) => {
  const connectionMode = useRiftStore((s) => s.connectionMode);
  const lcuConnected = useRiftStore((s) => s.lcuConnected);
  const isMockLcu = useRiftStore((s) => s.isMockLcu);
  const gameflowPhase = useRiftStore((s) => s.gameflowPhase);
  const isSyncing = useRiftStore((s) => s.isSyncing);
  const syncPromptHighlighted = useRiftStore((s) => s.syncPromptHighlighted);
  const resyncFullState = useRiftStore((s) => s.resyncFullState);

  useEffect(() => {
    ensureSyncPulseCss();
  }, []);

  const isOnline = connectionMode === "lan" || connectionMode === "relay";
  const showSyncHighlight = isOnline && syncPromptHighlighted && !isSyncing;

  const status = (() => {
    if (isOnline && lcuConnected) {
      return {
        dotColor: HEXTECH.green,
        textColor: HEXTECH.goldLight,
        label: getActivePhaseLabel(gameflowPhase, isMockLcu),
      };
    }
    if (isOnline && !lcuConnected) {
      return {
        dotColor: HEXTECH.amber,
        textColor: HEXTECH.amber,
        label: "PC Connected · Open League",
      };
    }
    if (connectionMode === "connecting" || connectionMode === "reconnecting") {
      return {
        dotColor: HEXTECH.amber,
        textColor: HEXTECH.textSecondary,
        label: "Connecting...",
      };
    }
    return {
      dotColor: HEXTECH.textMuted,
      textColor: HEXTECH.textMuted,
      label: "Offline",
    };
  })();

  return (
    <View testID={testID} style={styles.bar}>
      <Pressable
        testID="connection-status-pill"
        onPress={onPressSettings}
        disabled={!onPressSettings}
        accessibilityRole="button"
        accessibilityLabel={`Status: ${status.label}`}
        style={({ pressed }: { pressed: boolean }) => [
          styles.statusPill,
          pressed && onPressSettings ? styles.statusPillPressed : null,
        ]}
      >
        <View style={[styles.dot, { backgroundColor: status.dotColor }]} />
        <Text
          style={[styles.statusText, { color: status.textColor }]}
          numberOfLines={1}
        >
          {status.label}
        </Text>
      </Pressable>

      <View style={styles.actions}>
        {isOnline ? (
          <Pressable
            testID="connection-bar-resync-btn"
            accessibilityRole="button"
            accessibilityLabel={
              showSyncHighlight ? "Tap to sync with League" : "Refresh state"
            }
            disabled={isSyncing}
            onPress={() => {
              void resyncFullState();
            }}
            style={({ pressed }: { pressed: boolean }) => [
              styles.iconButton,
              showSyncHighlight && styles.syncButtonHighlighted,
              showSyncHighlight && WEB_SYNC_PULSE_STYLE,
              isSyncing && styles.iconButtonDisabled,
              pressed && styles.iconButtonPressed,
            ]}
          >
            <RefreshCw
              size={15}
              color={
                isSyncing || showSyncHighlight ? HEXTECH.cyan : HEXTECH.gold
              }
            />
            {showSyncHighlight ? (
              <Text testID="connection-bar-sync-prompt" style={styles.syncPromptText}>
                Sync
              </Text>
            ) : null}
          </Pressable>
        ) : null}

        {onPressSettings ? (
          <Pressable
            testID="connection-bar-settings-btn"
            accessibilityRole="button"
            accessibilityLabel="Open settings"
            onPress={onPressSettings}
            style={({ pressed }: { pressed: boolean }) => [
              styles.iconButton,
              pressed && styles.iconButtonPressed,
            ]}
          >
            <Settings size={15} color={HEXTECH.textSecondary} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: HEXTECH.surface,
    borderBottomWidth: 1,
    borderBottomColor: HEXTECH.border,
    paddingHorizontal: 12,
    paddingVertical: 6,
    minHeight: TOUCH_TARGET.min,
    gap: 8,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
    gap: 8,
    flexShrink: 1,
  },
  statusPillPressed: {
    backgroundColor: HEXTECH.surfaceHover,
    borderColor: HEXTECH.borderGold,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: RADIUS.pill,
  },
  statusText: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.2,
    flexShrink: 1,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  iconButton: {
    minWidth: 36,
    height: 36,
    borderRadius: RADIUS.sm,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  syncButtonHighlighted: {
    paddingHorizontal: 11,
    borderRadius: RADIUS.pill,
    backgroundColor: "rgba(10, 200, 185, 0.2)",
    borderWidth: 1.5,
    borderColor: HEXTECH.cyan,
  },
  syncPromptText: {
    color: HEXTECH.goldLight,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  iconButtonPressed: {
    backgroundColor: HEXTECH.surfaceHover,
    borderColor: HEXTECH.gold,
  },
  iconButtonDisabled: {
    opacity: 0.45,
  },
});
