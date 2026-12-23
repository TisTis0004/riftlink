import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Check, ShieldAlert, Sparkles, Swords, X } from "lucide-react";
import { useRiftStore } from "../state/store";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";

const READY_CHECK_DURATION_SEC = 12;

export const ReadyCheckModal: React.FC = () => {
  const gameflowPhase = useRiftStore((s) => s.gameflowPhase);
  const readyCheck = useRiftStore((s) => s.readyCheck);
  const settings = useRiftStore((s) => s.settings);
  const acceptReadyCheck = useRiftStore((s) => s.acceptReadyCheck);
  const declineReadyCheck = useRiftStore((s) => s.declineReadyCheck);

  const isVisible =
    gameflowPhase === "ReadyCheck" || readyCheck?.state === "InProgress";

  const [remainingSec, setRemainingSec] = useState<number>(
    READY_CHECK_DURATION_SEC
  );
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const countUpModeRef = useRef<boolean | null>(null);

  useEffect(() => {
    if (!isVisible) {
      countUpModeRef.current = null;
      setRemainingSec(READY_CHECK_DURATION_SEC);
      return;
    }

    const rawTimer = readyCheck?.timer;
    if (typeof rawTimer === "number" && Number.isFinite(rawTimer)) {
      if (countUpModeRef.current === null) {
        // Real LCU sends elapsed seconds starting near 0; Mock LCU sends remaining seconds (12)
        countUpModeRef.current = rawTimer <= 3;
      }
      const computed = countUpModeRef.current
        ? Math.max(0, READY_CHECK_DURATION_SEC - rawTimer)
        : Math.max(0, Math.min(READY_CHECK_DURATION_SEC, rawTimer));
      setRemainingSec(computed);
    }
  }, [isVisible, readyCheck?.timer]);

  useEffect(() => {
    if (!isVisible) return;

    const interval = setInterval(() => {
      setRemainingSec((prev) => Math.max(0, Number((prev - 0.1).toFixed(1))));
    }, 100);

    return () => clearInterval(interval);
  }, [isVisible]);

  useEffect(() => {
    if (!isVisible) return;

    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.05,
          duration: 600,
          useNativeDriver: Platform.OS !== "web",
        }),
        Animated.timing(pulseAnim, {
          toValue: 0.97,
          duration: 600,
          useNativeDriver: Platform.OS !== "web",
        }),
      ])
    );
    anim.start();
    return () => {
      anim.stop();
    };
  }, [isVisible, pulseAnim]);

  if (!isVisible) {
    return null;
  }

  const playerResponse = readyCheck?.playerResponse ?? "None";
  const hasResponded = playerResponse !== "None";
  const progressRatio = Math.max(
    0,
    Math.min(1, remainingSec / READY_CHECK_DURATION_SEC)
  );
  const ringAccent =
    playerResponse === "Accepted"
      ? HEXTECH.green
      : playerResponse === "Declined"
        ? HEXTECH.crimson
        : remainingSec <= 3
          ? HEXTECH.crimson
          : HEXTECH.cyan;

  return (
    <Modal
      visible={isVisible}
      transparent
      animationType="fade"
      statusBarTranslucent
    >
      <View testID="ready-check-modal" style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.topGoldAccent} />

          <View style={styles.headerBadgeRow}>
            <View style={styles.matchFoundTag}>
              <Swords size={15} color={HEXTECH.gold} />
              <Text style={styles.matchFoundTagText}>MATCH FOUND</Text>
            </View>

            {settings.autoAccept ? (
              <View
                testID="ready-check-auto-accept-badge"
                style={styles.autoAcceptBadge}
              >
                <Sparkles size={13} color={HEXTECH.cyan} />
                <Text style={styles.autoAcceptText}>
                  AUTO-ACCEPT · {(settings.autoAcceptDelayMs / 1000).toFixed(1)}s
                </Text>
              </View>
            ) : null}
          </View>

          {/* Animated Countdown Ring */}
          <View style={styles.ringSection}>
            <Animated.View
              style={[
                styles.countdownOuterRing,
                {
                  borderColor: ringAccent,
                  transform: [{ scale: pulseAnim }],
                },
              ]}
            >
              <View style={styles.countdownInnerRing}>
                <Text
                  testID="ready-check-timer"
                  style={[styles.countdownNumber, { color: ringAccent }]}
                >
                  {Math.ceil(remainingSec)}
                </Text>
                <Text style={styles.countdownUnit}>SEC</Text>
              </View>
            </Animated.View>

            {/* Progress bar under ring */}
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${Math.round(progressRatio * 100)}%`,
                    backgroundColor: ringAccent,
                  },
                ]}
              />
            </View>
          </View>

          {/* Status Message */}
          {playerResponse === "Accepted" ? (
            <View
              testID="ready-check-response-status"
              style={[styles.statusBanner, styles.statusAccepted]}
            >
              <Check size={18} color={HEXTECH.green} />
              <Text style={[styles.statusText, { color: HEXTECH.green }]}>
                ACCEPTED — Waiting for players...
              </Text>
            </View>
          ) : playerResponse === "Declined" ? (
            <View
              testID="ready-check-response-status"
              style={[styles.statusBanner, styles.statusDeclined]}
            >
              <X size={18} color={HEXTECH.crimson} />
              <Text style={[styles.statusText, { color: HEXTECH.crimson }]}>
                DECLINED
              </Text>
            </View>
          ) : (
            <Text style={styles.promptSubtitle}>
              A match is ready on your PC. Respond before the timer expires.
            </Text>
          )}

          {readyCheck?.dodgeWarning && readyCheck.dodgeWarning !== "None" ? (
            <View style={styles.warningRow}>
              <ShieldAlert size={15} color={HEXTECH.amber} />
              <Text style={styles.warningText}>
                Dodge warning: {readyCheck.dodgeWarning}
              </Text>
            </View>
          ) : null}

          {/* Thumb-Zone Action Controls */}
          <View style={styles.actionsContainer}>
            <Pressable
              testID="ready-check-accept-btn"
              accessibilityRole="button"
              accessibilityLabel="Accept Match"
              disabled={hasResponded}
              onPress={() => {
                void acceptReadyCheck();
              }}
              style={({ pressed }: { pressed: boolean }) => [
                styles.acceptButton,
                hasResponded && styles.buttonDisabled,
                pressed && !hasResponded && styles.acceptButtonPressed,
              ]}
            >
              <Check size={22} color={HEXTECH.bg} />
              <Text style={styles.acceptButtonText}>ACCEPT MATCH</Text>
            </Pressable>

            <Pressable
              testID="ready-check-decline-btn"
              accessibilityRole="button"
              accessibilityLabel="Decline Match"
              disabled={hasResponded}
              onPress={() => {
                void declineReadyCheck();
              }}
              style={({ pressed }: { pressed: boolean }) => [
                styles.declineButton,
                hasResponded && styles.buttonDisabled,
                pressed && !hasResponded && styles.declineButtonPressed,
              ]}
            >
              <X size={18} color={HEXTECH.crimson} />
              <Text style={styles.declineButtonText}>DECLINE</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: HEXTECH.overlay,
    justifyContent: "flex-end",
    padding: 16,
    paddingBottom: 28,
  },
  card: {
    backgroundColor: HEXTECH.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1.5,
    borderColor: HEXTECH.gold,
    overflow: "hidden",
    width: "100%",
    maxWidth: 460,
    alignSelf: "center",
    paddingBottom: 20,
  },
  topGoldAccent: {
    height: 4,
    backgroundColor: HEXTECH.gold,
    width: "100%",
  },
  headerBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingTop: 16,
    gap: 8,
    flexWrap: "wrap",
  },
  matchFoundTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  matchFoundTagText: {
    color: HEXTECH.goldLight,
    fontSize: 16,
    fontWeight: "800",
    letterSpacing: 1.6,
  },
  autoAcceptBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.cyan,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  autoAcceptText: {
    color: HEXTECH.cyan,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  ringSection: {
    alignItems: "center",
    paddingVertical: 20,
    paddingHorizontal: 24,
    gap: 16,
  },
  countdownOuterRing: {
    width: 136,
    height: 136,
    borderRadius: 68,
    borderWidth: 5,
    backgroundColor: HEXTECH.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  countdownInnerRing: {
    width: 112,
    height: 112,
    borderRadius: 56,
    borderWidth: 1.5,
    borderColor: HEXTECH.borderGold,
    backgroundColor: HEXTECH.surfaceElevated,
    alignItems: "center",
    justifyContent: "center",
  },
  countdownNumber: {
    fontSize: 44,
    fontWeight: "900",
    lineHeight: 48,
  },
  countdownUnit: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.4,
    marginTop: 2,
  },
  progressTrack: {
    width: "100%",
    height: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: HEXTECH.bg,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: RADIUS.pill,
  },
  promptSubtitle: {
    color: HEXTECH.textSecondary,
    fontSize: 14,
    textAlign: "center",
    paddingHorizontal: 20,
    marginBottom: 16,
    lineHeight: 20,
  },
  statusBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginHorizontal: 18,
    marginBottom: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    gap: 8,
  },
  statusAccepted: {
    backgroundColor: "rgba(34, 197, 94, 0.12)",
    borderColor: HEXTECH.green,
  },
  statusDeclined: {
    backgroundColor: "rgba(232, 64, 87, 0.12)",
    borderColor: HEXTECH.crimson,
  },
  statusText: {
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  warningRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginBottom: 12,
    paddingHorizontal: 18,
  },
  warningText: {
    color: HEXTECH.amber,
    fontSize: 12,
    fontWeight: "600",
  },
  actionsContainer: {
    paddingHorizontal: 18,
    gap: 12,
  },
  acceptButton: {
    minHeight: 62,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.cyan,
    borderWidth: 2,
    borderColor: HEXTECH.gold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  acceptButtonPressed: {
    backgroundColor: HEXTECH.gold,
  },
  acceptButtonText: {
    color: HEXTECH.bg,
    fontSize: 18,
    fontWeight: "900",
    letterSpacing: 1.4,
  },
  declineButton: {
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.crimson,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  declineButtonPressed: {
    backgroundColor: "rgba(232, 64, 87, 0.18)",
  },
  declineButtonText: {
    color: HEXTECH.crimson,
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 1.1,
  },
  buttonDisabled: {
    opacity: 0.45,
  },
});
