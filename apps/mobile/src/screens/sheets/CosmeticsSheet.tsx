import React, { useCallback, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Check, Eye, Plus, Smile, Trash2 } from "lucide-react";
import type { EmoteItem, EmoteWheelSlot } from "@riftlink/shared";
import { BottomSheet } from "../../components/BottomSheet";
import { CdnImage } from "../../components/CdnImage";
import { useAssetsStore } from "../../state/assets-store";
import { useRiftStore } from "../../state/store";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../../theme/hextech";

export interface CosmeticsSheetProps {
  visible: boolean;
  onClose: () => void;
  currentWardSkinId: number;
}

type CosmeticsTab = "wards" | "emotes";

const WHEEL_GRID_ROWS: ReadonlyArray<ReadonlyArray<EmoteWheelSlot>> = [
  ["TOP_LEFT", "TOP", "TOP_RIGHT"],
  ["LEFT", "CENTER", "RIGHT"],
  ["BOTTOM_LEFT", "BOTTOM", "BOTTOM_RIGHT"],
];

const REACTION_SLOTS: ReadonlyArray<EmoteWheelSlot> = [
  "START",
  "FIRST_BLOOD",
  "ACE",
  "VICTORY",
];

const SLOT_LABELS: Record<EmoteWheelSlot, string> = {
  CENTER: "Center",
  TOP: "Top",
  TOP_RIGHT: "Top Right",
  RIGHT: "Right",
  BOTTOM_RIGHT: "Bot Right",
  BOTTOM: "Bottom",
  BOTTOM_LEFT: "Bot Left",
  LEFT: "Left",
  TOP_LEFT: "Top Left",
  START: "Start",
  FIRST_BLOOD: "First Blood",
  ACE: "Ace",
  VICTORY: "Victory",
};

export const CosmeticsSheet: React.FC<CosmeticsSheetProps> = ({
  visible,
  onClose,
  currentWardSkinId,
}) => {
  const service = useAssetsStore((s) => s.service);
  const ownedWardSkins = useRiftStore((s) => s.ownedWardSkins);
  const equippedWardSkinId = useRiftStore((s) => s.equippedWardSkinId);
  const ownedEmotes = useRiftStore((s) => s.ownedEmotes);
  const emoteWheel = useRiftStore((s) => s.emoteWheel);
  const setWardSkin = useRiftStore((s) => s.setWardSkin);
  const setEmoteWheel = useRiftStore((s) => s.setEmoteWheel);

  const [activeTab, setActiveTab] = useState<CosmeticsTab>("wards");
  const [activeEmoteSlot, setActiveEmoteSlot] =
    useState<EmoteWheelSlot>("CENTER");
  const [updating, setUpdating] = useState(false);

  const activeWardSkinId = equippedWardSkinId || currentWardSkinId;

  const emotesById = useMemo(() => {
    const map = new Map<number, EmoteItem>();
    for (const emote of ownedEmotes) {
      map.set(emote.id, emote);
    }
    return map;
  }, [ownedEmotes]);

  const activeSlotEmoteId = emoteWheel[activeEmoteSlot] ?? null;
  const activeSlotEmote =
    activeSlotEmoteId !== null ? emotesById.get(activeSlotEmoteId) : undefined;

  const handleSelectWard = useCallback(
    async (wardSkinId: number) => {
      if (updating) return;
      setUpdating(true);
      try {
        await setWardSkin(wardSkinId);
      } finally {
        setUpdating(false);
      }
    },
    [updating, setWardSkin]
  );

  const handleAssignEmote = useCallback(
    async (emoteId: number | null) => {
      if (updating) return;
      setUpdating(true);
      try {
        const updatedSlots: Record<EmoteWheelSlot, number | null> = {
          ...emoteWheel,
          [activeEmoteSlot]: emoteId,
        };
        await setEmoteWheel(updatedSlots);
      } finally {
        setUpdating(false);
      }
    },
    [updating, emoteWheel, activeEmoteSlot, setEmoteWheel]
  );

  const renderEmoteSlotCell = (slot: EmoteWheelSlot, isReaction = false) => {
    const emoteId = emoteWheel[slot] ?? null;
    const emoteMeta = emoteId !== null ? emotesById.get(emoteId) : undefined;
    const isSelected = activeEmoteSlot === slot;
    const isCenter = slot === "CENTER";

    return (
      <Pressable
        key={slot}
        testID={`emote-slot-${slot}`}
        accessibilityRole="button"
        accessibilityLabel={`${SLOT_LABELS[slot]} emote slot${emoteMeta ? `, ${emoteMeta.name}` : ", empty"}`}
        accessibilityState={{ selected: isSelected }}
        onPress={() => setActiveEmoteSlot(slot)}
        style={({ pressed }: { pressed: boolean }) => [
          isReaction ? styles.reactionSlotCell : styles.wheelSlotCell,
          isCenter && styles.wheelCenterCell,
          isSelected && styles.slotCellSelected,
          pressed && styles.pressed,
        ]}
      >
        {emoteId !== null ? (
          <CdnImage
            source={service.getEmoteIconUrl(emoteId, emoteMeta?.inventoryIcon)}
            size={isReaction ? 34 : 40}
            borderRadius={isReaction ? 17 : 20}
            resizeMode="contain"
            alt={emoteMeta?.name ?? `Emote ${emoteId}`}
          />
        ) : (
          <View style={styles.emptySlotIcon}>
            <Plus size={16} color={HEXTECH.textMuted} />
          </View>
        )}
        <Text
          style={[
            styles.slotCellLabel,
            isSelected && styles.slotCellLabelSelected,
          ]}
          numberOfLines={1}
        >
          {SLOT_LABELS[slot]}
        </Text>
      </Pressable>
    );
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Ward Skins & Emotes"
      subtitle={
        activeTab === "wards"
          ? `${ownedWardSkins.length} Owned Ward Skins`
          : `Editing ${SLOT_LABELS[activeEmoteSlot]} • ${ownedEmotes.length} Owned Emotes`
      }
      maxHeightRatio={0.88}
      testID="cosmetics-sheet"
    >
      {/* Sub-Tabs */}
      <View style={styles.subTabBar}>
        <Pressable
          testID="cosmetics-tab-wards"
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === "wards" }}
          onPress={() => setActiveTab("wards")}
          style={({ pressed }: { pressed: boolean }) => [
            styles.subTabBtn,
            activeTab === "wards" && styles.subTabBtnActive,
            pressed && styles.pressed,
          ]}
        >
          <Eye
            size={15}
            color={activeTab === "wards" ? HEXTECH.goldLight : HEXTECH.textSecondary}
          />
          <Text
            style={[
              styles.subTabLabel,
              activeTab === "wards" && styles.subTabLabelActive,
            ]}
          >
            Ward Skins
          </Text>
        </Pressable>

        <Pressable
          testID="cosmetics-tab-emotes"
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === "emotes" }}
          onPress={() => setActiveTab("emotes")}
          style={({ pressed }: { pressed: boolean }) => [
            styles.subTabBtn,
            activeTab === "emotes" && styles.subTabBtnActive,
            pressed && styles.pressed,
          ]}
        >
          <Smile
            size={15}
            color={activeTab === "emotes" ? HEXTECH.goldLight : HEXTECH.textSecondary}
          />
          <Text
            style={[
              styles.subTabLabel,
              activeTab === "emotes" && styles.subTabLabelActive,
            ]}
          >
            Emote Wheel
          </Text>
        </Pressable>
      </View>

      {/* TAB 1: WARD SKINS */}
      {activeTab === "wards" ? (
        ownedWardSkins.length === 0 ? (
          <View style={styles.emptyCard} testID="wards-empty-state">
            <Eye size={28} color={HEXTECH.goldMuted} />
            <Text style={styles.emptyTitle}>No Ward Skins Loaded</Text>
            <Text style={styles.emptyBody}>
              Connect to your League client to view and equip your owned ward
              skins.
            </Text>
          </View>
        ) : (
          <View style={styles.wardGrid}>
            {ownedWardSkins.map((ward) => {
              const isEquipped = ward.id === activeWardSkinId;
              return (
                <Pressable
                  key={ward.id}
                  testID={`ward-skin-${ward.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${ward.name}${isEquipped ? ", Equipped" : ""}`}
                  accessibilityState={{ selected: isEquipped }}
                  disabled={updating}
                  onPress={() => handleSelectWard(ward.id)}
                  style={({ pressed }: { pressed: boolean }) => [
                    styles.wardCard,
                    isEquipped && styles.wardCardEquipped,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.wardImageWrap}>
                    <CdnImage
                      source={service.getWardSkinIconUrl(
                        ward.id,
                        ward.wardImagePath
                      )}
                      size={64}
                      borderRadius={RADIUS.sm}
                      resizeMode="contain"
                      alt={ward.name}
                    />
                    {isEquipped ? (
                      <View style={styles.equippedCheck}>
                        <Check size={12} color={HEXTECH.bg} />
                      </View>
                    ) : null}
                  </View>

                  <Text
                    style={[
                      styles.wardName,
                      isEquipped && styles.wardNameEquipped,
                    ]}
                    numberOfLines={2}
                  >
                    {ward.name}
                  </Text>

                  {isEquipped ? (
                    <View style={styles.equippedPill}>
                      <Text style={styles.equippedPillText}>EQUIPPED</Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        )
      ) : (
        /* TAB 2: EMOTE WHEEL */
        <View style={styles.emotesStack}>
          {/* 9-Slot Radial Compass Wheel */}
          <View style={styles.wheelCard}>
            <Text style={styles.sectionLabel}>EMOTE WHEEL (9 SLOTS)</Text>
            <View style={styles.wheelBezel}>
              {WHEEL_GRID_ROWS.map((row, rIdx) => (
                <View key={`wheel-row-${rIdx}`} style={styles.wheelRow}>
                  {row.map((slot) => renderEmoteSlotCell(slot, false))}
                </View>
              ))}
            </View>
          </View>

          {/* 4 Auto-Reaction Slots */}
          <View style={styles.reactionsCard}>
            <Text style={styles.sectionLabel}>REACTION SLOTS</Text>
            <View style={styles.reactionsRow}>
              {REACTION_SLOTS.map((slot) => renderEmoteSlotCell(slot, true))}
            </View>
          </View>

          {/* Active Slot Controls + Clear Slot */}
          <View style={styles.activeSlotBar}>
            <View style={styles.activeSlotInfo}>
              <Text style={styles.activeSlotTitle}>
                Slot: {SLOT_LABELS[activeEmoteSlot]}
              </Text>
              <Text style={styles.activeSlotValue} numberOfLines={1}>
                {activeSlotEmote
                  ? activeSlotEmote.name
                  : activeSlotEmoteId !== null
                    ? `Emote #${activeSlotEmoteId}`
                    : "Empty Slot — Tap an emote below"}
              </Text>
            </View>

            <Pressable
              testID="clear-emote-slot-btn"
              accessibilityRole="button"
              accessibilityLabel={`Clear ${SLOT_LABELS[activeEmoteSlot]} slot`}
              disabled={updating || activeSlotEmoteId === null}
              onPress={() => handleAssignEmote(null)}
              style={({ pressed }: { pressed: boolean }) => [
                styles.clearSlotBtn,
                activeSlotEmoteId === null && styles.clearSlotBtnDisabled,
                pressed && styles.pressed,
              ]}
            >
              <Trash2 size={14} color={HEXTECH.crimson} />
              <Text style={styles.clearSlotBtnText}>Clear Slot</Text>
            </Pressable>
          </View>

          {/* Owned Emotes Picker Grid */}
          <View>
            <Text style={styles.sectionLabel}>
              OWNED EMOTES ({ownedEmotes.length})
            </Text>

            {ownedEmotes.length === 0 ? (
              <View style={styles.emptyCard} testID="emotes-empty-state">
                <Smile size={26} color={HEXTECH.goldMuted} />
                <Text style={styles.emptyTitle}>No Owned Emotes Loaded</Text>
                <Text style={styles.emptyBody}>
                  Your owned emotes will appear here once synced from the League
                  client.
                </Text>
              </View>
            ) : (
              <View style={styles.emotePickerGrid}>
                {ownedEmotes.map((emote) => {
                  const isInActiveSlot = activeSlotEmoteId === emote.id;
                  const isUsedElsewhere =
                    !isInActiveSlot &&
                    Object.values(emoteWheel).includes(emote.id);

                  return (
                    <Pressable
                      key={emote.id}
                      testID={`emote-option-${emote.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Equip ${emote.name} into ${SLOT_LABELS[activeEmoteSlot]}`}
                      accessibilityState={{ selected: isInActiveSlot }}
                      disabled={updating}
                      onPress={() => handleAssignEmote(emote.id)}
                      style={({ pressed }: { pressed: boolean }) => [
                        styles.emoteOptionCard,
                        isInActiveSlot && styles.emoteOptionActive,
                        isUsedElsewhere && styles.emoteOptionUsed,
                        pressed && styles.pressed,
                      ]}
                    >
                      <CdnImage
                        source={service.getEmoteIconUrl(
                          emote.id,
                          emote.inventoryIcon
                        )}
                        size={48}
                        borderRadius={RADIUS.sm}
                        resizeMode="contain"
                        alt={emote.name}
                      />
                      <Text style={styles.emoteOptionName} numberOfLines={1}>
                        {emote.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        </View>
      )}
    </BottomSheet>
  );
};

export default CosmeticsSheet;

const styles = StyleSheet.create({
  subTabBar: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 14,
  },
  subTabBtn: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1.5,
    borderColor: HEXTECH.border,
    paddingHorizontal: 10,
  },
  subTabBtnActive: {
    borderColor: HEXTECH.gold,
    backgroundColor: HEXTECH.surfaceHover,
  },
  subTabLabel: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    fontWeight: "700",
  },
  subTabLabelActive: {
    color: HEXTECH.goldLight,
  },
  sectionLabel: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.9,
    marginBottom: 8,
  },
  emptyCard: {
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    gap: 8,
  },
  emptyTitle: {
    color: HEXTECH.goldLight,
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
  },
  emptyBody: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    textAlign: "center",
    lineHeight: 18,
  },
  wardGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  wardCard: {
    width: "30.8%",
    minWidth: 96,
    flexGrow: 1,
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1.5,
    borderColor: HEXTECH.border,
    gap: 8,
  },
  wardCardEquipped: {
    borderColor: HEXTECH.gold,
    backgroundColor: "rgba(200, 170, 110, 0.14)",
  },
  wardImageWrap: {
    position: "relative",
    width: 64,
    height: 64,
    alignItems: "center",
    justifyContent: "center",
  },
  equippedCheck: {
    position: "absolute",
    top: -4,
    right: -4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: HEXTECH.gold,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: HEXTECH.surface,
  },
  wardName: {
    color: HEXTECH.text,
    fontSize: 12,
    fontWeight: "600",
    textAlign: "center",
  },
  wardNameEquipped: {
    color: HEXTECH.goldLight,
    fontWeight: "700",
  },
  equippedPill: {
    backgroundColor: HEXTECH.gold,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  equippedPillText: {
    color: HEXTECH.bg,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  emotesStack: {
    gap: 14,
  },
  wheelCard: {
    backgroundColor: HEXTECH.surfaceElevated,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    padding: 12,
  },
  wheelBezel: {
    gap: 8,
    padding: 8,
    borderRadius: RADIUS.lg,
    backgroundColor: HEXTECH.bg,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
  },
  wheelRow: {
    flexDirection: "row",
    gap: 8,
  },
  wheelSlotCell: {
    flex: 1,
    minHeight: 74,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surface,
    borderWidth: 1.5,
    borderColor: HEXTECH.border,
    gap: 4,
  },
  wheelCenterCell: {
    borderColor: HEXTECH.borderGold,
    backgroundColor: HEXTECH.surfaceElevated,
  },
  reactionsCard: {
    backgroundColor: HEXTECH.surfaceElevated,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    padding: 12,
  },
  reactionsRow: {
    flexDirection: "row",
    gap: 8,
  },
  reactionSlotCell: {
    flex: 1,
    minHeight: 68,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.bg,
    borderWidth: 1.5,
    borderColor: HEXTECH.border,
    gap: 4,
  },
  slotCellSelected: {
    borderColor: HEXTECH.gold,
    backgroundColor: "rgba(200, 170, 110, 0.18)",
  },
  emptySlotIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
  },
  slotCellLabel: {
    color: HEXTECH.textSecondary,
    fontSize: 10,
    fontWeight: "700",
    textAlign: "center",
  },
  slotCellLabelSelected: {
    color: HEXTECH.goldLight,
  },
  activeSlotBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    padding: 12,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
  },
  activeSlotInfo: {
    flex: 1,
    minWidth: 0,
  },
  activeSlotTitle: {
    color: HEXTECH.gold,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.4,
  },
  activeSlotValue: {
    color: HEXTECH.goldLight,
    fontSize: 13,
    fontWeight: "600",
    marginTop: 2,
  },
  clearSlotBtn: {
    minHeight: TOUCH_TARGET.min,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: RADIUS.md,
    backgroundColor: "rgba(232, 64, 87, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(232, 64, 87, 0.45)",
  },
  clearSlotBtnDisabled: {
    opacity: 0.4,
  },
  clearSlotBtnText: {
    color: HEXTECH.crimson,
    fontSize: 12,
    fontWeight: "700",
  },
  emotePickerGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  emoteOptionCard: {
    width: "23%",
    minWidth: 74,
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1.5,
    borderColor: HEXTECH.border,
    gap: 6,
  },
  emoteOptionActive: {
    borderColor: HEXTECH.gold,
    backgroundColor: "rgba(200, 170, 110, 0.18)",
  },
  emoteOptionUsed: {
    borderColor: HEXTECH.cyanDark,
  },
  emoteOptionName: {
    color: HEXTECH.text,
    fontSize: 10,
    fontWeight: "600",
    textAlign: "center",
  },
  pressed: {
    opacity: 0.82,
  },
});
