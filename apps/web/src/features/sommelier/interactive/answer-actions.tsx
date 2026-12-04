"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";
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
 * One action: a plain button (never `Chip`, which says it is pressed or not), at least 44 px high, whose words wrap
 * inside it on a narrow phone rather than push the row sideways.
 */
const ACTION =
  "inline-flex min-h-11 max-w-full items-center gap-2 rounded-full border border-hairline bg-surface px-3 py-2 text-left text-small font-medium text-ink transition-colors duration-150 ease-cellr hover:bg-raised";

/**
 * WHAT TO DO NEXT WITH THIS WINE (blueprint §4.5): two plain buttons, wrapped onto more lines when needed (never a
 * row that scrolls sideways), each drawn only when what it needs is there.
 *
 * - "Heb ik genoeg?" opens and closes this wine's planner, in place (`aria-expanded`, `aria-controls`). Local: no
 *   request.
 * - "Waarom deze wijn?" sends an ordinary question whose words name the wine, through the screen's own way of
 *   asking: the same as typing it. It carries the composer's send arrow, and its description says which question it
 *   sends.
 *
 * Neither writes anything. The place line and "Bekijk wijn" are links in the card itself, not actions.
 */
export function AnswerActions({
  bottle,
  onEnough,
  enoughControls,
  enoughOpen,
  onAsk,
}: AnswerActionsProps) {
  const t = useTranslations("sommelier");
  const hintId = `${useId()}-why`;
  if (!onEnough && !onAsk) return null;
  const question = onAsk ? whyQuestion(bottle, t) : "";
  return (
    <div
      role="group"
      aria-label={t("interactive.actions.label")}
      data-testid="interactive-actions"
      className="flex min-w-0 flex-wrap gap-2"
    >
      {onEnough && (
        <button
          type="button"
          data-testid="interactive-enough"
          aria-expanded={enoughOpen ?? false}
          aria-controls={enoughControls}
          onClick={onEnough}
          className={ACTION}
        >
          {t("interactive.actions.enough")}
        </button>
      )}
      {onAsk && (
        <>
          <button
            type="button"
            data-testid="interactive-why"
            aria-describedby={hintId}
            onClick={() => onAsk(question)}
            className={ACTION}
          >
            {t("interactive.actions.why")}
            <AskIcon />
          </button>
          {/* A description only (read with the button, never on its own). */}
          <span id={hintId} hidden>
            {t("interactive.actions.whyHint", { question })}
          </span>
        </>
      )}
    </div>
  );
}

/** The composer's send arrow, small and on the accent: this button sends a question. Decoration only. */
function AskIcon() {
  return (
    <span
      aria-hidden="true"
      data-testid="interactive-why-icon"
      className="grid size-5 shrink-0 place-items-center rounded-full bg-accent text-accent-ink"
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
      >
        <path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" />
      </svg>
    </span>
  );
}
