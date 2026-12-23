import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { RefreshCw, Wifi, Globe, Radio } from "lucide-react";
import type { GameflowPhase } from "@riftlink/shared";
import { useRiftStore } from "../state/store";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";

export interface ConnectionBarProps {
  onPressSettings?: () => void;
  testID?: string;
}

function formatPhaseLabel(phase: GameflowPhase): string {
  switch (phase) {
    case "None":
      return "Idle";
    case "Lobby":
      return "Lobby";
    case "Matchmaking":
      return "In Queue";
    case "ReadyCheck":
      return "Ready Check";
    case "ChampSelect":
      return "Champ Select";
    case "GameStart":
      return "Launching";
    case "InProgress":
      return "In Game";
    case "Reconnect":
      return "Reconnect";
    case "WaitingForStats":
      return "Post-Game";
    case "PreEndOfGame":
    case "EndOfGame":
      return "End of Game";
    case "CheckedIntoTournament":
      return "Clash";
    case "FailedToLaunch":
      return "Launch Failed";
    default:
      return String(phase);
  }
}

function getPhaseAccent(phase: GameflowPhase): string {
  switch (phase) {
    case "ReadyCheck":
      return HEXTECH.cyan;
    case "ChampSelect":
      return HEXTECH.gold;
    case "Matchmaking":
      return HEXTECH.cyan;
    case "InProgress":
    case "GameStart":
      return HEXTECH.green;
    case "FailedToLaunch":
    case "Reconnect":
      return HEXTECH.crimson;
    default:
      return HEXTECH.textSecondary;
  }
}

export const ConnectionBar: React.FC<ConnectionBarProps> = ({
  onPressSettings,
  testID = "connection-bar",
}) => {
  const connectionMode = useRiftStore((s) => s.connectionMode);
  const latencyMs = useRiftStore((s) => s.latencyMs);
  const lcuConnected = useRiftStore((s) => s.lcuConnected);
  const isMockLcu = useRiftStore((s) => s.isMockLcu);
  const gameflowPhase = useRiftStore((s) => s.gameflowPhase);
  const isSyncing = useRiftStore((s) => s.isSyncing);
  const resyncFullState = useRiftStore((s) => s.resyncFullState);

  const isOnline = connectionMode === "lan" || connectionMode === "relay";

  const hop1 = (() => {
    switch (connectionMode) {
      case "lan":
        return {
          dotColor: HEXTECH.green,
          label:
            latencyMs !== null ? `LAN · ${latencyMs}ms` : "LAN",
          icon: <Wifi size={12} color={HEXTECH.green} />,
        };
      case "relay":
        return {
          dotColor: HEXTECH.cyan,
          label:
            latencyMs !== null ? `Relay · ${latencyMs}ms` : "Relay",
          icon: <Globe size={12} color={HEXTECH.cyan} />,
        };
      case "connecting":
        return {
          dotColor: HEXTECH.amber,
          label: "Connecting...",
          icon: <Radio size={12} color={HEXTECH.amber} />,
        };
      case "reconnecting":
        return {
          dotColor: HEXTECH.amber,
          label: "Reconnecting...",
          icon: <Radio size={12} color={HEXTECH.amber} />,
        };
      default:
        return {
          dotColor: HEXTECH.crimson,
          label: "Disconnected",
          icon: <Radio size={12} color={HEXTECH.crimson} />,
        };
    }
  })();

  const hop2 = (() => {
    if (lcuConnected && !isMockLcu) {
      return {
        dotColor: HEXTECH.green,
        label: "LCU Live",
      };
    }
    if (lcuConnected && isMockLcu) {
      return {
        dotColor: HEXTECH.purple,
        label: "Mock LCU",
      };
    }
    return {
      dotColor: HEXTECH.amber,
      label: "Waiting for LeagueClientUx.exe",
    };
  })();

  const phaseAccent = getPhaseAccent(gameflowPhase);
  const phaseLabel = formatPhaseLabel(gameflowPhase);

  return (
    <View testID={testID} style={styles.bar}>
      <Pressable
        onPress={onPressSettings}
        disabled={!onPressSettings}
        style={styles.hopsContainer}
        accessibilityRole="button"
        accessibilityLabel="Connection status"
      >
        {/* Hop 1: Phone ↔ PC */}
        <View style={styles.hopPill} testID="connection-hop-1">
          <View style={[styles.dot, { backgroundColor: hop1.dotColor }]} />
          {hop1.icon}
          <Text style={styles.hopPrefix}>Phone↔PC</Text>
          <Text
            style={[styles.hopValue, { color: hop1.dotColor }]}
            numberOfLines={1}
          >
            {hop1.label}
          </Text>
        </View>

        {/* Hop 2: PC ↔ League */}
        <View style={styles.hopPill} testID="connection-hop-2">
          <View style={[styles.dot, { backgroundColor: hop2.dotColor }]} />
          <Text style={styles.hopPrefix}>PC↔LoL</Text>
          <Text
            style={[styles.hopValue, { color: hop2.dotColor }]}
            numberOfLines={1}
          >
            {hop2.label}
          </Text>
        </View>
      </Pressable>

      <View style={styles.rightSection}>
        <View
          testID="connection-phase-badge"
          style={[styles.phaseBadge, { borderColor: phaseAccent }]}
        >
          <Text style={[styles.phaseText, { color: phaseAccent }]} numberOfLines={1}>
            {phaseLabel}
          </Text>
        </View>

        <Pressable
          testID="connection-resync-btn"
          accessibilityRole="button"
          accessibilityLabel="Resync state from PC"
          disabled={!isOnline || isSyncing}
          onPress={() => {
            void resyncFullState();
          }}
          style={({ pressed }: { pressed: boolean }) => [
            styles.resyncButton,
            (!isOnline || isSyncing) && styles.resyncDisabled,
            pressed && styles.resyncPressed,
          ]}
        >
          <RefreshCw
            size={15}
            color={
              !isOnline
                ? HEXTECH.textMuted
                : isSyncing
                  ? HEXTECH.cyan
                  : HEXTECH.gold
            }
          />
        </Pressable>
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
    borderBottomColor: HEXTECH.borderGold,
    paddingHorizontal: 10,
    paddingVertical: 6,
    minHeight: TOUCH_TARGET.min,
    gap: 8,
  },
  hopsContainer: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  hopPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
    gap: 4,
    maxWidth: "100%",
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: RADIUS.pill,
  },
  hopPrefix: {
    color: HEXTECH.textMuted,
    fontSize: 10,
    fontWeight: "600",
    letterSpacing: 0.3,
  },
  hopValue: {
    fontSize: 11,
    fontWeight: "700",
    flexShrink: 1,
  },
  rightSection: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  phaseBadge: {
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: HEXTECH.bg,
  },
  phaseText: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  resyncButton: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.sm,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    alignItems: "center",
    justifyContent: "center",
  },
  resyncPressed: {
    backgroundColor: HEXTECH.surfaceHover,
    borderColor: HEXTECH.gold,
  },
  resyncDisabled: {
    opacity: 0.45,
  },
});
