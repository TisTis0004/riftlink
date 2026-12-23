import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { RefreshCw, Settings } from "lucide-react";
import type { GameflowPhase } from "@riftlink/shared";
import { useRiftStore } from "../state/store";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";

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
  const resyncFullState = useRiftStore((s) => s.resyncFullState);

  const isOnline = connectionMode === "lan" || connectionMode === "relay";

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
            accessibilityLabel="Refresh state"
            disabled={isSyncing}
            onPress={() => {
              void resyncFullState();
            }}
            style={({ pressed }: { pressed: boolean }) => [
              styles.iconButton,
              isSyncing && styles.iconButtonDisabled,
              pressed && styles.iconButtonPressed,
            ]}
          >
            <RefreshCw
              size={15}
              color={isSyncing ? HEXTECH.cyan : HEXTECH.gold}
            />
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
    width: 36,
    height: 36,
    borderRadius: RADIUS.sm,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    alignItems: "center",
    justifyContent: "center",
  },
  iconButtonPressed: {
    backgroundColor: HEXTECH.surfaceHover,
    borderColor: HEXTECH.gold,
  },
  iconButtonDisabled: {
    opacity: 0.45,
  },
});
