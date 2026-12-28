import type { Scheme } from "./theme";

/** The launch scene (ui/boot.tsx) in numbers. Plain TypeScript, so its test runs under Node. */

/** The glass is as large as the splash screen's own (app.config.ts, `imageWidth`), so the one goes over in the other. */
export const GLASS = 100;

/**
 * When what comes, in milliseconds from the first frame, as the web's boot splash (`.boot-*` in globals.css): a start
 * that is quick shows only the glass and the light, a slow one says what it is waiting for.
 */
export const BOOT = {
  room: 600,
  breath: 3200,
  lineAfter: 450,
  lineIn: 500,
  sweep: 1800,
  wordsAfter: 1200,
  wordsIn: 600,
  dissolve: 420,
} as const;

/** The system's splash screen goes at the latest this long after the fonts are in, whatever the glass is doing. */
export const SPLASH_AT_MOST = 300;

/** Fonts that are not in by then are done without: iOS's own stand in, as when they cannot be loaded at all. */
export const FONTS_AT_MOST = 3000;

/** The thread under the glass, and the light that passes along it from beyond one end to beyond the other. */
export const THREAD = 64;
export const PASSING = Math.round(THREAD * 0.45);
export const PASSES = [-PASSING, THREAD] as const;

interface Room {
  /** The room round the glass, over the canvas the splash screen has. */
  room: string;
  /** The light that breathes. */
  glow: string;
  thread: string;
  words: string;
}

/**
 * Noir is the web's deep wine room. On paper the scene keeps the paper, because the system's splash screen is paper
 * there too and a dark room would be a flash: the same light, as a wash of wine.
 */
export const ROOMS: Record<Scheme, Room> = {
  dark: {
    room: "radial-gradient(70% 45% at 50% 50%, #3a0f1a 0%, #1a0b10 55%, #0e090b 100%)",
    glow: "radial-gradient(38% 24% at 50% 50%, rgba(122, 38, 56, 0.4) 0%, rgba(122, 38, 56, 0) 100%)",
    thread: "rgba(227, 194, 133, 0.18)",
    words: "rgba(227, 194, 133, 0.72)",
  },
  light: {
    room: "radial-gradient(70% 45% at 50% 50%, rgba(122, 38, 56, 0.07) 0%, rgba(122, 38, 56, 0) 100%)",
    glow: "radial-gradient(38% 24% at 50% 50%, rgba(122, 38, 56, 0.1) 0%, rgba(122, 38, 56, 0) 100%)",
    thread: "rgba(122, 38, 56, 0.18)",
    words: "#7a2638",
  },
};
