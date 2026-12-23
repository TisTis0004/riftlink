import React, { useEffect, useRef } from "react";
import {
  Animated,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { X } from "lucide-react";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";

export interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxHeightRatio?: number;
  children: React.ReactNode;
  testID?: string;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  visible,
  onClose,
  title,
  subtitle,
  maxHeightRatio = 0.85,
  children,
  testID = "bottom-sheet",
}) => {
  const slideAnim = useRef(new Animated.Value(40)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    slideAnim.setValue(40);
    fadeAnim.setValue(0);
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 180,
        useNativeDriver: Platform.OS !== "web",
      }),
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 220,
        useNativeDriver: Platform.OS !== "web",
      }),
    ]).start();
  }, [visible, slideAnim, fadeAnim]);

  if (!visible) {
    return null;
  }

  const clampedRatio = Math.max(0.3, Math.min(0.95, maxHeightRatio));
  const maxHeightPercent = `${Math.round(clampedRatio * 100)}%` as `${number}%`;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <Animated.View
        style={[styles.backdropRoot, { opacity: fadeAnim }]}
        testID={testID}
      >
        <Pressable
          testID={`${testID}-backdrop`}
          accessibilityRole="button"
          accessibilityLabel="Close sheet"
          onPress={onClose}
          style={styles.backdropDismissArea}
        />

        <Animated.View
          style={[
            styles.sheetContainer,
            {
              maxHeight: maxHeightPercent,
              transform: [{ translateY: slideAnim }],
            },
          ]}
        >
          {/* Hextech Gold Accent Top Edge */}
          <View style={styles.goldHighlightBar} />

          {/* Grab Handle */}
          <View style={styles.handleRow}>
            <View style={styles.handlePill} />
          </View>

          {/* Header */}
          <View style={styles.header}>
            <View style={styles.titleBlock}>
              <Text style={styles.title} numberOfLines={1}>
                {title}
              </Text>
              {subtitle ? (
                <Text style={styles.subtitle} numberOfLines={2}>
                  {subtitle}
                </Text>
              ) : null}
            </View>

            <Pressable
              testID={`${testID}-close`}
              accessibilityRole="button"
              accessibilityLabel={`Close ${title}`}
              onPress={onClose}
              style={({ pressed }: { pressed: boolean }) => [
                styles.closeButton,
                pressed && styles.closeButtonPressed,
              ]}
            >
              <X size={20} color={HEXTECH.goldLight} />
            </Pressable>
          </View>

          {/* Content */}
          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdropRoot: {
    flex: 1,
    backgroundColor: HEXTECH.overlay,
    justifyContent: "flex-end",
  },
  backdropDismissArea: {
    flex: 1,
  },
  sheetContainer: {
    backgroundColor: HEXTECH.surface,
    borderTopLeftRadius: RADIUS.lg,
    borderTopRightRadius: RADIUS.lg,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: HEXTECH.borderGold,
    overflow: "hidden",
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
  },
  goldHighlightBar: {
    height: 3,
    backgroundColor: HEXTECH.gold,
    width: "100%",
  },
  handleRow: {
    alignItems: "center",
    paddingTop: 8,
    paddingBottom: 2,
  },
  handlePill: {
    width: 40,
    height: 4,
    borderRadius: RADIUS.pill,
    backgroundColor: HEXTECH.borderGold,
    opacity: 0.85,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: HEXTECH.border,
    gap: 12,
  },
  titleBlock: {
    flex: 1,
  },
  title: {
    color: HEXTECH.goldLight,
    fontSize: 18,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  subtitle: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    marginTop: 2,
  },
  closeButton: {
    minWidth: TOUCH_TARGET.min,
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    alignItems: "center",
    justifyContent: "center",
  },
  closeButtonPressed: {
    backgroundColor: HEXTECH.surfaceHover,
    borderColor: HEXTECH.gold,
  },
  body: {
    flexGrow: 0,
  },
  bodyContent: {
    padding: 16,
    paddingBottom: 28,
  },
});
