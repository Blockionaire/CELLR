import type { RackUnit } from "@cellr/domain";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { AccessibilityInfo, Alert, View } from "react-native";
import { deletePlace, renamePlace } from "../../api/places";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Loading } from "../../ui/loading";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { problemText } from "./copy";
import { NameField } from "./form";
import { usePlacesScope, usePlaceWrite, useRacks, useText, type PlacesScope } from "./hooks";
import { checkRename, holdsBottles } from "./model";
import { LoadFailed, WriteFailed } from "./states";
import { alreadyDeleted } from "./writes";

/**
 * RENAME OR DELETE A PLACE, as the web's "Manage place" does (without resizing, which v1 leaves to the web).
 * Renaming is open to every member. Deleting is the server's to allow: only an empty place, only by the household's
 * owner. A place with bottles in it says so before anything is sent; a refusal for anything else (not the owner) is
 * shown in the server's words, translated.
 */
export function EditPlaceScreen() {
  const scope = usePlacesScope();
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!scope || typeof id !== "string") return null;
  return <EditPlace id={id} key={scope.key} scope={scope} />;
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
  const rename = usePlaceWrite(scope);
  const remove = usePlaceWrite(scope);
  const [label, setLabel] = useState(unit.label);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = rename.busy || remove.busy;

  async function save() {
    if (busy) return;
    setProblem(null);
    const checked = checkRename(unit, label, units);
    if (checked.ok === "unchanged") return router.back();
    if (!checked.ok) return setProblem(problemText(t, checked.problem));
    const result = await rename.run(() => renamePlace(scope.api, unit.id, checked.label));
    if (result.status === "done") {
      AccessibilityInfo.announceForAccessibility(t("racks.saved"));
      router.back();
    }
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
        onChange={setLabel}
        onSubmit={() => void save()}
        placeholder={t("newPlace.namePlaceholder")}
        t={t}
        value={label}
      />
      {problem ? (
        <Text accessibilityLiveRegion="assertive" tone="danger">
          {problem}
        </Text>
      ) : null}
      {rename.error ? (
        <WriteFailed
          error={rename.error}
          note={rename.uncertain ? t("mobile.places.edit.renameUncertain") : null}
          t={t}
        />
      ) : null}
      <Button
        busy={rename.busy}
        disabled={remove.busy}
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
          busy={remove.busy}
          disabled={full || rename.busy}
          kind="danger"
          label={remove.error && remove.uncertain ? t("mobile.places.tryAgain") : t("racks.delete")}
          onPress={confirmDelete}
        />
      </View>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  danger: { gap: space.sm, marginTop: space.xl },
}));
