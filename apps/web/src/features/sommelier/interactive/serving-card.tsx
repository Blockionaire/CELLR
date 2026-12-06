"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import type { InteractiveWine } from "@cellr/domain";
import { cn } from "@/ui/cn";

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
  /** The fact, short enough for a cell of the fiche: "16–18 °C", "20 min", "60 min", "groot rodewijnglas". */
  value: string;
  /**
   * "ongeveer" before the value, where the cards' own lines hedge it (`sommelier.annotate.serve.*`): a temperature
   * by rule of thumb, the minutes in the fridge, the minutes of air. Null when the value is stated plainly.
   */
  about: string | null;
  /** What the short value leaves out ("in de koelkast vanaf kamertemperatuur"); null when it says it all. */
  note: string | null;
  /** What this cell's fact rests on (see `servingCells`). */
  basis: string;
}

export interface ServingStep {
  id: ServingCell["id"];
  text: string;
}

type Serving = ServingCardProps["serving"];

/** A temperature stated plainly: only one the wine's own profile names. */
const plainDegrees = ({ tempC, basis }: Serving): string | null =>
  basis !== "profile" ? null : tempC.min === tempC.max ? `${tempC.min} °C` : null;

/**
 * Where the temperature and the decanting come from, in words: the wine's own profile, the rule for its style, or
 * for its colour only (nothing known about decanting). Only these two facts can rest on the profile.
 */
export const servingBasis = (serving: Serving, t: SommelierT): string =>
  t(
    `interactive.serve.basis.${serving.decant === null ? "colour" : serving.basis === "profile" ? "profile" : "style"}`,
  );

/**
 * The fiche's cells, in serving order: temperature, chilling, decanting, glass. Each value is a fixed wording of a
 * fact in `serving`; nothing is worked out here. Decanting is left out when nothing is known about it (a wine known
 * by its colour only).
 *
 * Each cell says what it rests on, as the domain decides it (`servingAdvice`, packages/domain experiences/serving):
 * the temperature and the decanting come from the wine's profile or from the rule (`basis`); the glass is always
 * the rule's, and the minutes in the fridge are always a rough reckoning from the temperature, so those two cells
 * always say "vuistregel". The hedges are the cards' own: "ongeveer" wherever their lines say it.
 */
export function servingCells(serving: Serving, t: SommelierT): ServingCell[] {
  const { fridgeMinutes, decant, glass, tempC } = serving;
  const about = t("interactive.serve.about");
  const rule = t("interactive.serve.basis.style");
  const facts = servingBasis(serving, t);
  const plain = plainDegrees(serving);
  const cells: Array<ServingCell | null> = [
    {
      id: "temperature",
      label: t("interactive.serve.temperature"),
      value: plain ?? t("annotate.serve.temp", tempC),
      about: plain !== null || serving.basis === "profile" ? null : about,
      note: null,
      basis: facts,
    },
    {
      id: "chill",
      label: t("interactive.serve.chill"),
      value:
        fridgeMinutes > 0
          ? t("interactive.serve.minutes", { minutes: fridgeMinutes })
          : t("interactive.serve.notNeeded"),
      about: fridgeMinutes > 0 ? about : null,
      note: fridgeMinutes > 0 ? t("interactive.serve.chillNote") : null,
      basis: rule,
    },
    decant
      ? {
          id: "decant",
          label: t("interactive.serve.decant"),
          value:
            decant.kind === "air"
              ? t("interactive.serve.minutes", { minutes: decant.minutes })
              : t(`interactive.serve.decantValue.${decant.kind}`),
          about: decant.kind === "air" ? about : null,
          note: decant.kind === "air" ? t("interactive.serve.airNote") : null,
          basis: facts,
        }
      : null,
    {
      id: "glass",
      label: t("interactive.serve.glass"),
      value: t(`annotate.serve.glass.${glass}`),
      about: null,
      note: null,
      basis: rule,
    },
  ];
  return cells.filter((c): c is ServingCell => c !== null);
}

/**
 * What to do, in the order it is done: chill, decant, take the glass, pour at the temperature. The same facts as the
 * fiche and nothing else: a step exists only when its fact asks for something (no chilling, no decanting, a carafe
 * that is optional and nothing known about decanting are not steps; the fiche says them). The wordings are the
 * cards' own (`sommelier.annotate.serve.*`).
 */
export function servingSteps(serving: Serving, t: SommelierT): ServingStep[] {
  const { fridgeMinutes, decant, glass, basis, tempC } = serving;
  const steps: Array<ServingStep | null> = [
    fridgeMinutes > 0
      ? { id: "chill", text: t("annotate.serve.fridge", { minutes: fridgeMinutes }) }
      : null,
    decant && (decant.kind === "air" || decant.kind === "sediment")
      ? {
          id: "decant",
          text: t(`annotate.serve.decant.${decant.kind}`, { minutes: decant.minutes }),
        }
      : null,
    {
      id: "glass",
      text: t("interactive.serve.step.glass", { glass: t(`annotate.serve.glass.${glass}`) }),
    },
    {
      id: "temperature",
      text: t("interactive.serve.step.temperature", {
        temperature:
          plainDegrees(serving) ??
          t(basis === "profile" ? "annotate.serve.temp" : "annotate.serve.tempAbout", tempC),
      }),
    },
  ];
  return steps.filter((s): s is ServingStep => s !== null);
}

/** How the fiche divides its cells: two columns on a phone (an odd last cell takes the row), one row from `sm`. */
const COLUMNS: Record<number, string> = {
  3: "sm:grid-cols-3",
  4: "sm:grid-cols-4",
};

/**
 * HOW TO SERVE IT (blueprint §4.4).
 *
 * A fiche of at most four cells (temperature, chilling, decanting, glass), each with what it rests on, and below it
 * the same facts as numbered steps in the order they are done. A step can be tapped as done: a pressed button, on
 * this screen only. Nothing is stored, timed or announced, and no request is made.
 */
export function ServingCard({ serving, emphasis = false }: ServingCardProps) {
  const t = useTranslations("sommelier");
  const [done, setDone] = useState<ReadonlySet<ServingStep["id"]>>(new Set());
  const cells = servingCells(serving, t);
  const steps = servingSteps(serving, t);
  const toggle = (id: ServingStep["id"]) =>
    setDone((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <section
      data-testid="interactive-serving"
      data-emphasis={emphasis ? "true" : "false"}
      aria-label={t("interactive.serve.title")}
      className="min-w-0 border-t border-hairline pt-3"
    >
      <h4 className="font-display text-title leading-snug text-ink">
        {t("interactive.serve.title")}
      </h4>
      {/* Hairlines between the cells only: the gaps of the grid show the rule's colour behind it. */}
      <dl
        className={cn(
          "mt-2 grid grid-cols-2 gap-px overflow-hidden bg-hairline",
          COLUMNS[cells.length],
        )}
      >
        {cells.map((cell, i) => (
          <div
            key={cell.id}
            data-cell={cell.id}
            className={cn(
              "flex min-w-0 flex-col bg-surface py-2.5",
              i % 2 === 0 ? "pr-3" : "pl-3",
              "sm:px-3 sm:first:pl-0 sm:last:pr-0",
              // An odd last cell takes the whole row on a phone.
              cells.length % 2 === 1 && i === cells.length - 1 && "col-span-2 sm:col-span-1",
            )}
          >
            <dt className="text-caption font-medium uppercase tracking-[0.12em] text-bronze">
              {cell.label}
            </dt>
            <dd className="mt-0.5 min-w-0">
              <span className="block font-display text-title leading-snug text-ink">
                {cell.about && (
                  <span data-about className="font-sans text-small text-ink-2">
                    {cell.about}{" "}
                  </span>
                )}
                <span data-value className="inline-block first-letter:uppercase">
                  {cell.value}
                </span>
              </span>
              <span
                data-basis
                data-testid={i === 0 ? "interactive-serving-basis" : undefined}
                className="block text-caption text-ink-2"
              >
                {cell.note ? `${cell.note} · ${cell.basis}` : cell.basis}
              </span>
            </dd>
          </div>
        ))}
      </dl>
      <h5 className="mt-3 text-caption font-medium uppercase tracking-[0.12em] text-bronze">
        {t("interactive.serve.steps")}
      </h5>
      <ol className="mt-0.5 flex flex-col" data-testid="interactive-serving-steps">
        {steps.map((step, i) => {
          const isDone = done.has(step.id);
          return (
            <li key={step.id} data-step={step.id}>
              <button
                type="button"
                aria-pressed={isDone}
                onClick={() => toggle(step.id)}
                className="flex min-h-11 w-full min-w-0 items-center gap-3 rounded-control py-1.5 text-left text-small text-ink"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "tnum grid size-7 shrink-0 place-items-center rounded-full text-caption font-semibold ring-1 motion-safe:transition-colors motion-safe:duration-200",
                    isDone ? "bg-accent text-accent-ink ring-accent" : "text-ink-2 ring-hairline",
                  )}
                >
                  {isDone ? <Tick /> : i + 1}
                </span>
                <span
                  className={cn(
                    "min-w-0 flex-1 first-letter:uppercase",
                    isDone && "text-ink-2 line-through decoration-ink-3",
                  )}
                >
                  {step.text}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Tick() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}
