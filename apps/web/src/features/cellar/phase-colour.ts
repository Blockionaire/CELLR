import { PHASE_TONE, type DrinkPhase, type PhaseTone } from "@cellr/domain";

/** The web's colour for each tone of a drinking phase (the tone itself comes from the domain). */
const TONE_COLOUR: Record<PhaseTone, string> = {
  young: "var(--young)",
  ready: "var(--ready)",
  peak: "var(--peak)",
  fading: "var(--fading)",
  danger: "var(--danger)",
  muted: "var(--ink-3)",
};

/** Decorative only: the words always say the same thing, in text. */
export const PHASE_COLOUR: Record<DrinkPhase, string> = {
  young: TONE_COLOUR[PHASE_TONE.young],
  developing: TONE_COLOUR[PHASE_TONE.developing],
  peak: TONE_COLOUR[PHASE_TONE.peak],
  ready: TONE_COLOUR[PHASE_TONE.ready],
  past: TONE_COLOUR[PHASE_TONE.past],
  unknown: TONE_COLOUR[PHASE_TONE.unknown],
};
