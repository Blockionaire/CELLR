import type { StorageKind } from "@cellr/domain";
import { useRouter } from "expo-router";
import { useState } from "react";
import { AccessibilityInfo } from "react-native";
import { createPlace } from "../../api/places";
import { Button } from "../../ui/button";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { problemText } from "./copy";
import { Stepper } from "../../ui/stepper";
import { KindPicker, NameField } from "./form";
import { usePlacesScope, usePlaceWrite, useRacks, useText, type PlacesScope } from "./hooks";
import {
  MAX_POSITIONS,
  MAX_SHELVES,
  checkNewPlace,
  placeNamed,
  templateFor,
  uniqueName,
} from "./model";
import { WriteFailed } from "./states";
import { createdAfterAll } from "./writes";

/**
 * A NEW PLACE, from a template: pick what it is (a wine fridge, a rack…) and it starts with that kind's usual
 * shelves and positions and a free name ("Wine fridge 2" when there is a "Wine fridge"), as on the web. Change what
 * you like, then create it. `POST /storage`; the new place opens.
 */
export function NewPlaceScreen() {
  const scope = usePlacesScope();
  if (!scope) return null;
  return <NewPlace key={scope.key} scope={scope} />;
}

function NewPlace({ scope }: { scope: PlacesScope }) {
  const t = useText();
  const router = useRouter();
  const racks = useRacks(scope);
  const write = usePlaceWrite(scope);
  const units = racks.data?.units ?? [];

  const [kind, setKind] = useState<StorageKind>("fridge");
  const [name, setName] = useState<string | null>(null); // null: still the kind's own free name
  const [size, setSize] = useState(() => templateFor("fridge"));
  const [problem, setProblem] = useState<string | null>(null);
  const label = name ?? uniqueName(t(`storageKinds.${kind}`), units);

  const pickKind = (next: StorageKind) => {
    setKind(next);
    setSize(templateFor(next));
  };

  const open = (id: string) => router.replace({ pathname: "/places/[id]", params: { id } });

  const opened = (id: string, made: string) => {
    if (!write.current()) return; // another person or household is on screen now
    AccessibilityInfo.announceForAccessibility(t("mobile.places.created", { name: made }));
    open(id);
  };

  async function create() {
    if (write.busy) return;
    setProblem(null);
    // The name is fixed from the first attempt on: a place that attempt made must not turn the default name into
    // "… 2" for the next one, which would then make a second place.
    if (name === null) setName(label);
    const earlier = write.uncertain;
    let known = units;
    if (earlier) {
      // The last attempt may have made the place. If a place of this name is there now, that is it: open it.
      const fresh = await racks.refetch();
      known = fresh.data?.units ?? units;
      const made = placeNamed(known, label);
      if (made) return opened(made.id, made.label);
    }
    const checked = checkNewPlace({ label, kind, ...size }, known);
    if (!checked.ok) return setProblem(problemText(t, checked.problem));
    const result = await write.run(() => createPlace(scope.api, checked.place));
    if (result.status === "done") return opened(result.value.id, result.value.label);
    if (result.status === "failed" && createdAfterAll(result.error, earlier)) {
      // Refused as a name that exists, after an attempt that may have gone through: names are unique, so the
      // place of that name is most likely the first attempt's. Nothing was made twice.
      const fresh = await racks.refetch();
      const made = placeNamed(fresh.data?.units ?? [], checked.place.label);
      if (made) return opened(made.id, made.label);
    }
  }

  return (
    <Screen edges={[]}>
      <Text tone="ink2">{t("newPlace.body")}</Text>
      <KindPicker disabled={write.busy} onChange={pickKind} t={t} value={kind} />
      <NameField
        disabled={write.busy}
        onChange={setName}
        onSubmit={() => void create()}
        placeholder={t("newPlace.namePlaceholder")}
        t={t}
        value={label}
      />
      <Stepper
        disabled={write.busy}
        label={t("newPlace.shelvesLabel")}
        max={MAX_SHELVES}
        onChange={(rows) => setSize((s) => ({ ...s, rows }))}
        value={size.rows}
      />
      <Stepper
        disabled={write.busy}
        label={t("newPlace.positionsLabel")}
        max={MAX_POSITIONS}
        onChange={(cols) => setSize((s) => ({ ...s, cols }))}
        value={size.cols}
      />
      <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
        {t("newPlace.capacity", { count: size.rows * size.cols })}
      </Text>
      {problem ? (
        <Text accessibilityLiveRegion="assertive" tone="danger">
          {problem}
        </Text>
      ) : null}
      {write.error ? (
        <WriteFailed
          error={write.error}
          note={write.uncertain ? t("mobile.places.createUncertain") : null}
          t={t}
        />
      ) : null}
      <Button
        busy={write.busy}
        label={write.error && write.uncertain ? t("mobile.places.tryAgain") : t("newPlace.create")}
        onPress={() => void create()}
      />
    </Screen>
  );
}
