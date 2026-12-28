import type { StorageKind } from "@cellr/domain";
import { useState } from "react";
import { AccessibilityInfo } from "react-native";
import { createPlace } from "../../api/places";
import { Button } from "../../ui/button";
import { Stepper } from "../../ui/stepper";
import { Text } from "../../ui/text";
import { problemText } from "./copy";
import { KindPicker, NameField } from "./form";
import { usePlaceWrite, useRacks, useText, type PlacesScope } from "./hooks";
import { MAX_POSITIONS, MAX_SHELVES, templateFor, uniqueName } from "./model";
import { makePlace } from "./new-place";
import { WriteFailed } from "./states";

/**
 * THE FORM OF A NEW PLACE, for its own screen (new-screen.tsx) and for the sheet over adding a bottle
 * (new-place-sheet.tsx): what it is, its name and its size. It starts with the kind's usual shelves and positions and
 * a free name ("Wine fridge 2" when there is a "Wine fridge"), as on the web. The state is the caller's, so a sheet
 * that is closed and opened again goes on where it was.
 */
export function useNewPlace(
  scope: PlacesScope,
  onMade: (place: { id: string; label: string }) => void,
  /** The form stays on after a place was made, and is then empty for another one. */
  { again = false }: { again?: boolean } = {},
) {
  const t = useText();
  const racks = useRacks(scope);
  const write = usePlaceWrite(scope);
  const units = racks.data?.units ?? [];

  const [kind, setKind] = useState<StorageKind>("fridge");
  const [name, setName] = useState<string | null>(null); // null: still the kind's own free name
  const [size, setSize] = useState(() => templateFor("fridge"));
  const [problem, setProblem] = useState<string | null>(null);
  const label = name ?? uniqueName(t(`storageKinds.${kind}`), units);

  /** The places read again; null when they could not be. */
  const reread = async () => (await racks.refetch()).data?.units ?? null;

  async function create() {
    if (write.busy) return;
    setProblem(null);
    // The name is fixed from the first attempt on: a place that attempt made must not turn the default name into
    // "… 2" for the next one, which would then make a second place.
    if (name === null) setName(label);
    const outcome = await makePlace(
      { label, kind, ...size },
      {
        units,
        uncertain: write.uncertain,
        reread,
        create: (place) => write.run(() => createPlace(scope.api, place)),
      },
    );
    if (!write.current()) return; // another person or household is on screen now
    if (outcome.status === "problem") return setProblem(problemText(t, outcome.problem));
    if (outcome.status !== "made") return;
    AccessibilityInfo.announceForAccessibility(t("mobile.places.created", { name: outcome.label }));
    if (again) {
      setKind("fridge");
      setName(null);
      setSize(templateFor("fridge"));
      write.clear();
    }
    onMade({ id: outcome.id, label: outcome.label });
  }

  return {
    kind,
    label,
    size,
    problem,
    write,
    create,
    reread,
    pickKind(next: StorageKind) {
      setKind(next);
      setSize(templateFor(next));
    },
    setName,
    setSize,
  };
}

export type NewPlaceForm = ReturnType<typeof useNewPlace>;

export function NewPlaceFields({ form }: { form: NewPlaceForm }) {
  const t = useText();
  const { size, write } = form;
  return (
    <>
      <Text tone="ink2">{t("newPlace.body")}</Text>
      <KindPicker disabled={write.busy} onChange={form.pickKind} t={t} value={form.kind} />
      <NameField
        disabled={write.busy}
        onChange={form.setName}
        onSubmit={() => void form.create()}
        placeholder={t("newPlace.namePlaceholder")}
        t={t}
        value={form.label}
      />
      <Stepper
        disabled={write.busy}
        label={t("newPlace.shelvesLabel")}
        max={MAX_SHELVES}
        onChange={(rows) => form.setSize((s) => ({ ...s, rows }))}
        value={size.rows}
      />
      <Stepper
        disabled={write.busy}
        label={t("newPlace.positionsLabel")}
        max={MAX_POSITIONS}
        onChange={(cols) => form.setSize((s) => ({ ...s, cols }))}
        value={size.cols}
      />
      <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
        {t("newPlace.capacity", { count: size.rows * size.cols })}
      </Text>
      {form.problem ? (
        <Text accessibilityLiveRegion="assertive" tone="danger">
          {form.problem}
        </Text>
      ) : null}
      {write.error ? (
        <WriteFailed
          error={write.error}
          note={write.uncertain ? t("mobile.places.createUncertain") : null}
          t={t}
        />
      ) : null}
    </>
  );
}

export function CreatePlaceButton({ form }: { form: NewPlaceForm }) {
  const t = useText();
  const { write } = form;
  return (
    <Button
      needsConnection
      busy={write.busy}
      label={write.error && write.uncertain ? t("mobile.places.tryAgain") : t("newPlace.create")}
      onPress={() => void form.create()}
    />
  );
}
