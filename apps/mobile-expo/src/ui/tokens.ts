/**
 * CELLR's design tokens for the app: the web's two skins, Maison (light) and Noir (dark), as plain values.
 *
 * The source of truth is the web's stylesheet (apps/web/src/app/globals.css and design-system-2.css). Every value
 * below that has a CSS counterpart is compared with it by tokens.test.ts, which fails on the first one that drifts.
 * Colour names are the CSS names in camelCase (`ink2` is `--ink-2`, `youngBg` is `--young-bg`). Translucent colours
 * are written as `rgba(r, g, b, a)`, the form React Native reads everywhere.
 *
 * Plain TypeScript, no React Native import, so the test runs under Node. Screens read these through ui/theme.ts.
 */

export const maison = {
  canvas: "#f6f1e9",
  surface: "#ffffff",
  raised: "#eee5d8",
  hairline: "rgba(60, 36, 20, 0.11)",
  ink: "#1f1417",
  ink2: "#5e4f52",
  ink3: "#6f6064",
  accent: "#6e1f32",
  accentInk: "#fbf4ea",
  accentFg: "#6e1f32",
  logo: "#6a071c",
  bronze: "#7f6024",
  danger: "#a8362b",
  ok: "#2f6b3c",
  young: "#3d7a8a",
  youngBg: "#dcebef",
  youngInk: "#1f5565",
  ready: "#4a7a4f",
  readyBg: "#ddeedc",
  readyInk: "#2f5f37",
  peak: "#b5832b",
  peakBg: "#f6e8c8",
  peakInk: "#7a5416",
  fading: "#b4552f",
  fadingBg: "#f5ddd2",
  fadingInk: "#8a3a1b",
  stageRed: "#f1dcdd",
  stageWhite: "#f4edcb",
  stageRose: "#f7dad6",
  stageSparkling: "#f3e6c3",
  stageOrange: "#f3ddc3",
  stageDessert: "#f2e2b5",
  stageFortified: "#e7d3c3",
  // A bottle's glass and capsule (--glass-*, --foil-*): lighter on Noir, so a dark bottle never vanishes.
  glassRed: "#2a1b20",
  glassWhite: "#9db07a",
  glassRose: "#ddb9b0",
  glassSparkling: "#2c3a25",
  glassOrange: "#c58a4a",
  glassDessert: "#b98b35",
  glassFortified: "#4a2a1c",
  foilRed: "#6e1f32",
  foilWhite: "#d9c98c",
  foilRose: "#e3a19d",
  foilSparkling: "#c9a25b",
  foilOrange: "#d8a05a",
  foilDessert: "#d4a94a",
  foilFortified: "#8a5a32",
  // Behind a finished bottle picture (--art-stage-*), and the light behind a bottle that stands on the page.
  artStageHi: "#ffffff",
  artStageLo: "#e9e2d7",
  bottleHalo: "transparent",
  bottleRim: "transparent",
  // The light that falls from the top of a dark page (--page-glow; ui/page-light.tsx). Paper needs none.
  pageGlow: "transparent",
  scrim: "rgba(31, 20, 23, 0.45)",
} as const;

export type Palette = { readonly [K in keyof typeof maison]: string };

export const noir: Palette = {
  canvas: "#0e090b",
  surface: "#1a1315",
  raised: "#261d20",
  hairline: "rgba(255, 255, 255, 0.09)",
  ink: "#f4ece6",
  ink2: "#b5a8a3",
  ink3: "#9c908c",
  accent: "#d9b873",
  accentInk: "#1a1012",
  accentFg: "#e6c98e",
  logo: "#f3eee6",
  bronze: "#d9b873",
  danger: "#f08c7e",
  ok: "#8fd19a",
  young: "#6aa9bd",
  youngBg: "rgba(106, 169, 189, 0.16)",
  youngInk: "#8ec4d4",
  ready: "#7cc08a",
  readyBg: "rgba(124, 192, 138, 0.16)",
  readyInk: "#9ad1a3",
  peak: "#d9b873",
  peakBg: "rgba(217, 184, 115, 0.16)",
  peakInk: "#e6c98e",
  fading: "#d9805a",
  fadingBg: "rgba(217, 128, 90, 0.16)",
  fadingInk: "#eba88b",
  stageRed: "rgba(160, 50, 75, 0.42)",
  stageWhite: "rgba(217, 196, 110, 0.34)",
  stageRose: "rgba(232, 161, 158, 0.34)",
  stageSparkling: "rgba(201, 162, 91, 0.36)",
  stageOrange: "rgba(200, 134, 74, 0.34)",
  stageDessert: "rgba(199, 154, 62, 0.34)",
  stageFortified: "rgba(150, 90, 50, 0.36)",
  glassRed: "#3a262c",
  glassWhite: "#8fa574",
  glassRose: "#d3a79e",
  glassSparkling: "#34462b",
  glassOrange: "#c58a4a",
  glassDessert: "#b98b35",
  glassFortified: "#5a3524",
  foilRed: "#8e2a3f",
  foilWhite: "#d9c98c",
  foilRose: "#e3a19d",
  foilSparkling: "#c9a25b",
  foilOrange: "#d8a05a",
  foilDessert: "#d4a94a",
  foilFortified: "#8a5a32",
  artStageHi: "#3a2f33",
  artStageLo: "#110c0e",
  bottleHalo: "rgba(255, 226, 178, 0.2)",
  bottleRim: "rgba(255, 236, 205, 0.5)",
  pageGlow: "rgba(122, 38, 56, 0.42)",
  scrim: "rgba(0, 0, 0, 0.6)",
};

/** The wine-type tints: decoration beside a word, never the only carrier of meaning. The same in both skins. */
export const wineTints = {
  wineRed: "#7d2234",
  wineWhite: "#c9b87a",
  wineRose: "#d98a9b",
  wineSparkling: "#cdbb85",
  wineOrange: "#c8864a",
  wineDessert: "#c79a3e",
  wineFortified: "#7a4a2a",
} as const;

/**
 * A bottle's paper label, whatever the appearance: it is a printed object (the web's BottleGlyph,
 * apps/web/src/ui/bottle-glyph.tsx, `PAPER` and `PAPER_INK`; compared by tokens.test.ts).
 */
/**
 * The deep wine of the "Tonight" card (--hero-*), the same in both appearances: a gradient from `from` to `to`, its
 * words in `ink` and its accents in `gold`.
 */
export const hero = { from: "#46121f", to: "#7a2638", ink: "#f7eedd", gold: "#e3c285" } as const;

/** The wine stage behind a bottle picture on a wine card (--art-wine-*): the hero's burgundy, quieter. */
export const artWine = {
  glow: "rgba(255, 222, 184, 0.22)",
  hi: "#7a2638",
  mid: "#561725",
  lo: "#2b0b14",
} as const;

export const labelPaper = { paper: "#efe5d2", ink: "#4a2b33" } as const;

/** Corner radii in points: `--radius-*` (chips, inputs, tiles inside a card, cards, sheets), and pills. */
export const radii = {
  chip: 8,
  control: 12,
  tile: 16,
  card: 22,
  sheet: 28,
  pill: 999,
} as const;

/**
 * Space with a meaning, from the web's phone layout (`--gutter`, `--section-gap`, `--spacing-card*`), and the plain
 * steps between them (Tailwind's 4-point scale, which the web uses for everything else).
 */
export const spacing = {
  gutter: 20,
  section: 40,
  cardSm: 16,
  card: 20,
  cardLg: 24,
} as const;
export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/**
 * The web's depth (`--shadow-raised`, `--glow`), for React Native's `boxShadow`: the raised lift is on paper only,
 * the glow (behind a primary button) on noir only. Above raised lie two more levels, each drawn for both skins:
 * `floating` (`--shadow-floating`: what lies over the page, such as the Scan button) and `overlay`
 * (`--shadow-overlay`: what comes up over everything, such as the message pill). On noir a shadow alone is invisible, so there depth is a
 * hairline of light and a deeper drop.
 */
export const shadows = {
  raised: "0 1px 0 rgba(60, 36, 20, 0.08), 0 10px 22px -14px rgba(60, 30, 30, 0.3)",
  glow: "0 0 28px rgba(217, 184, 115, 0.3)",
  floating: {
    light:
      "0 1px 0 rgba(60, 36, 20, 0.06), 0 18px 36px -18px rgba(60, 30, 30, 0.38), 0 4px 10px -6px rgba(60, 30, 30, 0.18)",
    dark: "0 0 0 1px rgba(255, 255, 255, 0.07), 0 18px 36px -18px rgba(0, 0, 0, 0.8)",
  },
  overlay: {
    light: "0 30px 60px -24px rgba(40, 20, 20, 0.45), 0 8px 18px -10px rgba(40, 20, 20, 0.22)",
    dark: "0 0 0 1px rgba(255, 255, 255, 0.09), 0 30px 60px -24px rgba(0, 0, 0, 0.9)",
  },
} as const;

/** The type scale (`--text-*`): size and line height in points. Both grow with Dynamic Type. */
export const typeScale = {
  micro: { fontSize: 11, lineHeight: 14 },
  caption: { fontSize: 12, lineHeight: 16 },
  small: { fontSize: 14, lineHeight: 20 },
  body: { fontSize: 16, lineHeight: 24 },
  title: { fontSize: 20, lineHeight: 28 },
  headline: { fontSize: 28, lineHeight: 34 },
  display: { fontSize: 40, lineHeight: 44 },
  hero: { fontSize: 52, lineHeight: 52 },
} as const;
export type TypeVariant = keyof typeof typeScale;

/** Motion: the web's three durations (`--dur-*`), in milliseconds. Reduced motion takes them to zero (ui/motion.ts). */
export const durations = { quick: 150, base: 220, slow: 420 } as const;

/**
 * The web's two springs (apps/web/src/ui/motion.ts), as Animated.spring takes them: `snap` for a pill that glides
 * between choices, `glide` for a panel that opens.
 */
export const springs = {
  snap: { stiffness: 420, damping: 34, mass: 1 },
  glide: { stiffness: 240, damping: 30, mass: 1 },
} as const;

/**
 * The web's two families (`--font-sans`, `--font-display`), as the names expo-font registers them under
 * (ui/fonts.ts). Static weights: iOS picks a weight by family name, not by `fontWeight`, for a loaded font.
 */
export const fonts = {
  sans: "Geist_400Regular",
  sansMedium: "Geist_500Medium",
  sansSemiBold: "Geist_600SemiBold",
  display: "InstrumentSerif_400Regular",
  displayItalic: "InstrumentSerif_400Regular_Italic",
} as const;

/** Apple's minimum touch target (Human Interface Guidelines): 44 × 44 points. */
export const MIN_TOUCH = 44;
