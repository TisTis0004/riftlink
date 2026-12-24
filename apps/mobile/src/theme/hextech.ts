export const HEXTECH = {
  bg: "#010A13",
  surface: "#091428",
  surfaceElevated: "#0F1F38",
  surfaceHover: "#152947",
  border: "#1E2D45",
  borderGold: "#785A28",
  gold: "#C8AA6E",
  goldLight: "#F0E6D2",
  goldMuted: "#A09B8C",
  cyan: "#0AC8B9",
  cyanDark: "#005A82",
  crimson: "#E84057",
  green: "#22C55E",
  amber: "#F59E0B",
  purple: "#A855F7",
  text: "#F0E6D2",
  textSecondary: "#A09B8C",
  textMuted: "#5B6A7F",
  overlay: "rgba(1, 10, 19, 0.86)",
} as const;

export const TOUCH_TARGET = {
  min: 48,
  cta: 56,
} as const;

export const RADIUS = {
  sm: 6,
  md: 10,
  lg: 16,
  pill: 999,
} as const;

export const FONTS = {
  display: '"Cinzel", Georgia, "Times New Roman", serif',
  body: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
} as const;

export type HextechColorKey = keyof typeof HEXTECH;
