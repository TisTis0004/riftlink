import { describe, expect, it } from "vitest";
import {
  CUSTOM_GAME_QUEUE_ID,
  PRACTICE_TOOL_QUEUE_ID,
  filterAndNormalizeQueues,
  getCleanQueueDisplayName,
  isPlayableLeagueQueue,
  type GameQueue,
} from "../src/index.js";

function makeQueue(overrides: Partial<GameQueue> & { id: number }): GameQueue {
  return {
    name: "",
    shortName: "",
    description: "",
    category: "PvP",
    gameMode: "CLASSIC",
    mapId: 11,
    numPlayersPerTeam: 5,
    queueAvailability: "Available",
    showPositionSelector: false,
    isRanked: false,
    ...overrides,
  };
}

describe("Curated League queue filtering & Practice Tool naming", () => {
  it("filters out rubbish/internal queues (Queue #4510, invisible, TFT, tutorials, custom templates)", () => {
    const rawFromRealLcu: GameQueue[] = [
      // Official playable modes
      makeQueue({ id: 480, name: "Swiftplay", gameMode: "SWIFTPLAY", isVisible: true }),
      makeQueue({ id: 400, name: "Normal Draft", isVisible: true }),
      makeQueue({ id: 420, name: "Ranked Solo/Duo", isRanked: true, isVisible: true }),
      makeQueue({ id: 440, name: "Ranked Flex", isRanked: true, isVisible: true }),
      makeQueue({ id: 450, name: "ARAM", gameMode: "ARAM", mapId: 12, isVisible: true }),
      makeQueue({ id: 1700, name: "Arena", gameMode: "CHERRY", mapId: 30, numPlayersPerTeam: 2, isVisible: true }),
      makeQueue({ id: 890, name: "Co-op vs. AI", category: "VersusAi", isVisible: true }),

      // Rubbish / internal queues returned by real LCU
      makeQueue({ id: 4510, name: "", shortName: "", description: "", isVisible: false }),
      makeQueue({ id: 4510, name: "Queue #4510", shortName: "", isVisible: true }),
      makeQueue({ id: 4520, name: "INTERNAL_BRAWL_STAGING", isVisible: true }),
      makeQueue({ id: 4530, name: "Mystery Mode", isVisible: undefined }), // unknown & not explicitly visible
      makeQueue({ id: 2000, name: "Tutorial 1", gameMode: "TUTORIAL_MODULE_1", isVisible: true }),
      makeQueue({ id: 1090, name: "Teamfight Tactics", gameMode: "TFT", isVisible: true }),
      makeQueue({ id: 1100, name: "Ranked TFT", gameMode: "TFT", isVisible: true }),
      makeQueue({ id: 6100, name: "Tocker's Trials", gameMode: "TFT", isVisible: true }),
      makeQueue({ id: 0, name: "Custom", category: "Custom", isVisible: true }),
      makeQueue({ id: 900, name: "ARURF", gameMode: "URF", queueAvailability: "PlatformDisabled", isVisible: true }),
      // Duplicate Arena ID should be deduplicated cleanly
      makeQueue({ id: 1710, name: "Arena", gameMode: "CHERRY", mapId: 30, numPlayersPerTeam: 2, isVisible: true }),
      // Future visible seasonal rotating mode with a genuine name should be kept
      makeQueue({ id: 2550, name: "Doom Bots", description: "Battle nightmare bots", gameMode: "DOOMBOTS", isVisible: true }),
    ];

    const cleaned = filterAndNormalizeQueues(rawFromRealLcu);
    const ids = cleaned.map((q) => q.id);

    expect(ids).toEqual([480, 400, 420, 440, 450, 1700, 890, 2550]);
    expect(cleaned.some((q) => q.id === 4510 || q.name.includes("4510"))).toBe(false);
    expect(cleaned.find((q) => q.id === 480)?.name).toBe("Swiftplay");
    expect(cleaned.find((q) => q.id === 400)?.name).toBe("Draft Pick");
    expect(cleaned.find((q) => q.id === 890)?.name).toBe("Co-op vs. AI (Intermediate)");
  });

  it("rejects raw Queue #xxxx placeholders and resolves Practice Tool display name", () => {
    expect(
      isPlayableLeagueQueue(
        makeQueue({ id: 4510, name: "Queue #4510", isVisible: true })
      )
    ).toBe(false);

    expect(getCleanQueueDisplayName(PRACTICE_TOOL_QUEUE_ID)).toBe("Practice Tool");
    expect(getCleanQueueDisplayName(CUSTOM_GAME_QUEUE_ID)).toBe("Custom Game");
    expect(getCleanQueueDisplayName(0, null, "PRACTICETOOL")).toBe("Practice Tool");
    expect(getCleanQueueDisplayName(480)).toBe("Swiftplay");
    expect(getCleanQueueDisplayName(420)).toBe("Ranked Solo/Duo");
  });
});
