import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  Bell,
  Check,
  Database,
  FolderOpen,
  Laptop,
  LogOut,
  RefreshCw,
  Save,
  ShieldAlert,
  Smartphone,
  Vibrate,
  Volume2,
  Wifi,
  Zap,
} from "lucide-react";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";
import { useRiftStore } from "../state/store";
import { useAssetsStore } from "../state/assets-store";
import { InstallAppBanner } from "../components/InstallAppBanner";

const TINT = {
  bgInput: "#050E1B",
  cyanSoft: "rgba(10, 200, 185, 0.14)",
  dangerBorder: "rgba(232, 64, 87, 0.45)",
} as const;

const DELAY_OPTIONS: Array<{ label: string; ms: number }> = [
  { label: "Instant (0ms)", ms: 0 },
  { label: "0.5s", ms: 500 },
  { label: "1.5s", ms: 1500 },
  { label: "3.0s", ms: 3000 },
];

const INSTALL_PATH_PRESETS = [
  "C:\\Riot Games\\League of Legends",
  "D:\\Games\\League of Legends",
];

function formatHop1Label(connectionMode: string): {
  label: string;
  color: string;
} {
  const mode = String(connectionMode || "").toLowerCase();
  if (mode === "lan") {
    return { label: "LAN Direct", color: HEXTECH.cyan };
  }
  if (mode === "relay") {
    return { label: "E2EE Relay", color: HEXTECH.gold };
  }
  if (mode === "connecting" || mode === "reconnecting") {
    return { label: "Connecting", color: HEXTECH.amber };
  }
  return { label: "Disconnected", color: HEXTECH.crimson };
}

export function SettingsScreen(): React.JSX.Element {
  const bridgeName = useRiftStore((s) => s.bridgeName);
  const pairingPayload = useRiftStore((s) => s.pairingPayload);
  const connectionMode = useRiftStore((s) => s.connectionMode);
  const latencyMs = useRiftStore((s) => s.latencyMs);
  const lcuConnected = useRiftStore((s) => s.lcuConnected);
  const isMockLcu = useRiftStore((s) => s.isMockLcu);
  const lcuDiscoverySource = useRiftStore((s) => s.lcuDiscoverySource);
  const gameflowPhase = useRiftStore((s) => s.gameflowPhase);
  const settings = useRiftStore((s) => s.settings);
  const hapticsEnabled = useRiftStore((s) => s.hapticsEnabled);
  const soundEnabled = useRiftStore((s) => s.soundEnabled);

  const setAutoAccept = useRiftStore((s) => s.setAutoAccept);
  const setLeagueInstallDir = useRiftStore((s) => s.setLeagueInstallDir);
  const setHapticsEnabled = useRiftStore((s) => s.setHapticsEnabled);
  const setSoundEnabled = useRiftStore((s) => s.setSoundEnabled);
  const resyncFullState = useRiftStore((s) => s.resyncFullState);
  const disconnectAndUnpair = useRiftStore((s) => s.disconnectAndUnpair);
  const pushToast = useRiftStore((s) => s.pushToast);

  const version = useAssetsStore((s) => s.version);
  const hydrated = useAssetsStore((s) => s.hydrated);
  const hydrate = useAssetsStore((s) => s.hydrate);

  const [installDirInput, setInstallDirInput] = useState(
    settings.leagueInstallDir ?? ""
  );
  const [savingDir, setSavingDir] = useState(false);
  const [savingAutoAccept, setSavingAutoAccept] = useState(false);
  const [refreshingCdn, setRefreshingCdn] = useState(false);
  const [resyncing, setResyncing] = useState(false);

  useEffect(() => {
    setInstallDirInput(settings.leagueInstallDir ?? "");
  }, [settings.leagueInstallDir]);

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

  const handleSaveInstallDir = useCallback(async () => {
    setSavingDir(true);
    try {
      const cleaned = installDirInput.trim();
      await setLeagueInstallDir(cleaned.length > 0 ? cleaned : null);
      pushToast?.(
        cleaned.length > 0
          ? "Saved Windows League install path"
          : "Cleared custom League install path",
        "success"
      );
    } finally {
      setSavingDir(false);
    }
  }, [installDirInput, pushToast, setLeagueInstallDir]);

  const handleRefreshCdn = useCallback(async () => {
    setRefreshingCdn(true);
    try {
      await hydrate(true);
      pushToast?.("Refreshed Data Dragon & CommunityDragon catalog", "success");
    } finally {
      setRefreshingCdn(false);
    }
  }, [hydrate, pushToast]);

  const handleForceResync = useCallback(async () => {
    setResyncing(true);
    try {
      await resyncFullState();
      pushToast?.("Synced full LCU state from desktop bridge", "info");
    } finally {
      setResyncing(false);
    }
  }, [pushToast, resyncFullState]);

  const handleUnpair = useCallback(() => {
    disconnectAndUnpair();
  }, [disconnectAndUnpair]);

  const hop1 = formatHop1Label(connectionMode);
  const hop2Label = lcuConnected
    ? isMockLcu
      ? "Mock LCU"
      : "LCU Connected"
    : "Waiting for League";
  const hop2Color = lcuConnected
    ? isMockLcu
      ? HEXTECH.gold
      : HEXTECH.cyan
    : HEXTECH.crimson;
  const resolvedBridgeName =
    bridgeName || pairingPayload?.bridgeName || "RiftLink Desktop Bridge";

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
      testID="settings-screen"
    >
      {/* 1. Matchmaking Automation Card */}
      <View style={[styles.card, styles.automationCard]}>
        <View style={styles.cardHeader}>
          <Zap size={18} color={HEXTECH.gold} />
          <Text style={styles.cardTitle}>MATCHMAKING AUTOMATION</Text>
          {savingAutoAccept ? (
            <ActivityIndicator size="small" color={HEXTECH.gold} />
          ) : null}
        </View>

        <View style={styles.toggleRow}>
          <View style={styles.toggleTextCol}>
            <Text style={styles.settingTitle}>Auto-Accept Matches</Text>
            <Text style={styles.settingSubtitle}>
              Runs directly on your Windows PC so matches accept even if your phone locks.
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
          <Text style={styles.fieldLabel}>AUTO-ACCEPT DELAY</Text>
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

      {/* 2. Alerts & Feedback Card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Bell size={18} color={HEXTECH.cyan} />
          <Text style={styles.cardTitle}>ALERTS & FEEDBACK</Text>
        </View>

        <View style={styles.toggleRow}>
          <View style={styles.iconCircle}>
            <Vibrate size={18} color={HEXTECH.gold} />
          </View>
          <View style={styles.toggleTextCol}>
            <Text style={styles.settingTitle}>Haptic Vibration</Text>
            <Text style={styles.settingSubtitle}>
              Tactile pulse on Ready Check, lock-in, and match found events.
            </Text>
          </View>
          <Switch
            value={hapticsEnabled}
            onValueChange={(val: boolean) => setHapticsEnabled(val)}
            trackColor={{ false: HEXTECH.surfaceElevated, true: HEXTECH.borderGold }}
            thumbColor={hapticsEnabled ? HEXTECH.gold : HEXTECH.textSecondary}
            testID="haptics-toggle"
            accessibilityLabel="Haptic Vibration"
          />
        </View>

        <View style={styles.divider} />

        <View style={styles.toggleRow}>
          <View style={styles.iconCircle}>
            <Volume2 size={18} color={HEXTECH.cyan} />
          </View>
          <View style={styles.toggleTextCol}>
            <Text style={styles.settingTitle}>Match Found Sound Chime</Text>
            <Text style={styles.settingSubtitle}>
              Play an audible Hextech chime when a Ready Check pops.
            </Text>
          </View>
          <Switch
            value={soundEnabled}
            onValueChange={(val: boolean) => setSoundEnabled(val)}
            trackColor={{ false: HEXTECH.surfaceElevated, true: HEXTECH.cyanDark }}
            thumbColor={soundEnabled ? HEXTECH.cyan : HEXTECH.textSecondary}
            testID="sound-toggle"
            accessibilityLabel="Match Found Sound Chime"
          />
        </View>
      </View>

      {/* 3. Windows Desktop Bridge Configuration Card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Laptop size={18} color={HEXTECH.gold} />
          <Text style={styles.cardTitle}>WINDOWS DESKTOP BRIDGE</Text>
        </View>

        <View style={styles.bridgeInfoGrid}>
          <View style={styles.bridgeInfoRow}>
            <Text style={styles.infoKey}>Bridge PC</Text>
            <Text style={styles.infoVal} numberOfLines={1}>
              {resolvedBridgeName}
            </Text>
          </View>

          <View style={styles.bridgeInfoRow}>
            <Text style={styles.infoKey}>Hop 1 (Phone → PC)</Text>
            <View style={styles.statusChipRow}>
              <Wifi size={13} color={hop1.color} />
              <Text style={[styles.statusChipText, { color: hop1.color }]}>
                {hop1.label}
                {typeof latencyMs === "number" ? ` • ${latencyMs}ms` : ""}
              </Text>
            </View>
          </View>

          <View style={styles.bridgeInfoRow}>
            <Text style={styles.infoKey}>Hop 2 (PC → League)</Text>
            <View style={styles.statusChipRow}>
              <Smartphone size={13} color={hop2Color} />
              <Text style={[styles.statusChipText, { color: hop2Color }]}>
                {hop2Label}
                {lcuDiscoverySource ? ` (${lcuDiscoverySource})` : ""}
              </Text>
            </View>
          </View>

          <View style={styles.bridgeInfoRow}>
            <Text style={styles.infoKey}>Gameflow Phase</Text>
            <Text style={styles.phaseVal}>{gameflowPhase}</Text>
          </View>
        </View>

        <View style={styles.divider} />

        {/* Windows League Install Path Override */}
        <View style={styles.installDirSection}>
          <View style={styles.installDirLabelRow}>
            <FolderOpen size={15} color={HEXTECH.gold} />
            <Text style={styles.fieldLabel}>
              WINDOWS LEAGUE INSTALL PATH OVERRIDE
            </Text>
          </View>
          <Text style={styles.settingSubtitle}>
            Optional fallback if League is installed on a custom drive and lockfile discovery needs a hint.
          </Text>

          <TextInput
            value={installDirInput}
            onChangeText={setInstallDirInput}
            placeholder="C:\Riot Games\League of Legends"
            placeholderTextColor={HEXTECH.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.pathInput}
            testID="league-install-dir-input"
            accessibilityLabel="Windows League Install Path"
          />

          <View style={styles.presetRow}>
            {INSTALL_PATH_PRESETS.map((preset) => (
              <Pressable
                key={preset}
                onPress={() => setInstallDirInput(preset)}
                style={({ pressed }: { pressed: boolean }) => [
                  styles.presetChip,
                  pressed && styles.pressedOpacity,
                ]}
              >
                <Text style={styles.presetChipText} numberOfLines={1}>
                  {preset}
                </Text>
              </Pressable>
            ))}
          </View>

          <Pressable
            onPress={() => void handleSaveInstallDir()}
            disabled={savingDir}
            style={({ pressed }: { pressed: boolean }) => [
              styles.savePathBtn,
              pressed && styles.pressedOpacity,
            ]}
            testID="save-install-dir-btn"
            accessibilityRole="button"
          >
            {savingDir ? (
              <ActivityIndicator size="small" color={HEXTECH.bg} />
            ) : (
              <Save size={16} color={HEXTECH.bg} />
            )}
            <Text style={styles.savePathBtnText}>
              {savingDir ? "SAVING..." : "SAVE INSTALL PATH"}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* 4. CDN Assets Card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Database size={18} color={HEXTECH.cyan} />
          <Text style={styles.cardTitle}>CDN ASSETS & GAME DATA</Text>
        </View>

        <View style={styles.cdnMetaRow}>
          <View style={styles.cdnMetaCol}>
            <Text style={styles.settingTitle}>Data Dragon Patch v{version}</Text>
            <View style={styles.cdnBadgeRow}>
              <Check size={13} color={hydrated ? HEXTECH.cyan : HEXTECH.gold} />
              <Text
                style={[
                  styles.cdnStatusText,
                  { color: hydrated ? HEXTECH.cyan : HEXTECH.gold },
                ]}
              >
                {hydrated
                  ? "Live Data Dragon & CommunityDragon Hydrated"
                  : "Offline Baseline Catalog Active"}
              </Text>
            </View>
          </View>
        </View>

        <Pressable
          onPress={() => void handleRefreshCdn()}
          disabled={refreshingCdn}
          style={({ pressed }: { pressed: boolean }) => [
            styles.secondaryActionBtn,
            pressed && styles.pressedOpacity,
          ]}
          testID="refresh-cdn-btn"
          accessibilityRole="button"
        >
          {refreshingCdn ? (
            <ActivityIndicator size="small" color={HEXTECH.cyan} />
          ) : (
            <RefreshCw size={16} color={HEXTECH.cyan} />
          )}
          <Text style={styles.secondaryActionBtnText}>
            {refreshingCdn ? "Refreshing Catalog..." : "Refresh CDN Catalog"}
          </Text>
        </Pressable>
      </View>

      {/* 5. Install on Phone & Share with Friends */}
      <InstallAppBanner variant="full" />

      {/* 6. Session & Danger Zone */}
      <View style={[styles.card, styles.dangerCard]}>
        <View style={styles.cardHeader}>
          <ShieldAlert size={18} color={HEXTECH.crimson} />
          <Text style={styles.cardTitle}>SESSION & DANGER ZONE</Text>
        </View>

        <Pressable
          onPress={() => void handleForceResync()}
          disabled={resyncing}
          style={({ pressed }: { pressed: boolean }) => [
            styles.resyncBtn,
            pressed && styles.pressedOpacity,
          ]}
          testID="force-resync-btn"
          accessibilityRole="button"
        >
          {resyncing ? (
            <ActivityIndicator size="small" color={HEXTECH.gold} />
          ) : (
            <RefreshCw size={16} color={HEXTECH.gold} />
          )}
          <Text style={styles.resyncBtnText}>
            {resyncing ? "Resyncing Full State..." : "Force Full Resync"}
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
        >
          <LogOut size={18} color="#FFFFFF" />
          <Text style={styles.unpairBtnText}>Unpair & Disconnect</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: HEXTECH.bg,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 42,
    gap: 14,
    maxWidth: 680,
    width: "100%",
    alignSelf: "center",
  },
  card: {
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.lg,
    padding: 15,
    gap: 12,
  },
  automationCard: {
    borderColor: HEXTECH.borderGold,
  },
  dangerCard: {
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
    backgroundColor: HEXTECH.surfaceElevated,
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
    paddingTop: 4,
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
    flexWrap: "wrap",
    gap: 8,
  },
  delayPill: {
    minHeight: TOUCH_TARGET.min,
    paddingHorizontal: 14,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    alignItems: "center",
    justifyContent: "center",
    flexGrow: 1,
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
  bridgeInfoGrid: {
    gap: 10,
    backgroundColor: TINT.bgInput,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.md,
    padding: 12,
  },
  bridgeInfoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  infoKey: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
    fontWeight: "600",
  },
  infoVal: {
    color: HEXTECH.goldLight,
    fontSize: 13,
    fontWeight: "700",
    flexShrink: 1,
    textAlign: "right",
  },
  statusChipRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  statusChipText: {
    fontSize: 12,
    fontWeight: "700",
  },
  phaseVal: {
    color: HEXTECH.gold,
    fontSize: 12,
    fontWeight: "800",
  },
  installDirSection: {
    gap: 9,
  },
  installDirLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  pathInput: {
    backgroundColor: TINT.bgInput,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.md,
    minHeight: TOUCH_TARGET.min,
    paddingHorizontal: 12,
    color: HEXTECH.text,
    fontSize: 13,
    fontFamily: "monospace",
  },
  presetRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  presetChip: {
    minHeight: 36,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    justifyContent: "center",
  },
  presetChipText: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontFamily: "monospace",
  },
  savePathBtn: {
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.gold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  savePathBtnText: {
    color: HEXTECH.bg,
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  cdnMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cdnMetaCol: {
    flex: 1,
    gap: 4,
  },
  cdnBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  cdnStatusText: {
    fontSize: 12,
    fontWeight: "600",
  },
  secondaryActionBtn: {
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.cyan,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  secondaryActionBtnText: {
    color: HEXTECH.cyan,
    fontSize: 13,
    fontWeight: "800",
  },
  resyncBtn: {
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  resyncBtnText: {
    color: HEXTECH.gold,
    fontSize: 14,
    fontWeight: "800",
  },
  unpairBtn: {
    minHeight: TOUCH_TARGET.cta,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.crimson,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  unpairBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  pressedOpacity: {
    opacity: 0.78,
  },
});

export default SettingsScreen;
