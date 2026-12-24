import type { GameQueue } from "./lcu-types.js";

/** Synthetic queue ID used across RiftLink for launching a Practice Tool custom lobby. */
export const PRACTICE_TOOL_QUEUE_ID = -1;

/** Synthetic queue ID used across RiftLink for launching a Custom Game lobby. */
export const CUSTOM_GAME_QUEUE_ID = -2;

export type KnownQueueGroup = "sr" | "aram" | "featured" | "coop";

export interface KnownQueueMetadata {
  title: string;
  subtitle: string;
  group: KnownQueueGroup;
  order: number;
  isRanked?: boolean;
}

/**
 * Authoritative catalog of official playable League of Legends queues,
 * mirroring the League Client Play hierarchy (Summoner's Rift, ARAM,
 * Rotating/Featured modes, and Co-op vs. AI).
 */
export const KNOWN_QUEUE_CATALOG: Readonly<Record<number, KnownQueueMetadata>> = {
  // ---- Summoner's Rift PvP ----
  480: {
    title: "Swiftplay",
    subtitle: "Fast-paced 5v5 Summoner's Rift — pick champions upfront",
    group: "sr",
    order: 1,
  },
  490: {
    title: "Quickplay",
    subtitle: "Fast 5v5 Summoner's Rift — pick champions before queueing",
    group: "sr",
    order: 2,
  },
  430: {
    title: "Blind Pick",
    subtitle: "Classic 5v5 Blind Pick on Summoner's Rift",
    group: "sr",
    order: 3,
  },
  400: {
    title: "Draft Pick",
    subtitle: "5v5 Normal Draft with bans and role selection",
    group: "sr",
    order: 4,
  },
  420: {
    title: "Ranked Solo/Duo",
    subtitle: "Climb the competitive ladder solo or with a duo",
    group: "sr",
    order: 5,
    isRanked: true,
  },
  440: {
    title: "Ranked Flex",
    subtitle: "Competitive 5v5 ranked queue for 1, 2, 3, or 5 players",
    group: "sr",
    order: 6,
    isRanked: true,
  },

  // ---- ARAM ----
  450: {
    title: "ARAM",
    subtitle: "5v5 All Random All Mid on Howling Abyss",
    group: "aram",
    order: 1,
  },
  2400: {
    title: "ARAM: Mayhem",
    subtitle: "Special All Random All Mid event queue",
    group: "aram",
    order: 2,
  },

  // ---- Featured / Rotating Modes ----
  1700: {
    title: "Arena",
    subtitle: "2v2v2v2v2v2v2v2 augment-powered duos combat",
    group: "featured",
    order: 1,
  },
  1710: {
    title: "Arena",
    subtitle: "Augment-powered multi-team Arena combat",
    group: "featured",
    order: 2,
  },
  900: {
    title: "ARURF",
    subtitle: "5v5 All Random Ultra Rapid Fire",
    group: "featured",
    order: 3,
  },
  1900: {
    title: "Pick URF",
    subtitle: "5v5 Ultra Rapid Fire — choose your champion",
    group: "featured",
    order: 4,
  },
  1400: {
    title: "Ultimate Spellbook",
    subtitle: "5v5 Summoner's Rift with bonus ultimate abilities",
    group: "featured",
    order: 5,
  },
  1020: {
    title: "One For All",
    subtitle: "5v5 where all teammates play the same champion",
    group: "featured",
    order: 6,
  },
  1300: {
    title: "Nexus Blitz",
    subtitle: "Fast-paced 5v5 minigame battleground",
    group: "featured",
    order: 7,
  },
  2300: {
    title: "Brawl",
    subtitle: "Fast-paced 5v5 teamfight mode",
    group: "featured",
    order: 8,
  },
  700: {
    title: "Clash",
    subtitle: "5v5 competitive bracket tournament",
    group: "featured",
    order: 9,
  },
  720: {
    title: "ARAM Clash",
    subtitle: "5v5 Howling Abyss tournament bracket",
    group: "featured",
    order: 10,
  },

  // ---- Co-op vs. AI ----
  870: {
    title: "Co-op vs. AI (Intro)",
    subtitle: "5v5 Summoner's Rift vs. Intro Bots",
    group: "coop",
    order: 20,
  },
  830: {
    title: "Co-op vs. AI (Intro)",
    subtitle: "5v5 Summoner's Rift vs. Intro Bots",
    group: "coop",
    order: 20,
  },
  880: {
    title: "Co-op vs. AI (Beginner)",
    subtitle: "5v5 Summoner's Rift vs. Beginner Bots",
    group: "coop",
    order: 21,
  },
  840: {
    title: "Co-op vs. AI (Beginner)",
    subtitle: "5v5 Summoner's Rift vs. Beginner Bots",
    group: "coop",
    order: 21,
  },
  890: {
    title: "Co-op vs. AI (Intermediate)",
    subtitle: "5v5 Summoner's Rift vs. Intermediate Bots",
    group: "coop",
    order: 22,
  },
  850: {
    title: "Co-op vs. AI (Intermediate)",
    subtitle: "5v5 Summoner's Rift vs. Intermediate Bots",
    group: "coop",
    order: 22,
  },
};

const TFT_TEXT_RE = /\btft\b|teamfight\s*tactics|hyper\s*roll|double\s*up|tocker|choncc|pengu/i;
const INTERNAL_OR_TUTORIAL_RE =
  /\btutorial\b|\bplaceholder\b|\binternal\b|\bscripted\b|\bstaging\b|\bdebug\b|\btest\b|\bdev\b|\bqa\b|\bcustom\b|practice\s*tool|bot\s*test/i;
const RAW_QUEUE_PLACEHOLDER_RE = /^queue\s*#?\d+$/i;
const RAW_ENUM_KEY_RE = /^[A-Z0-9_.-]+$/;

function isTftQueue(queue: GameQueue): boolean {
  const mode = (queue.gameMode || "").trim().toUpperCase();
  if (mode === "TFT" || mode.startsWith("TFT_")) return true;
  if (
    (queue.id >= 1090 && queue.id <= 1199) ||
    (queue.id >= 6000 && queue.id <= 6299)
  ) {
    return true;
  }
  const combined = `${queue.name ?? ""} ${queue.shortName ?? ""} ${queue.description ?? ""} ${queue.type ?? ""}`;
  return TFT_TEXT_RE.test(combined);
}

function pickCandidateHumanName(queue: GameQueue): string {
  const candidates = [queue.name, queue.shortName, queue.description];
  for (const raw of candidates) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (RAW_QUEUE_PLACEHOLDER_RE.test(trimmed)) continue;
    if (RAW_ENUM_KEY_RE.test(trimmed)) continue;
    if ((trimmed.match(/[A-Za-z]/g) ?? []).length < 3) continue;
    return trimmed;
  }
  return "";
}

/**
 * Returns true if a raw LCU `/lol-game-queues/v1/queues` entry is a genuine,
 * user-playable League of Legends matchmaking queue (filtering out hidden/internal
 * Riot entries like Queue #4510, tutorials, custom templates, and TFT queues).
 */
export function isPlayableLeagueQueue(queue: GameQueue): boolean {
  if (!queue || typeof queue.id !== "number" || !Number.isFinite(queue.id)) {
    return false;
  }
  if (queue.id <= 0) return false;
  if (queue.isVisible === false) return false;
  if (queue.queueAvailability && queue.queueAvailability !== "Available") {
    return false;
  }

  const category = (queue.category || "").trim();
  if (category === "Custom" || category === "Alpha") {
    return false;
  }

  if (isTftQueue(queue)) {
    return false;
  }

  // Tutorial & internal module queue ranges
  if (queue.id >= 2000 && queue.id <= 2099) {
    return false;
  }

  const mode = (queue.gameMode || "").trim().toUpperCase();
  if (mode.startsWith("TUTORIAL") || mode === "PRACTICETOOL") {
    return false;
  }

  // Known official Riot queues are always recognized when Available & not hidden
  if (Object.prototype.hasOwnProperty.call(KNOWN_QUEUE_CATALOG, queue.id)) {
    return true;
  }

  // Unknown queues (e.g., future seasonal rotating modes) MUST be explicitly marked
  // visible by LCU AND carry a clean human-readable title (never "Queue #4510" or enum keys)
  if (queue.isVisible !== true) {
    return false;
  }

  const combinedText = `${queue.name ?? ""} ${queue.shortName ?? ""} ${queue.description ?? ""} ${queue.type ?? ""}`;
  if (INTERNAL_OR_TUTORIAL_RE.test(combinedText)) {
    return false;
  }

  const humanName = pickCandidateHumanName(queue);
  return humanName.length > 0;
}

/**
 * Filters raw LCU queues down to genuine playable League queues, enriches known
 * queues with clean consumer-friendly names/descriptions, and removes duplicates
 * (such as duplicate Co-op or Arena template IDs with identical names).
 */
export function filterAndNormalizeQueues(queues: readonly GameQueue[]): GameQueue[] {
  if (!Array.isArray(queues)) return [];

  const seenIds = new Set<number>();
  const seenTitleKeys = new Set<string>();
  const normalized: GameQueue[] = [];

  for (const raw of queues) {
    if (!isPlayableLeagueQueue(raw)) continue;
    if (seenIds.has(raw.id)) continue;

    const known = KNOWN_QUEUE_CATALOG[raw.id];
    const cleanName = known ? known.title : pickCandidateHumanName(raw);
    if (!cleanName) continue;

    const groupKey = known ? known.group : (raw.category || "other").toLowerCase();
    const dedupeKey = `${groupKey}:${cleanName.toLowerCase()}`;
    if (seenTitleKeys.has(dedupeKey)) continue;

    seenIds.add(raw.id);
    seenTitleKeys.add(dedupeKey);

    const cleanDescription = known
      ? known.subtitle
      : (raw.description &&
          raw.description.trim().length > 0 &&
          !RAW_ENUM_KEY_RE.test(raw.description.trim())
          ? raw.description.trim()
          : cleanName);

    normalized.push({
      ...raw,
      name: cleanName,
      shortName: raw.shortName?.trim() || cleanName,
      description: cleanDescription,
      isRanked: Boolean(raw.isRanked || known?.isRanked),
    });
  }

  return normalized;
}

/**
 * Resolves a clean human-readable queue display name for lobbies, invitations,
 * and match history, including Practice Tool and all official League queues.
 */
export function getCleanQueueDisplayName(
  queueId: number,
  queue?: GameQueue | null,
  fallbackGameMode?: string
): string {
  const upperMode = (fallbackGameMode || queue?.gameMode || "")
    .trim()
    .toUpperCase();
  if (queueId === PRACTICE_TOOL_QUEUE_ID || upperMode === "PRACTICETOOL") {
    return "Practice Tool";
  }
  if (queueId === CUSTOM_GAME_QUEUE_ID) {
    return "Custom Game";
  }

  const known = KNOWN_QUEUE_CATALOG[queueId];
  if (known) {
    return known.title;
  }

  if (queue) {
    const clean = pickCandidateHumanName(queue);
    if (clean) return clean;
  }

  switch (upperMode) {
    case "CLASSIC":
      return "Summoner's Rift";
    case "SWIFTPLAY":
      return "Swiftplay";
    case "ARAM":
      return "ARAM";
    case "CHERRY":
      return "Arena";
    case "URF":
      return "URF";
    case "ULTBOOK":
      return "Ultimate Spellbook";
    case "ONEFORALL":
      return "One For All";
    case "NEXUSBLITZ":
      return "Nexus Blitz";
    default:
      return fallbackGameMode?.trim() || "Custom Game";
  }
}
