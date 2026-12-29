"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useDeferredValue, useMemo, useState } from "react";
import {
  countryName,
  inCellarOf,
  nearlyOwn,
  toLookAt,
  type CellarView,
  type CheckLine,
  type CheckState,
  type DraftFields,
  type InCellar,
  type RecordDifference,
  type WineSummary,
} from "@cellr/domain";
import { api } from "@/lib/api";
import { Button } from "@/ui/button";
import { cn } from "@/ui/cn";
import { AlertIcon, CheckCircleIcon, ChevronRightIcon, MinusIcon } from "@/ui/icons";
import { FieldNote, useCheckText } from "./field-checks";
import { goOnFrom } from "./go-on";
import { cellarKey } from "./hooks";

const NONE: readonly WineSummary[] = [];

/** The wines of the household a new wine looks like, and what the person can say of them. */
export interface LooksLike {
  wines: readonly WineSummary[];
  /** It is none of these: they are not asked about again. */
  onOther: () => void;
}

/**
 * Whether the household has this wine: one that exists, or a new one as it is typed (compared once the keys rest), and
 * which of theirs it looks like.
 */
export function useInCellar(
  wine: WineSummary | DraftFields | null,
  wines: readonly WineSummary[] = NONE,
  /** Offered beside the fields already: not asked about again. */
  shown: readonly WineSummary[] = NONE,
): { inCellar: InCellar | null; near: LooksLike } {
  const [others, setOthers] = useState<ReadonlySet<string>>(() => new Set());
  const cellar = useQuery({
    queryKey: cellarKey,
    queryFn: () => api.get<CellarView>("/cellar"),
  });
  const own = useMemo(() => {
    const bottles = new Map<string, number>();
    const there = new Map<string, WineSummary>();
    for (const item of cellar.data?.items ?? []) {
      bottles.set(item.wineId, (bottles.get(item.wineId) ?? 0) + item.count);
      there.set(item.wineId, {
        id: item.wineId,
        producer: item.producer,
        name: item.wineName,
        type: item.type,
        countryCode: item.countryCode,
        region: item.region,
      });
    }
    return { wines: [...there.values()], bottles, loaded: cellar.data !== undefined };
  }, [cellar.data]);
  const typed = useDeferredValue(wine);
  const near = useMemo(
    () =>
      typed && !("id" in typed)
        ? nearlyOwn(typed, wines, shown)
            .map((n) => n.wine)
            .filter((w) => !others.has(w.id))
        : [],
    [typed, wines, shown, others],
  );
  return {
    inCellar: wine && inCellarOf(wine, own, near.length),
    near: {
      wines: near,
      onOther: () => setOthers((was) => new Set([...was, ...near.map((w) => w.id)])),
    },
  };
}

/** Brings the person to the field a line is about (`data-check` on the field itself). */
export function goToField(field: NonNullable<CheckLine["field"]>): void {
  const input = document.querySelector<HTMLElement>(`[data-check="${field}"]`);
  input?.scrollIntoView({ block: "center" });
  input?.focus({ preventScroll: true });
}

const LOOK: Record<CheckState, { Icon: typeof AlertIcon; className: string }> = {
  ok: { Icon: CheckCircleIcon, className: "text-accent-fg" },
  check: { Icon: AlertIcon, className: "text-ink" },
  unknown: { Icon: MinusIcon, className: "text-ink-3" },
  impossible: { Icon: AlertIcon, className: "text-danger" },
};

/**
 * WHAT WAS CHECKED OF A BOTTLE before it is added (the domain's check-list.ts). It is worked out from what is in the form
 * now: nothing waits, nothing is asked of the server, and everything but an impossible vintage can be left as it is. A
 * line that asks for a look leads to its field.
 */
export function CheckList({
  lines,
  fields,
  near,
  have,
  onPick,
  onSeen,
}: {
  lines: readonly CheckLine[];
  /** The new wine; null for a wine that exists. */
  fields: Pick<DraftFields, "type"> | null;
  /** Named at the line about the cellar, each with a way to choose it. */
  near?: LooksLike | undefined;
  /** After a scan: which years of such a wine are there (have-it.ts), so another year is never taken for this bottle. */
  have?: ((wineId: string) => string | null) | undefined;
  onPick?: ((wine: WineSummary) => void) | undefined;
  /** The person looked at a label that was hard to read: that line has no field to lead to. */
  onSeen?: (() => void) | undefined;
}) {
  const t = useTranslations("bottleCheck");
  const tAdd = useTranslations("addBottle");
  const { check } = useCheckText();
  /** A line in words. */
  const sayLine = ({ says }: CheckLine): string => {
    if ("check" in says) return check(says.check, fields);
    if ("unknownGrapes" in says)
      return tAdd("grapesUnknown", {
        names: says.unknownGrapes.join(", "),
        count: says.unknownGrapes.length,
      });
    const values = says.values ?? {};
    return says.text === "yearHard"
      ? tAdd("fieldCheck.yearHard", { year: String(values["year"]) })
      : t(says.text, {
          year: String(values["year"] ?? ""),
          count: Number(values["count"] ?? 0),
        });
  };
  return (
    <section
      aria-label={t("title")}
      data-testid="check-list"
      className="flex flex-col gap-3 rounded-card bg-surface p-4 shadow-raised ring-1 ring-hairline"
    >
      <div
        data-check-heading
        tabIndex={-1}
        className="rounded-control outline-none focus-visible:ring-2 focus-visible:ring-accent-fg"
      >
        <p className="text-caption font-medium uppercase tracking-[0.14em] text-ink-2">
          {t("title")}
        </p>
        <p role="status" className="mt-1 text-body font-medium text-ink">
          {t("summary", { count: toLookAt(lines) })}
        </p>
      </div>
      <ul className="flex flex-col gap-1">
        {lines.map((line) => {
          const { Icon, className } = LOOK[line.state];
          const field = line.state === "ok" ? null : line.field;
          const words = (
            <>
              <Icon size={18} className={cn("shrink-0", className)} aria-hidden="true" />
              <span
                className={cn(
                  "min-w-0 flex-1 text-small",
                  line.state === "unknown" ? "text-ink-2" : "text-ink",
                )}
              >
                {sayLine(line)}
                <span className="sr-only">{`, ${t(`state.${line.state}`)}`}</span>
              </span>
            </>
          );
          return (
            <li
              key={line.key}
              data-check-line={line.key}
              data-state={line.state}
              // no field to lead to: the line itself is what there is to look at
              {...(line.state === "check" && !field
                ? { "data-open-point": true, tabIndex: -1 }
                : {})}
              className="rounded-control outline-none focus-visible:ring-2 focus-visible:ring-accent-fg"
            >
              {field ? (
                <button
                  type="button"
                  onClick={() => goToField(field)}
                  className="-mx-2 flex min-h-11 w-[calc(100%+1rem)] items-center gap-3 rounded-control px-2 text-left transition-colors duration-150 ease-cellr hover:bg-raised"
                >
                  {words}
                  <ChevronRightIcon size={16} className="shrink-0 text-ink-3" aria-hidden="true" />
                </button>
              ) : (
                <div className="flex items-center gap-3 py-1">{words}</div>
              )}
              {line.key === "label" && line.state === "check" && onSeen && (
                <Button
                  type="button"
                  variant="secondary"
                  className="mt-1"
                  onClick={(e) => {
                    goOnFrom(e.currentTarget);
                    onSeen();
                  }}
                >
                  {t("labelSeen")}
                </Button>
              )}
              {line.key === "cellar" && line.state === "check" && near && onPick && (
                <div className="flex flex-col items-start gap-3 pb-1 pl-[30px]">
                  {near.wines.map((wine) => (
                    <div key={wine.id} data-testid="near-wine" className="flex flex-col gap-2">
                      <p id={`near-${wine.id}`} className="text-small font-medium text-ink">
                        {`${wine.producer} · ${wine.name}`}
                        {have?.(wine.id) && (
                          <span className="block font-normal text-ink-2">{have(wine.id)}</span>
                        )}
                      </p>
                      <Button
                        type="button"
                        variant="secondary"
                        className="self-start"
                        aria-describedby={`near-${wine.id}`}
                        onClick={() => onPick(wine)}
                      >
                        {t("cellarThis")}
                      </Button>
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={(e) => {
                      goOnFrom(e.currentTarget);
                      near.onOther();
                    }}
                  >
                    {t("cellarOther")}
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** At a field where the record in use says something else than what is there: what it says, and one tap to take that. */
export function RecordDiffers({
  difference: { field, value },
  provider,
  onTake,
}: {
  difference: RecordDifference;
  provider: string;
  onTake: () => void;
}) {
  const t = useTranslations("bottleCheck.record");
  const tAdd = useTranslations("addBottle");
  const tTypes = useTranslations("wineTypes");
  const locale = useLocale();
  const said =
    field === "type"
      ? tTypes(value as NonNullable<DraftFields["type"]>)
      : field === "countryCode"
        ? (countryName(value, locale) ?? value)
        : value;
  return (
    <div data-testid="record-differs" data-field={field}>
      <FieldNote
        text={t("differs", { provider, value: said })}
        action={tAdd("placeCheck.use", { value: said })}
        onAction={onTake}
      />
    </div>
  );
}
