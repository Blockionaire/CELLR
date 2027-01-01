"use client";

import { useTranslations } from "next-intl";
import { useDeferredValue, useMemo } from "react";
import {
  checkFields,
  nearlyOwn,
  type DraftFields,
  type WineDetail,
  type WineSummary,
} from "@cellr/domain";
import { Field } from "@/ui/field";
import { FieldCheckNotes, FieldNote } from "./field-checks";
import { useWines } from "./hooks";

const NONE: readonly WineSummary[] = [];

/**
 * WHO MADE A WINE THAT IS THERE ALREADY. The same questions as when adding one: is this a maker at all, and is it perhaps
 * a wine they have? Then its bottles are moved there, for one wine is not made into a second of the same. Nothing here
 * holds the saving back: the server decides.
 */
export function MakerField({
  wine,
  fields,
  onChange,
  taken,
  onMove,
}: {
  /** The wine as the form opened with it. */
  wine: WineDetail;
  fields: DraftFields;
  onChange: (patch: Partial<DraftFields>) => void;
  /** The server said that this wine is there already under that producer. */
  taken: boolean;
  /** To the sheet that moves the bottles; null when the person has to choose the wine there. */
  onMove: (to: WineSummary | null) => void;
}) {
  const t = useTranslations("editWine");
  const te = useTranslations();
  const wines = useWines().data ?? NONE;
  const typed = useDeferredValue(fields);
  const other = typed.producer.trim() !== wine.producer;
  const near = useMemo(
    () =>
      other
        ? nearlyOwn(
            typed,
            wines.filter((w) => w.id !== wine.id),
            NONE,
          ).map((n) => n.wine)
        : NONE,
    [other, typed, wines, wine.id],
  );
  return (
    <div className="flex flex-col gap-3">
      <Field
        label={te("addBottle.producerLabel")}
        autoComplete="off"
        autoCapitalize="words"
        value={fields.producer}
        onChange={(e) => onChange({ producer: e.target.value })}
      />
      <FieldCheckNotes
        checks={checkFields(fields)}
        field="producer"
        fields={fields}
        onChange={onChange}
      >
        {near.map((w) => (
          <FieldNote
            key={w.id}
            text={t("makerNear", { wine: `${w.producer} ${w.name}` })}
            action={t("makerMove")}
            onAction={() => onMove(w)}
          />
        ))}
        {taken && near.length === 0 && (
          <FieldNote
            text={te("errors.known.makerWine")}
            action={t("makerMove")}
            onAction={() => onMove(null)}
          />
        )}
        {other && typed.producer.trim() !== "" && (
          <p className="text-small text-ink-2">{t("makerGoes")}</p>
        )}
      </FieldCheckNotes>
    </div>
  );
}
