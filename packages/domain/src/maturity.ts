import type { DrinkPhase } from "./drink-window";

/**
 * The tone each drinking phase is shown in. Decorative only: the words always say the same thing, in text. Each
 * client maps a tone to its own colour (the web: a CSS variable, in features/cellar/phase-colour.ts).
 *
 * A phase and its tone don't share every name: "developing" wears the ready tone and "ready" the fading one.
 */
export const PHASE_TONES = ["young", "ready", "peak", "fading", "danger", "muted"] as const;
export type PhaseTone = (typeof PHASE_TONES)[number];

export const PHASE_TONE: Record<DrinkPhase, PhaseTone> = {
  young: "young",
  developing: "ready",
  peak: "peak",
  ready: "fading",
  past: "danger",
  unknown: "muted",
};
