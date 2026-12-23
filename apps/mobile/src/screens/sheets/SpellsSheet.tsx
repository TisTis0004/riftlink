import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ArrowLeftRight, Check, Clock } from "lucide-react";
import type { SummonerSpellMetadata } from "@riftlink/shared";
import { BottomSheet } from "../../components/BottomSheet";
import { CdnImage } from "../../components/CdnImage";
import { useAssetsStore } from "../../state/assets-store";
import { useRiftStore } from "../../state/store";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../../theme/hextech";

export interface SpellsSheetProps {
  visible: boolean;
  onClose: () => void;
  currentSpell1Id: number;
  currentSpell2Id: number;
  gameMode?: string;
}

type ActiveSpellSlot = "D" | "F";

export const SpellsSheet: React.FC<SpellsSheetProps> = ({
  visible,
  onClose,
  currentSpell1Id,
  currentSpell2Id,
  gameMode,
}) => {
  const service = useAssetsStore((s) => s.service);
  const assetsVersion = useAssetsStore((s) => s.version);
  const updateMySelection = useRiftStore((s) => s.updateMySelection);

  const [activeSlot, setActiveSlot] = useState<ActiveSpellSlot>("D");
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    if (visible) {
      setActiveSlot("D");
    }
  }, [visible]);

  const spells = useMemo<SummonerSpellMetadata[]>(
    () => service.getAllSummonerSpells(gameMode),
    [service, gameMode, assetsVersion]
  );

  const spell1Meta = useMemo(
    () => service.getSummonerSpell(currentSpell1Id),
    [service, currentSpell1Id, assetsVersion]
  );

  const spell2Meta = useMemo(
    () => service.getSummonerSpell(currentSpell2Id),
    [service, currentSpell2Id, assetsVersion]
  );

  const activeSpellMeta = activeSlot === "D" ? spell1Meta : spell2Meta;

  const handleSwapDF = useCallback(async () => {
    if (updating) return;
    setUpdating(true);
    try {
      await updateMySelection({
        spell1Id: currentSpell2Id,
        spell2Id: currentSpell1Id,
      });
    } finally {
      setUpdating(false);
    }
  }, [updating, updateMySelection, currentSpell1Id, currentSpell2Id]);

  const handleSelectSpell = useCallback(
    async (spellId: number) => {
      if (updating) return;

      let nextSpell1Id = currentSpell1Id;
      let nextSpell2Id = currentSpell2Id;

      if (activeSlot === "D") {
        if (spellId === currentSpell1Id) {
          return;
        }
        if (spellId === currentSpell2Id) {
          // Auto-swap D and F just like the Riot client
          nextSpell1Id = currentSpell2Id;
          nextSpell2Id = currentSpell1Id;
        } else {
          nextSpell1Id = spellId;
        }
      } else {
        if (spellId === currentSpell2Id) {
          return;
        }
        if (spellId === currentSpell1Id) {
          // Auto-swap D and F just like the Riot client
          nextSpell1Id = currentSpell2Id;
          nextSpell2Id = currentSpell1Id;
        } else {
          nextSpell2Id = spellId;
        }
      }

      setUpdating(true);
      try {
        await updateMySelection({
          spell1Id: nextSpell1Id,
          spell2Id: nextSpell2Id,
        });
      } finally {
        setUpdating(false);
      }
    },
    [updating, activeSlot, currentSpell1Id, currentSpell2Id, updateMySelection]
  );

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Summoner Spells"
      subtitle={
        gameMode
          ? `Assigning Slot ${activeSlot} • ${gameMode}`
          : `Tap a slot, then pick a spell`
      }
      testID="spells-sheet"
    >
      {/* Top Active Slot Tabs + Swap D <-> F */}
      <View style={styles.topBar}>
        <Pressable
          testID="spell-slot-d"
          accessibilityRole="button"
          accessibilityLabel="Select Spell D slot"
          accessibilityState={{ selected: activeSlot === "D" }}
          onPress={() => setActiveSlot("D")}
          style={({ pressed }: { pressed: boolean }) => [
            styles.slotTab,
            activeSlot === "D" && styles.slotTabActive,
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.slotBadge}>
            <Text style={styles.slotBadgeText}>D</Text>
          </View>
          <CdnImage
            source={service.getSummonerSpellIconUrl(currentSpell1Id)}
            size={40}
            borderRadius={RADIUS.sm}
            alt={spell1Meta?.name ?? "Spell D"}
          />
          <View style={styles.slotInfo}>
            <Text style={styles.slotCaption}>SLOT D</Text>
            <Text style={styles.slotName} numberOfLines={1}>
              {spell1Meta?.name ?? "Select"}
            </Text>
          </View>
        </Pressable>

        <Pressable
          testID="swap-spells-df-btn"
          accessibilityRole="button"
          accessibilityLabel="Swap D and F summoner spells"
          disabled={updating}
          onPress={handleSwapDF}
          style={({ pressed }: { pressed: boolean }) => [
            styles.swapButton,
            pressed && styles.swapButtonPressed,
            updating && styles.disabled,
          ]}
        >
          <ArrowLeftRight size={18} color={HEXTECH.bg} />
          <Text style={styles.swapButtonText}>Swap D ↔ F</Text>
        </Pressable>

        <Pressable
          testID="spell-slot-f"
          accessibilityRole="button"
          accessibilityLabel="Select Spell F slot"
          accessibilityState={{ selected: activeSlot === "F" }}
          onPress={() => setActiveSlot("F")}
          style={({ pressed }: { pressed: boolean }) => [
            styles.slotTab,
            activeSlot === "F" && styles.slotTabActive,
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.slotBadge}>
            <Text style={styles.slotBadgeText}>F</Text>
          </View>
          <CdnImage
            source={service.getSummonerSpellIconUrl(currentSpell2Id)}
            size={40}
            borderRadius={RADIUS.sm}
            alt={spell2Meta?.name ?? "Spell F"}
          />
          <View style={styles.slotInfo}>
            <Text style={styles.slotCaption}>SLOT F</Text>
            <Text style={styles.slotName} numberOfLines={1}>
              {spell2Meta?.name ?? "Select"}
            </Text>
          </View>
        </Pressable>
      </View>

      {/* Active Spell Description Preview */}
      {activeSpellMeta ? (
        <View style={styles.descriptionCard}>
          <View style={styles.descriptionHeader}>
            <Text style={styles.descriptionTitle}>
              {activeSlot}: {activeSpellMeta.name}
            </Text>
            <View style={styles.cooldownInline}>
              <Clock size={12} color={HEXTECH.cyan} />
              <Text style={styles.cooldownInlineText}>
                {activeSpellMeta.cooldown}s CD
              </Text>
            </View>
          </View>
          <Text style={styles.descriptionBody} numberOfLines={3}>
            {activeSpellMeta.description}
          </Text>
        </View>
      ) : null}

      {/* Summoner Spells Grid */}
      <Text style={styles.sectionLabel}>
        AVAILABLE SPELLS ({spells.length}) — ASSIGNING TO {activeSlot}
      </Text>

      <View style={styles.spellGrid}>
        {spells.map((spell) => {
          const isD = spell.id === currentSpell1Id;
          const isF = spell.id === currentSpell2Id;
          const isEquippedInActive =
            (activeSlot === "D" && isD) || (activeSlot === "F" && isF);
          const isEquippedInOther =
            (activeSlot === "D" && isF) || (activeSlot === "F" && isD);

          return (
            <Pressable
              key={spell.id}
              testID={`spell-option-${spell.id}`}
              accessibilityRole="button"
              accessibilityLabel={`${spell.name}, ${spell.cooldown} seconds cooldown`}
              accessibilityState={{ selected: isEquippedInActive }}
              disabled={updating}
              onPress={() => handleSelectSpell(spell.id)}
              style={({ pressed }: { pressed: boolean }) => [
                styles.spellCard,
                isEquippedInActive && styles.spellCardActive,
                isEquippedInOther && styles.spellCardOther,
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.spellIconWrap}>
                <CdnImage
                  source={service.getSummonerSpellIconUrl(spell.id)}
                  size={48}
                  borderRadius={RADIUS.sm}
                  alt={spell.name}
                />

                {isD || isF ? (
                  <View
                    style={[
                      styles.assignedKeyBadge,
                      isEquippedInActive
                        ? styles.assignedKeyBadgeGold
                        : styles.assignedKeyBadgeCyan,
                    ]}
                  >
                    <Text style={styles.assignedKeyText}>
                      {isD ? "D" : "F"}
                    </Text>
                  </View>
                ) : null}

                {isEquippedInActive ? (
                  <View style={styles.checkCorner}>
                    <Check size={11} color={HEXTECH.bg} />
                  </View>
                ) : null}
              </View>

              <Text style={styles.spellName} numberOfLines={1}>
                {spell.name}
              </Text>

              <View style={styles.cooldownBadge}>
                <Text style={styles.cooldownBadgeText}>{spell.cooldown}s</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </BottomSheet>
  );
};

export default SpellsSheet;

const styles = StyleSheet.create({
  topBar: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 8,
    marginBottom: 14,
  },
  slotTab: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: TOUCH_TARGET.cta,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1.5,
    borderColor: HEXTECH.border,
  },
  slotTabActive: {
    borderColor: HEXTECH.gold,
    backgroundColor: HEXTECH.surfaceHover,
  },
  slotBadge: {
    position: "absolute",
    top: -6,
    left: 8,
    backgroundColor: HEXTECH.gold,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: RADIUS.sm,
    zIndex: 2,
  },
  slotBadgeText: {
    color: HEXTECH.bg,
    fontSize: 10,
    fontWeight: "800",
  },
  slotInfo: {
    flex: 1,
    minWidth: 0,
  },
  slotCaption: {
    color: HEXTECH.textMuted,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.6,
  },
  slotName: {
    color: HEXTECH.goldLight,
    fontSize: 13,
    fontWeight: "700",
    marginTop: 1,
  },
  swapButton: {
    minWidth: 88,
    minHeight: TOUCH_TARGET.cta,
    paddingHorizontal: 10,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.cyan,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  swapButtonPressed: {
    opacity: 0.85,
  },
  swapButtonText: {
    color: HEXTECH.bg,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  descriptionCard: {
    backgroundColor: HEXTECH.surfaceElevated,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    padding: 12,
    marginBottom: 14,
  },
  descriptionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  descriptionTitle: {
    color: HEXTECH.goldLight,
    fontSize: 14,
    fontWeight: "700",
  },
  cooldownInline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  cooldownInlineText: {
    color: HEXTECH.cyan,
    fontSize: 12,
    fontWeight: "700",
  },
  descriptionBody: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  sectionLabel: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.9,
    marginBottom: 10,
  },
  spellGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  spellCard: {
    width: "30.8%",
    minWidth: 96,
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1.5,
    borderColor: HEXTECH.border,
    minHeight: 112,
    gap: 6,
  },
  spellCardActive: {
    borderColor: HEXTECH.gold,
    backgroundColor: "rgba(200, 170, 110, 0.14)",
  },
  spellCardOther: {
    borderColor: HEXTECH.cyan,
    backgroundColor: "rgba(10, 200, 185, 0.10)",
  },
  spellIconWrap: {
    position: "relative",
    width: 48,
    height: 48,
  },
  assignedKeyBadge: {
    position: "absolute",
    top: -6,
    left: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: HEXTECH.surface,
  },
  assignedKeyBadgeGold: {
    backgroundColor: HEXTECH.gold,
  },
  assignedKeyBadgeCyan: {
    backgroundColor: HEXTECH.cyan,
  },
  assignedKeyText: {
    color: HEXTECH.bg,
    fontSize: 11,
    fontWeight: "900",
  },
  checkCorner: {
    position: "absolute",
    bottom: -4,
    right: -4,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: HEXTECH.gold,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: HEXTECH.surface,
  },
  spellName: {
    color: HEXTECH.text,
    fontSize: 13,
    fontWeight: "700",
    textAlign: "center",
  },
  cooldownBadge: {
    backgroundColor: HEXTECH.bg,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  cooldownBadgeText: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "700",
  },
  pressed: {
    opacity: 0.8,
  },
  disabled: {
    opacity: 0.5,
  },
});
