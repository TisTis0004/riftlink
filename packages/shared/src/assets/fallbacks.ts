/**
 * Hextech-styled inline vector SVG data URIs for RiftLink.
 * Used as instant zero-latency offline fallbacks whenever remote CDN artwork
 * is unavailable, loading, or representing an empty/unassigned slot.
 */

export type LaneFallbackKey =
  | "TOP"
  | "JUNGLE"
  | "MIDDLE"
  | "BOTTOM"
  | "UTILITY"
  | "FILL";

export type RankTierKey =
  | "UNRANKED"
  | "IRON"
  | "BRONZE"
  | "SILVER"
  | "GOLD"
  | "PLATINUM"
  | "EMERALD"
  | "DIAMOND"
  | "MASTER"
  | "GRANDMASTER"
  | "CHALLENGER";

export type GameModeAssetKey =
  | "sr"
  | "aram"
  | "featured"
  | "training"
  | "custom";

const GOLD = "#C8AA6E";
const GOLD_LIGHT = "#F0E6D2";
const GOLD_DARK = "#785A28";
const CYAN = "#0AC8B9";
const OBSIDIAN = "#0A1428";
const SLATE_DIM = "#2C3947";

function toSvgDataUri(svg: string): string {
  const compact = svg.replace(/\s+/g, " ").replace(/>\s+</g, "><").trim();
  return `data:image/svg+xml;utf8,${encodeURIComponent(compact)}`;
}

/**
 * Distinct geometric Hextech lane/position role icons.
 */
export const LANE_FALLBACK_SVGS: Record<LaneFallbackKey, string> = {
  TOP: toSvgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
      <rect x="4" y="4" width="56" height="56" rx="10" fill="${OBSIDIAN}" stroke="${GOLD_DARK}" stroke-width="2"/>
      <path d="M14 50V14H50L42 22H22V42L14 50Z" fill="${GOLD}"/>
      <path d="M14 14H50L45 19H19V45L14 50V14Z" fill="${GOLD_LIGHT}" opacity="0.55"/>
      <rect x="27" y="27" width="10" height="10" rx="1.5" fill="${CYAN}" opacity="0.9"/>
      <path d="M50 18V50H18L24 44H44V24L50 18Z" fill="${SLATE_DIM}"/>
    </svg>
  `),

  JUNGLE: toSvgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
      <rect x="4" y="4" width="56" height="56" rx="10" fill="${OBSIDIAN}" stroke="${GOLD_DARK}" stroke-width="2"/>
      <path d="M32 11C37 21 38 31 32 47C26 31 27 21 32 11Z" fill="${GOLD}"/>
      <path d="M16 20C23 25 27 34 27 49C19 41 15 31 16 20Z" fill="${GOLD}" opacity="0.9"/>
      <path d="M48 20C41 25 37 34 37 49C45 41 49 31 48 20Z" fill="${GOLD}" opacity="0.9"/>
      <path d="M32 16C34.5 24 34.5 32 32 42C29.5 32 29.5 24 32 16Z" fill="${CYAN}"/>
      <path d="M24 51H40L36 46H28L24 51Z" fill="${GOLD_LIGHT}"/>
    </svg>
  `),

  MIDDLE: toSvgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
      <rect x="4" y="4" width="56" height="56" rx="10" fill="${OBSIDIAN}" stroke="${GOLD_DARK}" stroke-width="2"/>
      <path d="M14 38V14H38L31 21H21V31L14 38Z" fill="${SLATE_DIM}"/>
      <path d="M50 26V50H26L33 43H43V33L50 26Z" fill="${SLATE_DIM}"/>
      <path d="M15 44L44 15L49 20L20 49L15 44Z" fill="${GOLD}"/>
      <path d="M26 38L38 26L41 29L29 41L26 38Z" fill="${CYAN}"/>
      <polygon points="44,15 49,15 49,20" fill="${GOLD_LIGHT}"/>
      <polygon points="15,44 15,49 20,49" fill="${GOLD_LIGHT}"/>
    </svg>
  `),

  BOTTOM: toSvgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
      <rect x="4" y="4" width="56" height="56" rx="10" fill="${OBSIDIAN}" stroke="${GOLD_DARK}" stroke-width="2"/>
      <path d="M14 46V14H46L40 20H20V40L14 46Z" fill="${SLATE_DIM}"/>
      <path d="M50 14V50H14L22 42H42V22L50 14Z" fill="${GOLD}"/>
      <path d="M50 50H14L19 45H45V19L50 14V50Z" fill="${GOLD_LIGHT}" opacity="0.55"/>
      <rect x="27" y="27" width="10" height="10" rx="1.5" fill="${CYAN}" opacity="0.9"/>
    </svg>
  `),

  UTILITY: toSvgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
      <rect x="4" y="4" width="56" height="56" rx="10" fill="${OBSIDIAN}" stroke="${GOLD_DARK}" stroke-width="2"/>
      <path d="M11 23L25 25L22 36L13 31L11 23Z" fill="${GOLD}"/>
      <path d="M53 23L39 25L42 36L51 31L53 23Z" fill="${GOLD}"/>
      <path d="M25 22L32 14L39 22L32 51L25 22Z" fill="${GOLD_LIGHT}"/>
      <path d="M27.5 23L32 17.5L36.5 23L32 43L27.5 23Z" fill="${CYAN}"/>
      <circle cx="32" cy="24" r="3" fill="${OBSIDIAN}"/>
    </svg>
  `),

  FILL: toSvgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
      <rect x="4" y="4" width="56" height="56" rx="10" fill="${OBSIDIAN}" stroke="${GOLD_DARK}" stroke-width="2"/>
      <polygon points="32,10 38,26 54,32 38,38 32,54 26,38 10,32 26,26" fill="${GOLD}"/>
      <polygon points="32,17 36,28 47,32 36,36 32,47 28,36 17,32 28,28" fill="${OBSIDIAN}"/>
      <polygon points="32,22 35,29 42,32 35,35 32,42 29,35 22,32 29,29" fill="${CYAN}"/>
    </svg>
  `),
};

function createRankCrestSvg(
  primary: string,
  secondary: string,
  highlight: string,
  accent: string,
  crownLevel: 0 | 1 | 2 | 3
): string {
  const crown =
    crownLevel === 0
      ? ""
      : crownLevel === 1
        ? `<polygon points="32,7 38,15 32,18 26,15" fill="${highlight}"/>`
        : crownLevel === 2
          ? `<polygon points="32,5 39,14 32,18 25,14" fill="${highlight}"/><polygon points="18,13 24,18 19,22" fill="${primary}"/><polygon points="46,13 40,18 45,22" fill="${primary}"/>`
          : `<polygon points="32,4 40,14 32,19 24,14" fill="${accent}"/><polygon points="14,11 24,18 18,24 12,18" fill="${highlight}"/><polygon points="50,11 40,18 46,24 52,18" fill="${highlight}"/>`;

  return toSvgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
      ${crown}
      <path d="M12 20L32 12L52 20V35C52 46 43 54 32 59C21 54 12 46 12 35V20Z" fill="${OBSIDIAN}" stroke="${primary}" stroke-width="3"/>
      <path d="M17 23L32 17L47 23V34C47 42.5 40.5 49 32 53C23.5 49 17 42.5 17 34V23Z" fill="${secondary}"/>
      <path d="M32 17L47 23V34C47 42.5 40.5 49 32 53V17Z" fill="${primary}" opacity="0.55"/>
      <polygon points="32,23 40,34 32,45 24,34" fill="${highlight}"/>
      <polygon points="32,27 36.5,34 32,41 27.5,34" fill="${accent}"/>
    </svg>
  `);
}

/**
 * Distinct Hextech ranked tier heraldic emblem SVGs for every LoL competitive tier.
 */
export const RANK_FALLBACK_SVGS: Record<string, string> = {
  UNRANKED: createRankCrestSvg("#5B6573", "#1C242E", "#8C96A5", "#434C58", 0),
  IRON: createRankCrestSvg("#6E6868", "#2B2828", "#9B9494", "#4A4545", 0),
  BRONZE: createRankCrestSvg("#A36143", "#3B2218", "#D4936E", "#6F3E28", 1),
  SILVER: createRankCrestSvg("#8FA5B5", "#27333D", "#DCE8F0", "#5F7485", 1),
  GOLD: createRankCrestSvg("#C89B3C", "#3D2E10", "#F5DC9B", "#E0B451", 1),
  PLATINUM: createRankCrestSvg("#2DA39B", "#123836", "#83EFE7", "#0AC8B9", 2),
  EMERALD: createRankCrestSvg("#17A863", "#0E3622", "#75F5B6", "#27D482", 2),
  DIAMOND: createRankCrestSvg("#5788DF", "#162647", "#B8D6FF", "#7BAFFF", 2),
  MASTER: createRankCrestSvg("#A945D6", "#311242", "#EAB8FF", "#C86AF5", 3),
  GRANDMASTER: createRankCrestSvg("#D63348", "#401018", "#FF9BA8", "#FF4D63", 3),
  CHALLENGER: createRankCrestSvg("#F4C860", "#143045", "#FFF0BE", "#38E8FF", 3),
};

/**
 * Hextech hexagonal shield crest for empty or unknown champion slots (-1 / 0).
 */
export const CHAMPION_PLACEHOLDER_SVG: string = toSvgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
    <rect width="64" height="64" rx="10" fill="${OBSIDIAN}"/>
    <polygon points="32,7 53,19 53,45 32,57 11,45 11,19" fill="#111F36" stroke="${GOLD}" stroke-width="2.5"/>
    <polygon points="32,14 47,22.5 47,41.5 32,50 17,41.5 17,22.5" fill="none" stroke="${GOLD_DARK}" stroke-width="1.5"/>
    <polygon points="32,21 41,26.5 41,37.5 32,43 23,37.5 23,26.5" fill="${CYAN}" opacity="0.22" stroke="${CYAN}" stroke-width="1.5"/>
    <circle cx="32" cy="32" r="3.5" fill="${GOLD_LIGHT}"/>
  </svg>
`);

/**
 * Dark beveled Hextech empty inventory/item slot.
 */
export const ITEM_EMPTY_SVG: string = toSvgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
    <rect x="2" y="2" width="60" height="60" rx="8" fill="${OBSIDIAN}" stroke="#2A3441" stroke-width="2"/>
    <rect x="8" y="8" width="48" height="48" rx="4" fill="#0F1B2E" stroke="#1E2B3A" stroke-width="1.5"/>
    <circle cx="13" cy="13" r="1.5" fill="${GOLD_DARK}"/>
    <circle cx="51" cy="13" r="1.5" fill="${GOLD_DARK}"/>
    <circle cx="13" cy="51" r="1.5" fill="${GOLD_DARK}"/>
    <circle cx="51" cy="51" r="1.5" fill="${GOLD_DARK}"/>
  </svg>
`);

/**
 * Hextech summoner spell placeholder icon.
 */
export const SPELL_PLACEHOLDER_SVG: string = toSvgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
    <rect x="3" y="3" width="58" height="58" rx="8" fill="${OBSIDIAN}" stroke="${GOLD}" stroke-width="2.5"/>
    <rect x="9" y="9" width="46" height="46" rx="4" fill="#122138" stroke="${GOLD_DARK}" stroke-width="1.2"/>
    <polygon points="35,14 20,34 31,34 29,50 44,30 33,30" fill="${CYAN}" stroke="${GOLD_LIGHT}" stroke-width="1.2"/>
  </svg>
`);

/**
 * Hextech circular runic keystone placeholder icon.
 */
export const RUNE_PLACEHOLDER_SVG: string = toSvgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
    <circle cx="32" cy="32" r="28" fill="${OBSIDIAN}" stroke="${GOLD}" stroke-width="2.5"/>
    <circle cx="32" cy="32" r="21" fill="none" stroke="${GOLD_DARK}" stroke-width="1.5" stroke-dasharray="6 4"/>
    <polygon points="32,14 45,32 32,50 19,32" fill="#13253E" stroke="${CYAN}" stroke-width="2"/>
    <polygon points="32,22 39,32 32,42 25,32" fill="${GOLD}"/>
  </svg>
`);

/**
 * Hextech sentinel ward skin placeholder icon.
 */
export const WARD_PLACEHOLDER_SVG: string = toSvgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
    <rect x="4" y="4" width="56" height="56" rx="10" fill="${OBSIDIAN}" stroke="${GOLD_DARK}" stroke-width="2"/>
    <path d="M14 28C20 19 26 16 32 16C38 16 44 19 50 28C44 37 38 40 32 40C26 40 20 37 14 28Z" fill="#13253E" stroke="${GOLD}" stroke-width="2"/>
    <circle cx="32" cy="28" r="6" fill="${CYAN}"/>
    <circle cx="32" cy="28" r="2.5" fill="${OBSIDIAN}"/>
    <path d="M29 41H35L33.5 53H30.5L29 41Z" fill="${GOLD}"/>
  </svg>
`);

/**
 * Hextech emote wheel placeholder icon.
 */
export const EMOTE_PLACEHOLDER_SVG: string = toSvgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
    <polygon points="32,5 55,18 55,46 32,59 9,46 9,18" fill="${OBSIDIAN}" stroke="${GOLD}" stroke-width="2.5"/>
    <circle cx="32" cy="32" r="16" fill="#13253E" stroke="${CYAN}" stroke-width="1.8"/>
    <circle cx="26.5" cy="28.5" r="2.2" fill="${GOLD_LIGHT}"/>
    <circle cx="37.5" cy="28.5" r="2.2" fill="${GOLD_LIGHT}"/>
    <path d="M25 36C27.5 39.5 36.5 39.5 39 36" stroke="${GOLD}" stroke-width="2.4" stroke-linecap="round"/>
  </svg>
`);

/**
 * Hextech summoner profile icon placeholder.
 */
export const PROFILE_PLACEHOLDER_SVG: string = toSvgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
    <circle cx="32" cy="32" r="29" fill="${OBSIDIAN}" stroke="${GOLD}" stroke-width="2.5"/>
    <circle cx="32" cy="32" r="23" fill="#122138" stroke="${GOLD_DARK}" stroke-width="1.2"/>
    <circle cx="32" cy="25" r="8" fill="${GOLD}"/>
    <path d="M18 47C20 39 25 35 32 35C39 35 44 39 46 47" fill="${GOLD}" opacity="0.88"/>
    <polygon points="32,12 35,16 32,19 29,16" fill="${CYAN}"/>
  </svg>
`);

/**
 * League-Client beveled gold & cyan map/mode crest SVGs for offline fallback.
 */
export const GAME_MODE_CREST_SVGS: Record<GameModeAssetKey, string> = {
  sr: toSvgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
      <path d="M10 18L18 10H46L54 18V46L46 54H18L10 46V18Z" fill="${OBSIDIAN}" stroke="${GOLD}" stroke-width="3"/>
      <path d="M16 21L21 16H43L48 21V43L43 48H21L16 43V21Z" fill="#0B3B59" stroke="${GOLD_DARK}" stroke-width="1.5"/>
      <path d="M18 42L42 18L46 22L22 46L18 42Z" fill="${CYAN}" opacity="0.9"/>
      <path d="M21 16H36L16 36V21L21 16Z" fill="#165C75" opacity="0.7"/>
      <path d="M43 48H28L48 28V43L43 48Z" fill="#165C75" opacity="0.7"/>
      <circle cx="32" cy="32" r="3" fill="${GOLD_LIGHT}"/>
    </svg>
  `),
  aram: toSvgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
      <path d="M14 44L44 14L52 22L22 52L14 44Z" fill="${OBSIDIAN}" stroke="${GOLD}" stroke-width="3"/>
      <path d="M19 44L44 19L47 22L22 47L19 44Z" fill="#164A6E"/>
      <path d="M24 39L39 24" stroke="${CYAN}" stroke-width="3.5" stroke-linecap="round"/>
      <circle cx="22" cy="42" r="3" fill="${GOLD_LIGHT}"/>
      <circle cx="42" cy="22" r="3" fill="${GOLD_LIGHT}"/>
    </svg>
  `),
  featured: toSvgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
      <path d="M24 12H40L37 26L49 47C51 50 49 54 45 54H19C15 54 13 50 15 47L27 26L24 12Z" fill="${OBSIDIAN}" stroke="${GOLD}" stroke-width="3"/>
      <path d="M22 44H42L45 49H19L22 44Z" fill="${CYAN}" opacity="0.85"/>
      <path d="M26 12H38" stroke="${GOLD_LIGHT}" stroke-width="3" stroke-linecap="round"/>
      <circle cx="32" cy="37" r="3.5" fill="${GOLD}"/>
    </svg>
  `),
  training: toSvgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
      <circle cx="32" cy="32" r="24" fill="${OBSIDIAN}" stroke="${GOLD}" stroke-width="3"/>
      <circle cx="32" cy="32" r="15" fill="#102540" stroke="${GOLD_DARK}" stroke-width="2"/>
      <circle cx="32" cy="32" r="7" fill="${CYAN}"/>
      <path d="M32 6V16M32 48V58M6 32H16M48 32H58" stroke="${GOLD_LIGHT}" stroke-width="2.5" stroke-linecap="round"/>
    </svg>
  `),
  custom: toSvgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
      <polygon points="32,7 54,19 54,45 32,57 10,45 10,19" fill="${OBSIDIAN}" stroke="${GOLD}" stroke-width="3"/>
      <path d="M21 43L43 21M43 43L21 21" stroke="${CYAN}" stroke-width="3.5" stroke-linecap="round"/>
      <circle cx="32" cy="32" r="5" fill="${GOLD_LIGHT}"/>
    </svg>
  `),
};

/**
 * Atmospheric dark top-down stylized map illustration SVGs for game mode cards.
 */
export const GAME_MODE_CARD_ART_SVGS: Record<GameModeAssetKey, string> = {
  sr: toSvgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 320" fill="none">
      <defs>
        <linearGradient id="srBg" x1="0" y1="0" x2="400" y2="320" gradientUnits="userSpaceOnUse">
          <stop offset="0" stop-color="#132928"/>
          <stop offset="0.55" stop-color="#0D1E2E"/>
          <stop offset="1" stop-color="#07101D"/>
        </linearGradient>
      </defs>
      <rect width="400" height="320" fill="url(#srBg)"/>
      <path d="M55 255V60H340" stroke="#364C45" stroke-width="22" stroke-linecap="round" stroke-linejoin="round" opacity="0.65"/>
      <path d="M60 260H345V65" stroke="#364C45" stroke-width="22" stroke-linecap="round" stroke-linejoin="round" opacity="0.65"/>
      <path d="M65 255L335 65" stroke="#4D6659" stroke-width="18" stroke-linecap="round" opacity="0.72"/>
      <path d="M120 55C180 120 220 200 280 265" stroke="#0AC8B9" stroke-width="26" stroke-linecap="round" opacity="0.22"/>
      <circle cx="72" cy="248" r="28" fill="#0AC8B9" opacity="0.25"/>
      <circle cx="328" cy="72" r="28" fill="#C8AA6E" opacity="0.22"/>
    </svg>
  `),
  aram: toSvgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 320" fill="none">
      <defs>
        <linearGradient id="aramBg" x1="0" y1="0" x2="400" y2="320" gradientUnits="userSpaceOnUse">
          <stop offset="0" stop-color="#0F263F"/>
          <stop offset="0.5" stop-color="#0A1B32"/>
          <stop offset="1" stop-color="#060E1C"/>
        </linearGradient>
      </defs>
      <rect width="400" height="320" fill="url(#aramBg)"/>
      <path d="M40 280L360 40" stroke="#1E4B73" stroke-width="64" stroke-linecap="round" opacity="0.62"/>
      <path d="M40 280L360 40" stroke="#0AC8B9" stroke-width="10" stroke-dasharray="14 14" opacity="0.35"/>
      <circle cx="95" cy="238" r="22" fill="#38BDF8" opacity="0.28"/>
      <circle cx="305" cy="82" r="22" fill="#C8AA6E" opacity="0.25"/>
    </svg>
  `),
  featured: toSvgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 320" fill="none">
      <defs>
        <radialGradient id="featBg" cx="50%" cy="38%" r="70%">
          <stop offset="0" stop-color="#28213D"/>
          <stop offset="0.6" stop-color="#111A30"/>
          <stop offset="1" stop-color="#060D1A"/>
        </radialGradient>
      </defs>
      <rect width="400" height="320" fill="url(#featBg)"/>
      <circle cx="200" cy="145" r="88" stroke="${GOLD}" stroke-width="3" opacity="0.32"/>
      <circle cx="200" cy="145" r="56" stroke="${CYAN}" stroke-width="2" stroke-dasharray="8 8" opacity="0.45"/>
      <polygon points="200,72 262,145 200,218 138,145" fill="${GOLD}" opacity="0.1"/>
    </svg>
  `),
  training: toSvgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 320" fill="none">
      <defs>
        <linearGradient id="trBg" x1="0" y1="0" x2="400" y2="320" gradientUnits="userSpaceOnUse">
          <stop offset="0" stop-color="#112838"/>
          <stop offset="0.55" stop-color="#0B192B"/>
          <stop offset="1" stop-color="#060E1A"/>
        </linearGradient>
      </defs>
      <rect width="400" height="320" fill="url(#trBg)"/>
      <circle cx="200" cy="145" r="90" stroke="${CYAN}" stroke-width="2.5" opacity="0.24"/>
      <circle cx="200" cy="145" r="52" stroke="${GOLD}" stroke-width="2" opacity="0.32"/>
      <path d="M200 45V245M100 145H300" stroke="${GOLD}" stroke-width="1.5" opacity="0.24"/>
    </svg>
  `),
  custom: toSvgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 320" fill="none">
      <rect width="400" height="320" fill="#0A192B"/>
      <path d="M0 160H400" stroke="${GOLD}" stroke-width="1.5" opacity="0.22"/>
      <circle cx="110" cy="145" r="56" fill="#0AC8B9" opacity="0.16"/>
      <circle cx="290" cy="145" r="56" fill="#E84057" opacity="0.16"/>
    </svg>
  `),
};
