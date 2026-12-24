import {
  DEFAULT_CHAMPIONS,
  DEFAULT_RUNE_TREES,
  DEFAULT_STAT_SHARDS,
  DEFAULT_SUMMONER_SPELLS,
  type ChampionMetadata,
  type ChampionRole,
  type RuneMetadata,
  type RuneSlotMetadata,
  type RuneTreeMetadata,
  type SummonerSpellMetadata,
} from "./champion-roles";
import {
  CHAMPION_PLACEHOLDER_SVG,
  EMOTE_PLACEHOLDER_SVG,
  GAME_MODE_CARD_ART_SVGS,
  GAME_MODE_CREST_SVGS,
  ITEM_EMPTY_SVG,
  LANE_FALLBACK_SVGS,
  PROFILE_PLACEHOLDER_SVG,
  RANK_FALLBACK_SVGS,
  RUNE_PLACEHOLDER_SVG,
  SPELL_PLACEHOLDER_SVG,
  WARD_PLACEHOLDER_SVG,
  type GameModeAssetKey,
  type LaneFallbackKey,
} from "./fallbacks";

export const DDRAGON_BASE = "https://ddragon.leagueoflegends.com";
export const CDRAGON_BASE = "https://raw.communitydragon.org/latest";
export const DEFAULT_DDRAGON_VERSION = "15.6.1";

export interface ResolvedAssetUrl {
  primary: string;
  secondary?: string;
  fallback: string;
}

export interface ItemMetadata {
  id: number;
  name: string;
  plaintext?: string;
}

export interface WardSkinMetadata {
  id: number;
  name: string;
  description?: string;
  wardImagePath?: string;
}

export interface EmoteMetadata {
  id: number;
  name: string;
  inventoryIcon?: string;
}

export interface CdnCatalogState {
  version: string;
  hydrated: boolean;
  lastHydratedAt: number | null;
  champions: Map<number, ChampionMetadata>;
  summonerSpells: Map<number, SummonerSpellMetadata>;
  runeTrees: RuneTreeMetadata[];
  runesById: Map<number, RuneMetadata | RuneTreeMetadata>;
  items: Map<number, ItemMetadata>;
  wardSkins: Map<number, WardSkinMetadata>;
  emotes: Map<number, EmoteMetadata>;
}

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type FetchLike = (
  input: string,
  init?: RequestInit
) => Promise<FetchResponseLike>;

export interface CdnAssetServiceOptions {
  fetchFn?: FetchLike;
  defaultVersion?: string;
  locale?: string;
}

const VALID_RANK_TIERS = new Set<string>([
  "UNRANKED",
  "IRON",
  "BRONZE",
  "SILVER",
  "GOLD",
  "PLATINUM",
  "EMERALD",
  "DIAMOND",
  "MASTER",
  "GRANDMASTER",
  "CHALLENGER",
]);

const POSITION_ALIASES: Record<string, LaneFallbackKey> = {
  TOP: "TOP",
  JUNGLE: "JUNGLE",
  JGL: "JUNGLE",
  JG: "JUNGLE",
  MIDDLE: "MIDDLE",
  MID: "MIDDLE",
  BOTTOM: "BOTTOM",
  BOT: "BOTTOM",
  ADC: "BOTTOM",
  CARRY: "BOTTOM",
  UTILITY: "UTILITY",
  SUPPORT: "UTILITY",
  SUP: "UTILITY",
  FILL: "FILL",
  UNSELECTED: "FILL",
  NONE: "FILL",
};

/**
 * Translates an LCU virtual asset path (such as `/lol-game-data/assets/...`,
 * `/fe/...`, or `/plugins/...`) into a live CommunityDragon URL.
 * Already-absolute HTTP(S) and `data:` URIs are returned unchanged.
 */
export function resolveLcuAssetUrl(
  virtualPath: string,
  version = "latest"
): string {
  const trimmed = virtualPath.trim();
  if (!trimmed) {
    return "";
  }

  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("data:")
  ) {
    return trimmed;
  }

  const normalized = trimmed.replace(/\\/g, "/");
  const lower = normalized.toLowerCase();
  const base = `https://raw.communitydragon.org/${version}`;

  if (lower.startsWith("/lol-game-data/assets/")) {
    const rest = normalized.slice("/lol-game-data/assets/".length);
    return `${base}/plugins/rcp-be-lol-game-data/global/default/${rest.toLowerCase()}`;
  }

  if (lower.startsWith("/fe/") || lower.startsWith("/plugins/")) {
    const rest = normalized.replace(/^\/+/, "");
    return `${base}/${rest.toLowerCase()}`;
  }

  const rest = normalized.replace(/^\/+/, "");
  return `${base}/plugins/rcp-be-lol-game-data/global/default/${rest.toLowerCase()}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function inferRolesFromTags(tags: string[]): ChampionRole[] {
  const roles = new Set<ChampionRole>();
  for (const tag of tags) {
    switch (tag) {
      case "Marksman":
        roles.add("BOTTOM");
        break;
      case "Support":
        roles.add("UTILITY");
        break;
      case "Mage":
        roles.add("MIDDLE");
        break;
      case "Assassin":
        roles.add("MIDDLE");
        roles.add("JUNGLE");
        break;
      case "Fighter":
      case "Tank":
        roles.add("TOP");
        roles.add("JUNGLE");
        break;
      default:
        break;
    }
  }
  return roles.size > 0 ? Array.from(roles) : ["MIDDLE"];
}

function normalizePosition(position: string): LaneFallbackKey {
  const key = position.trim().toUpperCase();
  return POSITION_ALIASES[key] ?? "FILL";
}

function normalizeRankTier(tier?: string | null): string {
  if (typeof tier !== "string") return "UNRANKED";
  const upper = tier.trim().toUpperCase();
  return VALID_RANK_TIERS.has(upper) ? upper : "UNRANKED";
}

function resolveSkinParts(
  championId: number,
  skinIdOrNum: number
): { skinId: number; skinNum: number } {
  const safeVal = Number.isFinite(skinIdOrNum) ? Math.max(0, Math.floor(skinIdOrNum)) : 0;
  if (safeVal >= 1000) {
    return {
      skinId: safeVal,
      skinNum: safeVal % 1000,
    };
  }
  return {
    skinId: championId * 1000 + safeVal,
    skinNum: safeVal,
  };
}

function indexRuneTrees(
  trees: RuneTreeMetadata[]
): Map<number, RuneMetadata | RuneTreeMetadata> {
  const map = new Map<number, RuneMetadata | RuneTreeMetadata>();
  for (const tree of trees) {
    map.set(tree.id, tree);
    for (const slot of tree.slots) {
      for (const rune of slot.runes) {
        map.set(rune.id, rune);
      }
    }
  }
  return map;
}

/**
 * Dynamic CDN Asset & Game Data Service for RiftLink.
 * Boots instantaneously from the built-in offline catalog and hydrates live
 * metadata from Riot Data Dragon and CommunityDragon with zero-crash fallbacks.
 */
export class CdnAssetService {
  private readonly fetchFn?: FetchLike;
  private readonly locale: string;
  private readonly state: CdnCatalogState;
  private inflightHydration: Promise<CdnCatalogState> | null = null;

  constructor(options: CdnAssetServiceOptions = {}) {
    this.fetchFn = options.fetchFn;
    this.locale = options.locale ?? "en_US";

    const champions = new Map<number, ChampionMetadata>();
    for (const champ of DEFAULT_CHAMPIONS) {
      champions.set(champ.id, { ...champ, roles: [...champ.roles], tags: [...champ.tags] });
    }

    const summonerSpells = new Map<number, SummonerSpellMetadata>();
    for (const spell of DEFAULT_SUMMONER_SPELLS) {
      summonerSpells.set(spell.id, { ...spell, modes: [...spell.modes] });
    }

    const runeTrees: RuneTreeMetadata[] = DEFAULT_RUNE_TREES.map((tree) => ({
      ...tree,
      slots: tree.slots.map((slot) => ({
        runes: slot.runes.map((rune) => ({ ...rune })),
      })),
    }));

    this.state = {
      version: options.defaultVersion ?? DEFAULT_DDRAGON_VERSION,
      hydrated: false,
      lastHydratedAt: null,
      champions,
      summonerSpells,
      runeTrees,
      runesById: indexRuneTrees(runeTrees),
      items: new Map<number, ItemMetadata>(),
      wardSkins: new Map<number, WardSkinMetadata>(),
      emotes: new Map<number, EmoteMetadata>(),
    };
  }

  private getFetch(): FetchLike | null {
    if (this.fetchFn) {
      return this.fetchFn;
    }
    if (typeof globalThis.fetch === "function") {
      return (input, init) => globalThis.fetch(input, init);
    }
    return null;
  }

  private async fetchJson(url: string): Promise<unknown> {
    const fetcher = this.getFetch();
    if (!fetcher) {
      throw new Error("Fetch API unavailable");
    }
    const response = await fetcher(url);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} fetching ${url}`);
    }
    return response.json();
  }

  /**
   * Hydrates live patch version, champions, summoner spells, runes, items,
   * ward skins, and emotes from Data Dragon and CommunityDragon in parallel.
   * Never throws when offline — preserves the offline baseline cleanly.
   */
  async hydrate(force = false): Promise<CdnCatalogState> {
    if (this.state.hydrated && !force) {
      return this.state;
    }
    if (this.inflightHydration && !force) {
      return this.inflightHydration;
    }

    const run = async (): Promise<CdnCatalogState> => {
      const fetcher = this.getFetch();
      if (!fetcher) {
        return this.state;
      }

      let anySucceeded = false;

      // Step 1: Resolve latest Data Dragon patch version
      try {
        const versionsData = await this.fetchJson(`${DDRAGON_BASE}/api/versions.json`);
        if (
          Array.isArray(versionsData) &&
          versionsData.length > 0 &&
          typeof versionsData[0] === "string" &&
          versionsData[0].trim().length > 0
        ) {
          this.state.version = versionsData[0].trim();
          anySucceeded = true;
        }
      } catch {
        // Keep current version fallback
      }

      const ver = this.state.version;
      const loc = this.locale;

      // Step 2: Hydrate all catalogs in parallel with Promise.allSettled
      const [
        championsRes,
        summonersRes,
        runesRes,
        itemsRes,
        wardsRes,
        emotesRes,
      ] = await Promise.allSettled([
        this.fetchJson(`${DDRAGON_BASE}/cdn/${ver}/data/${loc}/champion.json`),
        this.fetchJson(`${DDRAGON_BASE}/cdn/${ver}/data/${loc}/summoner.json`),
        this.fetchJson(`${DDRAGON_BASE}/cdn/${ver}/data/${loc}/runesReforged.json`),
        this.fetchJson(`${DDRAGON_BASE}/cdn/${ver}/data/${loc}/item.json`),
        this.fetchJson(
          `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/ward-skins.json`
        ),
        this.fetchJson(
          `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/summoner-emotes.json`
        ),
      ]);

      if (championsRes.status === "fulfilled") {
        if (this.mergeChampionsPayload(championsRes.value)) {
          anySucceeded = true;
        }
      }

      if (summonersRes.status === "fulfilled") {
        if (this.mergeSummonerSpellsPayload(summonersRes.value)) {
          anySucceeded = true;
        }
      }

      if (runesRes.status === "fulfilled") {
        if (this.mergeRunesPayload(runesRes.value)) {
          anySucceeded = true;
        }
      }

      if (itemsRes.status === "fulfilled") {
        if (this.mergeItemsPayload(itemsRes.value)) {
          anySucceeded = true;
        }
      }

      if (wardsRes.status === "fulfilled") {
        if (this.mergeWardSkinsPayload(wardsRes.value)) {
          anySucceeded = true;
        }
      }

      if (emotesRes.status === "fulfilled") {
        if (this.mergeEmotesPayload(emotesRes.value)) {
          anySucceeded = true;
        }
      }

      if (anySucceeded) {
        this.state.hydrated = true;
        this.state.lastHydratedAt = Date.now();
      }

      return this.state;
    };

    const promise = run().finally(() => {
      if (this.inflightHydration === promise) {
        this.inflightHydration = null;
      }
    });

    this.inflightHydration = promise;
    return promise;
  }

  private mergeChampionsPayload(payload: unknown): boolean {
    if (!isRecord(payload) || !isRecord(payload.data)) {
      return false;
    }

    let updated = 0;
    for (const [entryKey, raw] of Object.entries(payload.data)) {
      if (!isRecord(raw)) continue;
      const numericId = Number(raw.key);
      if (!Number.isInteger(numericId) || numericId <= 0) continue;

      const ddragonKey =
        typeof raw.id === "string" && raw.id.length > 0 ? raw.id : entryKey;
      const name = typeof raw.name === "string" ? raw.name : ddragonKey;
      const title = typeof raw.title === "string" ? raw.title : "";
      const tags = Array.isArray(raw.tags)
        ? raw.tags.filter((t): t is string => typeof t === "string")
        : [];

      const existing = this.state.champions.get(numericId);
      const roles =
        existing && existing.roles.length > 0
          ? existing.roles
          : inferRolesFromTags(tags);

      this.state.champions.set(numericId, {
        id: numericId,
        key: ddragonKey,
        name,
        title: title || existing?.title || "",
        roles,
        tags: tags.length > 0 ? tags : existing?.tags ?? [],
      });
      updated++;
    }

    return updated > 0;
  }

  private mergeSummonerSpellsPayload(payload: unknown): boolean {
    if (!isRecord(payload) || !isRecord(payload.data)) {
      return false;
    }

    let updated = 0;
    for (const [entryKey, raw] of Object.entries(payload.data)) {
      if (!isRecord(raw)) continue;
      const numericId = Number(raw.key);
      if (!Number.isInteger(numericId) || numericId <= 0) continue;

      const existing = this.state.summonerSpells.get(numericId);
      const spellKey =
        typeof raw.id === "string" && raw.id.length > 0 ? raw.id : entryKey;
      const name = typeof raw.name === "string" ? raw.name : existing?.name ?? spellKey;
      const description =
        typeof raw.description === "string"
          ? raw.description
          : existing?.description ?? "";

      let imageFile = existing?.imageFile ?? `${spellKey}.png`;
      if (isRecord(raw.image) && typeof raw.image.full === "string" && raw.image.full) {
        imageFile = raw.image.full;
      }

      let cooldown = existing?.cooldown ?? 0;
      if (Array.isArray(raw.cooldown) && typeof raw.cooldown[0] === "number") {
        cooldown = raw.cooldown[0];
      } else if (typeof raw.cooldown === "number") {
        cooldown = raw.cooldown;
      }

      const modes = Array.isArray(raw.modes)
        ? raw.modes.filter((m): m is string => typeof m === "string")
        : existing?.modes ?? [];

      this.state.summonerSpells.set(numericId, {
        id: numericId,
        key: spellKey,
        name,
        description,
        imageFile,
        cooldown,
        modes,
      });
      updated++;
    }

    return updated > 0;
  }

  private mergeRunesPayload(payload: unknown): boolean {
    if (!Array.isArray(payload) || payload.length === 0) {
      return false;
    }

    const parsedTrees: RuneTreeMetadata[] = [];
    for (const rawTree of payload) {
      if (!isRecord(rawTree)) continue;
      const id = Number(rawTree.id);
      if (!Number.isInteger(id) || id <= 0) continue;

      const key = typeof rawTree.key === "string" ? rawTree.key : String(id);
      const name = typeof rawTree.name === "string" ? rawTree.name : key;
      const icon = typeof rawTree.icon === "string" ? rawTree.icon : "";
      const rawSlots = Array.isArray(rawTree.slots) ? rawTree.slots : [];

      const slots: RuneSlotMetadata[] = [];
      for (const rawSlot of rawSlots) {
        if (!isRecord(rawSlot) || !Array.isArray(rawSlot.runes)) continue;
        const runes: RuneMetadata[] = [];
        for (const rawRune of rawSlot.runes) {
          if (!isRecord(rawRune)) continue;
          const runeId = Number(rawRune.id);
          if (!Number.isInteger(runeId) || runeId <= 0) continue;
          runes.push({
            id: runeId,
            key: typeof rawRune.key === "string" ? rawRune.key : String(runeId),
            name: typeof rawRune.name === "string" ? rawRune.name : String(runeId),
            icon: typeof rawRune.icon === "string" ? rawRune.icon : "",
            shortDesc: typeof rawRune.shortDesc === "string" ? rawRune.shortDesc : "",
            longDesc: typeof rawRune.longDesc === "string" ? rawRune.longDesc : undefined,
          });
        }
        if (runes.length > 0) {
          slots.push({ runes });
        }
      }

      if (slots.length > 0) {
        parsedTrees.push({ id, key, name, icon, slots });
      }
    }

    if (parsedTrees.length === 0) {
      return false;
    }

    this.state.runeTrees = parsedTrees;
    this.state.runesById = indexRuneTrees(parsedTrees);
    return true;
  }

  private mergeItemsPayload(payload: unknown): boolean {
    if (!isRecord(payload) || !isRecord(payload.data)) {
      return false;
    }

    let updated = 0;
    for (const [idStr, raw] of Object.entries(payload.data)) {
      if (!isRecord(raw)) continue;
      const id = Number(idStr);
      if (!Number.isInteger(id) || id <= 0) continue;
      if (typeof raw.name !== "string") continue;

      this.state.items.set(id, {
        id,
        name: raw.name,
        plaintext: typeof raw.plaintext === "string" ? raw.plaintext : undefined,
      });
      updated++;
    }

    return updated > 0;
  }

  private mergeWardSkinsPayload(payload: unknown): boolean {
    if (!Array.isArray(payload)) {
      return false;
    }

    let updated = 0;
    for (const raw of payload) {
      if (!isRecord(raw)) continue;
      const id = Number(raw.id);
      if (!Number.isInteger(id) || id < 0) continue;

      this.state.wardSkins.set(id, {
        id,
        name: typeof raw.name === "string" ? raw.name : `Ward #${id}`,
        description:
          typeof raw.description === "string" ? raw.description : undefined,
        wardImagePath:
          typeof raw.wardImagePath === "string" ? raw.wardImagePath : undefined,
      });
      updated++;
    }

    return updated > 0;
  }

  private mergeEmotesPayload(payload: unknown): boolean {
    if (!Array.isArray(payload)) {
      return false;
    }

    let updated = 0;
    for (const raw of payload) {
      if (!isRecord(raw)) continue;
      const id = Number(raw.id);
      if (!Number.isInteger(id) || id < 0) continue;

      this.state.emotes.set(id, {
        id,
        name: typeof raw.name === "string" ? raw.name : `Emote #${id}`,
        inventoryIcon:
          typeof raw.inventoryIcon === "string" ? raw.inventoryIcon : undefined,
      });
      updated++;
    }

    return updated > 0;
  }

  // ---------------------------------------------------------------------------
  // Asset URL Resolvers
  // ---------------------------------------------------------------------------

  getChampionIconUrl(championId: number): ResolvedAssetUrl {
    if (!Number.isFinite(championId) || championId <= 0) {
      return {
        primary: CHAMPION_PLACEHOLDER_SVG,
        fallback: CHAMPION_PLACEHOLDER_SVG,
      };
    }

    const champ = this.state.champions.get(championId);
    const cdragonUrl = `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/champion-icons/${championId}.png`;

    if (champ?.key) {
      return {
        primary: `${DDRAGON_BASE}/cdn/${this.state.version}/img/champion/${champ.key}.png`,
        secondary: cdragonUrl,
        fallback: CHAMPION_PLACEHOLDER_SVG,
      };
    }

    return {
      primary: cdragonUrl,
      fallback: CHAMPION_PLACEHOLDER_SVG,
    };
  }

  getChampionSplashUrl(
    championId: number,
    skinIdOrNum = 0,
    lcuSplashPath?: string
  ): ResolvedAssetUrl {
    const resolvedLcu = lcuSplashPath ? resolveLcuAssetUrl(lcuSplashPath) : "";

    if ((!Number.isFinite(championId) || championId <= 0) && !resolvedLcu) {
      return {
        primary: CHAMPION_PLACEHOLDER_SVG,
        fallback: CHAMPION_PLACEHOLDER_SVG,
      };
    }

    const { skinId, skinNum } = resolveSkinParts(championId, skinIdOrNum);
    const champ = this.state.champions.get(championId);
    const ddragonUrl = champ?.key
      ? `${DDRAGON_BASE}/cdn/img/champion/splash/${champ.key}_${skinNum}.jpg`
      : undefined;
    const cdragonUrl =
      championId > 0
        ? `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/champion-splashes/${championId}/${skinId}.jpg`
        : undefined;

    if (resolvedLcu) {
      return {
        primary: resolvedLcu,
        secondary: ddragonUrl ?? cdragonUrl,
        fallback: CHAMPION_PLACEHOLDER_SVG,
      };
    }

    if (ddragonUrl) {
      return {
        primary: ddragonUrl,
        secondary: cdragonUrl,
        fallback: CHAMPION_PLACEHOLDER_SVG,
      };
    }

    return {
      primary: cdragonUrl ?? CHAMPION_PLACEHOLDER_SVG,
      fallback: CHAMPION_PLACEHOLDER_SVG,
    };
  }

  getChampionLoadingUrl(
    championId: number,
    skinIdOrNum = 0
  ): ResolvedAssetUrl {
    if (!Number.isFinite(championId) || championId <= 0) {
      return {
        primary: CHAMPION_PLACEHOLDER_SVG,
        fallback: CHAMPION_PLACEHOLDER_SVG,
      };
    }

    const { skinId, skinNum } = resolveSkinParts(championId, skinIdOrNum);
    const champ = this.state.champions.get(championId);
    const cdragonUrl = `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/champion-splashes/${championId}/${skinId}.jpg`;

    if (champ?.key) {
      return {
        primary: `${DDRAGON_BASE}/cdn/img/champion/loading/${champ.key}_${skinNum}.jpg`,
        secondary: cdragonUrl,
        fallback: CHAMPION_PLACEHOLDER_SVG,
      };
    }

    return {
      primary: cdragonUrl,
      fallback: CHAMPION_PLACEHOLDER_SVG,
    };
  }

  getChromaPreviewUrl(
    championId: number,
    chromaId: number,
    lcuChromaPath?: string
  ): ResolvedAssetUrl {
    const resolvedLcu = lcuChromaPath ? resolveLcuAssetUrl(lcuChromaPath) : "";

    if (
      (!Number.isFinite(championId) ||
        championId <= 0 ||
        !Number.isFinite(chromaId) ||
        chromaId <= 0) &&
      !resolvedLcu
    ) {
      return {
        primary: CHAMPION_PLACEHOLDER_SVG,
        fallback: CHAMPION_PLACEHOLDER_SVG,
      };
    }

    const cdragonUrl = `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/champion-chroma-images/${championId}/${chromaId}.png`;

    if (resolvedLcu) {
      return {
        primary: resolvedLcu,
        secondary: cdragonUrl,
        fallback: CHAMPION_PLACEHOLDER_SVG,
      };
    }

    return {
      primary: cdragonUrl,
      fallback: CHAMPION_PLACEHOLDER_SVG,
    };
  }

  getPositionIconUrl(position: string): ResolvedAssetUrl {
    const normalized = normalizePosition(position);
    return {
      primary: `${CDRAGON_BASE}/plugins/rcp-fe-lol-clash/global/default/assets/images/position-selector/positions/icon-position-${normalized.toLowerCase()}.png`,
      fallback: LANE_FALLBACK_SVGS[normalized],
    };
  }

  getSummonerSpellIconUrl(spellId: number): ResolvedAssetUrl {
    const spell = this.state.summonerSpells.get(spellId);
    if (!spell) {
      return {
        primary: SPELL_PLACEHOLDER_SVG,
        fallback: SPELL_PLACEHOLDER_SVG,
      };
    }

    return {
      primary: `${DDRAGON_BASE}/cdn/${this.state.version}/img/spell/${spell.imageFile}`,
      secondary: `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/data/spells/icons2d/${spell.imageFile.toLowerCase()}`,
      fallback: SPELL_PLACEHOLDER_SVG,
    };
  }

  getRuneIconUrl(perkOrStyleId: number): ResolvedAssetUrl {
    const entry = this.state.runesById.get(perkOrStyleId);
    if (entry && entry.icon) {
      const cleanIcon = entry.icon.replace(/^\/+/, "");
      return {
        primary: `${DDRAGON_BASE}/cdn/img/${cleanIcon}`,
        secondary: `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/${cleanIcon.toLowerCase()}`,
        fallback: RUNE_PLACEHOLDER_SVG,
      };
    }

    if (DEFAULT_STAT_SHARDS[perkOrStyleId]) {
      return this.getStatShardIconUrl(perkOrStyleId);
    }

    return {
      primary: RUNE_PLACEHOLDER_SVG,
      fallback: RUNE_PLACEHOLDER_SVG,
    };
  }

  getStatShardIconUrl(shardId: number): ResolvedAssetUrl {
    const shard = DEFAULT_STAT_SHARDS[shardId];
    if (!shard) {
      return {
        primary: RUNE_PLACEHOLDER_SVG,
        fallback: RUNE_PLACEHOLDER_SVG,
      };
    }

    return {
      primary: `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/perk-images/statmods/${shard.cdragonIconFile}`,
      secondary: `${DDRAGON_BASE}/cdn/img/perk-images/StatMods/${shard.ddragonIconFile}`,
      fallback: RUNE_PLACEHOLDER_SVG,
    };
  }

  getWardSkinIconUrl(wardSkinId: number, lcuPath?: string): ResolvedAssetUrl {
    const resolvedLcu = lcuPath ? resolveLcuAssetUrl(lcuPath) : "";
    const catalogWard = this.state.wardSkins.get(wardSkinId);
    const catalogUrl = catalogWard?.wardImagePath
      ? resolveLcuAssetUrl(catalogWard.wardImagePath)
      : "";
    const defaultCdragon =
      Number.isFinite(wardSkinId) && wardSkinId >= 0
        ? `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/content/src/leagueclient/wardskinimages/wardhero_${wardSkinId}.png`
        : "";

    if (resolvedLcu) {
      return {
        primary: resolvedLcu,
        secondary: catalogUrl || defaultCdragon || undefined,
        fallback: WARD_PLACEHOLDER_SVG,
      };
    }

    if (catalogUrl) {
      return {
        primary: catalogUrl,
        secondary: defaultCdragon && defaultCdragon !== catalogUrl ? defaultCdragon : undefined,
        fallback: WARD_PLACEHOLDER_SVG,
      };
    }

    if (defaultCdragon) {
      return {
        primary: defaultCdragon,
        fallback: WARD_PLACEHOLDER_SVG,
      };
    }

    return {
      primary: WARD_PLACEHOLDER_SVG,
      fallback: WARD_PLACEHOLDER_SVG,
    };
  }

  getEmoteIconUrl(emoteId: number, lcuPath?: string): ResolvedAssetUrl {
    const resolvedLcu = lcuPath ? resolveLcuAssetUrl(lcuPath) : "";
    const catalogEmote = this.state.emotes.get(emoteId);
    const catalogUrl = catalogEmote?.inventoryIcon
      ? resolveLcuAssetUrl(catalogEmote.inventoryIcon)
      : "";

    if (resolvedLcu) {
      return {
        primary: resolvedLcu,
        secondary: catalogUrl || undefined,
        fallback: EMOTE_PLACEHOLDER_SVG,
      };
    }

    if (catalogUrl) {
      return {
        primary: catalogUrl,
        fallback: EMOTE_PLACEHOLDER_SVG,
      };
    }

    return {
      primary: EMOTE_PLACEHOLDER_SVG,
      fallback: EMOTE_PLACEHOLDER_SVG,
    };
  }

  getRankEmblemUrl(tier?: string | null): ResolvedAssetUrl {
    const normalized = normalizeRankTier(tier);
    const fallback = RANK_FALLBACK_SVGS[normalized] ?? RANK_FALLBACK_SVGS.UNRANKED;

    if (normalized === "UNRANKED") {
      return {
        primary: fallback,
        fallback,
      };
    }

    return {
      primary: `${CDRAGON_BASE}/plugins/rcp-fe-lol-static-assets/global/default/images/ranked-emblem/emblem-${normalized.toLowerCase()}.png`,
      fallback,
    };
  }

  getItemIconUrl(itemId: number): ResolvedAssetUrl {
    if (!Number.isFinite(itemId) || itemId <= 0) {
      return {
        primary: ITEM_EMPTY_SVG,
        fallback: ITEM_EMPTY_SVG,
      };
    }

    return {
      primary: `${DDRAGON_BASE}/cdn/${this.state.version}/img/item/${itemId}.png`,
      fallback: ITEM_EMPTY_SVG,
    };
  }

  getProfileIconUrl(iconId: number): ResolvedAssetUrl {
    if (!Number.isFinite(iconId) || iconId < 0) {
      return {
        primary: PROFILE_PLACEHOLDER_SVG,
        fallback: PROFILE_PLACEHOLDER_SVG,
      };
    }

    return {
      primary: `${DDRAGON_BASE}/cdn/${this.state.version}/img/profileicon/${iconId}.png`,
      secondary: `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/profile-icons/${iconId}.jpg`,
      fallback: PROFILE_PLACEHOLDER_SVG,
    };
  }

  getGameModeCardArtUrl(mode: GameModeAssetKey): ResolvedAssetUrl {
    const prefix = `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/content/src/leagueclient/gamemodeassets`;
    switch (mode) {
      case "sr":
        return {
          primary: `${prefix}/classic_sru/img/parties-background.jpg`,
          secondary: `${prefix}/classic_sru/img/gameflow-background.jpg`,
          fallback: GAME_MODE_CARD_ART_SVGS.sr,
        };
      case "aram":
        return {
          primary: `${prefix}/aram/img/parties-background.jpg`,
          secondary: `${prefix}/aram/img/gameflow-background.jpg`,
          fallback: GAME_MODE_CARD_ART_SVGS.aram,
        };
      case "featured":
        return {
          primary: `${prefix}/cherry/img/parties-background.jpg`,
          secondary: `${prefix}/urf/img/parties-background.jpg`,
          fallback: GAME_MODE_CARD_ART_SVGS.featured,
        };
      case "training":
      case "custom":
      default:
        return {
          primary: `${prefix}/practicetool/img/parties-background.jpg`,
          secondary: `${prefix}/classic_sru/img/gameflow-background.jpg`,
          fallback: GAME_MODE_CARD_ART_SVGS[mode] ?? GAME_MODE_CARD_ART_SVGS.training,
        };
    }
  }

  getGameModeCrestUrl(mode: GameModeAssetKey, active = true): ResolvedAssetUrl {
    const prefix = `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/content/src/leagueclient/gamemodeassets`;
    const iconFile = active
      ? "game-select-icon-active.png"
      : "game-select-icon-default.png";

    switch (mode) {
      case "sr":
        return {
          primary: `${prefix}/classic_sru/img/${iconFile}`,
          secondary: `${prefix}/classic_sru/img/game-select-icon-hover.png`,
          fallback: GAME_MODE_CREST_SVGS.sr,
        };
      case "aram":
        return {
          primary: `${prefix}/aram/img/${iconFile}`,
          secondary: `${prefix}/aram/img/game-select-icon-hover.png`,
          fallback: GAME_MODE_CREST_SVGS.aram,
        };
      case "featured":
        return {
          primary: `${prefix}/cherry/img/${iconFile}`,
          secondary: `${prefix}/gamemodex/img/game-select-icon-active.png`,
          fallback: GAME_MODE_CREST_SVGS.featured,
        };
      case "training":
      case "custom":
      default:
        return {
          primary: `${prefix}/practicetool/img/${iconFile}`,
          secondary: `${prefix}/classic_sru/img/game-select-icon-default.png`,
          fallback: GAME_MODE_CREST_SVGS[mode] ?? GAME_MODE_CREST_SVGS.training,
        };
    }
  }

  // ---------------------------------------------------------------------------
  // Catalog Lookup Helpers
  // ---------------------------------------------------------------------------

  getChampion(id: number): ChampionMetadata | undefined {
    return this.state.champions.get(id);
  }

  getAllChampions(): ChampionMetadata[] {
    return Array.from(this.state.champions.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
  }

  getChampionsByRole(role: ChampionRole | "ALL"): ChampionMetadata[] {
    if (role === "ALL") {
      return this.getAllChampions();
    }
    return this.getAllChampions().filter((champ) => champ.roles.includes(role));
  }

  getSummonerSpell(id: number): SummonerSpellMetadata | undefined {
    return this.state.summonerSpells.get(id);
  }

  getAllSummonerSpells(gameMode?: string): SummonerSpellMetadata[] {
    const all = Array.from(this.state.summonerSpells.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    if (!gameMode) {
      return all;
    }
    const normalizedMode = gameMode.trim().toUpperCase();
    return all.filter(
      (spell) =>
        spell.modes.length === 0 || spell.modes.includes(normalizedMode)
    );
  }

  getRuneTrees(): RuneTreeMetadata[] {
    return this.state.runeTrees;
  }

  getRuneById(id: number): RuneMetadata | RuneTreeMetadata | undefined {
    return this.state.runesById.get(id);
  }

  getItemName(id: number): string | undefined {
    return this.state.items.get(id)?.name;
  }

  getWardSkin(id: number): WardSkinMetadata | undefined {
    return this.state.wardSkins.get(id);
  }

  getEmote(id: number): EmoteMetadata | undefined {
    return this.state.emotes.get(id);
  }

  getVersion(): string {
    return this.state.version;
  }

  getState(): CdnCatalogState {
    return this.state;
  }
}

/**
 * Default singleton instance for shared use across RiftLink desktop & mobile apps.
 */
export const cdnAssets = new CdnAssetService();

// Pure convenience wrappers bound to the default singleton
export const getChampionIconUrl = (championId: number): ResolvedAssetUrl =>
  cdnAssets.getChampionIconUrl(championId);

export const getChampionSplashUrl = (
  championId: number,
  skinIdOrNum?: number,
  lcuSplashPath?: string
): ResolvedAssetUrl =>
  cdnAssets.getChampionSplashUrl(championId, skinIdOrNum, lcuSplashPath);

export const getChampionLoadingUrl = (
  championId: number,
  skinIdOrNum?: number
): ResolvedAssetUrl =>
  cdnAssets.getChampionLoadingUrl(championId, skinIdOrNum);

export const getChromaPreviewUrl = (
  championId: number,
  chromaId: number,
  lcuChromaPath?: string
): ResolvedAssetUrl =>
  cdnAssets.getChromaPreviewUrl(championId, chromaId, lcuChromaPath);

export const getPositionIconUrl = (position: string): ResolvedAssetUrl =>
  cdnAssets.getPositionIconUrl(position);

export const getSummonerSpellIconUrl = (spellId: number): ResolvedAssetUrl =>
  cdnAssets.getSummonerSpellIconUrl(spellId);

export const getRuneIconUrl = (perkOrStyleId: number): ResolvedAssetUrl =>
  cdnAssets.getRuneIconUrl(perkOrStyleId);

export const getStatShardIconUrl = (shardId: number): ResolvedAssetUrl =>
  cdnAssets.getStatShardIconUrl(shardId);

export const getWardSkinIconUrl = (
  wardSkinId: number,
  lcuPath?: string
): ResolvedAssetUrl => cdnAssets.getWardSkinIconUrl(wardSkinId, lcuPath);

export const getEmoteIconUrl = (
  emoteId: number,
  lcuPath?: string
): ResolvedAssetUrl => cdnAssets.getEmoteIconUrl(emoteId, lcuPath);

export const getRankEmblemUrl = (tier?: string | null): ResolvedAssetUrl =>
  cdnAssets.getRankEmblemUrl(tier);

export const getItemIconUrl = (itemId: number): ResolvedAssetUrl =>
  cdnAssets.getItemIconUrl(itemId);

export const getProfileIconUrl = (iconId: number): ResolvedAssetUrl =>
  cdnAssets.getProfileIconUrl(iconId);

export const getGameModeCardArtUrl = (
  mode: GameModeAssetKey
): ResolvedAssetUrl => cdnAssets.getGameModeCardArtUrl(mode);

export const getGameModeCrestUrl = (
  mode: GameModeAssetKey,
  active = true
): ResolvedAssetUrl => cdnAssets.getGameModeCrestUrl(mode, active);
