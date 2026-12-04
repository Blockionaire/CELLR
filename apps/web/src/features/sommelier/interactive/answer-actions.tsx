"use client";

import type { useTranslations } from "next-intl";
import { formatVintage, type SommelierBottle } from "@cellr/domain";

/** The sommelier namespace's translator. */
type SommelierT = ReturnType<typeof useTranslations<"sommelier">>;

export interface AnswerActionsProps {
  /** The wine the actions are about. */
  bottle: SommelierBottle;
  /**
   * "Heb ik genoeg?": opens this wine's quantity planner on the screen. No request is made. Left out: not offered
   * (the planner is open already as part of a stock answer).
   */
  onEnough?: (() => void) | undefined;
  /** The planner it opens, and whether that is open now (`aria-controls`, `aria-expanded`). */
  enoughControls?: string | undefined;
  enoughOpen?: boolean | undefined;
  /**
   * "Waarom deze wijn?": asks this follow-up as an ordinary question, sent only on the tap. The text it is given
   * names the wine (`whyQuestion`). Left out: not offered (the answer is not the model's).
   */
  onAsk?: ((question: string) => void) | undefined;
}

/**
 * The follow-up "why this wine?" as an ordinary question. Its text names the wine (producer, wine and vintage), and
 * that is all that tells the sommelier which wine is meant: nothing else resolves it.
 */
export const whyQuestion = (bottle: SommelierBottle, t: SommelierT): string =>
  t("interactive.actions.whyQuestion", {
    wine: `${bottle.producer} ${bottle.wineName}${
      bottle.year === null ? "" : ` ${formatVintage(bottle.year)}`
    }`,
  });

/**
 * WHAT TO DO NEXT WITH THIS WINE (blueprint §4.5): two plain buttons, "Heb ik genoeg?" and "Waarom deze wijn?",
 * wrapped onto more lines when needed.
 *
 * PR A draws nothing here: an action that opens a planner without controls, or sends a question nobody has tested
 * end to end, is not a plain drawing of a fact. The props type and the follow-up's wording are final; PR D draws
 * the buttons.
 */
export function AnswerActions(props: AnswerActionsProps) {
  void props;
  return null;
}
