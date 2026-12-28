import type { PlacedBottle, RackUnit } from "@cellr/domain";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { AccessibilityInfo, Alert, View } from "react-native";
import { deletePlace, updatePlace } from "../../api/places";
import { useAnnounce } from "../../ui/announce";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Loading } from "../../ui/loading";
import { ListRow } from "../../ui/list-row";
import { UnderOfflineLine } from "../../ui/offline-banner";
import { Screen } from "../../ui/screen";
import { Stepper } from "../../ui/stepper";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { problemText, type Translate } from "./copy";
import { KindPicker, NameField } from "./form";
import { usePlacesScope, usePlaceWrite, useRacks, useText, type PlacesScope } from "./hooks";
import {
  checkPlaceEdit,
  followPlace,
  holdsBottles,
  MAX_POSITIONS,
  MAX_SHELVES,
  wineLine,
  type PlaceEdit,
  type PlaceField,
  type PlaceForm,
} from "./model";
import { LoadFailed, WriteFailed } from "./states";
import { alreadyDeleted, placeIsStale, shownAsBottles } from "./writes";

/**
 * MANAGE A PLACE, as the web's "Manage place": its name, its kind and its size, or delete it. Changing it is open to
 * every member. A size that leaves bottles without their spot is refused by the server (`check_location_resize`), and
 * the phone says so before anything is sent: which bottles, each a tap away from another spot. Nothing is ever moved
 * or taken out of its place by a new size. A place with a template keeps its kind and the sizes its template allows:
 * the server refuses the rest in its own words. Deleting is the server's to allow: only an empty place, only by the household's
 * owner. A place with bottles in it says so before anything is sent; a refusal for anything else (not the owner) is
 * shown in the server's words, translated.
 */
export function EditPlaceScreen() {
  const scope = usePlacesScope();
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!scope || typeof id !== "string") return null;
  return (
    <UnderOfflineLine>
      <EditPlace id={id} key={scope.key} scope={scope} />
    </UnderOfflineLine>
  );
}

function EditPlace({ scope, id }: { scope: PlacesScope; id: string }) {
  const t = useText();
  const router = useRouter();
  const racks = useRacks(scope);
  const unit = racks.data?.units.find((u) => u.id === id) ?? null;

  if (racks.data === undefined)
    return (
      <Screen edges={[]}>
        {racks.error ? (
          <LoadFailed
            error={racks.error}
            onRetry={() => void racks.refetch()}
            retrying={racks.isFetching}
            t={t}
          />
        ) : (
          <Loading label={t("mobile.places.loading")} />
        )}
      </Screen>
    );
  if (!unit)
    return (
      <Screen edges={[]}>
        <Card>
          <Text variant="title">{t("mobile.places.place.goneTitle")}</Text>
          <Text tone="ink2">{t("mobile.places.place.goneBody")}</Text>
          <Button
            kind="secondary"
            label={t("mobile.places.backToPlaces")}
            onPress={() => router.dismissTo("/places")}
          />
        </Card>
      </Screen>
    );
  return <Form scope={scope} unit={unit} units={racks.data.units} />;
}

function Form({
  scope,
  unit,
  units,
}: {
  scope: PlacesScope;
  unit: RackUnit;
  units: readonly RackUnit[];
}) {
  const t = useText();
  const styles = useStyles();
  const router = useRouter();
  const racks = useRacks(scope);
  const change = usePlaceWrite(scope);
  const remove = usePlaceWrite(scope);
  const [edit, setEdit] = useState<PlaceEdit>(() => {
    const { id, label, kind, rows, cols } = unit;
    return { base: { id, label, kind, rows, cols }, form: { label, kind, rows, cols } };
  });
  /** What an attempt without an answer sent: it may be saved, so it is sent again whatever the form says now. */
  const [unsure, setUnsure] = useState<ReadonlySet<PlaceField>>(new Set());
  // The place was fetched again and differs: what the person did not change shows it. Adjusted while rendering
  // (React's pattern for state that follows a change); the second time there is nothing left to follow.
  const followed = followPlace(edit, unit, unsure);
  if (followed !== edit) setEdit(followed);
  const { form } = followed;
  const [problem, setProblem] = useState<string | null>(null);
  const attempts = useRef(0);
  const busy = change.busy || remove.busy;
  const checked = checkPlaceEdit(followed, { unit, units }, unsure);
  const set = (patch: Partial<PlaceForm>) => {
    setEdit((now) => ({ ...now, form: { ...now.form, ...patch } }));
    setProblem(null);
  };

  async function save() {
    if (busy) return;
    setProblem(null);
    if (checked.ok === "unchanged") return router.back();
    if (checked.ok === "wontFit") return; // said above the button, which is off
    if (!checked.ok) return setProblem(problemText(t, checked.problem));
    const { patch } = checked;
    const attempt = ++attempts.current;
    const result = await change.run(() => updatePlace(scope.api, unit.id, patch));
    if (result.status === "done") {
      AccessibilityInfo.announceForAccessibility(t("racks.saved"));
      router.back();
      return;
    }
    if (result.status !== "failed") return;
    if (result.uncertain)
      setUnsure((fields) => new Set([...fields, ...(Object.keys(patch) as PlaceField[])]));
    // Refused because a bottle or the place changed meanwhile: shown as they are now, with the bottles in the way.
    if (!placeIsStale(result.error)) return;
    const fresh = await racks.refetch();
    // Another save may have begun while the places were on their way: what it shows is its own.
    if (!change.current() || attempt !== attempts.current || !fresh.isSuccess) return;
    const now = fresh.data.units.find((u) => u.id === unit.id);
    if (shownAsBottles(result.error, patch, now)) change.clear();
  }

  async function destroy() {
    const result = await remove.run(() => deletePlace(scope.api, unit.id));
    // "We couldn't find that place.": it is gone already (an earlier attempt, or someone else). Either way it is.
    const gone =
      result.status === "done" || (result.status === "failed" && alreadyDeleted(result.error));
    if (!gone || !remove.current()) return;
    if (result.status !== "done") await remove.refresh().catch(() => undefined);
    if (!remove.current()) return;
    AccessibilityInfo.announceForAccessibility(t("racks.deleted"));
    router.dismissTo("/places");
  }

  const confirmDelete = () =>
    Alert.alert(
      t("mobile.places.edit.deleteTitle", { name: unit.label }),
      t("mobile.places.edit.deleteBody"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("mobile.places.edit.deleteConfirm"),
          style: "destructive",
          onPress: () => void destroy(),
        },
      ],
    );

  const full = holdsBottles(unit);
  return (
    <Screen edges={[]}>
      <NameField
        disabled={busy}
        onChange={(label) => set({ label })}
        onSubmit={() => void save()}
        placeholder={t("newPlace.namePlaceholder")}
        t={t}
        value={form.label}
      />
      <KindPicker disabled={busy} onChange={(kind) => set({ kind })} t={t} value={form.kind} />
      <Stepper
        disabled={busy}
        label={t("newPlace.shelvesLabel")}
        max={MAX_SHELVES}
        onChange={(rows) => set({ rows })}
        value={form.rows}
      />
      <Stepper
        disabled={busy}
        label={t("newPlace.positionsLabel")}
        max={MAX_POSITIONS}
        onChange={(cols) => set({ cols })}
        value={form.cols}
      />
      <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
        {t("newPlace.capacity", { count: form.rows * form.cols })}
      </Text>
      {checked.ok === "wontFit" ? <WontFit bottles={checked.bottles} t={t} /> : null}
      {problem ? (
        <Text accessibilityLiveRegion="assertive" tone="danger">
          {problem}
        </Text>
      ) : null}
      {change.error ? (
        <WriteFailed
          error={change.error}
          note={unsure.size > 0 ? t("mobile.places.edit.uncertain") : null}
          t={t}
        />
      ) : null}
      <Button
        needsConnection
        busy={change.busy}
        disabled={remove.busy || checked.ok === "wontFit"}
        label={t("racks.save")}
        onPress={() => void save()}
      />

      <View style={styles.danger}>
        <Text accessibilityRole="header" variant="title">
          {t("racks.delete")}
        </Text>
        <Text tone="ink2" variant="small">
          {full ? t("errors.known.stillBottles") : t("mobile.places.edit.deleteNote")}
        </Text>
        {remove.error ? (
          <WriteFailed
            error={remove.error}
            note={remove.uncertain ? t("mobile.places.edit.deleteUncertain") : null}
            t={t}
          />
        ) : null}
        <Button
          needsConnection
          busy={remove.busy}
          disabled={full || change.busy}
          kind="danger"
          label={remove.error && remove.uncertain ? t("mobile.places.tryAgain") : t("racks.delete")}
          onPress={confirmDelete}
        />
      </View>
    </Screen>
  );
}

/** The rows shown at once; the rest is a number until those are moved. */
const SHOWN = 8;

/** The bottles that stand in the part that would go, each a tap away from another spot. Asked, never done for them. */
function WontFit({ bottles, t }: { bottles: readonly PlacedBottle[]; t: Translate }) {
  const router = useRouter();
  const count = bottles.length;
  const title = t("mobile.places.edit.wontFitTitle", { count });
  useAnnounce(title);
  return (
    <Card>
      <Text accessibilityRole="header" variant="title">
        {title}
      </Text>
      <Text tone="ink2" variant="small">
        {t("mobile.places.edit.wontFitBody", { count })}
      </Text>
      {bottles.slice(0, SHOWN).map((bottle) => (
        <ListRow
          accessibilityHint={t("mobile.places.edit.wontFitHint")}
          key={bottle.bottleId}
          onPress={() =>
            router.push({ pathname: "/places/move", params: { bottle: bottle.bottleId } })
          }
          subtitle={t("vintage.spot", { row: bottle.row!, col: bottle.col! })}
          title={wineLine(bottle)}
        />
      ))}
      {count > SHOWN ? (
        <Text tone="ink2" variant="small">
          {t("mobile.places.edit.wontFitMore", { count: count - SHOWN })}
        </Text>
      ) : null}
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  danger: { gap: space.sm, marginTop: space.xl },
}));
