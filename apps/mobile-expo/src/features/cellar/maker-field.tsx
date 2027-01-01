import {
  checkFields,
  nearlyOwn,
  type DraftFields,
  type WineDetail,
  type WineSummary,
} from "@cellr/domain";
import { useQuery } from "@tanstack/react-query";
import { useDeferredValue, useMemo } from "react";
import { fetchWines } from "../../api/catalog";
import { winesKey } from "../../api/keys";
import { Button } from "../../ui/button";
import { Field } from "../../ui/field";
import { Text } from "../../ui/text";
import { FieldCheckNote } from "../add/check-list";
import type { Translate } from "../add/copy";
import type { CellarContext } from "./hooks";

const NONE: readonly WineSummary[] = [];

/**
 * WHO MADE A WINE THAT IS THERE ALREADY, as the web's field. The same questions as when adding one: is this a maker at
 * all, and is it perhaps a wine they have? Then its bottles are moved there, for one wine is not made into a second of
 * the same. Nothing here holds the saving back: the server decides.
 */
export function MakerField({
  context,
  wine,
  fields,
  onChange,
  taken,
  onMove,
  disabled,
  t,
}: {
  context: CellarContext;
  /** The wine as the form opened with it. */
  wine: WineDetail;
  fields: DraftFields;
  onChange: (patch: Partial<DraftFields>) => void;
  /** The server said that this wine is there already under that producer. */
  taken: boolean;
  /** To the sheet that moves the bottles; null when the person has to choose the wine there. */
  onMove: (to: WineSummary | null) => void;
  disabled: boolean;
  t: Translate;
}) {
  const { runtime, userId, householdId } = context;
  const wines =
    useQuery({
      queryKey: winesKey(userId, householdId ?? "none"),
      queryFn: ({ signal }) => fetchWines(runtime.api, signal),
      enabled: householdId !== null,
    }).data ?? NONE;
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
  const move = (to: WineSummary | null) => (
    <Button
      needsConnection
      disabled={disabled}
      key={`move-${to?.id ?? "choose"}`}
      kind="secondary"
      label={t("editWine.makerMove")}
      onPress={() => onMove(to)}
    />
  );
  return (
    <>
      <Field
        autoCapitalize="words"
        autoComplete="off"
        label={t("addBottle.producerLabel")}
        onChange={(producer) => onChange({ producer })}
        value={fields.producer}
      />
      {checkFields(fields)
        .filter((check) => check.field === "producer")
        .map((check) => (
          <FieldCheckNote
            check={check}
            disabled={disabled}
            fields={fields}
            key={check.kind}
            onChange={onChange}
            t={t}
          />
        ))}
      {near.map((w) => [
        <Text key={w.id} variant="small">
          {t("editWine.makerNear", { wine: `${w.producer} ${w.name}` })}
        </Text>,
        move(w),
      ])}
      {/* the server's own sentence stands at the foot of the sheet, with what else did not go well */}
      {taken && near.length === 0 ? move(null) : null}
      {other && typed.producer.trim() !== "" ? (
        <Text tone="ink2" variant="small">
          {t("editWine.makerGoes")}
        </Text>
      ) : null}
    </>
  );
}
