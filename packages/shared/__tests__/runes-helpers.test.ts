import { describe, expect, it } from "vitest";
import {
  DEFAULT_RUNE_TREES,
  LEGACY_STAT_SHARDS,
  STAT_SHARD_ROWS,
  applySecondaryRuneSelection,
  getStatShardMeta,
  validateRunePageSelection,
  type RuneStyleLike,
} from "../src/index.js";

const stylesByIdRecord: Record<number, RuneStyleLike> = Object.fromEntries(
  DEFAULT_RUNE_TREES.map((tree) => [tree.id, tree])
);

const stylesByIdMap = new Map<number, RuneStyleLike>(
  DEFAULT_RUNE_TREES.map((tree) => [tree.id, tree])
);

// Precision (8000) + Domination (8100):
// Primary: Conqueror (8010), Triumph (9111), Legend: Alacrity (9104), Coup de Grace (8014)
// Secondary: Taste of Blood (8139, row 1), Treasure Hunter (8135, row 3)
// Shards: Adaptive Force (5008), Adaptive Force (5008), Health Scaling (5001)
const VALID_PERKS = [8010, 9111, 9104, 8014, 8139, 8135, 5008, 5008, 5001];

describe("@riftlink/shared runes-helpers", () => {
  describe("STAT_SHARD_ROWS & getStatShardMeta", () => {
    it("exposes 3 rows of 3 shards and resolves active & legacy shard metadata", () => {
      expect(STAT_SHARD_ROWS).toHaveLength(3);
      expect(STAT_SHARD_ROWS.map((r) => r.label)).toEqual([
        "Offense",
        "Flex",
        "Defense",
      ]);
      for (const row of STAT_SHARD_ROWS) {
        expect(row.shards).toHaveLength(3);
      }

      expect(getStatShardMeta(5008)?.name).toBe("Adaptive Force");
      expect(getStatShardMeta(5013)?.name).toBe("Tenacity & Slow Resist");
      expect(getStatShardMeta(5002)).toEqual(LEGACY_STAT_SHARDS[5002]);
      expect(getStatShardMeta(5002)?.legacy).toBe(true);
      expect(getStatShardMeta(99999)).toBeUndefined();
    });
  });

  describe("validateRunePageSelection", () => {
    it("accepts a valid 9-perk page using either Record or Map lookup", () => {
      expect(
        validateRunePageSelection(8000, 8100, VALID_PERKS, stylesByIdRecord)
      ).toEqual({ valid: true, errors: [] });

      expect(
        validateRunePageSelection(8000, 8100, VALID_PERKS, stylesByIdMap)
      ).toEqual({ valid: true, errors: [] });
    });

    it("rejects wrong perk counts", () => {
      const tooFew = validateRunePageSelection(
        8000,
        8100,
        VALID_PERKS.slice(0, 8),
        stylesByIdRecord
      );
      expect(tooFew.valid).toBe(false);
      expect(tooFew.errors.some((e) => /Expected exactly 9/i.test(e))).toBe(true);

      const tooMany = validateRunePageSelection(
        8000,
        8100,
        [...VALID_PERKS, 5001],
        stylesByIdRecord
      );
      expect(tooMany.valid).toBe(false);
      expect(tooMany.errors.some((e) => /Expected exactly 9/i.test(e))).toBe(true);
    });

    it("rejects identical primary and secondary rune trees", () => {
      const sameTreePerks = [
        8010, 9111, 9104, 8014, 9101, 8017, 5008, 5008, 5001,
      ];
      const result = validateRunePageSelection(
        8000,
        8000,
        sameTreePerks,
        stylesByIdRecord
      );
      expect(result.valid).toBe(false);
      expect(
        result.errors.some((e) => /Primary and secondary rune styles must be different/i.test(e))
      ).toBe(true);
    });

    it("rejects unknown primary or secondary style IDs", () => {
      const result = validateRunePageSelection(
        9999,
        8888,
        VALID_PERKS,
        stylesByIdRecord
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => /Unknown primary rune style/i.test(e))).toBe(true);
      expect(result.errors.some((e) => /Unknown secondary rune style/i.test(e))).toBe(true);
    });

    it("rejects duplicate secondary rows and duplicate secondary perks", () => {
      // Domination row 1 has Cheap Shot (8126) and Taste of Blood (8139)
      const sameRowPerks = [...VALID_PERKS];
      sameRowPerks[4] = 8126;
      sameRowPerks[5] = 8139;

      const sameRowResult = validateRunePageSelection(
        8000,
        8100,
        sameRowPerks,
        stylesByIdRecord
      );
      expect(sameRowResult.valid).toBe(false);
      expect(
        sameRowResult.errors.some((e) => /cannot come from the same row/i.test(e))
      ).toBe(true);

      // Identical secondary perk ID twice
      const dupPerks = [...VALID_PERKS];
      dupPerks[4] = 8139;
      dupPerks[5] = 8139;

      const dupResult = validateRunePageSelection(
        8000,
        8100,
        dupPerks,
        stylesByIdRecord
      );
      expect(dupResult.valid).toBe(false);
      expect(
        dupResult.errors.some((e) => /Duplicate secondary perk ID/i.test(e))
      ).toBe(true);
    });

    it("rejects a keystone placed in a secondary slot", () => {
      // 8112 is Electrocute (Domination keystone, slot 0)
      const keystoneInSecondary = [...VALID_PERKS];
      keystoneInSecondary[4] = 8112;

      const result = validateRunePageSelection(
        8000,
        8100,
        keystoneInSecondary,
        stylesByIdRecord
      );
      expect(result.valid).toBe(false);
      expect(
        result.errors.some((e) => /does not belong to non-keystone slots/i.test(e))
      ).toBe(true);
    });

    it("rejects an invalid keystone or misplaced primary row perk", () => {
      // Electrocute (8112, Domination keystone) placed in Precision primary slot 0
      const wrongKeystone = [...VALID_PERKS];
      wrongKeystone[0] = 8112;

      const keystoneResult = validateRunePageSelection(
        8000,
        8100,
        wrongKeystone,
        stylesByIdRecord
      );
      expect(keystoneResult.valid).toBe(false);
      expect(
        keystoneResult.errors.some((e) => /not valid for keystone/i.test(e))
      ).toBe(true);

      // Legend: Alacrity (9104, row 2) placed in primary row 1
      const wrongRow = [...VALID_PERKS];
      wrongRow[1] = 9104;

      const rowResult = validateRunePageSelection(
        8000,
        8100,
        wrongRow,
        stylesByIdRecord
      );
      expect(rowResult.valid).toBe(false);
      expect(
        rowResult.errors.some((e) => /not valid for primary row 1/i.test(e))
      ).toBe(true);
    });

    it("rejects invalid stat shards in Offense, Flex, and Defense rows (including legacy shards)", () => {
      // Defense-only Health Flat (5011) placed in Offense (row 0)
      const badOffense = [...VALID_PERKS];
      badOffense[6] = 5011;
      const r0 = validateRunePageSelection(8000, 8100, badOffense, stylesByIdRecord);
      expect(r0.valid).toBe(false);
      expect(r0.errors.some((e) => /Offense row/i.test(e))).toBe(true);

      // Offense-only Attack Speed (5005) placed in Flex (row 1)
      const badFlex = [...VALID_PERKS];
      badFlex[7] = 5005;
      const r1 = validateRunePageSelection(8000, 8100, badFlex, stylesByIdRecord);
      expect(r1.valid).toBe(false);
      expect(r1.errors.some((e) => /Flex row/i.test(e))).toBe(true);

      // Legacy Armor shard (5002) placed in Defense (row 2)
      const legacyDefense = [...VALID_PERKS];
      legacyDefense[8] = 5002;
      const r2 = validateRunePageSelection(8000, 8100, legacyDefense, stylesByIdRecord);
      expect(r2.valid).toBe(false);
      expect(r2.errors.some((e) => /Defense row/i.test(e))).toBe(true);
    });
  });

  describe("applySecondaryRuneSelection", () => {
    const domination = DEFAULT_RUNE_TREES.find((t) => t.id === 8100)!;
    // Domination secondary rows:
    // Row 1: Cheap Shot (8126), Taste of Blood (8139), Sudden Impact (8143)
    // Row 2: Sixth Sense (8137), Grisly Mementos (8140), Deep Ward (8141)
    // Row 3: Treasure Hunter (8135), Relentless Hunter (8105), Ultimate Hunter (8106)

    it("swaps in place when picking a different rune in the same row as slotA or slotB", () => {
      // Swap slotA (row 1: 8126 -> 8143)
      expect(
        applySecondaryRuneSelection([8126, 8135], domination.slots, 8143)
      ).toEqual([8143, 8135]);

      // Swap slotB (row 3: 8135 -> 8106)
      expect(
        applySecondaryRuneSelection([8126, 8135], domination.slots, 8106)
      ).toEqual([8126, 8106]);

      // Also works when passed only the 3 secondary rows (slots.slice(1, 4))
      expect(
        applySecondaryRuneSelection([8126, 8135], domination.slots.slice(1, 4), 8139)
      ).toEqual([8139, 8135]);
    });

    it("slides out the oldest row when picking a rune in the 3rd row", () => {
      // Currently [row 1 (8126), row 3 (8135)], click row 2 (8140) -> [8135, 8140]
      const afterThird = applySecondaryRuneSelection(
        [8126, 8135],
        domination.slots,
        8140
      );
      expect(afterThird).toEqual([8135, 8140]);

      // Now click row 1 (8143) -> slides out 8135 -> [8140, 8143]
      const afterFourth = applySecondaryRuneSelection(
        afterThird,
        domination.slots,
        8143
      );
      expect(afterFourth).toEqual([8140, 8143]);
    });

    it("handles partial or empty initial secondary selections cleanly", () => {
      // Empty -> fills slotA
      expect(
        applySecondaryRuneSelection([0, 0], domination.slots, 8126)
      ).toEqual([8126, 0]);

      // Same row while slotB is empty -> replaces slotA
      expect(
        applySecondaryRuneSelection([8126, 0], domination.slots, 8139)
      ).toEqual([8139, 0]);

      // Different row while slotB is empty -> fills slotB
      expect(
        applySecondaryRuneSelection([8139, 0], domination.slots, 8135)
      ).toEqual([8139, 8135]);

      // slotA empty, slotB filled: same row replaces slotB; different row slides [slotB, clicked]
      expect(
        applySecondaryRuneSelection([0, 8135], domination.slots, 8106)
      ).toEqual([0, 8106]);
      expect(
        applySecondaryRuneSelection([0, 8135], domination.slots, 8126)
      ).toEqual([8135, 8126]);
    });

    it("leaves selection unchanged when clicking an already selected rune, a keystone, or unknown ID", () => {
      expect(
        applySecondaryRuneSelection([8126, 8135], domination.slots, 8126)
      ).toEqual([8126, 8135]);
      // Electrocute (8112) is keystone, not a secondary slot
      expect(
        applySecondaryRuneSelection([8126, 8135], domination.slots, 8112)
      ).toEqual([8126, 8135]);
      expect(
        applySecondaryRuneSelection([8126, 8135], domination.slots, 99999)
      ).toEqual([8126, 8135]);
    });
  });
});
