import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Check, Lock, Palette, Sparkles } from "lucide-react";
import type { ChromaItem, SkinCarouselItem } from "@riftlink/shared";
import { BottomSheet } from "../../components/BottomSheet";
import { CdnImage } from "../../components/CdnImage";
import { useAssetsStore } from "../../state/assets-store";
import { useRiftStore } from "../../state/store";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../../theme/hextech";

export interface SkinsSheetProps {
  visible: boolean;
  onClose: () => void;
  currentSkinId: number;
  championId?: number;
}

function isOwnedCosmetic(item: {
  unlocked: boolean;
  ownership: { owned: boolean };
}): boolean {
  return Boolean(item.unlocked || item.ownership?.owned);
}

function findParentSkinForId(
  skins: readonly SkinCarouselItem[],
  skinOrChromaId: number
): SkinCarouselItem | undefined {
  return skins.find(
    (skin) =>
      skin.id === skinOrChromaId ||
      skin.childSkins.some((chroma) => chroma.id === skinOrChromaId)
  );
}

export const SkinsSheet: React.FC<SkinsSheetProps> = ({
  visible,
  onClose,
  currentSkinId,
  championId,
}) => {
  const service = useAssetsStore((s) => s.service);
  const assetsVersion = useAssetsStore((s) => s.version);
  const skinCarousel = useRiftStore((s) => s.skinCarousel);
  const updateMySelection = useRiftStore((s) => s.updateMySelection);

  const [focusedSkinId, setFocusedSkinId] = useState<number | null>(null);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const matched = findParentSkinForId(skinCarousel, currentSkinId);
    setFocusedSkinId(matched?.id ?? skinCarousel[0]?.id ?? null);
  }, [visible, currentSkinId, skinCarousel]);

  const championMeta = useMemo(
    () =>
      championId && championId > 0 ? service.getChampion(championId) : undefined,
    [service, championId, assetsVersion]
  );

  const focusedSkin = useMemo<SkinCarouselItem | undefined>(() => {
    if (skinCarousel.length === 0) return undefined;
    if (focusedSkinId !== null) {
      const byFocused = skinCarousel.find((s) => s.id === focusedSkinId);
      if (byFocused) return byFocused;
    }
    return findParentSkinForId(skinCarousel, currentSkinId) ?? skinCarousel[0];
  }, [skinCarousel, focusedSkinId, currentSkinId]);

  const activeChroma = useMemo<ChromaItem | undefined>(() => {
    if (!focusedSkin) return undefined;
    return focusedSkin.childSkins.find((c) => c.id === currentSkinId);
  }, [focusedSkin, currentSkinId]);

  const ownedCount = useMemo(
    () => skinCarousel.filter((s) => isOwnedCosmetic(s)).length,
    [skinCarousel]
  );

  const handleSelectSkin = useCallback(
    async (skin: SkinCarouselItem) => {
      if (!isOwnedCosmetic(skin) || updating) return;
      setFocusedSkinId(skin.id);
      if (skin.id === currentSkinId) return;
      setUpdating(true);
      try {
        await updateMySelection({ selectedSkinId: skin.id });
      } finally {
        setUpdating(false);
      }
    },
    [updating, currentSkinId, updateMySelection]
  );

  const handleSelectChroma = useCallback(
    async (chroma: ChromaItem) => {
      if (!isOwnedCosmetic(chroma) || updating) return;
      if (chroma.id === currentSkinId) return;
      setUpdating(true);
      try {
        await updateMySelection({ selectedSkinId: chroma.id });
      } finally {
        setUpdating(false);
      }
    },
    [updating, currentSkinId, updateMySelection]
  );

  const subtitle =
    skinCarousel.length > 0
      ? `${championMeta?.name ?? "Champion"} • ${ownedCount}/${skinCarousel.length} Owned`
      : championMeta?.name ?? "Select a champion to customize skins";

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Skins & Chromas"
      subtitle={subtitle}
      maxHeightRatio={0.86}
      testID="skins-sheet"
    >
      {skinCarousel.length === 0 ? (
        <View style={styles.emptyCard} testID="skins-empty-state">
          <Sparkles size={30} color={HEXTECH.goldMuted} />
          <Text style={styles.emptyTitle}>
            {!championId || championId <= 0
              ? "No Champion Selected Yet"
              : "No Skins Available"}
          </Text>
          <Text style={styles.emptyBody}>
            {!championId || championId <= 0
              ? "Hover or lock in a champion in Champion Select to browse and equip your skins and chromas."
              : "Skin carousel data has not arrived from the League client yet."}
          </Text>
        </View>
      ) : (
        <View style={styles.stack}>
          {/* Splash Art Horizontal Carousel */}
          <View>
            <Text style={styles.sectionLabel}>
              SPLASH ART CAROUSEL ({skinCarousel.length})
            </Text>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.carouselContent}
            >
              {skinCarousel.map((skin) => {
                const owned = isOwnedCosmetic(skin);
                const isEquippedDirect = skin.id === currentSkinId;
                const equippedChild = skin.childSkins.find(
                  (c) => c.id === currentSkinId
                );
                const isEquipped = isEquippedDirect || Boolean(equippedChild);
                const isFocused = focusedSkin?.id === skin.id;

                return (
                  <Pressable
                    key={skin.id}
                    testID={`skin-card-${skin.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={
                      owned
                        ? `${skin.name}, ${isEquipped ? "Equipped" : "Owned, tap to equip"}`
                        : `${skin.name}, Locked`
                    }
                    accessibilityState={{
                      disabled: !owned,
                      selected: isEquipped,
                    }}
                    disabled={!owned || updating}
                    onPress={() => handleSelectSkin(skin)}
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.skinCard,
                      isEquipped && styles.skinCardEquipped,
                      isFocused && !isEquipped && styles.skinCardFocused,
                      !owned && styles.skinCardLocked,
                      pressed && owned && styles.pressed,
                    ]}
                  >
                    {/* High-Res Splash Art */}
                    <View style={styles.splashWrap}>
                      <View style={!owned ? styles.lockedSplashDim : undefined}>
                        <CdnImage
                          source={service.getChampionSplashUrl(
                            skin.championId,
                            skin.id,
                            skin.splashPath
                          )}
                          width={272}
                          height={154}
                          resizeMode="cover"
                          alt={skin.name}
                        />
                      </View>

                      {/* Locked Overlay */}
                      {!owned ? (
                        <View style={styles.lockedOverlay}>
                          <View style={styles.lockIconCircle}>
                            <Lock size={22} color={HEXTECH.goldLight} />
                          </View>
                        </View>
                      ) : null}

                      {/* Chroma Count Pill */}
                      {skin.childSkins.length > 0 ? (
                        <View style={styles.chromaCountBadge}>
                          <Palette size={12} color={HEXTECH.goldLight} />
                          <Text style={styles.chromaCountText}>
                            {skin.childSkins.length} Chromas
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    {/* Card Footer: Skin Name & Ownership Badge */}
                    <View style={styles.skinFooter}>
                      <Text style={styles.skinName} numberOfLines={1}>
                        {skin.name}
                      </Text>

                      {owned ? (
                        isEquipped ? (
                          <View style={styles.badgeEquipped}>
                            <Check size={12} color={HEXTECH.bg} />
                            <Text style={styles.badgeEquippedText}>
                              {equippedChild
                                ? `EQUIPPED • ${equippedChild.name}`
                                : "EQUIPPED"}
                            </Text>
                          </View>
                        ) : (
                          <View style={styles.badgeOwned}>
                            <Text style={styles.badgeOwnedText}>
                              OWNED — TAP TO EQUIP
                            </Text>
                          </View>
                        )
                      ) : (
                        <View style={styles.badgeLocked}>
                          <Lock size={11} color={HEXTECH.textMuted} />
                          <Text style={styles.badgeLockedText}>LOCKED</Text>
                        </View>
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {/* Chroma Picker Strip for Focused/Active Skin */}
          {focusedSkin && focusedSkin.childSkins.length > 0 ? (
            <View style={styles.chromaSection} testID="chroma-picker-strip">
              <View style={styles.chromaHeader}>
                <View style={styles.chromaTitleRow}>
                  <Palette size={15} color={HEXTECH.gold} />
                  <Text style={styles.chromaTitle} numberOfLines={1}>
                    Chromas — {focusedSkin.name}
                  </Text>
                </View>
                <Text style={styles.chromaActiveName} numberOfLines={1}>
                  {activeChroma
                    ? activeChroma.name
                    : currentSkinId === focusedSkin.id
                      ? "Base Skin"
                      : `${focusedSkin.childSkins.length} styles`}
                </Text>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chromaStrip}
              >
                {/* Base Skin Swatch */}
                {(() => {
                  const baseOwned = isOwnedCosmetic(focusedSkin);
                  const isBaseEquipped = currentSkinId === focusedSkin.id;
                  return (
                    <Pressable
                      testID={`chroma-swatch-base-${focusedSkin.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={`${focusedSkin.name} Base Skin`}
                      accessibilityState={{
                        disabled: !baseOwned,
                        selected: isBaseEquipped,
                      }}
                      disabled={!baseOwned || updating}
                      onPress={() => handleSelectSkin(focusedSkin)}
                      style={({ pressed }: { pressed: boolean }) => [
                        styles.chromaCard,
                        isBaseEquipped && styles.chromaCardEquipped,
                        !baseOwned && styles.chromaCardLocked,
                        pressed && baseOwned && styles.pressed,
                      ]}
                    >
                      <View style={styles.chromaThumbWrap}>
                        <CdnImage
                          source={service.getChampionSplashUrl(
                            focusedSkin.championId,
                            focusedSkin.id,
                            focusedSkin.tilePath || focusedSkin.splashPath
                          )}
                          size={52}
                          borderRadius={RADIUS.sm}
                          resizeMode="cover"
                          alt={`${focusedSkin.name} Base`}
                        />
                        {!baseOwned ? (
                          <View style={styles.chromaLockOverlay}>
                            <Lock size={14} color={HEXTECH.goldLight} />
                          </View>
                        ) : null}
                      </View>

                      <View
                        style={[
                          styles.swatchCircle,
                          styles.baseSwatchCircle,
                          isBaseEquipped && styles.swatchCircleEquipped,
                        ]}
                      >
                        <Text style={styles.baseSwatchGlyph}>B</Text>
                      </View>

                      <Text style={styles.chromaName} numberOfLines={1}>
                        Base
                      </Text>
                    </Pressable>
                  );
                })()}

                {/* Child Chroma Swatches */}
                {focusedSkin.childSkins.map((chroma) => {
                  const chromaOwned = isOwnedCosmetic(chroma);
                  const isChromaEquipped = currentSkinId === chroma.id;
                  const primaryColor = chroma.colors[0] || HEXTECH.gold;
                  const secondaryColor =
                    chroma.colors.length >= 2 ? chroma.colors[1] : undefined;

                  return (
                    <Pressable
                      key={chroma.id}
                      testID={`chroma-swatch-${chroma.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={
                        chromaOwned
                          ? `Chroma ${chroma.name}`
                          : `Locked chroma ${chroma.name}`
                      }
                      accessibilityState={{
                        disabled: !chromaOwned,
                        selected: isChromaEquipped,
                      }}
                      disabled={!chromaOwned || updating}
                      onPress={() => handleSelectChroma(chroma)}
                      style={({ pressed }: { pressed: boolean }) => [
                        styles.chromaCard,
                        isChromaEquipped && styles.chromaCardEquipped,
                        !chromaOwned && styles.chromaCardLocked,
                        pressed && chromaOwned && styles.pressed,
                      ]}
                    >
                      <View style={styles.chromaThumbWrap}>
                        <View
                          style={!chromaOwned ? styles.lockedSplashDim : undefined}
                        >
                          <CdnImage
                            source={service.getChromaPreviewUrl(
                              focusedSkin.championId,
                              chroma.id,
                              chroma.chromaPath
                            )}
                            size={52}
                            borderRadius={RADIUS.sm}
                            resizeMode="contain"
                            alt={chroma.name}
                          />
                        </View>
                        {!chromaOwned ? (
                          <View style={styles.chromaLockOverlay}>
                            <Lock size={14} color={HEXTECH.goldLight} />
                          </View>
                        ) : null}
                      </View>

                      {/* Color Swatch Circle (Single or Split Dual-Color) */}
                      <View
                        style={[
                          styles.swatchCircle,
                          isChromaEquipped && styles.swatchCircleEquipped,
                          !chromaOwned && styles.swatchCircleLocked,
                        ]}
                      >
                        {secondaryColor ? (
                          <View style={styles.dualColorSplit}>
                            <View
                              style={[
                                styles.dualColorHalf,
                                { backgroundColor: primaryColor },
                              ]}
                            />
                            <View
                              style={[
                                styles.dualColorHalf,
                                { backgroundColor: secondaryColor },
                              ]}
                            />
                          </View>
                        ) : (
                          <View
                            style={[
                              styles.singleColorFill,
                              { backgroundColor: primaryColor },
                            ]}
                          />
                        )}
                      </View>

                      <Text style={styles.chromaName} numberOfLines={1}>
                        {chroma.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}
        </View>
      )}
    </BottomSheet>
  );
};

export default SkinsSheet;

const styles = StyleSheet.create({
  stack: {
    gap: 16,
  },
  sectionLabel: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.9,
    marginBottom: 10,
  },
  emptyCard: {
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    gap: 10,
  },
  emptyTitle: {
    color: HEXTECH.goldLight,
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
  },
  emptyBody: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    textAlign: "center",
    lineHeight: 19,
  },
  carouselContent: {
    gap: 12,
    paddingVertical: 2,
  },
  skinCard: {
    width: 276,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 2,
    borderColor: HEXTECH.border,
    overflow: "hidden",
  },
  skinCardEquipped: {
    borderColor: HEXTECH.gold,
    backgroundColor: HEXTECH.surfaceHover,
  },
  skinCardFocused: {
    borderColor: HEXTECH.cyan,
  },
  skinCardLocked: {
    borderColor: HEXTECH.border,
    backgroundColor: HEXTECH.bg,
  },
  splashWrap: {
    position: "relative",
    width: 272,
    height: 154,
    backgroundColor: HEXTECH.bg,
    overflow: "hidden",
  },
  lockedSplashDim: {
    opacity: 0.45,
  },
  lockedOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  lockIconCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "rgba(1, 10, 19, 0.78)",
    borderWidth: 1.5,
    borderColor: HEXTECH.borderGold,
    alignItems: "center",
    justifyContent: "center",
  },
  chromaCountBadge: {
    position: "absolute",
    top: 8,
    right: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(9, 20, 40, 0.88)",
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  chromaCountText: {
    color: HEXTECH.goldLight,
    fontSize: 10,
    fontWeight: "700",
  },
  skinFooter: {
    padding: 12,
    gap: 8,
  },
  skinName: {
    color: HEXTECH.goldLight,
    fontSize: 15,
    fontWeight: "700",
  },
  badgeEquipped: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: HEXTECH.cyan,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeEquippedText: {
    color: HEXTECH.bg,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.4,
  },
  badgeOwned: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(200, 170, 110, 0.16)",
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeOwnedText: {
    color: HEXTECH.gold,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.4,
  },
  badgeLocked: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeLockedText: {
    color: HEXTECH.textMuted,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.4,
  },
  chromaSection: {
    backgroundColor: HEXTECH.surfaceElevated,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    padding: 12,
    gap: 12,
  },
  chromaHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  chromaTitleRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  chromaTitle: {
    color: HEXTECH.goldLight,
    fontSize: 13,
    fontWeight: "700",
  },
  chromaActiveName: {
    color: HEXTECH.cyan,
    fontSize: 12,
    fontWeight: "700",
  },
  chromaStrip: {
    gap: 10,
    paddingVertical: 2,
  },
  chromaCard: {
    width: 82,
    minHeight: TOUCH_TARGET.min,
    alignItems: "center",
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.bg,
    borderWidth: 1.5,
    borderColor: HEXTECH.border,
    gap: 6,
  },
  chromaCardEquipped: {
    borderColor: HEXTECH.gold,
    backgroundColor: "rgba(200, 170, 110, 0.16)",
  },
  chromaCardLocked: {
    opacity: 0.65,
  },
  chromaThumbWrap: {
    position: "relative",
    width: 52,
    height: 52,
    borderRadius: RADIUS.sm,
    overflow: "hidden",
    backgroundColor: HEXTECH.surface,
  },
  chromaLockOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(1, 10, 19, 0.62)",
    alignItems: "center",
    justifyContent: "center",
  },
  swatchCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: 2,
    borderColor: HEXTECH.border,
    alignItems: "center",
    justifyContent: "center",
  },
  swatchCircleEquipped: {
    borderColor: HEXTECH.gold,
    borderWidth: 2.5,
  },
  swatchCircleLocked: {
    opacity: 0.45,
  },
  baseSwatchCircle: {
    backgroundColor: HEXTECH.surfaceHover,
  },
  baseSwatchGlyph: {
    color: HEXTECH.goldLight,
    fontSize: 11,
    fontWeight: "800",
  },
  dualColorSplit: {
    width: "100%",
    height: "100%",
    flexDirection: "row",
  },
  dualColorHalf: {
    flex: 1,
    height: "100%",
  },
  singleColorFill: {
    width: "100%",
    height: "100%",
  },
  chromaName: {
    color: HEXTECH.textSecondary,
    fontSize: 10,
    fontWeight: "600",
    textAlign: "center",
  },
  pressed: {
    opacity: 0.82,
  },
});
