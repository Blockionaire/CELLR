import { fridgeModel, fridgeName, ZONE_TEMP_C, type ZonePurpose } from "@cellr/domain";
import { useRef, useState } from "react";
import { AccessibilityInfo, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fetchSmartPlaces, saveLayout } from "../../api/smart-places";
import { createPlace } from "../../api/places";
import { useLocaleChoice } from "../../i18n/provider";
import { Button } from "../../ui/button";
import { Choice, ChoiceGroup, Segmented } from "../../ui/choice";
import { Notice } from "../../ui/states";
import { Stepper } from "../../ui/stepper";
import { usePageLight } from "../../ui/page-light";
import { Text } from "../../ui/text";
import { useTabBarSpace } from "../../ui/tab-bar-space";
import { makeStyles } from "../../ui/theme";
import { space, spacing } from "../../ui/tokens";
import { errorText, problemText } from "./copy";
import { NameField } from "./form";
import { FridgePicker } from "./fridge-picker";
import {
  usePlaceWrite,
  useRacks,
  useSmartCellarCapabilities,
  useText,
  type PlacesScope,
} from "./hooks";
import { KIND_SYMBOL } from "./kinds";
import { uniqueName } from "./model";
import { designStateIn, makeDesignedPlace } from "./new-place";
import {
  designConfig,
  designOf,
  designOfFridge,
  designWrites,
  dimensionRange,
  isCoolerType,
  isDesigned,
  kindOf,
  maxZones,
  PLACE_TYPES,
  setDimension,
  setZoneCount,
  setZonePurpose,
  setZoneSplit,
  setZoneTemp,
  startTemp,
  type PlaceDesign,
  type PlaceType,
} from "./place-design";
import { PlacePreview } from "./place-preview";
import { pageChrome, previewHeight, sheetChrome } from "./preview-size";
import { WriteFailed } from "./states";
import { tempWords } from "./templates";

/** How many changes Undo can take back, as the website's builder keeps. */
const HISTORY = 50;

/**
 * THE FORM OF A NEW PLACE, for its own screen (new-screen.tsx) and for the sheet over adding a bottle
 * (new-place-sheet.tsx): what it is (the website builder's classic rack and wine coolers, or a kind made plain), its
 * name, its shelves and positions, and for a cooler its temperature zones, with a preview that follows every change
 * (place-preview.tsx). It starts with the type's own defaults and a free name ("Wine fridge 2" when there is a "Wine
 * fridge"), as on the web. A wine fridge of the list (fridge-picker.tsx) fills in the same form, and everything it
 * filled in can be changed and undone. The state is the caller's, so a sheet that is closed and opened again goes on
 * where it was.
 *
 * Saving (new-place.ts, makeDesignedPlace): the place, then its design, through one write at a time (usePlaceWrite),
 * so an answer for another person or household is dropped. Where this server does not save designs, or it could not
 * be checked, the form says so before saving, and the place is made plain, as before. A place whose design was not
 * saved stays `pending`: the form says so, and trying again sends only its design.
 * - The places are not read again between the two writes (`run`'s `refresh`): once, after the last.
 * - `busy` covers both writes and the moment between them: the page and the sheet are held for all of it.
 * - After an attempt without an answer, what it sent (name, type, size, zones) is locked until it is known, and the
 *   ids of the places from before that first attempt are kept (`before`): only a place not among them can be its.
 */
export function useNewPlace(
  scope: PlacesScope,
  onMade: (place: { id: string; label: string }) => void,
  /** The form stays on after a place was made, and is then empty for another one. */
  { again = false }: { again?: boolean } = {},
) {
  const t = useText();
  const racks = useRacks(scope);
  const capabilities = useSmartCellarCapabilities(scope);
  const write = usePlaceWrite(scope);
  const units = racks.data?.units ?? [];

  const [design, setDesign] = useState<PlaceDesign>(() => designOf("cooler_single"));
  /** The wine fridge of the list the design was filled in from (its id), whatever was changed since. */
  const [fridge, setFridge] = useState<string | null>(null);
  const [history, setHistory] = useState<{ design: PlaceDesign; fridge: string | null }[]>([]);
  const [name, setName] = useState<string | null>(null); // null: still the type's own free name
  const [problem, setProblem] = useState<string | null>(null);
  const [rezoned, setRezoned] = useState(false);
  /** Both writes and the moment between them. */
  const [making, setMaking] = useState(false);
  /** The ids of the places known before the first attempt of this name (makePlace's `before`). */
  const before = useRef<ReadonlySet<string>>(new Set());
  /** A place made by an attempt whose design was not saved, and why. */
  const [pending, setPending] = useState<{ id: string; label: string; error: unknown } | null>(
    null,
  );
  const kind = kindOf(design.type);
  const label = name ?? uniqueName(t(`storageKinds.${kind}`), units);
  /** Whether the answer is still on its way: a designed type is not saved before it is known. */
  const checking = capabilities.isPending && capabilities.fetchStatus === "fetching";
  /** No answer at all (a failure, or no connection): it is not known whether designs are saved here. */
  const unchecked = capabilities.data === undefined && !checking;
  const writes = designWrites(capabilities.data);
  const busy = making || write.busy;

  /** The places read again; null when they could not be. */
  const reread = async () => (await racks.refetch()).data?.units ?? null;

  const change = (next: PlaceDesign, zonesFollowed = false, from = fridge) => {
    // a tap that changes nothing (a type already chosen, a value at its end) is no step for Undo
    if (from === fridge && JSON.stringify(next) === JSON.stringify(design)) return;
    setHistory((h) => [...h.slice(-(HISTORY - 1)), { design, fridge }]);
    setDesign(next);
    setFridge(from);
    setRezoned(zonesFollowed);
  };

  function reset() {
    setDesign(designOf("cooler_single"));
    setFridge(null);
    setHistory([]);
    setName(null);
    setPending(null);
    setRezoned(false);
    write.clear();
  }

  async function create() {
    if (busy || (checking && isDesigned(design.type))) return;
    setProblem(null);
    setMaking(true);
    try {
      await attempt();
    } finally {
      setMaking(false);
    }
  }

  async function attempt() {
    let known = racks.data?.units;
    if (!pending && !write.uncertain) {
      // a first attempt: the places it starts from, read fresh, so that a place someone else made a moment ago is
      // among them and can never be taken for this attempt's
      const read = await racks.refetch();
      known = read.isError ? undefined : read.data?.units;
      if (!known) return setProblem(errorText(t, read.error) ?? t("errors.INTERNAL"));
      before.current = new Set(known.map((unit) => unit.id));
    }
    // The name is fixed from the first attempt on: a place that attempt made must not turn the default name into
    // "… 2" for the next one, which would then make a second place.
    const fixed = name ?? uniqueName(t(`storageKinds.${kind}`), known ?? units);
    if (name === null) setName(fixed);
    const config = writes ? designConfig(design) : null;
    const outcome = await makeDesignedPlace(
      { label: fixed, kind, rows: design.rows, cols: design.cols },
      config,
      {
        units: known ?? [],
        uncertain: write.uncertain,
        reread,
        before: before.current,
        // with a design to follow, the places are read again once, after it
        create: (place) =>
          write.run(() => createPlace(scope.api, place), { refresh: config === null }),
        pending,
        saveLayout: (id, layout) => write.run(() => saveLayout(scope.api, id, layout)),
        // read fresh: a design given meanwhile is never overwritten; no answer leaves madeByUs's checks alone
        designState: async (id) => {
          try {
            return designStateIn(await fetchSmartPlaces(scope.api), id);
          } catch {
            return "unknown";
          }
        },
      },
    );
    if (!write.current()) return; // another person or household is on screen now
    if (outcome.status === "problem") {
      // the place of this name is not this attempt's: nothing of it is waiting, and the form is free again
      if (outcome.problem.kind === "nameTaken") write.clear();
      return setProblem(problemText(t, outcome.problem));
    }
    if (outcome.status === "designedAlready") {
      // not this attempt's place: left as it is, and the form is free again for another name
      write.clear();
      return setProblem(t("mobile.places.new.designedAlready", { name: outcome.label }));
    }
    if (outcome.status === "partial") {
      void write.refresh(); // the place is there all the same
      return setPending(outcome);
    }
    if (outcome.status !== "made") return;
    AccessibilityInfo.announceForAccessibility(
      t(config ? "mobile.places.new.designSaved" : "mobile.places.created", {
        name: outcome.label,
      }),
    );
    if (again) reset();
    else setPending(null);
    onMade({ id: outcome.id, label: outcome.label });
  }

  /** The place stays as it was made, without its design. */
  function keepBasic() {
    if (!pending || busy) return;
    const made = { id: pending.id, label: pending.label };
    AccessibilityInfo.announceForAccessibility(t("mobile.places.created", { name: made.label }));
    if (again) reset();
    else {
      setPending(null);
      write.clear();
    }
    onMade(made);
  }

  return {
    design,
    fridge: fridge === null ? null : fridgeModel(fridge),
    kind,
    label,
    problem,
    write,
    writes,
    checking,
    unchecked,
    busy,
    /** Nothing changes while a place is being made, after an attempt without an answer, or while one waits for its design. */
    locked: busy || write.uncertain || pending !== null,
    pending,
    rezoned,
    canUndo: history.length > 0 && pending === null && !write.uncertain,
    /** Ask again whether this server saves designs. */
    checkAgain: () => void capabilities.refetch(),
    create,
    keepBasic,
    reread,
    setName,
    pickType(type: PlaceType) {
      if (type !== design.type) change(designOf(type), false, null);
    },
    /** The shelves, spots and zones of a wine fridge of the list. */
    pickFridge(id: string) {
      const model = fridgeModel(id);
      if (!model) return;
      change(designOfFridge(model), false, id);
      AccessibilityInfo.announceForAccessibility(
        t("mobile.places.fridge.filled", { fridge: fridgeName(model) }),
      );
    },
    setDimension(field: "rows" | "cols", value: number) {
      const next = setDimension(design, field, value);
      change(next.design, next.rezoned);
    },
    setZoneCount: (count: number) => change(setZoneCount(design, count)),
    setZoneSplit: (to: number) => change(setZoneSplit(design, to)),
    setZonePurpose: (i: number, purpose: ZonePurpose) => change(setZonePurpose(design, i, purpose)),
    setZoneTemp: (i: number, value: number | null) => change(setZoneTemp(design, i, value)),
    undo() {
      const last = history[history.length - 1];
      if (!last || pending || write.uncertain) return;
      setHistory((h) => h.slice(0, -1));
      setDesign(last.design);
      setFridge(last.fridge);
      setRezoned(false);
      AccessibilityInfo.announceForAccessibility(t("mobile.places.new.undone"));
    },
  };
}

export type NewPlaceForm = ReturnType<typeof useNewPlace>;

/**
 * The preview of the form's place, in a box of a fixed height (preview-size.ts), for the top of the page or the sheet,
 * where it stays in sight while the controls under it are used (Screen's `stickyHeaderIndices`, Sheet's `pinned`).
 *
 * On the page it is a band of its own, the page's full width and opaque, so what scrolls under it does not show
 * through, in the page's own colour: on dark the page's light under the navigation bar (ui/page-light.tsx), which
 * starts where the band starts, so the band does not stand out. The sheet gives it its band itself.
 */
export function NewPlacePreview({ form, where }: { form: NewPlaceForm; where: "page" | "sheet" }) {
  const t = useText();
  const styles = useStyles();
  const light = usePageLight("bar");
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // the tab bar is under the page, not under a sheet over it
  const tabBar = useTabBarSpace();
  const chrome = where === "sheet" ? sheetChrome(insets) : pageChrome(insets, tabBar);
  const preview = (
    <PlacePreview
      design={form.design}
      height={previewHeight({ height, fontScale }, chrome)}
      name={form.label}
      t={t}
      width={Math.max(160, width - 2 * spacing.gutter)}
      writes={form.writes}
    />
  );
  if (where === "sheet") return preview;
  return <View style={[styles.band, light]}>{preview}</View>;
}

const useStyles = makeStyles(({ colors }) => ({
  // a few points above and below, so a tall cooler never touches the navigation bar or the controls
  band: {
    backgroundColor: colors.canvas,
    marginHorizontal: -spacing.gutter,
    paddingHorizontal: spacing.gutter,
    paddingVertical: space.sm,
  },
}));

export function NewPlaceFields({ form }: { form: NewPlaceForm }) {
  const t = useText();
  const { locale } = useLocaleChoice();
  const { design, write, pending, locked } = form;
  const designed = isDesigned(design.type);
  const cooler = isCoolerType(design.type);
  const rows = dimensionRange(design, "rows");
  const cols = dimensionRange(design, "cols");
  const zoneMax = form.writes ? maxZones(design) : 0;
  const plainKind = t(`storageKinds.${form.kind}`).toLocaleLowerCase(locale);
  // the unit is the same in both languages: no words needed
  const temp = (value: number) => `${tempWords(value, locale) ?? ""} °C`;

  return (
    <>
      <Text tone="ink2">{t("mobile.places.new.intro")}</Text>
      <ChoiceGroup columns={2} label={t("builder.sections.template")}>
        {PLACE_TYPES.map((type) => (
          <Choice
            disabled={locked}
            icon={KIND_SYMBOL[kindOf(type)]}
            key={type}
            label={
              isDesigned(type) ? t(`storageTemplates.${type}.name`) : t(`storageKinds.${type}`)
            }
            onPress={() => form.pickType(type)}
            selected={design.type === type}
          />
        ))}
      </ChoiceGroup>
      {designed ? (
        <Text tone="ink3" variant="small">
          {t(`storageTemplates.${design.type}.description`)}
        </Text>
      ) : null}
      {/* what will be made, said before saving: plain where this server does not save designs, or where that could not
          be checked; without the name, so typing it does not have the notice read out again for every letter */}
      {designed && form.checking ? (
        <Text accessibilityLiveRegion="polite" tone="ink3" variant="small">
          {t("mobile.places.new.checking")}
        </Text>
      ) : designed && form.unchecked ? (
        <Notice
          action={{ label: t("mobile.places.new.checkAgain"), onPress: form.checkAgain }}
          message={t("mobile.places.new.unchecked", { kind: plainKind })}
          note={cooler ? t("mobile.places.new.closedZones") : null}
          tone="info"
        />
      ) : designed && !form.writes ? (
        <Notice
          message={t("mobile.places.new.closed", { kind: plainKind })}
          note={cooler ? t("mobile.places.new.closedZones") : null}
          tone="info"
        />
      ) : designed ? (
        <Text tone="ink3" variant="small">
          {t("mobile.places.new.twoSteps")}
        </Text>
      ) : (
        <Text tone="ink3" variant="small">
          {t("mobile.places.new.plainKind")}
        </Text>
      )}
      {cooler ? (
        <FridgePicker
          design={design}
          fridge={form.fridge}
          locked={locked}
          onPick={form.pickFridge}
        />
      ) : null}
      <NameField
        disabled={locked}
        onChange={form.setName}
        onSubmit={() => void form.create()}
        placeholder={t("builder.namePlaceholder")}
        t={t}
        value={form.label}
      />
      <Stepper
        disabled={locked}
        label={t("builder.rows")}
        max={rows.max}
        min={rows.min}
        onChange={(value) => form.setDimension("rows", value)}
        value={design.rows}
      />
      <Stepper
        disabled={locked}
        label={t("builder.cols")}
        max={cols.max}
        min={cols.min}
        onChange={(value) => form.setDimension("cols", value)}
        value={design.cols}
      />
      <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
        {t("builder.capacity", { count: design.rows * design.cols })}
      </Text>
      {zoneMax > 0 ? (
        <>
          <Text variant="title" weight="semibold">
            {t("builder.sections.zones")}
          </Text>
          <Text tone="ink3" variant="small">
            {t("builder.zones.intro")}
          </Text>
          <Segmented
            disabled={locked}
            label={t("builder.zones.count")}
            onChange={(n) => form.setZoneCount(Number(n))}
            options={Array.from({ length: zoneMax + 1 }, (_, n) => ({
              value: String(n),
              label: n === 0 ? t("builder.zones.none") : String(n),
            }))}
            value={String(design.zones.length)}
          />
          {design.zones.length === 2 ? (
            <Stepper
              disabled={locked}
              label={t("builder.zones.split")}
              max={design.rows - 1}
              onChange={form.setZoneSplit}
              value={design.zones[0]!.toRow}
            />
          ) : null}
          {form.rezoned ? (
            <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
              {t("builder.reconciled.zones")}
            </Text>
          ) : null}
          {design.zones.map((zone, i) => (
            <ZoneFields
              index={i}
              key={i}
              locked={locked}
              onPurpose={(purpose) => form.setZonePurpose(i, purpose)}
              onTemp={(value) => form.setZoneTemp(i, value)}
              start={startTemp(design, i)}
              temp={temp}
              zone={zone}
            />
          ))}
        </>
      ) : null}
      {form.canUndo ? (
        <Button
          disabled={form.busy}
          icon="arrow.uturn.backward"
          kind="quiet"
          label={t("builder.undo")}
          onPress={form.undo}
        />
      ) : null}
      {form.problem ? (
        <Text accessibilityLiveRegion="assertive" tone="danger">
          {form.problem}
        </Text>
      ) : null}
      {pending ? (
        <Notice
          message={t("builder.partialCreate", {
            name: pending.label,
            reason: errorText(t, pending.error) ?? t("errors.INTERNAL"),
          })}
          note={t("builder.partialCreateHelp")}
        />
      ) : write.error ? (
        <WriteFailed
          error={write.error}
          note={write.uncertain ? t("mobile.places.createUncertain") : null}
          t={t}
        />
      ) : null}
    </>
  );
}

function ZoneFields({
  zone,
  index,
  locked,
  start,
  temp,
  onPurpose,
  onTemp,
}: {
  zone: PlaceDesign["zones"][number];
  index: number;
  locked: boolean;
  /** Where a set temperature starts once one is set. */
  start: number;
  temp: (value: number) => string;
  onPurpose: (purpose: ZonePurpose) => void;
  onTemp: (value: number | null) => void;
}) {
  const t = useText();
  const n = index + 1;
  return (
    <>
      <Text weight="semibold">
        {t("builder.zones.zone", { n })} ·{" "}
        {t("builder.zones.shelves", {
          count: zone.toRow - zone.fromRow + 1,
          from: zone.fromRow,
          to: zone.toRow,
        })}
      </Text>
      <Segmented
        disabled={locked}
        label={`${t("builder.zones.zone", { n })}, ${t("builder.zones.purpose")}`}
        onChange={onPurpose}
        options={[
          { value: "storage", label: t("builder.zones.storage") },
          { value: "serving", label: t("builder.zones.serving") },
        ]}
        value={zone.purpose}
      />
      <Segmented
        disabled={locked}
        label={`${t("builder.zones.zone", { n })}, ${t("builder.zones.setTemp")}`}
        onChange={(v) => onTemp(v === "set" ? (zone.targetTempC ?? start) : null)}
        options={[
          { value: "set", label: t("builder.zones.setTemp") },
          { value: "none", label: t("builder.zones.notSet") },
        ]}
        value={zone.targetTempC === null ? "none" : "set"}
      />
      {zone.targetTempC !== null ? (
        <Stepper
          disabled={locked}
          format={temp}
          label={t("mobile.places.new.tempLabel", { n })}
          max={ZONE_TEMP_C.max}
          min={ZONE_TEMP_C.min}
          onChange={onTemp}
          step={ZONE_TEMP_C.step}
          value={zone.targetTempC}
        />
      ) : null}
      <Text tone="ink3" variant="caption">
        {t("builder.zones.setting")}
      </Text>
    </>
  );
}

export function CreatePlaceButton({ form }: { form: NewPlaceForm }) {
  const t = useText();
  const { write, pending } = form;
  if (pending)
    return (
      <>
        <Button
          needsConnection
          busy={form.busy}
          label={t("builder.retry")}
          onPress={() => void form.create()}
        />
        <Button
          disabled={form.busy}
          kind="secondary"
          label={t("builder.keepBasic")}
          onPress={form.keepBasic}
        />
      </>
    );
  return (
    <Button
      needsConnection
      busy={form.busy}
      disabled={form.checking && isDesigned(form.design.type)}
      label={write.error && write.uncertain ? t("mobile.places.tryAgain") : t("builder.create")}
      onPress={() => void form.create()}
    />
  );
}
