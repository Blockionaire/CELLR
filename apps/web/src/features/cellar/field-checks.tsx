"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import {
  countryName,
  namesToChoose,
  placeSentence,
  type CheckLine,
  type DraftFields,
  type FieldCheck,
  type NotAMaker,
  type RecordDifference,
} from "@cellr/domain";
import { Button } from "@/ui/button";

/**
 * WHAT TO LOOK AT IN A FIELD, in words and with one tap to put it right: the domain's field-checks.ts, the same rules as
 * in the app and on the server. Everything but a vintage that is still to come can be left as it is.
 */

const MAKER = { grape: "makerGrape", place: "makerPlace", type: "makerType" } as const;

/** The sentences of the checks, and what the one tap of each is called. */
export function useCheckText() {
  const t = useTranslations("addBottle");
  const tTypes = useTranslations("wineTypes");
  const locale = useLocale();

  /** "“Riesling” is a grape. Who made the wine?" */
  const maker = (value: string, what: NotAMaker): string =>
    t(`fieldCheck.${MAKER[what]}`, { name: value });

  const check = (of: FieldCheck, fields: Pick<DraftFields, "type"> | null): string => {
    switch (of.kind) {
      case "notAMaker":
        return maker(of.value, of.what);
      case "place": {
        const names = of.issue.options.map((o) =>
          of.issue.field === "countryCode" ? (countryName(o, locale) ?? o) : o,
        );
        return t(`placeCheck.${placeSentence(of.issue)}`, {
          name: of.issue.because,
          place: namesToChoose(names, locale),
          count: names.length,
        });
      }
      case "type":
        return of.from === "appellation"
          ? t("fieldCheck.typePlace", {
              name: of.because,
              type: tTypes(fields?.type ?? of.use).toLocaleLowerCase(locale),
            })
          : t("fieldCheck.typeGrape", {
              name: of.because,
              count: of.because.split(", ").length,
            });
      case "slip":
        return t("fieldCheck.slip", { written: of.written, name: of.use });
      default:
        return t(`fieldCheck.${of.kind === "future" ? "yearFuture" : "yearOld"}`, {
          year: String(of.year),
        });
    }
  };

  /** What the one tap is called; null when only the person can put it right, or when the place's own buttons do. */
  const fix = (of: FieldCheck): string | null => {
    if (!of.fix) return null;
    switch (of.kind) {
      case "notAMaker":
        return t(
          `fieldCheck.${"grapes" in of.fix ? "toGrapes" : "region" in of.fix ? "toRegion" : "takeOut"}`,
        );
      case "type":
        return t("placeCheck.use", { value: tTypes(of.use) });
      case "slip":
        return t("placeCheck.use", { value: of.use });
      default:
        return null;
    }
  };

  /** A line of the check list. */
  const line = ({ says }: CheckLine, fields: Pick<DraftFields, "type"> | null): string => {
    if ("check" in says) return check(says.check, fields);
    if ("unknownGrapes" in says)
      return t("grapesUnknown", {
        names: says.unknownGrapes.join(", "),
        count: says.unknownGrapes.length,
      });
    const values = says.values ?? {};
    return says.text === "yearHard"
      ? t("fieldCheck.yearHard", { year: String(values["year"]) })
      : t(`checkList.${says.text}`, {
          year: String(values["year"] ?? ""),
          count: Number(values["count"] ?? 0),
        });
  };
  return { maker, check, fix, line };
}

/** Under a field, always there, so that a screen reader hears what comes in it. */
export function FieldNotes({ children }: { children?: ReactNode }) {
  return (
    <div role="status" data-testid="field-notes" className="flex flex-col gap-2 empty:hidden">
      {children}
    </div>
  );
}

/** One thing to look at, with what one tap does. */
export function FieldNote({
  text,
  action,
  onAction,
}: {
  text: string;
  action?: string | null | undefined;
  onAction?: (() => void) | undefined;
}) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-card bg-accent/10 px-4 py-3 ring-1 ring-accent-fg/30">
      <p className="text-small text-ink">{text}</p>
      {action && (
        <Button type="button" variant="secondary" onClick={onAction}>
          {action}
        </Button>
      )}
    </div>
  );
}

/** What there is to look at in one field. */
export function FieldCheckNotes({
  checks,
  field,
  fields,
  onChange,
  children,
}: {
  checks: readonly FieldCheck[];
  field: FieldCheck["field"];
  fields: Pick<DraftFields, "type">;
  onChange: (patch: Partial<DraftFields>) => void;
  children?: ReactNode;
}) {
  const say = useCheckText();
  return (
    <FieldNotes>
      {checks
        .filter((check) => check.field === field)
        .map((check) => (
          <FieldNote
            key={"written" in check ? check.written : check.kind}
            text={say.check(check, fields)}
            action={say.fix(check)}
            onAction={() => onChange(check.fix!)}
          />
        ))}
      {children}
    </FieldNotes>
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
  const t = useTranslations("addBottle");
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
        text={t("record.differs", { provider, value: said })}
        action={t("placeCheck.use", { value: said })}
        onAction={onTake}
      />
    </div>
  );
}
