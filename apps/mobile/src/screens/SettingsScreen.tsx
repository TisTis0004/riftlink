import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import {
  Bell,
  Laptop,
  LogOut,
  RefreshCw,
  Vibrate,
  Volume2,
  Zap,
} from "lucide-react";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";
import { useRiftStore } from "../state/store";
import { InstallAppBanner } from "../components/InstallAppBanner";

const TINT = {
  cardGlass: "rgba(9, 20, 40, 0.84)",
  elevatedGlass: "rgba(15, 31, 56, 0.82)",
  cyanSoft: "rgba(10, 200, 185, 0.14)",
  dangerBorder: "rgba(232, 64, 87, 0.42)",
} as const;

const DELAY_OPTIONS: ReadonlyArray<{ label: string; ms: number }> = [
  { label: "Instant", ms: 0 },
  { label: "0.5s", ms: 500 },
  { label: "1.5s", ms: 1500 },
  { label: "3s", ms: 3000 },
];

export function SettingsScreen(): React.JSX.Element {
  const bridgeName = useRiftStore((s) => s.bridgeName);
  const bridgeVersion = useRiftStore((s) => s.bridgeVersion);
  const pairingPayload = useRiftStore((s) => s.pairingPayload);
  const settings = useRiftStore((s) => s.settings);
  const hapticsEnabled = useRiftStore((s) => s.hapticsEnabled);
  const soundEnabled = useRiftStore((s) => s.soundEnabled);

  const setAutoAccept = useRiftStore((s) => s.setAutoAccept);
  const setHapticsEnabled = useRiftStore((s) => s.setHapticsEnabled);
  const setSoundEnabled = useRiftStore((s) => s.setSoundEnabled);
  const resyncFullState = useRiftStore((s) => s.resyncFullState);
  const disconnectAndUnpair = useRiftStore((s) => s.disconnectAndUnpair);
  const pushToast = useRiftStore((s) => s.pushToast);

  const [savingAutoAccept, setSavingAutoAccept] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const handleToggleAutoAccept = useCallback(async () => {
    setSavingAutoAccept(true);
    try {
      await setAutoAccept(!settings.autoAccept, settings.autoAcceptDelayMs);
    } finally {
      setSavingAutoAccept(false);
    }
  }, [setAutoAccept, settings.autoAccept, settings.autoAcceptDelayMs]);

  const handleSelectDelay = useCallback(
    async (delayMs: number) => {
      setSavingAutoAccept(true);
      try {
        await setAutoAccept(settings.autoAccept, delayMs);
      } finally {
        setSavingAutoAccept(false);
      }
    },
    [setAutoAccept, settings.autoAccept]
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await resyncFullState();
      pushToast?.("Refreshed from your PC", "info");
    } finally {
      setRefreshing(false);
    }
  }, [pushToast, resyncFullState]);

  const handleUnpair = useCallback(() => {
    disconnectAndUnpair();
  }, [disconnectAndUnpair]);

  const connectedPcName =
    bridgeName || pairingPayload?.bridgeName || "My Gaming PC";

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
      testID="settings-screen"
    >
      {/* 1. Auto-Accept Matches */}
      <View style={[styles.card, styles.featuredCard]}>
        <View style={styles.cardHeader}>
          <Zap size={18} color={HEXTECH.gold} />
          <Text style={styles.cardTitle}>AUTO-ACCEPT MATCHES</Text>
          {savingAutoAccept ? (
            <ActivityIndicator size="small" color={HEXTECH.gold} />
          ) : null}
        </View>

        <View style={styles.toggleRow}>
          <View style={styles.toggleTextCol}>
            <Text style={styles.settingTitle}>Auto-Accept Ready Check</Text>
            <Text style={styles.settingSubtitle}>
              Automatically accepts matches on your PC even when your phone screen is off.
            </Text>
          </View>
          <Switch
            value={settings.autoAccept}
            onValueChange={() => void handleToggleAutoAccept()}
            trackColor={{ false: HEXTECH.surfaceElevated, true: HEXTECH.cyanDark }}
            thumbColor={settings.autoAccept ? HEXTECH.cyan : HEXTECH.textSecondary}
            testID="auto-accept-toggle"
            accessibilityLabel="Auto-Accept Matches"
          />
        </View>

        <View style={styles.delaySection}>
          <Text style={styles.fieldLabel}>ACCEPT DELAY</Text>
          <View style={styles.delayPillRow}>
            {DELAY_OPTIONS.map((opt) => {
              const active = settings.autoAcceptDelayMs === opt.ms;
              return (
                <Pressable
                  key={`delay-${opt.ms}`}
                  onPress={() => void handleSelectDelay(opt.ms)}
                  style={({ pressed }: { pressed: boolean }) => [
                    styles.delayPill,
                    active && styles.delayPillActive,
                    pressed && styles.pressedOpacity,
                  ]}
                  testID={`auto-accept-delay-${opt.ms}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <Text
                    style={[
                      styles.delayPillText,
                      active && styles.delayPillTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>

      {/* 2. Sound & Vibration */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Bell size={18} color={HEXTECH.cyan} />
          <Text style={styles.cardTitle}>SOUND &amp; VIBRATION</Text>
        </View>

        <View style={styles.toggleRow}>
          <View style={styles.iconCircle}>
            <Vibrate size={18} color={HEXTECH.gold} />
          </View>
          <View style={styles.toggleTextCol}>
            <Text style={styles.settingTitle}>Vibration</Text>
            <Text style={styles.settingSubtitle}>
              Vibrate when a match is found or a turn starts.
            </Text>
          </View>
          <Switch
            value={hapticsEnabled}
            onValueChange={(val: boolean) => setHapticsEnabled(val)}
            trackColor={{ false: HEXTECH.surfaceElevated, true: HEXTECH.borderGold }}
            thumbColor={hapticsEnabled ? HEXTECH.gold : HEXTECH.textSecondary}
            testID="haptics-toggle"
            accessibilityLabel="Vibration"
          />
        </View>

        <View style={styles.divider} />

        <View style={styles.toggleRow}>
          <View style={styles.iconCircle}>
            <Volume2 size={18} color={HEXTECH.cyan} />
          </View>
          <View style={styles.toggleTextCol}>
            <Text style={styles.settingTitle}>Match Found Sound</Text>
            <Text style={styles.settingSubtitle}>
              Play a sound alert when Ready Check pops.
            </Text>
          </View>
          <Switch
            value={soundEnabled}
            onValueChange={(val: boolean) => setSoundEnabled(val)}
            trackColor={{ false: HEXTECH.surfaceElevated, true: HEXTECH.cyanDark }}
            thumbColor={soundEnabled ? HEXTECH.cyan : HEXTECH.textSecondary}
            testID="sound-toggle"
            accessibilityLabel="Match Found Sound"
          />
        </View>
      </View>

      {/* 3. App & Sharing */}
      <InstallAppBanner variant="full" />

      {/* 4. PC Connection */}
      <View style={[styles.card, styles.pcCard]}>
        <View style={styles.cardHeader}>
          <Laptop size={18} color={HEXTECH.gold} />
          <Text style={styles.cardTitle}>PC CONNECTION</Text>
        </View>

        <View style={styles.pcRow}>
          <Text style={styles.pcLabel}>Connected PC</Text>
          <Text style={styles.pcName} numberOfLines={1}>
            {connectedPcName}
            {bridgeVersion ? ` · v${bridgeVersion}` : ""}
          </Text>
        </View>

        <View style={styles.pcActionsRow}>
          <Pressable
            onPress={() => void handleRefresh()}
            disabled={refreshing}
            style={({ pressed }: { pressed: boolean }) => [
              styles.refreshBtn,
              pressed && styles.pressedOpacity,
            ]}
            testID="force-resync-btn"
            accessibilityRole="button"
            accessibilityLabel="Refresh"
          >
            {refreshing ? (
              <ActivityIndicator size="small" color={HEXTECH.gold} />
            ) : (
              <RefreshCw size={16} color={HEXTECH.gold} />
            )}
            <Text style={styles.refreshBtnText}>
              {refreshing ? "Refreshing..." : "Refresh"}
            </Text>
          </Pressable>

          <Pressable
            onPress={handleUnpair}
            style={({ pressed }: { pressed: boolean }) => [
              styles.unpairBtn,
              pressed && styles.pressedOpacity,
            ]}
            testID="unpair-btn"
            accessibilityRole="button"
            accessibilityLabel="Disconnect PC"
          >
            <LogOut size={16} color="#FFFFFF" />
            <Text style={styles.unpairBtnText}>Disconnect PC</Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "transparent",
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 40,
    gap: 14,
    maxWidth: 680,
    width: "100%",
    alignSelf: "center",
  },
  card: {
    backgroundColor: TINT.cardGlass,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.lg,
    padding: 15,
    gap: 12,
  },
  featuredCard: {
    borderColor: HEXTECH.borderGold,
  },
  pcCard: {
    borderColor: TINT.dangerBorder,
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
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: TOUCH_TARGET.min,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: TINT.elevatedGlass,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    alignItems: "center",
    justifyContent: "center",
  },
  toggleTextCol: {
    flex: 1,
    gap: 3,
  },
  settingTitle: {
    color: HEXTECH.goldLight,
    fontSize: 15,
    fontWeight: "700",
  },
  settingSubtitle: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  delaySection: {
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: HEXTECH.border,
  },
  fieldLabel: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1,
  },
  delayPillRow: {
    flexDirection: "row",
    gap: 8,
  },
  delayPill: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: RADIUS.md,
    backgroundColor: TINT.elevatedGlass,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    alignItems: "center",
    justifyContent: "center",
  },
  delayPillActive: {
    backgroundColor: TINT.cyanSoft,
    borderColor: HEXTECH.cyan,
  },
  delayPillText: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    fontWeight: "700",
  },
  delayPillTextActive: {
    color: HEXTECH.cyan,
  },
  divider: {
    height: 1,
    backgroundColor: HEXTECH.border,
  },
  pcRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: TINT.elevatedGlass,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 10,
  },
  pcLabel: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    fontWeight: "600",
  },
  pcName: {
    color: HEXTECH.goldLight,
    fontSize: 14,
    fontWeight: "800",
    flexShrink: 1,
    textAlign: "right",
  },
  pcActionsRow: {
    flexDirection: "row",
    gap: 10,
  },
  refreshBtn: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: TINT.elevatedGlass,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  refreshBtnText: {
    color: HEXTECH.gold,
    fontSize: 13,
    fontWeight: "800",
  },
  unpairBtn: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.crimson,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  unpairBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "900",
  },
  pressedOpacity: {
    opacity: 0.78,
  },
});

export default SettingsScreen;
