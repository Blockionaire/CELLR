import { PHASE_TONE, type DrinkPhase, type WineType } from "@cellr/domain";
import type { Theme } from "../../ui/theme";
import type { Palette } from "../../ui/tokens";
import { mix } from "./mix";
import { tintOf } from "../../ui/bottle";

/**
 * The colour of a kind of wine in a chart, as the web's `wineFill`: the tint as it is on Maison, and on Noir lifted a
 * little towards the ink so the darkest reds still stand out from the card. Decorative: the words are beside it.
 */
export function wineFill(type: WineType, { scheme, colors }: Theme): string {
  const tint = tintOf(type);
  return scheme === "dark" ? mix(tint, colors.ink, 0.72) : tint;
}

/** The colour of a stage of a drinking window (the domain's tone): decoration beside its word. */
export function phaseDot(phase: DrinkPhase, colors: Palette): string {
  const tone = PHASE_TONE[phase];
  return tone === "muted" ? colors.ink3 : colors[tone];
}
