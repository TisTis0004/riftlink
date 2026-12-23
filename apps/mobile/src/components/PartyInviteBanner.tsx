import React, { useEffect, useRef } from "react";
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Check, UserPlus, X } from "lucide-react";
import { useRiftStore } from "../state/store";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";

export const PartyInviteBanner: React.FC = () => {
  const receivedInvitations = useRiftStore((s) => s.receivedInvitations);
  const queues = useRiftStore((s) => s.queues);
  const respondPartyInvite = useRiftStore((s) => s.respondPartyInvite);

  const pendingInvites = receivedInvitations.filter(
    (inv) => inv.state === "Pending"
  );
  const activeInvite = pendingInvites[0] ?? null;

  const slideY = useRef(new Animated.Value(-24)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!activeInvite) return;
    slideY.setValue(-24);
    opacity.setValue(0);
    Animated.parallel([
      Animated.timing(slideY, {
        toValue: 0,
        duration: 220,
        useNativeDriver: Platform.OS !== "web",
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: Platform.OS !== "web",
      }),
    ]).start();
  }, [activeInvite?.invitationId, slideY, opacity]);

  if (!activeInvite) {
    return null;
  }

  const inviterDisplay =
    activeInvite.fromGameName && activeInvite.fromTagLine
      ? `${activeInvite.fromGameName}#${activeInvite.fromTagLine}`
      : activeInvite.fromSummonerName || "Party Invite";

  const matchedQueue = queues.find(
    (q) => q.id === activeInvite.gameConfig.queueId
  );
  const queueName =
    matchedQueue?.name ||
    matchedQueue?.shortName ||
    activeInvite.gameConfig.gameMode ||
    `Queue #${activeInvite.gameConfig.queueId}`;

  return (
    <Animated.View
      testID="party-invite-banner"
      style={[
        styles.wrapper,
        {
          opacity,
          transform: [{ translateY: slideY }],
        },
      ]}
    >
      <View style={styles.card}>
        <View style={styles.infoRow}>
          <View style={styles.iconCircle}>
            <UserPlus size={18} color={HEXTECH.gold} />
          </View>

          <View style={styles.textBlock}>
            <View style={styles.labelRow}>
              <Text style={styles.eyebrow}>PARTY INVITE</Text>
              {pendingInvites.length > 1 ? (
                <View style={styles.countBadge}>
                  <Text style={styles.countText}>
                    +{pendingInvites.length - 1} more
                  </Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.inviterName} numberOfLines={1}>
              {inviterDisplay}
            </Text>
            <Text style={styles.queueLabel} numberOfLines={1}>
              {queueName}
            </Text>
          </View>
        </View>

        <View style={styles.actionsRow}>
          <Pressable
            testID="party-invite-decline-btn"
            accessibilityRole="button"
            accessibilityLabel={`Decline invite from ${inviterDisplay}`}
            onPress={() => {
              void respondPartyInvite(activeInvite.invitationId, false);
            }}
            style={({ pressed }: { pressed: boolean }) => [
              styles.declineBtn,
              pressed && styles.declineBtnPressed,
            ]}
          >
            <X size={16} color={HEXTECH.crimson} />
            <Text style={styles.declineText}>Decline</Text>
          </Pressable>

          <Pressable
            testID="party-invite-accept-btn"
            accessibilityRole="button"
            accessibilityLabel={`Accept invite from ${inviterDisplay}`}
            disabled={!activeInvite.canAcceptInvitation}
            onPress={() => {
              void respondPartyInvite(activeInvite.invitationId, true);
            }}
            style={({ pressed }: { pressed: boolean }) => [
              styles.acceptBtn,
              !activeInvite.canAcceptInvitation && styles.btnDisabled,
              pressed && styles.acceptBtnPressed,
            ]}
          >
            <Check size={16} color={HEXTECH.bg} />
            <Text style={styles.acceptText}>Accept</Text>
          </Pressable>
        </View>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 4,
    zIndex: 40,
  },
  card: {
    backgroundColor: HEXTECH.surfaceElevated,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: HEXTECH.gold,
    padding: 12,
    gap: 10,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.pill,
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    alignItems: "center",
    justifyContent: "center",
  },
  textBlock: {
    flex: 1,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  eyebrow: {
    color: HEXTECH.gold,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.1,
  },
  countBadge: {
    backgroundColor: HEXTECH.surface,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderWidth: 1,
    borderColor: HEXTECH.border,
  },
  countText: {
    color: HEXTECH.textSecondary,
    fontSize: 10,
    fontWeight: "700",
  },
  inviterName: {
    color: HEXTECH.goldLight,
    fontSize: 15,
    fontWeight: "700",
    marginTop: 1,
  },
  queueLabel: {
    color: HEXTECH.cyan,
    fontSize: 12,
    fontWeight: "600",
  },
  actionsRow: {
    flexDirection: "row",
    gap: 8,
  },
  declineBtn: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.sm,
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.crimson,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  declineBtnPressed: {
    backgroundColor: "rgba(232, 64, 87, 0.16)",
  },
  declineText: {
    color: HEXTECH.crimson,
    fontSize: 13,
    fontWeight: "700",
  },
  acceptBtn: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.sm,
    backgroundColor: HEXTECH.cyan,
    borderWidth: 1,
    borderColor: HEXTECH.gold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  acceptBtnPressed: {
    backgroundColor: HEXTECH.gold,
  },
  acceptText: {
    color: HEXTECH.bg,
    fontSize: 13,
    fontWeight: "800",
  },
  btnDisabled: {
    opacity: 0.45,
  },
});
