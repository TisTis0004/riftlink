import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Plus,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  STAT_SHARD_ROWS,
  applySecondaryRuneSelection,
  resolveLcuAssetUrl,
  validateRunePageSelection,
  type RecommendedRunePage,
  type ResolvedAssetUrl,
  type RunePage,
  type RuneTreeMetadata,
} from "@riftlink/shared";
import { BottomSheet } from "../../components/BottomSheet";
import { CdnImage } from "../../components/CdnImage";
import { useAssetsStore } from "../../state/assets-store";
import { useRiftStore } from "../../state/store";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../../theme/hextech";

export interface RunesSheetProps {
  visible: boolean;
  onClose: () => void;
  championId?: number;
  assignedPosition?: string;
  mapId?: number;
}

type RunesSubTab = "recommended" | "builder";

const CANONICAL_TREE_ORDER = [8000, 8100, 8200, 8400, 8300];
const DEFAULT_SHARDS: [number, number, number] = [5008, 5008, 5001];

const TREE_ACCENT_COLORS: Record<number, string> = {
  8000: "#C8AA6E", // Precision
  8100: "#E84057", // Domination
  8200: "#818CF8", // Sorcery
  8400: "#22C55E", // Resolve
  8300: "#0AC8B9", // Inspiration
};

function getDefaultPrimaryPerks(tree?: RuneTreeMetadata): [number, number, number, number] {
  if (!tree) return [8005, 9111, 9104, 8014];
  return [
    tree.slots[0]?.runes[0]?.id ?? 0,
    tree.slots[1]?.runes[0]?.id ?? 0,
    tree.slots[2]?.runes[0]?.id ?? 0,
    tree.slots[3]?.runes[0]?.id ?? 0,
  ];
}

function getDefaultSecondaryPerks(tree?: RuneTreeMetadata): [number, number] {
  if (!tree) return [8139, 8106];
  return [
    tree.slots[1]?.runes[0]?.id ?? 0,
    tree.slots[2]?.runes[0]?.id ?? 0,
  ];
}

function normalizeSelectedPerks(
  perks: readonly number[] | undefined,
  primaryTree?: RuneTreeMetadata,
  subTree?: RuneTreeMetadata
): number[] {
  const defaultPrimary = getDefaultPrimaryPerks(primaryTree);
  const defaultSecondary = getDefaultSecondaryPerks(subTree);
  const raw = Array.isArray(perks) ? perks : [];

  return [
    raw[0] ?? defaultPrimary[0],
    raw[1] ?? defaultPrimary[1],
    raw[2] ?? defaultPrimary[2],
    raw[3] ?? defaultPrimary[3],
    raw[4] ?? defaultSecondary[0],
    raw[5] ?? defaultSecondary[1],
    raw[6] ?? DEFAULT_SHARDS[0],
    raw[7] ?? DEFAULT_SHARDS[1],
    raw[8] ?? DEFAULT_SHARDS[2],
  ];
}

export const RunesSheet: React.FC<RunesSheetProps> = ({
  visible,
  onClose,
  championId,
  assignedPosition,
  mapId,
}) => {
  const service = useAssetsStore((s) => s.service);
  const assetsVersion = useAssetsStore((s) => s.version);

  const runePages = useRiftStore((s) => s.runePages);
  const currentRunePageId = useRiftStore((s) => s.currentRunePageId);
  const recommendedRunePages = useRiftStore((s) => s.recommendedRunePages);
  const fetchRecommendedRunes = useRiftStore((s) => s.fetchRecommendedRunes);
  const applyRecommendedRunes = useRiftStore((s) => s.applyRecommendedRunes);
  const selectRunePage = useRiftStore((s) => s.selectRunePage);
  const saveRunePage = useRiftStore((s) => s.saveRunePage);
  const deleteRunePage = useRiftStore((s) => s.deleteRunePage);

  const [activeTab, setActiveTab] = useState<RunesSubTab>("recommended");
  const [loadingRecommended, setLoadingRecommended] = useState(false);
  const [equippingIndex, setEquippingIndex] = useState<number | null>(null);
  const [savingPage, setSavingPage] = useState(false);
  const [deletingPageId, setDeletingPageId] = useState<number | null>(null);

  // Ordered 5 trees + map for fast lookup/validation
  const orderedTrees = useMemo<RuneTreeMetadata[]>(() => {
    const trees = service.getRuneTrees();
    return [...trees].sort((a, b) => {
      const ia = CANONICAL_TREE_ORDER.indexOf(a.id);
      const ib = CANONICAL_TREE_ORDER.indexOf(b.id);
      const rankA = ia === -1 ? 99 : ia;
      const rankB = ib === -1 ? 99 : ib;
      return rankA - rankB;
    });
  }, [service, assetsVersion]);

  const stylesById = useMemo<Map<number, RuneTreeMetadata>>(() => {
    const map = new Map<number, RuneTreeMetadata>();
    for (const tree of orderedTrees) {
      map.set(tree.id, tree);
    }
    return map;
  }, [orderedTrees]);

  // Builder state
  const [selectedPageId, setSelectedPageId] = useState<number | null>(null);
  const [editingPageId, setEditingPageId] = useState<number | undefined>(
    undefined
  );
  const [pageName, setPageName] = useState<string>("Custom Rune Page");
  const [primaryStyleId, setPrimaryStyleId] = useState<number>(8000);
  const [subStyleId, setSubStyleId] = useState<number>(8100);
  const [selectedPerkIds, setSelectedPerkIds] = useState<number[]>(() =>
    normalizeSelectedPerks(undefined, stylesById.get(8000), stylesById.get(8100))
  );
  const [inspectedRuneId, setInspectedRuneId] = useState<number | null>(null);

  const loadPageIntoEditor = useCallback(
    (page: RunePage) => {
      const pTree = stylesById.get(page.primaryStyleId) ?? orderedTrees[0];
      const fallbackSub =
        orderedTrees.find((t) => t.id !== (pTree?.id ?? 8000)) ??
        orderedTrees[1];
      const sTree =
        page.subStyleId !== pTree?.id
          ? (stylesById.get(page.subStyleId) ?? fallbackSub)
          : fallbackSub;

      setSelectedPageId(page.id);
      setEditingPageId(page.isEditable ? page.id : undefined);
      setPageName(page.name || "Custom Page");
      setPrimaryStyleId(pTree?.id ?? page.primaryStyleId);
      setSubStyleId(sTree?.id ?? page.subStyleId);
      setSelectedPerkIds(
        normalizeSelectedPerks(page.selectedPerkIds, pTree, sTree)
      );
      setInspectedRuneId(page.selectedPerkIds[0] ?? null);
    },
    [orderedTrees, stylesById]
  );

  // Fetch Riot's recommended runes whenever opened with a valid championId
  useEffect(() => {
    if (!visible) return;
    if (typeof championId !== "number" || championId <= 0) return;

    let cancelled = false;
    setLoadingRecommended(true);
    fetchRecommendedRunes(
      championId,
      assignedPosition && assignedPosition.trim().length > 0
        ? assignedPosition
        : "MIDDLE",
      mapId && mapId > 0 ? mapId : 11
    ).finally(() => {
      if (!cancelled) {
        setLoadingRecommended(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [visible, championId, assignedPosition, mapId, fetchRecommendedRunes]);

  // Hydrate builder from currently active page when opened
  useEffect(() => {
    if (!visible) return;
    const activePage =
      runePages.find((p) => p.id === currentRunePageId) ??
      runePages.find((p) => p.current) ??
      runePages[0];

    if (activePage) {
      loadPageIntoEditor(activePage);
    } else {
      const pTree = stylesById.get(8000) ?? orderedTrees[0];
      const sTree = stylesById.get(8100) ?? orderedTrees[1];
      setSelectedPageId(null);
      setEditingPageId(undefined);
      setPageName("Custom Page");
      setPrimaryStyleId(pTree?.id ?? 8000);
      setSubStyleId(sTree?.id ?? 8100);
      setSelectedPerkIds(normalizeSelectedPerks(undefined, pTree, sTree));
    }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const editablePageId = useMemo<number | undefined>(() => {
    const activeEditable = runePages.find(
      (p) => (p.id === currentRunePageId || p.current) && p.isEditable
    );
    if (activeEditable) return activeEditable.id;
    return runePages.find((p) => p.isEditable)?.id;
  }, [runePages, currentRunePageId]);

  const championMeta = useMemo(
    () => (championId && championId > 0 ? service.getChampion(championId) : undefined),
    [service, championId, assetsVersion]
  );

  const primaryTree = useMemo(
    () => stylesById.get(primaryStyleId) ?? orderedTrees[0],
    [stylesById, primaryStyleId, orderedTrees]
  );

  const secondaryTreeOptions = useMemo(
    () => orderedTrees.filter((t) => t.id !== primaryStyleId),
    [orderedTrees, primaryStyleId]
  );

  const secondaryTree = useMemo(
    () =>
      stylesById.get(subStyleId) && subStyleId !== primaryStyleId
        ? stylesById.get(subStyleId)
        : secondaryTreeOptions[0],
    [stylesById, subStyleId, primaryStyleId, secondaryTreeOptions]
  );

  const validation = useMemo(
    () =>
      validateRunePageSelection(
        primaryStyleId,
        subStyleId,
        selectedPerkIds,
        stylesById
      ),
    [primaryStyleId, subStyleId, selectedPerkIds, stylesById]
  );

  const inspectedRune = useMemo(() => {
    if (!inspectedRuneId) return undefined;
    const entry = service.getRuneById(inspectedRuneId);
    if (entry && "shortDesc" in entry) {
      return entry;
    }
    return undefined;
  }, [service, inspectedRuneId, assetsVersion]);

  const handleEquipRecommended = useCallback(
    async (rec: RecommendedRunePage, idx: number) => {
      if (equippingIndex !== null) return;
      setEquippingIndex(idx);
      try {
        const saved = await applyRecommendedRunes(
          rec,
          championId ?? 0,
          championMeta?.name
        );
        if (saved) {
          loadPageIntoEditor(saved);
        }
      } finally {
        setEquippingIndex(null);
      }
    },
    [equippingIndex, applyRecommendedRunes, championId, championMeta?.name, loadPageIntoEditor]
  );

  const handleSelectExistingPage = useCallback(
    async (page: RunePage) => {
      loadPageIntoEditor(page);
      await selectRunePage(page.id);
    },
    [loadPageIntoEditor, selectRunePage]
  );

  const handleStartNewPage = useCallback(() => {
    const pTree = stylesById.get(8000) ?? orderedTrees[0];
    const sTree = stylesById.get(8100) ?? orderedTrees[1];
    setSelectedPageId(null);
    setEditingPageId(undefined);
    setPageName(`Custom Page ${runePages.length + 1}`);
    setPrimaryStyleId(pTree?.id ?? 8000);
    setSubStyleId(sTree?.id ?? 8100);
    setSelectedPerkIds(normalizeSelectedPerks(undefined, pTree, sTree));
    setInspectedRuneId(pTree?.slots[0]?.runes[0]?.id ?? null);
  }, [stylesById, orderedTrees, runePages.length]);

  const handleDeletePage = useCallback(
    async (page: RunePage) => {
      if (!page.isDeletable || deletingPageId !== null) return;
      setDeletingPageId(page.id);
      try {
        const res = await deleteRunePage(page.id);
        if (res && selectedPageId === page.id) {
          const remaining = runePages.filter((p) => p.id !== page.id);
          if (remaining[0]) {
            loadPageIntoEditor(remaining[0]);
          } else {
            handleStartNewPage();
          }
        }
      } finally {
        setDeletingPageId(null);
      }
    },
    [
      deletingPageId,
      deleteRunePage,
      selectedPageId,
      runePages,
      loadPageIntoEditor,
      handleStartNewPage,
    ]
  );

  const handleSelectPrimaryTree = useCallback(
    (nextPrimaryId: number) => {
      if (nextPrimaryId === primaryStyleId) return;
      const nextPrimaryTree = stylesById.get(nextPrimaryId);
      const nextPrimaryPerks = getDefaultPrimaryPerks(nextPrimaryTree);

      let nextSubId = subStyleId;
      let nextSubPerks: [number, number] = [
        selectedPerkIds[4] ?? 0,
        selectedPerkIds[5] ?? 0,
      ];

      if (nextSubId === nextPrimaryId) {
        const fallbackSubTree = orderedTrees.find((t) => t.id !== nextPrimaryId);
        nextSubId = fallbackSubTree?.id ?? 8100;
        nextSubPerks = getDefaultSecondaryPerks(fallbackSubTree);
      }

      setPrimaryStyleId(nextPrimaryId);
      setSubStyleId(nextSubId);
      setSelectedPerkIds((prev) => [
        nextPrimaryPerks[0],
        nextPrimaryPerks[1],
        nextPrimaryPerks[2],
        nextPrimaryPerks[3],
        nextSubPerks[0],
        nextSubPerks[1],
        prev[6] ?? DEFAULT_SHARDS[0],
        prev[7] ?? DEFAULT_SHARDS[1],
        prev[8] ?? DEFAULT_SHARDS[2],
      ]);
      setInspectedRuneId(nextPrimaryPerks[0] || null);
    },
    [primaryStyleId, subStyleId, selectedPerkIds, stylesById, orderedTrees]
  );

  const handleSelectSecondaryTree = useCallback(
    (nextSubId: number) => {
      if (nextSubId === subStyleId || nextSubId === primaryStyleId) return;
      const nextSubTree = stylesById.get(nextSubId);
      const nextSubPerks = getDefaultSecondaryPerks(nextSubTree);

      setSubStyleId(nextSubId);
      setSelectedPerkIds((prev) => {
        const copy = [...prev];
        copy[4] = nextSubPerks[0];
        copy[5] = nextSubPerks[1];
        return copy;
      });
      setInspectedRuneId(nextSubPerks[0] || null);
    },
    [subStyleId, primaryStyleId, stylesById]
  );

  const handleSelectPrimaryRune = useCallback(
    (slotIndex: number, runeId: number) => {
      setSelectedPerkIds((prev) => {
        const next = [...prev];
        next[slotIndex] = runeId;
        return next;
      });
      setInspectedRuneId(runeId);
    },
    []
  );

  const handleSelectSecondaryRune = useCallback(
    (runeId: number) => {
      if (!secondaryTree) return;
      setSelectedPerkIds((prev) => {
        const currentSecondary: [number, number] = [prev[4] ?? 0, prev[5] ?? 0];
        const [nextA, nextB] = applySecondaryRuneSelection(
          currentSecondary,
          secondaryTree.slots,
          runeId
        );
        const next = [...prev];
        next[4] = nextA;
        next[5] = nextB;
        return next;
      });
      setInspectedRuneId(runeId);
    },
    [secondaryTree]
  );

  const handleSelectStatShard = useCallback((rowIndex: 0 | 1 | 2, shardId: number) => {
    setSelectedPerkIds((prev) => {
      const next = [...prev];
      next[6 + rowIndex] = shardId;
      return next;
    });
  }, []);

  const handleSaveAndEquip = useCallback(async () => {
    if (!validation.valid || savingPage) return;
    const trimmedName = pageName.trim() || "Custom Rune Page";
    setSavingPage(true);
    try {
      const saved = await saveRunePage({
        ...(editingPageId !== undefined ? { id: editingPageId } : {}),
        name: trimmedName,
        primaryStyleId,
        subStyleId,
        selectedPerkIds,
        current: true,
      });
      if (saved) {
        setSelectedPageId(saved.id);
        setEditingPageId(saved.isEditable ? saved.id : undefined);
      }
    } finally {
      setSavingPage(false);
    }
  }, [
    validation.valid,
    savingPage,
    pageName,
    saveRunePage,
    editingPageId,
    primaryStyleId,
    subStyleId,
    selectedPerkIds,
  ]);

  const subtitle = championMeta
    ? `${championMeta.name}${assignedPosition ? ` • ${assignedPosition}` : ""}`
    : "Customize your rune pages & stat shards";

  const selectedPageObj = runePages.find((p) => p.id === selectedPageId);

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Runes & Builds"
      subtitle={subtitle}
      maxHeightRatio={0.9}
      testID="runes-sheet"
    >
      {/* Sub-Tabs */}
      <View style={styles.subTabBar}>
        <Pressable
          testID="runes-tab-recommended"
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === "recommended" }}
          onPress={() => setActiveTab("recommended")}
          style={({ pressed }: { pressed: boolean }) => [
            styles.subTabBtn,
            activeTab === "recommended" && styles.subTabBtnActive,
            pressed && styles.pressed,
          ]}
        >
          <Sparkles
            size={15}
            color={activeTab === "recommended" ? HEXTECH.goldLight : HEXTECH.textSecondary}
          />
          <Text
            style={[
              styles.subTabLabel,
              activeTab === "recommended" && styles.subTabLabelActive,
            ]}
          >
            Recommended
          </Text>
        </Pressable>

        <Pressable
          testID="runes-tab-builder"
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === "builder" }}
          onPress={() => setActiveTab("builder")}
          style={({ pressed }: { pressed: boolean }) => [
            styles.subTabBtn,
            activeTab === "builder" && styles.subTabBtnActive,
            pressed && styles.pressed,
          ]}
        >
          <Save
            size={15}
            color={activeTab === "builder" ? HEXTECH.goldLight : HEXTECH.textSecondary}
          />
          <Text
            style={[
              styles.subTabLabel,
              activeTab === "builder" && styles.subTabLabelActive,
            ]}
          >
            My Pages & Builder
          </Text>
        </Pressable>
      </View>

      {/* TAB 1: RECOMMENDED */}
      {activeTab === "recommended" ? (
        <View style={styles.sectionStack}>
          {loadingRecommended && recommendedRunePages.length === 0 ? (
            <View style={styles.emptyCard}>
              <ActivityIndicator size="large" color={HEXTECH.gold} />
              <Text style={styles.emptyTitle}>Loading Recommended Runes...</Text>
              <Text style={styles.emptyBody}>
                Fetching Riot build recommendations for{" "}
                {championMeta?.name ?? "your champion"}.
              </Text>
            </View>
          ) : recommendedRunePages.length === 0 ? (
            <View style={styles.emptyCard}>
              <Sparkles size={28} color={HEXTECH.goldMuted} />
              <Text style={styles.emptyTitle}>
                {championId && championId > 0
                  ? "No Recommended Builds Available"
                  : "Select a Champion First"}
              </Text>
              <Text style={styles.emptyBody}>
                {championId && championId > 0
                  ? "Switch to My Pages & Builder to pick an existing page or craft a custom loadout."
                  : "Hover or lock in a champion to load Riot's recommended rune builds."}
              </Text>
              <Pressable
                onPress={() => setActiveTab("builder")}
                style={({ pressed }: { pressed: boolean }) => [
                  styles.secondaryCtaBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.secondaryCtaText}>Open Rune Builder</Text>
              </Pressable>
            </View>
          ) : (
            recommendedRunePages.map((rec, idx) => {
              const rawPerks = Array.isArray(rec.perks) ? rec.perks : [];
              const normalizedPerks = rawPerks
                .map((p) =>
                  typeof p === "number"
                    ? p
                    : typeof p === "object" && p !== null && "id" in p
                      ? Number((p as { id: unknown }).id)
                      : Number(p)
                )
                .filter((n) => Number.isInteger(n) && n > 0);

              const keystoneId = rec.keystoneId || normalizedPerks[0] || 0;
              const keystoneMeta = service.getRuneById(keystoneId);
              const primaryStyleMeta = stylesById.get(rec.primaryPerkStyleId);
              const secondaryStyleMeta = stylesById.get(rec.secondaryPerkStyleId);
              const accent = TREE_ACCENT_COLORS[rec.primaryPerkStyleId] ?? HEXTECH.gold;
              const isEquipping = equippingIndex === idx;

              const resolvePerkSource = (
                perkId: number,
                isShard: boolean,
                lcuIconPath?: string
              ): ResolvedAssetUrl => {
                const base = isShard
                  ? service.getStatShardIconUrl(perkId)
                  : service.getRuneIconUrl(perkId);
                const resolvedLcu = lcuIconPath
                  ? resolveLcuAssetUrl(lcuIconPath)
                  : "";
                if (resolvedLcu) {
                  return {
                    primary: resolvedLcu,
                    secondary: base.primary,
                    fallback: base.fallback,
                  };
                }
                return base;
              };

              const keystoneSource = resolvePerkSource(
                keystoneId,
                false,
                rec.keystoneIconPath ?? rec.perkDetails?.[0]?.iconPath
              );
              const displayTitle =
                rec.title ||
                `${rec.keystoneName ?? keystoneMeta?.name ?? "Recommended"} Build`;

              return (
                <View
                  key={rec.recommendationId ?? `${rec.primaryPerkStyleId}-${rec.secondaryPerkStyleId}-${idx}`}
                  style={[styles.recCard, { borderLeftColor: accent }]}
                >
                  <View style={styles.recHeader}>
                    <View style={[styles.keystoneRing, { borderColor: accent }]}>
                      <CdnImage
                        source={keystoneSource}
                        size={46}
                        borderRadius={23}
                        transparentBg
                        alt={rec.keystoneName ?? keystoneMeta?.name ?? "Keystone"}
                      />
                    </View>

                    <View style={styles.recTitleCol}>
                      <View style={styles.recTitleRow}>
                        <Text style={styles.recTitle} numberOfLines={1}>
                          {displayTitle}
                        </Text>
                        {rec.position ? (
                          <View style={styles.roleBadge}>
                            <Text style={styles.roleBadgeText}>
                              {rec.position}
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      <View style={styles.treePairRow}>
                        <View style={styles.treeChip}>
                          <CdnImage
                            source={service.getRuneIconUrl(rec.primaryPerkStyleId)}
                            size={16}
                            borderRadius={8}
                            transparentBg
                            alt={primaryStyleMeta?.name ?? "Primary"}
                          />
                          <Text style={styles.treeChipText}>
                            {primaryStyleMeta?.name ?? `Style ${rec.primaryPerkStyleId}`}
                          </Text>
                        </View>
                        <Text style={styles.treePlus}>+</Text>
                        <View style={styles.treeChip}>
                          <CdnImage
                            source={service.getRuneIconUrl(rec.secondaryPerkStyleId)}
                            size={16}
                            borderRadius={8}
                            transparentBg
                            alt={secondaryStyleMeta?.name ?? "Secondary"}
                          />
                          <Text style={styles.treeChipText}>
                            {secondaryStyleMeta?.name ?? `Style ${rec.secondaryPerkStyleId}`}
                          </Text>
                        </View>
                      </View>
                    </View>
                  </View>

                  {/* Selected Perks Preview Strip */}
                  <View style={styles.perkPreviewRow}>
                    {normalizedPerks.map((perkId, pIdx) => {
                      const isShard = pIdx >= 6;
                      const detail = rec.perkDetails?.[pIdx];
                      return (
                        <View
                          key={`${perkId}-${pIdx}`}
                          style={[
                            styles.perkPreviewBadge,
                            pIdx === 0 && styles.perkPreviewKeystone,
                            isShard && styles.perkPreviewShard,
                          ]}
                        >
                          <CdnImage
                            source={resolvePerkSource(
                              perkId,
                              isShard,
                              detail?.iconPath
                            )}
                            size={isShard ? 20 : pIdx === 0 ? 28 : 24}
                            borderRadius={14}
                            transparentBg
                            alt={detail?.name ?? service.getRuneById(perkId)?.name ?? `Rune ${perkId}`}
                          />
                        </View>
                      );
                    })}
                  </View>

                  {/* One-tap Equip CTA */}
                  <Pressable
                    testID={`equip-recommended-${idx}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Equip ${displayTitle} rune build`}
                    disabled={equippingIndex !== null}
                    onPress={() =>
                      handleEquipRecommended(
                        { ...rec, perks: normalizedPerks, keystoneId },
                        idx
                      )
                    }
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.equipRecBtn,
                      pressed && styles.pressed,
                      equippingIndex !== null && styles.disabled,
                    ]}
                  >
                    {isEquipping ? (
                      <ActivityIndicator size="small" color={HEXTECH.bg} />
                    ) : (
                      <Check size={16} color={HEXTECH.bg} />
                    )}
                    <Text style={styles.equipRecBtnText}>
                      {isEquipping ? "Equipping..." : "Equip Recommended"}
                    </Text>
                  </Pressable>
                </View>
              );
            })
          )}
        </View>
      ) : (
        /* TAB 2: MY PAGES & BUILDER */
        <View style={styles.sectionStack}>
          {/* Horizontal Page Selector Strip */}
          <View>
            <Text style={styles.sectionLabel}>MY RUNE PAGES ({runePages.length})</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.pageStrip}
            >
              <Pressable
                testID="new-rune-page-btn"
                accessibilityRole="button"
                accessibilityLabel="Create new rune page"
                onPress={handleStartNewPage}
                style={({ pressed }: { pressed: boolean }) => [
                  styles.newPagePill,
                  selectedPageId === null && styles.pagePillActive,
                  pressed && styles.pressed,
                ]}
              >
                <Plus size={16} color={HEXTECH.cyan} />
                <Text style={styles.newPagePillText}>+ New Page</Text>
              </Pressable>

              {runePages.map((page) => {
                const isSelected = selectedPageId === page.id;
                const isCurrent = page.id === currentRunePageId || page.current;
                return (
                  <View
                    key={page.id}
                    style={[
                      styles.pagePillWrap,
                      isSelected && styles.pagePillActive,
                    ]}
                  >
                    <Pressable
                      testID={`rune-page-pill-${page.id}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected }}
                      onPress={() => handleSelectExistingPage(page)}
                      style={styles.pagePillMain}
                    >
                      <CdnImage
                        source={service.getRuneIconUrl(
                          page.selectedPerkIds[0] ?? page.primaryStyleId
                        )}
                        size={24}
                        borderRadius={12}
                        alt={page.name}
                      />
                      <View style={styles.pagePillTextCol}>
                        <Text style={styles.pagePillName} numberOfLines={1}>
                          {page.name}
                        </Text>
                        <Text style={styles.pagePillMeta}>
                          {isCurrent ? "Active" : page.isEditable ? "Custom" : "Preset"}
                        </Text>
                      </View>
                    </Pressable>

                    {page.isDeletable ? (
                      <Pressable
                        testID={`delete-rune-page-${page.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={`Delete ${page.name}`}
                        disabled={deletingPageId === page.id}
                        onPress={() => handleDeletePage(page)}
                        style={({ pressed }: { pressed: boolean }) => [
                          styles.deletePageBtn,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Trash2 size={14} color={HEXTECH.crimson} />
                      </Pressable>
                    ) : null}
                  </View>
                );
              })}
            </ScrollView>
          </View>

          {/* Editable Page Name Input */}
          <View>
            <View style={styles.nameLabelRow}>
              <Text style={styles.sectionLabel}>PAGE NAME</Text>
              {selectedPageObj && !selectedPageObj.isEditable ? (
                <Text style={styles.presetNotice}>
                  Preset — saving creates a custom copy
                </Text>
              ) : null}
            </View>
            <TextInput
              testID="rune-page-name-input"
              value={pageName}
              onChangeText={setPageName}
              placeholder="Enter rune page name..."
              placeholderTextColor={HEXTECH.textMuted}
              style={styles.nameInput}
            />
          </View>

          {/* Primary Tree Selector */}
          <View style={styles.builderCard}>
            <Text style={styles.sectionLabel}>
              PRIMARY TREE — {primaryTree?.name.toUpperCase() ?? ""}
            </Text>

            <View style={styles.treePillRow}>
              {orderedTrees.map((tree) => {
                const isSelected = tree.id === primaryStyleId;
                const accent = TREE_ACCENT_COLORS[tree.id] ?? HEXTECH.gold;
                return (
                  <Pressable
                    key={tree.id}
                    testID={`primary-tree-${tree.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Primary tree ${tree.name}`}
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => handleSelectPrimaryTree(tree.id)}
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.treeIconPill,
                      isSelected && {
                        borderColor: accent,
                        backgroundColor: HEXTECH.surfaceHover,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <CdnImage
                      source={service.getRuneIconUrl(tree.id)}
                      size={26}
                      borderRadius={13}
                      alt={tree.name}
                    />
                    <Text
                      style={[
                        styles.treeIconLabel,
                        isSelected && { color: HEXTECH.goldLight },
                      ]}
                      numberOfLines={1}
                    >
                      {tree.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Primary Slots (Keystone + 3 Minor Rows) */}
            {primaryTree ? (
              <View style={styles.slotsStack}>
                {primaryTree.slots.slice(0, 4).map((slot, slotIdx) => {
                  const isKeystoneRow = slotIdx === 0;
                  const activePerkId = selectedPerkIds[slotIdx];
                  return (
                    <View
                      key={`primary-slot-${primaryTree.id}-${slotIdx}`}
                      style={[
                        styles.runeRow,
                        isKeystoneRow && styles.keystoneRow,
                      ]}
                    >
                      {slot.runes.map((rune) => {
                        const isChosen = activePerkId === rune.id;
                        return (
                          <Pressable
                            key={rune.id}
                            testID={`primary-rune-${rune.id}`}
                            accessibilityRole="button"
                            accessibilityLabel={rune.name}
                            accessibilityState={{ selected: isChosen }}
                            onPress={() => handleSelectPrimaryRune(slotIdx, rune.id)}
                            style={({ pressed }: { pressed: boolean }) => [
                              styles.runeOption,
                              pressed && styles.pressed,
                            ]}
                          >
                            <View
                              style={[
                                styles.runeIconCircle,
                                isKeystoneRow && styles.keystoneIconCircle,
                                isChosen
                                  ? styles.runeIconSelected
                                  : styles.runeIconUnselected,
                              ]}
                            >
                              <CdnImage
                                source={service.getRuneIconUrl(rune.id)}
                                size={isKeystoneRow ? 46 : 36}
                                borderRadius={isKeystoneRow ? 23 : 18}
                                alt={rune.name}
                              />
                            </View>
                            <Text
                              style={[
                                styles.runeOptionName,
                                isChosen && styles.runeOptionNameSelected,
                              ]}
                              numberOfLines={2}
                            >
                              {rune.name}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  );
                })}
              </View>
            ) : null}
          </View>

          {/* Secondary Tree Selector (4 remaining trees) */}
          <View style={styles.builderCard}>
            <Text style={styles.sectionLabel}>
              SECONDARY TREE (PICK 2 FROM DIFFERENT ROWS) —{" "}
              {secondaryTree?.name.toUpperCase() ?? ""}
            </Text>

            <View style={styles.treePillRow}>
              {secondaryTreeOptions.map((tree) => {
                const isSelected = tree.id === subStyleId;
                const accent = TREE_ACCENT_COLORS[tree.id] ?? HEXTECH.cyan;
                return (
                  <Pressable
                    key={tree.id}
                    testID={`secondary-tree-${tree.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Secondary tree ${tree.name}`}
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => handleSelectSecondaryTree(tree.id)}
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.treeIconPill,
                      isSelected && {
                        borderColor: accent,
                        backgroundColor: HEXTECH.surfaceHover,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <CdnImage
                      source={service.getRuneIconUrl(tree.id)}
                      size={24}
                      borderRadius={12}
                      alt={tree.name}
                    />
                    <Text
                      style={[
                        styles.treeIconLabel,
                        isSelected && { color: HEXTECH.goldLight },
                      ]}
                      numberOfLines={1}
                    >
                      {tree.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* 3 Minor Rows using Riot's sliding 2-row selection */}
            {secondaryTree ? (
              <View style={styles.slotsStack}>
                {secondaryTree.slots.slice(1, 4).map((slot, rowIdx) => (
                  <View
                    key={`secondary-slot-${secondaryTree.id}-${rowIdx}`}
                    style={styles.runeRow}
                  >
                    {slot.runes.map((rune) => {
                      const isChosen =
                        selectedPerkIds[4] === rune.id ||
                        selectedPerkIds[5] === rune.id;
                      return (
                        <Pressable
                          key={rune.id}
                          testID={`secondary-rune-${rune.id}`}
                          accessibilityRole="button"
                          accessibilityLabel={rune.name}
                          accessibilityState={{ selected: isChosen }}
                          onPress={() => handleSelectSecondaryRune(rune.id)}
                          style={({ pressed }: { pressed: boolean }) => [
                            styles.runeOption,
                            pressed && styles.pressed,
                          ]}
                        >
                          <View
                            style={[
                              styles.runeIconCircle,
                              isChosen
                                ? styles.runeIconSelected
                                : styles.runeIconUnselected,
                            ]}
                          >
                            <CdnImage
                              source={service.getRuneIconUrl(rune.id)}
                              size={36}
                              borderRadius={18}
                              alt={rune.name}
                            />
                          </View>
                          <Text
                            style={[
                              styles.runeOptionName,
                              isChosen && styles.runeOptionNameSelected,
                            ]}
                            numberOfLines={2}
                          >
                            {rune.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </View>
            ) : null}
          </View>

          {/* Inspected Rune Tooltip Preview */}
          {inspectedRune ? (
            <View style={styles.runeTooltipBox}>
              <Text style={styles.runeTooltipTitle}>{inspectedRune.name}</Text>
              <Text style={styles.runeTooltipDesc}>
                {inspectedRune.shortDesc}
              </Text>
            </View>
          ) : null}

          {/* Stat Shards Selector */}
          <View style={styles.builderCard}>
            <Text style={styles.sectionLabel}>STAT SHARDS</Text>

            <View style={styles.shardRowsStack}>
              {STAT_SHARD_ROWS.map((row) => {
                const activeShardId = selectedPerkIds[6 + row.rowIndex];
                return (
                  <View key={row.label} style={styles.shardRow}>
                    <Text style={styles.shardRowLabel}>{row.label}</Text>
                    <View style={styles.shardOptionsRow}>
                      {row.shards.map((shard) => {
                        const isChosen = activeShardId === shard.id;
                        return (
                          <Pressable
                            key={`${row.rowIndex}-${shard.id}`}
                            testID={`stat-shard-${row.rowIndex}-${shard.id}`}
                            accessibilityRole="button"
                            accessibilityLabel={`${row.label} ${shard.name}`}
                            accessibilityState={{ selected: isChosen }}
                            onPress={() =>
                              handleSelectStatShard(row.rowIndex, shard.id)
                            }
                            style={({ pressed }: { pressed: boolean }) => [
                              styles.shardBtn,
                              isChosen && styles.shardBtnSelected,
                              pressed && styles.pressed,
                            ]}
                          >
                            <CdnImage
                              source={service.getStatShardIconUrl(shard.id)}
                              size={24}
                              borderRadius={12}
                              alt={shard.name}
                            />
                            <Text
                              style={[
                                styles.shardBtnLabel,
                                isChosen && styles.shardBtnLabelSelected,
                              ]}
                              numberOfLines={1}
                            >
                              {shard.shortDesc}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                );
              })}
            </View>
          </View>

          {/* Live Validation Status */}
          {validation.valid ? (
            <View style={styles.validBanner} testID="rune-validation-ok">
              <CheckCircle2 size={16} color={HEXTECH.green} />
              <Text style={styles.validBannerText}>
                Valid 9/9 Rune Page — Ready to Equip
              </Text>
            </View>
          ) : (
            <View style={styles.invalidBanner} testID="rune-validation-errors">
              <AlertCircle size={16} color={HEXTECH.crimson} />
              <View style={styles.invalidErrorsList}>
                {validation.errors.slice(0, 3).map((err, i) => (
                  <Text key={i} style={styles.invalidBannerText}>
                    • {err}
                  </Text>
                ))}
              </View>
            </View>
          )}

          {/* Giant Thumb-Zone Save & Equip CTA */}
          <Pressable
            testID="save-rune-page-btn"
            accessibilityRole="button"
            accessibilityLabel="Save and equip rune page"
            disabled={!validation.valid || savingPage || pageName.trim().length === 0}
            onPress={handleSaveAndEquip}
            style={({ pressed }: { pressed: boolean }) => [
              styles.saveCtaBtn,
              (!validation.valid || pageName.trim().length === 0) &&
                styles.saveCtaBtnDisabled,
              pressed && styles.pressed,
            ]}
          >
            {savingPage ? (
              <ActivityIndicator size="small" color={HEXTECH.bg} />
            ) : (
              <Save size={18} color={HEXTECH.bg} />
            )}
            <Text style={styles.saveCtaText}>
              {savingPage ? "SAVING..." : "SAVE & EQUIP RUNE PAGE"}
            </Text>
          </Pressable>
        </View>
      )}
    </BottomSheet>
  );
};

export default RunesSheet;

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
  sectionStack: {
    gap: 14,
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
  secondaryCtaBtn: {
    minHeight: TOUCH_TARGET.min,
    paddingHorizontal: 18,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.cyanDark,
    borderWidth: 1,
    borderColor: HEXTECH.cyan,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  secondaryCtaText: {
    color: HEXTECH.goldLight,
    fontSize: 13,
    fontWeight: "700",
  },
  recCard: {
    backgroundColor: HEXTECH.surfaceElevated,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderLeftWidth: 4,
    padding: 14,
    gap: 12,
  },
  recHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  keystoneRing: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: HEXTECH.bg,
  },
  recTitleCol: {
    flex: 1,
    gap: 6,
  },
  recTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  recTitle: {
    flex: 1,
    color: HEXTECH.goldLight,
    fontSize: 15,
    fontWeight: "700",
  },
  roleBadge: {
    backgroundColor: HEXTECH.bg,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  roleBadgeText: {
    color: HEXTECH.gold,
    fontSize: 10,
    fontWeight: "800",
  },
  treePairRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  treeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  treeChipText: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
    fontWeight: "600",
  },
  treePlus: {
    color: HEXTECH.textMuted,
    fontSize: 12,
    fontWeight: "700",
  },
  perkPreviewRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: RADIUS.sm,
    backgroundColor: HEXTECH.bg,
    borderWidth: 1,
    borderColor: HEXTECH.border,
  },
  perkPreviewBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.border,
  },
  perkPreviewKeystone: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderColor: HEXTECH.gold,
  },
  perkPreviewShard: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderColor: HEXTECH.borderGold,
  },
  equipRecBtn: {
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.gold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  equipRecBtnText: {
    color: HEXTECH.bg,
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 0.4,
  },
  pageStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  newPagePill: {
    minHeight: TOUCH_TARGET.min,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1.5,
    borderColor: HEXTECH.cyan,
  },
  newPagePillText: {
    color: HEXTECH.cyan,
    fontSize: 13,
    fontWeight: "700",
  },
  pagePillWrap: {
    minHeight: TOUCH_TARGET.min,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1.5,
    borderColor: HEXTECH.border,
    overflow: "hidden",
  },
  pagePillActive: {
    borderColor: HEXTECH.gold,
    backgroundColor: HEXTECH.surfaceHover,
  },
  pagePillMain: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    maxWidth: 190,
  },
  pagePillTextCol: {
    flexShrink: 1,
  },
  pagePillName: {
    color: HEXTECH.goldLight,
    fontSize: 13,
    fontWeight: "700",
  },
  pagePillMeta: {
    color: HEXTECH.textMuted,
    fontSize: 10,
    fontWeight: "600",
  },
  deletePageBtn: {
    minWidth: 38,
    minHeight: TOUCH_TARGET.min,
    alignItems: "center",
    justifyContent: "center",
    borderLeftWidth: 1,
    borderLeftColor: HEXTECH.border,
    paddingHorizontal: 8,
  },
  nameLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  presetNotice: {
    color: HEXTECH.amber,
    fontSize: 11,
    fontWeight: "600",
    marginBottom: 8,
  },
  nameInput: {
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.bg,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    paddingHorizontal: 14,
    color: HEXTECH.goldLight,
    fontSize: 14,
    fontWeight: "600",
  },
  builderCard: {
    backgroundColor: HEXTECH.surfaceElevated,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    padding: 12,
    gap: 12,
  },
  treePillRow: {
    flexDirection: "row",
    gap: 6,
  },
  treeIconPill: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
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
  treeIconLabel: {
    color: HEXTECH.textSecondary,
    fontSize: 10,
    fontWeight: "700",
    textAlign: "center",
  },
  slotsStack: {
    gap: 10,
  },
  runeRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-around",
    gap: 6,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: HEXTECH.border,
  },
  keystoneRow: {
    borderTopWidth: 0,
    paddingVertical: 4,
  },
  runeOption: {
    flex: 1,
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 2,
  },
  runeIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    backgroundColor: HEXTECH.bg,
  },
  keystoneIconCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
  },
  runeIconSelected: {
    borderColor: HEXTECH.gold,
    backgroundColor: "rgba(200, 170, 110, 0.2)",
  },
  runeIconUnselected: {
    borderColor: HEXTECH.border,
    opacity: 0.55,
  },
  runeOptionName: {
    color: HEXTECH.textMuted,
    fontSize: 10,
    fontWeight: "600",
    textAlign: "center",
  },
  runeOptionNameSelected: {
    color: HEXTECH.goldLight,
    fontWeight: "700",
  },
  runeTooltipBox: {
    backgroundColor: HEXTECH.bg,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    padding: 10,
    gap: 2,
  },
  runeTooltipTitle: {
    color: HEXTECH.gold,
    fontSize: 12,
    fontWeight: "700",
  },
  runeTooltipDesc: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  shardRowsStack: {
    gap: 10,
  },
  shardRow: {
    gap: 6,
  },
  shardRowLabel: {
    color: HEXTECH.goldMuted,
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  shardOptionsRow: {
    flexDirection: "row",
    gap: 6,
  },
  shardBtn: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.bg,
    borderWidth: 1.5,
    borderColor: HEXTECH.border,
  },
  shardBtnSelected: {
    borderColor: HEXTECH.gold,
    backgroundColor: "rgba(200, 170, 110, 0.16)",
  },
  shardBtnLabel: {
    flexShrink: 1,
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "600",
  },
  shardBtnLabelSelected: {
    color: HEXTECH.goldLight,
    fontWeight: "700",
  },
  validBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderRadius: RADIUS.md,
    backgroundColor: "rgba(34, 197, 94, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(34, 197, 94, 0.4)",
  },
  validBannerText: {
    color: HEXTECH.green,
    fontSize: 12,
    fontWeight: "700",
  },
  invalidBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 10,
    borderRadius: RADIUS.md,
    backgroundColor: "rgba(232, 64, 87, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(232, 64, 87, 0.45)",
  },
  invalidErrorsList: {
    flex: 1,
    gap: 2,
  },
  invalidBannerText: {
    color: HEXTECH.crimson,
    fontSize: 12,
    fontWeight: "600",
  },
  saveCtaBtn: {
    minHeight: TOUCH_TARGET.cta,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.gold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  saveCtaBtnDisabled: {
    backgroundColor: HEXTECH.border,
    opacity: 0.65,
  },
  saveCtaText: {
    color: HEXTECH.bg,
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: 0.7,
  },
  pressed: {
    opacity: 0.82,
  },
  disabled: {
    opacity: 0.5,
  },
});
