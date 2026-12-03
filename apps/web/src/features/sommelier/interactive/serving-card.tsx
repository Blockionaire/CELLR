"use client";

import { useTranslations } from "next-intl";
import type { InteractiveWine } from "@cellr/domain";

/** The sommelier namespace's translator. */
type SommelierT = ReturnType<typeof useTranslations<"sommelier">>;

export interface ServingCardProps {
  /**
   * The app's serving facts for this wine, exactly as the answer's annotation has them. Never null here: without
   * facts (the part `annotate` is off, or too little is known of the wine) no serving card is drawn at all.
   */
  serving: NonNullable<InteractiveWine["serving"]>;
  /** The question asked how to serve it: the card comes first and starts open. */
  emphasis?: boolean | undefined;
}

export interface ServingCell {
  id: "temperature" | "chill" | "decant" | "glass";
  label: string;
  value: string;
}

/**
 * The fiche's cells, in serving order: temperature, chilling, decanting, glass. Each value is a fixed wording of a
 * fact in `serving`; nothing is worked out here. Decanting is left out when nothing is known about it (a wine known
 * by its colour only).
 */
export function servingCells(serving: ServingCardProps["serving"], t: SommelierT): ServingCell[] {
  const known = serving.basis === "profile";
  const { tempC, fridgeMinutes, decant, glass } = serving;
  const cells: Array<ServingCell | null> = [
    {
      id: "temperature",
      label: t("interactive.serve.temperature"),
      value:
        tempC.min === tempC.max && known
          ? `${tempC.min} °C`
          : t(known ? "annotate.serve.temp" : "annotate.serve.tempAbout", tempC),
    },
    {
      id: "chill",
      label: t("interactive.serve.chill"),
      value:
        fridgeMinutes > 0
          ? t("annotate.serve.fridge", { minutes: fridgeMinutes })
          : t("annotate.serve.noChill"),
    },
    decant
      ? {
          id: "decant",
          label: t("interactive.serve.decant"),
          value: t(`annotate.serve.decant.${decant.kind}`, { minutes: decant.minutes }),
        }
      : null,
    {
      id: "glass",
      label: t("interactive.serve.glass"),
      value: t(`annotate.serve.glass.${glass}`),
    },
  ];
  return cells.filter((c): c is ServingCell => c !== null);
}

/** Where the facts come from, in words: the wine's own profile, the rule for its style, or for its colour only. */
export const servingBasis = (serving: ServingCardProps["serving"], t: SommelierT): string =>
  t(
    `interactive.serve.basis.${serving.decant === null ? "colour" : serving.basis === "profile" ? "profile" : "style"}`,
  );

/**
 * HOW TO SERVE IT (blueprint §4.4).
 *
 * PR A draws it plainly and completely: the cells as a list of terms, with the basis said once. PR B makes it the
 * four-cell fiche with the basis inline and the numbered steps that can be ticked; this props type is final.
 */
export function ServingCard({ serving, emphasis = false }: ServingCardProps) {
  const t = useTranslations("sommelier");
  return (
    <section
      data-testid="interactive-serving"
      data-emphasis={emphasis ? "true" : "false"}
      aria-label={t("interactive.serve.title")}
      className="min-w-0"
    >
      <h4 className="text-caption font-medium uppercase tracking-[0.12em] text-bronze">
        {t("interactive.serve.title")}
      </h4>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {servingCells(serving, t).map((cell) => (
          <div key={cell.id} className="contents" data-cell={cell.id}>
            <dt className="text-ink-2">{cell.label}</dt>
            <dd className="min-w-0 text-ink">{cell.value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1 text-caption text-ink-2" data-testid="interactive-serving-basis">
        {servingBasis(serving, t)}
      </p>
    </section>
  );
}
