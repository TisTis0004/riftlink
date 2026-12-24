import { describe, expect, it, vi } from "vitest";
import {
  CDRAGON_BASE,
  CHAMPION_PLACEHOLDER_SVG,
  CdnAssetService,
  DDRAGON_BASE,
  DEFAULT_DDRAGON_VERSION,
  EMOTE_PLACEHOLDER_SVG,
  ITEM_EMPTY_SVG,
  LANE_FALLBACK_SVGS,
  PROFILE_PLACEHOLDER_SVG,
  RANK_FALLBACK_SVGS,
  RUNE_PLACEHOLDER_SVG,
  SPELL_PLACEHOLDER_SVG,
  WARD_PLACEHOLDER_SVG,
  getChampionIconUrl,
  getChampionLoadingUrl,
  getChampionSplashUrl,
  getChromaPreviewUrl,
  getEmoteIconUrl,
  getItemIconUrl,
  getPositionIconUrl,
  getProfileIconUrl,
  getRankEmblemUrl,
  getRuneIconUrl,
  getStatShardIconUrl,
  getSummonerSpellIconUrl,
  getWardSkinIconUrl,
  resolveLcuAssetUrl,
  type ChampionRole,
  type FetchLike,
} from "../src/index.js";

describe("@riftlink/shared cdn-resolver", () => {
  describe("resolveLcuAssetUrl", () => {
    it("lowercases and translates /lol-game-data/assets/... paths to CommunityDragon", () => {
      expect(
        resolveLcuAssetUrl(
          "/lol-game-data/assets/ASSETS/Items/Icons2D/TeleportHome.png"
        )
      ).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/assets/items/icons2d/teleporthome.png`
      );

      expect(
        resolveLcuAssetUrl("/lol-game-data/assets/v1/champion-icons/-1.png")
      ).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/champion-icons/-1.png`
      );
    });

    it("supports custom version, /fe/ and /plugins/ prefixes, and backslash normalization", () => {
      expect(
        resolveLcuAssetUrl("/plugins/rcp-fe-lol-static/Assets/Icon.png", "15.6")
      ).toBe(
        "https://raw.communitydragon.org/15.6/plugins/rcp-fe-lol-static/assets/icon.png"
      );
      expect(resolveLcuAssetUrl("/fe/lol-clash/Icon.PNG")).toBe(
        `${CDRAGON_BASE}/fe/lol-clash/icon.png`
      );
      expect(
        resolveLcuAssetUrl("\\lol-game-data\\assets\\v1\\WardHero_1.png")
      ).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/wardhero_1.png`
      );
    });

    it("passes through https://, http://, and data: URIs unchanged, and returns empty string for blank input", () => {
      const httpsUrl = "https://cdn.example.com/Assets/Banner.PNG";
      const httpUrl = "http://localhost:8080/Asset.png";
      const dataUri = "data:image/svg+xml;utf8,%3Csvg%3E%3C/svg%3E";

      expect(resolveLcuAssetUrl(httpsUrl)).toBe(httpsUrl);
      expect(resolveLcuAssetUrl(httpUrl)).toBe(httpUrl);
      expect(resolveLcuAssetUrl(dataUri)).toBe(dataUri);
      expect(resolveLcuAssetUrl("   ")).toBe("");
    });
  });

  describe("All asset URL resolvers & edge cases", () => {
    it("getChampionIconUrl handles known champions, unknown positive IDs, and 0 / -1 edge cases", () => {
      const ahri = getChampionIconUrl(103);
      expect(ahri.primary).toBe(
        `${DDRAGON_BASE}/cdn/${DEFAULT_DDRAGON_VERSION}/img/champion/Ahri.png`
      );
      expect(ahri.secondary).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/champion-icons/103.png`
      );
      expect(ahri.fallback).toBe(CHAMPION_PLACEHOLDER_SVG);

      const unknownFuture = getChampionIconUrl(999999);
      expect(unknownFuture.primary).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/champion-icons/999999.png`
      );
      expect(unknownFuture.fallback).toBe(CHAMPION_PLACEHOLDER_SVG);

      for (const invalidId of [0, -1, Number.NaN]) {
        expect(getChampionIconUrl(invalidId)).toEqual({
          primary: CHAMPION_PLACEHOLDER_SVG,
          fallback: CHAMPION_PLACEHOLDER_SVG,
        });
      }
    });

    it("getChampionSplashUrl handles skinNum, full skinId, lcuSplashPath, and 0 / -1", () => {
      const baseSplash = getChampionSplashUrl(103, 0);
      expect(baseSplash.primary).toBe(
        `${DDRAGON_BASE}/cdn/img/champion/splash/Ahri_0.jpg`
      );
      expect(baseSplash.secondary).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/champion-splashes/103/103000.jpg`
      );
      expect(baseSplash.fallback).toBe(CHAMPION_PLACEHOLDER_SVG);

      const skinById = getChampionSplashUrl(103, 103015);
      expect(skinById.primary).toBe(
        `${DDRAGON_BASE}/cdn/img/champion/splash/Ahri_15.jpg`
      );
      expect(skinById.secondary).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/champion-splashes/103/103015.jpg`
      );

      const withLcuPath = getChampionSplashUrl(
        103,
        103015,
        "/lol-game-data/assets/v1/champion-splashes/103/103015.jpg"
      );
      expect(withLcuPath.primary).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/champion-splashes/103/103015.jpg`
      );
      expect(withLcuPath.secondary).toBe(
        `${DDRAGON_BASE}/cdn/img/champion/splash/Ahri_15.jpg`
      );

      expect(getChampionSplashUrl(0)).toEqual({
        primary: CHAMPION_PLACEHOLDER_SVG,
        fallback: CHAMPION_PLACEHOLDER_SVG,
      });
      expect(getChampionSplashUrl(-1)).toEqual({
        primary: CHAMPION_PLACEHOLDER_SVG,
        fallback: CHAMPION_PLACEHOLDER_SVG,
      });
    });

    it("getChampionLoadingUrl handles known champions, full skinId, unknown IDs, and 0 / -1", () => {
      const loading = getChampionLoadingUrl(103, 103002);
      expect(loading.primary).toBe(
        `${DDRAGON_BASE}/cdn/img/champion/loading/Ahri_2.jpg`
      );
      expect(loading.secondary).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/champion-splashes/103/103002.jpg`
      );
      expect(loading.fallback).toBe(CHAMPION_PLACEHOLDER_SVG);

      expect(getChampionLoadingUrl(0)).toEqual({
        primary: CHAMPION_PLACEHOLDER_SVG,
        fallback: CHAMPION_PLACEHOLDER_SVG,
      });
      expect(getChampionLoadingUrl(-1)).toEqual({
        primary: CHAMPION_PLACEHOLDER_SVG,
        fallback: CHAMPION_PLACEHOLDER_SVG,
      });
    });

    it("getChromaPreviewUrl handles CDragon URL, LCU chromaPath override, and invalid IDs", () => {
      const chroma = getChromaPreviewUrl(103, 103016);
      expect(chroma.primary).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/champion-chroma-images/103/103016.png`
      );
      expect(chroma.fallback).toBe(CHAMPION_PLACEHOLDER_SVG);

      const withLcu = getChromaPreviewUrl(
        103,
        103016,
        "/lol-game-data/assets/v1/champion-chroma-images/103/103016.png"
      );
      expect(withLcu.primary).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/champion-chroma-images/103/103016.png`
      );
      expect(withLcu.secondary).toBe(chroma.primary);

      expect(getChromaPreviewUrl(0, 0)).toEqual({
        primary: CHAMPION_PLACEHOLDER_SVG,
        fallback: CHAMPION_PLACEHOLDER_SVG,
      });
      expect(getChromaPreviewUrl(-1, 103016)).toEqual({
        primary: CHAMPION_PLACEHOLDER_SVG,
        fallback: CHAMPION_PLACEHOLDER_SVG,
      });
    });

    it("getPositionIconUrl resolves canonical positions, aliases, and unknown fallback to FILL", () => {
      const top = getPositionIconUrl("TOP");
      expect(top.primary).toContain("icon-position-top.png");
      expect(top.fallback).toBe(LANE_FALLBACK_SVGS.TOP);

      expect(getPositionIconUrl("mid").fallback).toBe(LANE_FALLBACK_SVGS.MIDDLE);
      expect(getPositionIconUrl("ADC").fallback).toBe(LANE_FALLBACK_SVGS.BOTTOM);
      expect(getPositionIconUrl("sup").fallback).toBe(LANE_FALLBACK_SVGS.UTILITY);
      expect(getPositionIconUrl("jg").fallback).toBe(LANE_FALLBACK_SVGS.JUNGLE);
      expect(getPositionIconUrl("UNKNOWN_ROLE").primary).toContain(
        "icon-position-fill.png"
      );
      expect(getPositionIconUrl("UNKNOWN_ROLE").fallback).toBe(
        LANE_FALLBACK_SVGS.FILL
      );
    });

    it("getSummonerSpellIconUrl resolves known spells and falls back for unknown spell IDs", () => {
      const flash = getSummonerSpellIconUrl(4);
      expect(flash.primary).toBe(
        `${DDRAGON_BASE}/cdn/${DEFAULT_DDRAGON_VERSION}/img/spell/SummonerFlash.png`
      );
      expect(flash.secondary).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/data/spells/icons2d/summonerflash.png`
      );
      expect(flash.fallback).toBe(SPELL_PLACEHOLDER_SVG);

      expect(getSummonerSpellIconUrl(9999)).toEqual({
        primary: SPELL_PLACEHOLDER_SVG,
        fallback: SPELL_PLACEHOLDER_SVG,
      });
    });

    it("getRuneIconUrl resolves trees, keystones, minor runes, stat shards, and unknown IDs", () => {
      const precision = getRuneIconUrl(8000);
      expect(precision.primary).toBe(
        `${DDRAGON_BASE}/cdn/img/perk-images/Styles/7201_Precision.png`
      );
      expect(precision.secondary).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/perk-images/styles/7201_precision.png`
      );
      expect(precision.fallback).toBe(RUNE_PLACEHOLDER_SVG);

      const conqueror = getRuneIconUrl(8010);
      expect(conqueror.primary).toContain("Conqueror.png");

      // Delegates stat shard IDs to getStatShardIconUrl
      expect(getRuneIconUrl(5008)).toEqual(getStatShardIconUrl(5008));

      expect(getRuneIconUrl(999999)).toEqual({
        primary: RUNE_PLACEHOLDER_SVG,
        fallback: RUNE_PLACEHOLDER_SVG,
      });
    });

    it("getStatShardIconUrl resolves active & legacy shards and falls back on unknown IDs", () => {
      const adaptive = getStatShardIconUrl(5008);
      expect(adaptive.primary).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/perk-images/statmods/statmodsadaptiveforceicon.png`
      );
      expect(adaptive.secondary).toBe(
        `${DDRAGON_BASE}/cdn/img/perk-images/StatMods/StatModsAdaptiveForceIcon.png`
      );
      expect(adaptive.fallback).toBe(RUNE_PLACEHOLDER_SVG);

      expect(getStatShardIconUrl(9999)).toEqual({
        primary: RUNE_PLACEHOLDER_SVG,
        fallback: RUNE_PLACEHOLDER_SVG,
      });
    });

    it("getWardSkinIconUrl handles LCU path, default CDragon path, and negative IDs", () => {
      const withLcu = getWardSkinIconUrl(
        1,
        "/lol-game-data/assets/content/src/LeagueClient/WardSkinImages/WardHero_1.png"
      );
      expect(withLcu.primary).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/content/src/leagueclient/wardskinimages/wardhero_1.png`
      );
      expect(withLcu.fallback).toBe(WARD_PLACEHOLDER_SVG);

      const byId = getWardSkinIconUrl(42);
      expect(byId.primary).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/content/src/leagueclient/wardskinimages/wardhero_42.png`
      );
      expect(byId.fallback).toBe(WARD_PLACEHOLDER_SVG);

      expect(getWardSkinIconUrl(-1)).toEqual({
        primary: WARD_PLACEHOLDER_SVG,
        fallback: WARD_PLACEHOLDER_SVG,
      });
    });

    it("getEmoteIconUrl handles LCU path and unknown emote fallback", () => {
      const withLcu = getEmoteIconUrl(
        1001,
        "/lol-game-data/assets/ASSETS/Loadouts/SummonerEmotes/ThumbsUp.png"
      );
      expect(withLcu.primary).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/assets/loadouts/summoneremotes/thumbsup.png`
      );
      expect(withLcu.fallback).toBe(EMOTE_PLACEHOLDER_SVG);

      expect(getEmoteIconUrl(77777)).toEqual({
        primary: EMOTE_PLACEHOLDER_SVG,
        fallback: EMOTE_PLACEHOLDER_SVG,
      });
    });

    it("getRankEmblemUrl resolves valid tiers (case-insensitive) and maps unknown tier to UNRANKED", () => {
      const emerald = getRankEmblemUrl("emerald");
      expect(emerald.primary).toBe(
        `${CDRAGON_BASE}/plugins/rcp-fe-lol-static-assets/global/default/images/ranked-emblem/emblem-emerald.png`
      );
      expect(emerald.fallback).toBe(RANK_FALLBACK_SVGS.EMERALD);

      const challenger = getRankEmblemUrl("CHALLENGER");
      expect(challenger.primary).toContain("emblem-challenger.png");
      expect(challenger.fallback).toBe(RANK_FALLBACK_SVGS.CHALLENGER);

      const unknown = getRankEmblemUrl("PLASTIC_TIER");
      expect(unknown.primary).toBe(RANK_FALLBACK_SVGS.UNRANKED);
      expect(unknown.fallback).toBe(RANK_FALLBACK_SVGS.UNRANKED);

      const empty = getRankEmblemUrl(undefined);
      expect(empty.primary).toBe(RANK_FALLBACK_SVGS.UNRANKED);
      expect(empty.fallback).toBe(RANK_FALLBACK_SVGS.UNRANKED);
    });

    it("getItemIconUrl resolves valid item IDs and returns empty slot SVG for 0 / negative", () => {
      const rabadon = getItemIconUrl(3089);
      expect(rabadon.primary).toBe(
        `${DDRAGON_BASE}/cdn/${DEFAULT_DDRAGON_VERSION}/img/item/3089.png`
      );
      expect(rabadon.fallback).toBe(ITEM_EMPTY_SVG);

      for (const emptyId of [0, -1, Number.NaN]) {
        expect(getItemIconUrl(emptyId)).toEqual({
          primary: ITEM_EMPTY_SVG,
          fallback: ITEM_EMPTY_SVG,
        });
      }
    });

    it("getProfileIconUrl resolves valid IDs (including 0) and falls back on negative IDs", () => {
      const icon = getProfileIconUrl(29);
      expect(icon.primary).toBe(
        `${DDRAGON_BASE}/cdn/${DEFAULT_DDRAGON_VERSION}/img/profileicon/29.png`
      );
      expect(icon.secondary).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/v1/profile-icons/29.jpg`
      );
      expect(icon.fallback).toBe(PROFILE_PLACEHOLDER_SVG);

      expect(getProfileIconUrl(0).primary).toContain("/profileicon/0.png");
      expect(getProfileIconUrl(-1)).toEqual({
        primary: PROFILE_PLACEHOLDER_SVG,
        fallback: PROFILE_PLACEHOLDER_SVG,
      });
    });
  });

  describe("CdnAssetService.hydrate()", () => {
    it("hydrates live Data Dragon and CommunityDragon catalogs from fetchFn", async () => {
      const fetchMock = vi.fn<FetchLike>(async (url: string) => {
        const okJson = (data: unknown) => ({
          ok: true,
          status: 200,
          json: async () => data,
        });

        if (url.endsWith("/api/versions.json")) {
          return okJson(["16.2.1", "16.1.1"]);
        }
        if (url.endsWith("/cdn/16.2.1/data/en_US/champion.json")) {
          return okJson({
            data: {
              Ahri: {
                key: "103",
                id: "Ahri",
                name: "Ahri",
                title: "the Nine-Tailed Fox (Live)",
                tags: ["Mage", "Assassin"],
              },
              NewChamp: {
                key: "999",
                id: "NewChamp",
                name: "New Champ",
                title: "the Future Marksman",
                tags: ["Marksman"],
              },
            },
          });
        }
        if (url.endsWith("/cdn/16.2.1/data/en_US/summoner.json")) {
          return okJson({
            data: {
              SummonerFlash: {
                key: "4",
                id: "SummonerFlash",
                name: "Flash",
                description: "Teleports instantly.",
                image: { full: "SummonerFlash.png" },
                cooldown: [300],
                modes: ["CLASSIC", "ARAM"],
              },
              SummonerCustom: {
                key: "55",
                id: "SummonerCustom",
                name: "Hyper Dash",
                description: "Custom seasonal spell",
                image: { full: "SummonerCustom.png" },
                cooldown: [90],
                modes: ["ARAM"],
              },
            },
          });
        }
        if (url.endsWith("/cdn/16.2.1/data/en_US/runesReforged.json")) {
          return okJson([
            {
              id: 8000,
              key: "Precision",
              name: "Precision",
              icon: "perk-images/Styles/7201_Precision.png",
              slots: [
                {
                  runes: [
                    {
                      id: 8010,
                      key: "Conqueror",
                      name: "Conqueror (Live)",
                      icon: "perk-images/Styles/Precision/Conqueror/Conqueror.png",
                      shortDesc: "Live description",
                    },
                  ],
                },
              ],
            },
          ]);
        }
        if (url.endsWith("/cdn/16.2.1/data/en_US/item.json")) {
          return okJson({
            data: {
              "3089": {
                name: "Rabadon's Deathcap",
                plaintext: "Massively increases Ability Power",
              },
              "3031": {
                name: "Infinity Edge",
                plaintext: "Massively enhances critical strikes",
              },
            },
          });
        }
        if (url.endsWith("/v1/ward-skins.json")) {
          return okJson([
            {
              id: 17,
              name: "Star Guardian Ward",
              description: "Shining sentinel",
              wardImagePath:
                "/lol-game-data/assets/content/src/LeagueClient/WardSkinImages/WardHero_17.png",
            },
          ]);
        }
        if (url.endsWith("/v1/summoner-emotes.json")) {
          return okJson([
            {
              id: 3001,
              name: "Bee Happy",
              inventoryIcon:
                "/lol-game-data/assets/ASSETS/Loadouts/SummonerEmotes/BeeHappy.png",
            },
          ]);
        }

        return { ok: false, status: 404, json: async () => ({}) };
      });

      const service = new CdnAssetService({ fetchFn: fetchMock });
      const state = await service.hydrate();

      expect(state.hydrated).toBe(true);
      expect(state.lastHydratedAt).not.toBeNull();
      expect(service.getVersion()).toBe("16.2.1");
      expect(fetchMock).toHaveBeenCalledTimes(7);

      // Existing champion preserves curated roles and updates title
      const ahri = service.getChampion(103);
      expect(ahri?.title).toBe("the Nine-Tailed Fox (Live)");
      expect(ahri?.roles).toEqual(["MIDDLE"]);

      // Brand-new champion infers BOTTOM role from Marksman tag
      const newChamp = service.getChampion(999);
      expect(newChamp?.name).toBe("New Champ");
      expect(newChamp?.roles).toEqual(["BOTTOM"]);
      expect(service.getChampionIconUrl(999).primary).toBe(
        `${DDRAGON_BASE}/cdn/16.2.1/img/champion/NewChamp.png`
      );

      // Summoner spells merged
      expect(service.getSummonerSpell(55)?.name).toBe("Hyper Dash");
      expect(service.getSummonerSpellIconUrl(55).primary).toBe(
        `${DDRAGON_BASE}/cdn/16.2.1/img/spell/SummonerCustom.png`
      );

      // Runes hydrated
      expect(service.getRuneTrees()).toHaveLength(1);
      expect(service.getRuneById(8010)?.name).toBe("Conqueror (Live)");

      // Items hydrated
      expect(service.getItemName(3089)).toBe("Rabadon's Deathcap");
      expect(service.getItemIconUrl(3089).primary).toBe(
        `${DDRAGON_BASE}/cdn/16.2.1/img/item/3089.png`
      );

      // Ward skins hydrated
      expect(service.getWardSkin(17)?.name).toBe("Star Guardian Ward");
      expect(service.getWardSkinIconUrl(17).primary).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/content/src/leagueclient/wardskinimages/wardhero_17.png`
      );

      // Emotes hydrated
      expect(service.getEmote(3001)?.name).toBe("Bee Happy");
      expect(service.getEmoteIconUrl(3001).primary).toBe(
        `${CDRAGON_BASE}/plugins/rcp-be-lol-game-data/global/default/assets/loadouts/summoneremotes/beehappy.png`
      );

      // Calling hydrate() again without force is cached
      await service.hydrate();
      expect(fetchMock).toHaveBeenCalledTimes(7);

      // Calling hydrate(true) forces a refresh
      await service.hydrate(true);
      expect(fetchMock).toHaveBeenCalledTimes(14);
    });

    it("falls back gracefully offline when fetchFn rejects without throwing", async () => {
      const offlineFetch = vi.fn<FetchLike>(async () => {
        throw new Error("ENOTFOUND ddragon.leagueoflegends.com");
      });

      const service = new CdnAssetService({ fetchFn: offlineFetch });
      const state = await service.hydrate();

      expect(state.hydrated).toBe(false);
      expect(state.lastHydratedAt).toBeNull();
      expect(service.getVersion()).toBe(DEFAULT_DDRAGON_VERSION);
      // Offline baseline catalog remains completely intact
      expect(service.getChampion(103)?.name).toBe("Ahri");
      expect(service.getSummonerSpell(4)?.name).toBe("Flash");
      expect(service.getRuneTrees().length).toBe(5);
      expect(service.getAllChampions().length).toBeGreaterThanOrEqual(160);
    });
  });

  describe("getChampionsByRole", () => {
    it("returns accurate, alphabetically sorted rosters for all 5 League roles", () => {
      const service = new CdnAssetService();
      const expectedSamples: Record<ChampionRole, string[]> = {
        TOP: ["Aatrox", "Darius", "Garen"],
        JUNGLE: ["Amumu", "Graves", "Jarvan IV"],
        MIDDLE: ["Ahri", "Azir", "Orianna"],
        BOTTOM: ["Caitlyn", "Ezreal", "Jinx"],
        UTILITY: ["Alistar", "Braum", "Janna"],
      };

      const roles: ChampionRole[] = [
        "TOP",
        "JUNGLE",
        "MIDDLE",
        "BOTTOM",
        "UTILITY",
      ];

      for (const role of roles) {
        const roster = service.getChampionsByRole(role);
        expect(roster.length).toBeGreaterThan(20);

        // Every returned champion must belong to the requested role
        for (const champ of roster) {
          expect(champ.roles).toContain(role);
        }

        // Roster must be sorted alphabetically by name
        const names = roster.map((c) => c.name);
        const sortedNames = [...names].sort((a, b) => a.localeCompare(b));
        expect(names).toEqual(sortedNames);

        // Iconic champions for that role must be included
        for (const iconic of expectedSamples[role]) {
          expect(names).toContain(iconic);
        }
      }

      expect(service.getChampionsByRole("ALL").length).toBe(
        service.getAllChampions().length
      );
    });
  });

  describe("getGameModeCardArtUrl & getGameModeCrestUrl", () => {
    it("resolves official CommunityDragon overhead map artwork, Data Dragon map fallbacks, and crests", () => {
      const service = new CdnAssetService();
      const modes = ["sr", "aram", "featured", "training", "custom"] as const;

      for (const mode of modes) {
        const art = service.getGameModeCardArtUrl(mode);
        expect(art.primary).toContain(CDRAGON_BASE);
        expect(art.primary).toMatch(/map-(south|north)\.png$/);
        expect(art.secondary).toContain(`${DDRAGON_BASE}/cdn/`);
        expect(art.secondary).toMatch(/\/img\/map\/map\d+\.png$/);
        expect(art.fallback).toContain("data:image/svg+xml");

        const activeCrest = service.getGameModeCrestUrl(mode, true);
        expect(activeCrest.primary).toContain(CDRAGON_BASE);
        expect(activeCrest.primary).toContain("game-select-icon-active.png");
        expect(activeCrest.fallback).toContain("data:image/svg+xml");

        const defaultCrest = service.getGameModeCrestUrl(mode, false);
        expect(defaultCrest.primary).toContain("game-select-icon-default.png");
        expect(defaultCrest.fallback).toContain("data:image/svg+xml");
      }

      // ARAM uses howlingabyss folder & training has its own distinct crest fallback (no classic_sru duplicate)
      expect(service.getGameModeCrestUrl("aram", true).primary).toContain(
        "howlingabyss/img/"
      );
      expect(service.getGameModeCrestUrl("training", true).secondary).toBeUndefined();
    });
  });
});
