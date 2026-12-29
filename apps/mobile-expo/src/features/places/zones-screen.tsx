import type { RackUnit, SmartStorageUnitView } from "@cellr/domain";
import {
  Stack,
  useLocalSearchParams,
  useNavigation,
  usePreventRemove,
  useRouter,
} from "expo-router";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Alert, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { saveLayout } from "../../api/smart-places";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Loading } from "../../ui/loading";
import { usePageLight } from "../../ui/page-light";
import { Screen } from "../../ui/screen";
import { useScreenReader } from "../../ui/screen-reader";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space, spacing } from "../../ui/tokens";
import { errorText } from "./copy";
import {
  usePlacesScope,
  usePlaceWrite,
  useRacks,
  useSmartCellarCapabilities,
  useSmartPlaces,
  useText,
  type PlacesScope,
} from "./hooks";
import { wontFit } from "./model";
import { designWrites } from "./place-design";
import { pageChrome, previewHeight } from "./preview-size";
import { LoadFailed, WriteFailed } from "./states";
import { WontFit } from "./wont-fit";
import { placeIsStale, shownAsBottles } from "./writes";
import {
  asksFirst,
  changesBetween,
  editOf,
  follow,
  isChanged,
  layoutOf,
  problemOf,
  rebase,
  refusedAsStale,
  savedAsSent,
  type ChangeKind,
  type Followed,
  type FridgeDraft,
  type FridgeEdit,
} from "./zones-edit";
import { ZonesFields } from "./zones-fields";
import { ZonesPreview } from "./zones-preview";

/**
 * A WINE FRIDGE'S TEMPERATURE ZONES, changed after it was made: the website's Rack Builder as far as the zones go
 * (zones-edit.ts has the rules), opened from "Manage place".
 *
 * - The whole layout is saved in one go or not at all, against the version it was read in. Changed by somebody else
 *   meanwhile: nothing is saved, and the person takes the latest version or puts their changes on it, as on the web.
 * - No bottle is moved. Fewer shelves than hold bottles, or a smaller fridge: those bottles are named, each a tap away
 *   from another spot, and saving is off.
 * - Another fridge or another number of shelves is asked about first; a zone or its temperature is not.
 * - After an attempt without an answer the fridge is read again: found as it was sent, it is saved. Trying again is
 *   harmless either way.
 */
export function FridgeZonesScreen() {
  const scope = usePlacesScope();
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!scope || typeof id !== "string") return null;
  return <FridgeZones id={id} key={scope.key} scope={scope} />;
}

function FridgeZones({ scope, id }: { scope: PlacesScope; id: string }) {
  const t = useText();
  const router = useRouter();
  const racks = useRacks(scope);
  const smart = useSmartPlaces(scope);
  // The answer may be a minute old, and a change made from an old version is refused: asked again on opening.
  const { refetch } = smart;
  useEffect(() => void refetch({ cancelRefetch: false }), [refetch]);

  const unit = racks.data?.units.find((u) => u.id === id);
  const view = smart.data?.find((v) => v.id === id);
  const start = editOf(view);
  const failed = racks.data === undefined ? racks : smart.data === undefined ? smart : null;
  if (failed)
    return (
      <Screen edges={[]}>
        {failed.error ? (
          <LoadFailed
            error={failed.error}
            onRetry={() => void failed.refetch()}
            retrying={failed.isFetching}
            t={t}
          />
        ) : (
          <Loading label={t("mobile.places.loading")} />
        )}
      </Screen>
    );
  if (!unit || !view || !start)
    return (
      <Screen edges={[]}>
        <Card>
          <Text variant="title">
            {t(unit ? "placement.zonesTitle" : "mobile.places.place.goneTitle")}
          </Text>
          <Text tone="ink2">
            {t(unit ? "mobile.places.zones.none" : "mobile.places.place.goneBody")}
          </Text>
          <Button kind="secondary" label={t("common.back")} onPress={() => router.back()} />
        </Card>
      </Screen>
    );
  return <Form scope={scope} start={start} unit={unit} view={view} />;
}

function Form({
  scope,
  unit,
  view,
  start,
}: {
  scope: PlacesScope;
  unit: RackUnit;
  view: SmartStorageUnitView;
  start: FridgeEdit;
}) {
  const t = useText();
  const styles = useStyles();
  const router = useRouter();
  const navigation = useNavigation();
  const reader = useScreenReader();
  const light = usePageLight("bar");
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const racks = useRacks(scope);
  const smart = useSmartPlaces(scope);
  const capabilities = useSmartCellarCapabilities(scope);
  const write = usePlaceWrite(scope);

  const [held, setHeld] = useState(start);
  const [before, setBefore] = useState<readonly FridgeDraft[]>([]);
  const [followed, setFollowed] = useState<readonly Followed[]>([]);
  /** The last save was refused: somebody changed the fridge. Until the latest version is on screen. */
  const [refused, setRefused] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<unknown>(null);
  const [carried, setCarried] = useState<{ theirs: ChangeKind[]; both: ChangeKind[] } | null>(null);
  const [done, setDone] = useState(false);
  /** An attempt without an answer turned out to be saved: the fridge was read again as it was sent. */
  const [found, setFound] = useState(false);
  // The fridge was read again and differs. Adjusted while rendering (React's pattern for state that follows a change);
  // the second time there is nothing left to follow.
  const { edit, news } = write.busy || done ? { edit: held, news: false } : follow(held, view);
  if (edit !== held) {
    if (isChanged(held) && write.uncertain) setFound(true);
    setHeld(edit);
    setBefore([]);
    setRefused(false);
  }

  const { draft, base } = edit;
  const changed = isChanged(edit);
  const changes = changesBetween(base, draft);
  const elsewhere = changed && !done && (news || refused);
  const { rows, cols } = draft.design;
  const stranded = wontFit(unit, { rows, cols });
  const problem = changed || !draft.typeChosen ? problemOf(edit) : null;
  const writes = designWrites(capabilities.data);
  const unchecked = capabilities.isError && capabilities.data === undefined;
  const locked = write.busy || done || !writes;

  // Back once the page is free again: while it is held, iOS would keep it.
  useEffect(() => {
    if (done && !write.busy) router.back();
  }, [done, write.busy, router]);
  usePreventRemove(write.busy || (changed && !done), ({ data }) => {
    if (write.busy) return;
    Alert.alert(t("builder.discardTitle"), t("builder.discardBody"), [
      { text: t("builder.keepEditing"), style: "cancel" },
      {
        text: t("builder.discard"),
        style: "destructive",
        onPress: () => navigation.dispatch(data.action),
      },
    ]);
  });

  const apply = (next: { draft: FridgeDraft; followed: Followed[] }) => {
    if (found) {
      setFound(false);
      write.clear();
    }
    setBefore((all) => [...all.slice(-49), draft]);
    setHeld({ ...edit, draft: next.draft });
    setFollowed(next.followed);
  };
  const undo = () => {
    const last = before.at(-1);
    if (!last) return;
    setBefore((all) => all.slice(0, -1));
    setHeld({ ...edit, draft: last });
    setFollowed([]);
  };

  async function send() {
    setCarried(null);
    const result = await write.run(() =>
      saveLayout(scope.api, unit.id, layoutOf(edit), { ifMatch: edit.revision }),
    );
    if (result.status === "done") {
      // somebody else's change landed right after it: the places were read again, and that is said above
      if (!savedAsSent(edit, result.value)) return setRefused(true);
      AccessibilityInfo.announceForAccessibility(t("mobile.places.zones.saved"));
      setDone(true);
      return;
    }
    if (result.status !== "failed") return;
    // Not awaited: without a connection the reading waits for one. What it finds is followed above.
    if (result.uncertain) return void smart.refetch();
    if (refusedAsStale(result.error)) {
      setRefused(true);
      void smart.refetch();
      return;
    }
    // Refused because a bottle was put there, or the place went, meanwhile: shown as it is now.
    if (!placeIsStale(result.error)) return;
    const fresh = await racks.refetch();
    if (!write.current() || !fresh.isSuccess) return;
    const now = fresh.data.units.find((u) => u.id === unit.id);
    if (shownAsBottles(result.error, { rows, cols }, now)) write.clear();
  }

  function save() {
    if (locked) return;
    if (!changed) return router.back();
    if (!asksFirst(changes)) return void send();
    const typeName = (d: FridgeDraft) =>
      t(d.typeChosen ? `storageTemplates.${d.design.type}.name` : "storageKinds.fridge");
    const lines = changes.map((kind) =>
      kind === "template"
        ? t("builder.confirmChanges.template", { from: typeName(base), to: typeName(draft) })
        : kind === "size"
          ? t("builder.confirmChanges.size", {
              fromRows: base.design.rows,
              fromCols: base.design.cols,
              toRows: rows,
              toCols: cols,
            })
          : t("builder.confirmChanges.zones"),
    );
    Alert.alert(
      t("builder.confirmTitle"),
      [t("builder.confirmBody", { name: unit.label }), ...lines].join("\n"),
      [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("builder.confirmSave"), onPress: () => void send() },
      ],
    );
  }

  /** The latest version instead of this one, or under the person's own changes. Nothing is dropped before it is here. */
  async function latest(keepMine: boolean) {
    let now = editOf(news ? view : null);
    setReloadError(null);
    if (!now) {
      setReloading(true);
      const read = await smart.refetch();
      if (!write.current()) return;
      setReloading(false);
      now = editOf(read.data?.find((v) => v.id === unit.id));
      if (read.error) return setReloadError(read.error);
      if (!now) return;
    }
    const mine = keepMine ? rebase(edit, now) : null;
    setHeld(mine ? mine.edit : now);
    setCarried(mine ? { theirs: mine.theirs, both: mine.both } : null);
    setBefore([]);
    setFollowed([]);
    setRefused(false);
    write.clear();
  }
  const kinds = (list: readonly ChangeKind[]) =>
    list.map((kind) => t(`builder.conflict.kinds.${kind}`)).join(", ");

  const preview = (
    <View style={[styles.band, light]}>
      <ZonesPreview
        edit={edit}
        height={previewHeight({ height, fontScale }, pageChrome(insets, 0))}
        t={t}
        unit={unit}
        width={Math.max(160, width - 2 * spacing.gutter)}
      />
    </View>
  );
  return (
    <>
      <Stack.Screen options={{ gestureEnabled: !write.busy, headerBackVisible: !write.busy }} />
      <Screen edges={[]} stickyHeaderIndices={reader ? undefined : [0]}>
        {preview}
        {capabilities.data !== undefined && !writes ? (
          <Notice message={t("mobile.places.zones.closed")} tone="info" />
        ) : unchecked ? (
          <Notice
            action={{
              label: t("mobile.places.new.checkAgain"),
              onPress: () => void capabilities.refetch(),
              busy: capabilities.isFetching,
            }}
            message={t("mobile.places.zones.unchecked")}
          />
        ) : null}
        <ZonesFields
          bottles={unit.bottles}
          disabled={locked}
          draft={draft}
          followed={followed}
          onChange={apply}
          t={t}
        />
        {before.length > 0 && !done ? (
          <Button
            disabled={write.busy}
            icon="arrow.uturn.backward"
            kind="quiet"
            label={t("builder.undo")}
            onPress={undo}
          />
        ) : null}
        {stranded.length > 0 ? <WontFit bottles={stranded} t={t} /> : null}
        {problem && writes ? (
          <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
            {t(`builder.problems.${problem}`)}
          </Text>
        ) : null}
        {carried ? (
          <Notice
            message={t("builder.conflict.rebased")}
            note={[
              carried.theirs.length > 0
                ? t("builder.conflict.theirs", { list: kinds(carried.theirs) })
                : null,
              carried.both.length > 0
                ? t("builder.conflict.both", { list: kinds(carried.both) })
                : null,
            ]
              .filter(Boolean)
              .join(" ")}
            tone="info"
          />
        ) : null}
        {elsewhere ? (
          <>
            <Notice
              // after an attempt without an answer "nothing was saved" could be untrue
              message={t(
                refused && write.error && !write.uncertain
                  ? "builder.stale"
                  : "errors.known.layoutStale",
              )}
              note={
                reloadError
                  ? t("builder.reloadFailed", { reason: errorText(t, reloadError) ?? "" })
                  : null
              }
            />
            <Button
              busy={reloading}
              kind="secondary"
              label={t("builder.conflict.keepMine")}
              needsConnection
              onPress={() => void latest(true)}
            />
            <Button
              disabled={reloading}
              kind="quiet"
              label={t("builder.loadLatest")}
              needsConnection
              onPress={() => void latest(false)}
            />
          </>
        ) : write.error && changed ? (
          <WriteFailed
            error={write.error}
            note={write.uncertain ? t("mobile.places.edit.uncertain") : null}
            t={t}
          />
        ) : found ? (
          <Notice message={t("mobile.places.zones.saved")} tone="ok" />
        ) : null}
        <Button
          needsConnection
          busy={write.busy}
          disabled={!writes || elsewhere || stranded.length > 0 || problem !== null}
          label={t("racks.save")}
          onPress={save}
        />
      </Screen>
    </>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  // over the page, as the new place's preview: a few points above and below it
  band: {
    backgroundColor: colors.canvas,
    marginHorizontal: -spacing.gutter,
    paddingHorizontal: spacing.gutter,
    paddingVertical: space.sm,
  },
}));
