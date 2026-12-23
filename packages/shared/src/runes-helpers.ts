export interface StatShard {
  id: number;
  name: string;
  shortDesc: string;
  description: string;
  iconPath: string;
  legacy?: boolean;
}

export interface StatShardRow {
  rowIndex: 0 | 1 | 2;
  label: "Offense" | "Flex" | "Defense";
  shards: readonly StatShard[];
}

export interface RuneSlotLike {
  runes: ReadonlyArray<{ id: number }>;
}

export interface RuneStyleLike {
  id: number;
  name?: string;
  slots: ReadonlyArray<RuneSlotLike>;
}

export type RuneStylesLookup =
  | Readonly<Record<number, RuneStyleLike>>
  | ReadonlyMap<number, RuneStyleLike>;

export interface RuneValidationResult {
  valid: boolean;
  errors: string[];
}

const SHARD_ADAPTIVE_FORCE: StatShard = {
  id: 5008,
  name: "Adaptive Force",
  shortDesc: "+9 Adaptive Force",
  description: "+9 Adaptive Force (5.4 AD or 9 AP)",
  iconPath:
    "/lol-game-data/assets/v1/perk-images/statmods/statmodsadaptiveforceicon.png",
};

const SHARD_ATTACK_SPEED: StatShard = {
  id: 5005,
  name: "Attack Speed",
  shortDesc: "+10% Attack Speed",
  description: "+10% Attack Speed",
  iconPath:
    "/lol-game-data/assets/v1/perk-images/statmods/statmodsattackspeedicon.png",
};

const SHARD_ABILITY_HASTE: StatShard = {
  id: 5007,
  name: "Ability Haste",
  shortDesc: "+8 Ability Haste",
  description: "+8 Ability Haste",
  iconPath:
    "/lol-game-data/assets/v1/perk-images/statmods/statmodscdrscalingicon.png",
};

const SHARD_MOVE_SPEED: StatShard = {
  id: 5010,
  name: "Move Speed",
  shortDesc: "+2% Move Speed",
  description: "+2% Move Speed",
  iconPath:
    "/lol-game-data/assets/v1/perk-images/statmods/statmodsmovementspeedicon.png",
};

const SHARD_HEALTH_SCALING: StatShard = {
  id: 5001,
  name: "Health Scaling",
  shortDesc: "+10-180 Health",
  description: "+10-180 Health (based on level)",
  iconPath:
    "/lol-game-data/assets/v1/perk-images/statmods/statmodshealthscalingicon.png",
};

const SHARD_HEALTH_FLAT: StatShard = {
  id: 5011,
  name: "Health",
  shortDesc: "+65 Health",
  description: "+65 Health",
  iconPath:
    "/lol-game-data/assets/v1/perk-images/statmods/statmodshealthplusicon.png",
};

const SHARD_TENACITY: StatShard = {
  id: 5013,
  name: "Tenacity & Slow Resist",
  shortDesc: "+10% Tenacity & Slow Resist",
  description: "+10% Tenacity and Slow Resist",
  iconPath:
    "/lol-game-data/assets/v1/perk-images/statmods/statmodstenacityicon.png",
};

export const LEGACY_STAT_SHARDS: Readonly<Record<number, StatShard>> = {
  5002: {
    id: 5002,
    name: "Armor",
    shortDesc: "+6 Armor",
    description: "+6 Armor (Legacy stat shard)",
    iconPath:
      "/lol-game-data/assets/v1/perk-images/statmods/statmodsarmoricon.png",
    legacy: true,
  },
  5003: {
    id: 5003,
    name: "Magic Resist",
    shortDesc: "+8 Magic Resist",
    description: "+8 Magic Resist (Legacy stat shard)",
    iconPath:
      "/lol-game-data/assets/v1/perk-images/statmods/statmodsmagicresicon.png",
    legacy: true,
  },
};

export const STAT_SHARD_ROWS: readonly StatShardRow[] = [
  {
    rowIndex: 0,
    label: "Offense",
    shards: [SHARD_ADAPTIVE_FORCE, SHARD_ATTACK_SPEED, SHARD_ABILITY_HASTE],
  },
  {
    rowIndex: 1,
    label: "Flex",
    shards: [SHARD_ADAPTIVE_FORCE, SHARD_MOVE_SPEED, SHARD_HEALTH_SCALING],
  },
  {
    rowIndex: 2,
    label: "Defense",
    shards: [SHARD_HEALTH_FLAT, SHARD_TENACITY, SHARD_HEALTH_SCALING],
  },
] as const;

export const STAT_SHARDS_BY_ID: Readonly<Record<number, StatShard>> = {
  [SHARD_ADAPTIVE_FORCE.id]: SHARD_ADAPTIVE_FORCE,
  [SHARD_ATTACK_SPEED.id]: SHARD_ATTACK_SPEED,
  [SHARD_ABILITY_HASTE.id]: SHARD_ABILITY_HASTE,
  [SHARD_MOVE_SPEED.id]: SHARD_MOVE_SPEED,
  [SHARD_HEALTH_SCALING.id]: SHARD_HEALTH_SCALING,
  [SHARD_HEALTH_FLAT.id]: SHARD_HEALTH_FLAT,
  [SHARD_TENACITY.id]: SHARD_TENACITY,
  ...LEGACY_STAT_SHARDS,
};

export function getStatShardMeta(shardId: number): StatShard | undefined {
  return STAT_SHARDS_BY_ID[shardId];
}

function getStyle(
  stylesById: RuneStylesLookup,
  styleId: number
): RuneStyleLike | undefined {
  if (stylesById instanceof Map) {
    return stylesById.get(styleId);
  }
  return (stylesById as Readonly<Record<number, RuneStyleLike>>)[styleId];
}

function slotContainsRune(slot: RuneSlotLike | undefined, runeId: number): boolean {
  if (!slot) return false;
  return slot.runes.some((rune) => rune.id === runeId);
}

/**
 * Validates a full 9-perk League of Legends rune page selection:
 * - Primary and secondary styles must exist and differ
 * - Exactly 9 perks: [keystone, p1, p2, p3, s1, s2, shard0, shard1, shard2]
 * - Primary perks must match primary style slots 0..3 respectively
 * - Secondary perks must belong to two distinct rows in secondary style slots 1..3
 * - Stat shards must match STAT_SHARD_ROWS 0..2 respectively
 */
export function validateRunePageSelection(
  primaryStyleId: number,
  subStyleId: number,
  selectedPerkIds: readonly number[],
  stylesById: RuneStylesLookup
): RuneValidationResult {
  const errors: string[] = [];

  const primaryStyle = getStyle(stylesById, primaryStyleId);
  if (!primaryStyle) {
    errors.push(`Unknown primary rune style ID: ${primaryStyleId}`);
  }

  const subStyle = getStyle(stylesById, subStyleId);
  if (!subStyle) {
    errors.push(`Unknown secondary rune style ID: ${subStyleId}`);
  }

  if (primaryStyle && subStyle && primaryStyleId === subStyleId) {
    errors.push("Primary and secondary rune styles must be different");
  }

  if (selectedPerkIds.length !== 9) {
    errors.push(
      `Expected exactly 9 selected perks (4 primary, 2 secondary, 3 stat shards), got ${selectedPerkIds.length}`
    );
    return { valid: false, errors };
  }

  // Primary slots (indices 0..3: Keystone + 3 primary rows)
  if (primaryStyle) {
    for (let slotIndex = 0; slotIndex < 4; slotIndex++) {
      const perkId = selectedPerkIds[slotIndex];
      const slot = primaryStyle.slots[slotIndex];
      if (!slotContainsRune(slot, perkId)) {
        const slotLabel = slotIndex === 0 ? "keystone" : `primary row ${slotIndex}`;
        errors.push(
          `Perk ${perkId} is not valid for ${slotLabel} in primary style ${primaryStyleId}`
        );
      }
    }
  }

  // Secondary slots (indices 4..5: 2 runes from different non-keystone rows 1..3)
  if (subStyle) {
    const secondaryRows = subStyle.slots.slice(1, 4);
    const sec1 = selectedPerkIds[4];
    const sec2 = selectedPerkIds[5];

    const row1 = secondaryRows.findIndex((slot) => slotContainsRune(slot, sec1));
    const row2 = secondaryRows.findIndex((slot) => slotContainsRune(slot, sec2));

    if (row1 === -1) {
      errors.push(
        `Secondary perk ${sec1} does not belong to non-keystone slots of style ${subStyleId}`
      );
    }
    if (row2 === -1) {
      errors.push(
        `Secondary perk ${sec2} does not belong to non-keystone slots of style ${subStyleId}`
      );
    }
    if (row1 !== -1 && row2 !== -1 && row1 === row2) {
      errors.push(
        `Secondary perks ${sec1} and ${sec2} cannot come from the same row (row ${row1 + 1})`
      );
    }
    if (sec1 === sec2 && sec1 !== 0) {
      errors.push(`Duplicate secondary perk ID: ${sec1}`);
    }
  }

  // Stat shards (indices 6..8: Offense, Flex, Defense)
  for (let rowIndex = 0; rowIndex < STAT_SHARD_ROWS.length; rowIndex++) {
    const shardId = selectedPerkIds[6 + rowIndex];
    const row = STAT_SHARD_ROWS[rowIndex];
    const isAllowed = row.shards.some((shard) => shard.id === shardId);
    if (!isAllowed) {
      errors.push(
        `Stat shard ${shardId} is not valid for ${row.label} row (row ${rowIndex})`
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Applies Riot's exact 2-row sliding secondary rune picker rule:
 * - Accepts either the full 4-slot style array `[keystone, row1, row2, row3]`
 *   or the 3 secondary rows `[row1, row2, row3]`.
 * - Picking a rune in the same row as an already-selected secondary rune
 *   replaces that row's rune in place.
 * - Picking a rune in a 3rd row shifts `[rowB, newlyClicked]`.
 */
export function applySecondaryRuneSelection(
  currentSecondary: [number, number],
  subStyleSlots: ReadonlyArray<{ runes: ReadonlyArray<{ id: number }> }>,
  clickedRuneId: number
): [number, number] {
  const secondaryRows =
    subStyleSlots.length >= 4 ? subStyleSlots.slice(1, 4) : subStyleSlots;

  const findRow = (runeId: number): number => {
    if (!runeId) return -1;
    return secondaryRows.findIndex((slot) =>
      slot.runes.some((rune) => rune.id === runeId)
    );
  };

  const clickedRow = findRow(clickedRuneId);
  const [slotA, slotB] = currentSecondary;

  if (clickedRow === -1) {
    return [slotA, slotB];
  }

  if (clickedRuneId === slotA || clickedRuneId === slotB) {
    return [slotA, slotB];
  }

  const rowA = findRow(slotA);
  const rowB = findRow(slotB);

  if (rowA === -1 && rowB === -1) {
    return [clickedRuneId, 0];
  }

  if (rowA !== -1 && rowB === -1) {
    if (clickedRow === rowA) {
      return [clickedRuneId, 0];
    }
    return [slotA, clickedRuneId];
  }

  if (rowA === -1 && rowB !== -1) {
    if (clickedRow === rowB) {
      return [0, clickedRuneId];
    }
    return [slotB, clickedRuneId];
  }

  // Both slots are filled with valid secondary runes from distinct rows.
  if (clickedRow === rowA) {
    return [clickedRuneId, slotB];
  }
  if (clickedRow === rowB) {
    return [slotA, clickedRuneId];
  }

  // Clicked in the 3rd row: slide window to [slotB, clickedRuneId].
  return [slotB, clickedRuneId];
}
