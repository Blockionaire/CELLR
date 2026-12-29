import { ZONE_TEMP_C, type PlacedBottle } from "@cellr/domain";
import { useLocaleChoice } from "../../i18n/provider";
import { Choice, ChoiceGroup, Segmented } from "../../ui/choice";
import { Stepper } from "../../ui/stepper";
import { Text } from "../../ui/text";
import type { Translate } from "./copy";
import {
  dimensionRange,
  maxZones,
  setZoneCount,
  setZonePurpose,
  setZoneSplit,
  setZoneTemp,
  startTemp,
  type PlaceDesign,
} from "./place-design";
import { COOLER_TEMPLATES, tempWords } from "./templates";
import { bottlesIn, chooseType, setShelves, type Followed, type FridgeDraft } from "./zones-edit";

/**
 * THE CONTROLS OF A WINE FRIDGE'S ZONES, after the website's (builder-controls.tsx, ZonesEditor), in its words: which
 * fridge it is, its shelves, how many zones, where they split, and for each what it is for and what it is set to (a
 * setting, never a reading). Every change keeps the zones a split of the shelves. Until the type is chosen, only that
 * can be: a zone never decides what a place is.
 */
export function ZonesFields({
  draft,
  bottles,
  followed,
  disabled,
  onChange,
  t,
}: {
  draft: FridgeDraft;
  bottles: readonly PlacedBottle[];
  followed: readonly Followed[];
  disabled: boolean;
  onChange: (next: { draft: FridgeDraft; followed: Followed[] }) => void;
  t: Translate;
}) {
  const { locale } = useLocaleChoice();
  const { design, typeChosen } = draft;
  const rows = dimensionRange(design, "rows");
  const { zones } = design;
  // (without `zonesBefore`: a zone that was changed is where the next number of shelves starts from)
  const change = (next: PlaceDesign) =>
    onChange({ draft: { typeChosen, design: { ...next, type: design.type } }, followed: [] });
  // the unit is the same in both languages: no words needed
  const temp = (value: number) => `${tempWords(value, locale) ?? ""} °C`;

  return (
    <>
      <ChoiceGroup columns={2} label={t("builder.sections.template")}>
        {COOLER_TEMPLATES.map((type) => (
          <Choice
            disabled={disabled}
            key={type}
            label={t(`storageTemplates.${type}.name`)}
            onPress={() => onChange(chooseType(draft, type))}
            selected={typeChosen && design.type === type}
          />
        ))}
      </ChoiceGroup>
      {followed.map((what) => (
        <Text accessibilityLiveRegion="polite" key={what} tone="ink2" variant="small">
          {t(`builder.reconciled.${what}`)}
        </Text>
      ))}
      {typeChosen ? (
        <>
          <Stepper
            disabled={disabled}
            label={t("builder.rows")}
            max={rows.max}
            min={rows.min}
            onChange={(value) => onChange(setShelves(draft, value))}
            value={design.rows}
          />
          <Text variant="title" weight="semibold">
            {t("builder.sections.zones")}
          </Text>
          <Text tone="ink3" variant="small">
            {t("builder.zones.intro")}
          </Text>
          <Segmented
            disabled={disabled}
            label={t("builder.zones.count")}
            onChange={(n) => change(setZoneCount(design, Number(n)))}
            options={Array.from({ length: maxZones(design) + 1 }, (_, n) => ({
              value: String(n),
              label: n === 0 ? t("builder.zones.none") : String(n),
            }))}
            value={String(zones.length)}
          />
          {zones.length === 2 ? (
            <Stepper
              disabled={disabled}
              label={t("builder.zones.split")}
              max={design.rows - 1}
              onChange={(to) => change(setZoneSplit(design, to))}
              value={zones[0]!.toRow}
            />
          ) : null}
          {bottles.length > 0 ? (
            <Text tone="ink2" variant="small">
              {t("mobile.places.zones.bottlesStay")}
            </Text>
          ) : null}
          {zones.map((zone, i) => {
            const name = t("builder.zones.zone", { n: i + 1 });
            const shelves = t("builder.zones.shelves", {
              count: zone.toRow - zone.fromRow + 1,
              from: zone.fromRow,
              to: zone.toRow,
            });
            const inIt = t("placement.bottlesInZone", { count: bottlesIn(zone, bottles) });
            return (
              <ZoneFields
                disabled={disabled}
                key={i}
                name={name}
                onPurpose={(purpose) => change(setZonePurpose(design, i, purpose))}
                onTemp={(value) => change(setZoneTemp(design, i, value))}
                start={startTemp(design, i)}
                t={t}
                temp={temp}
                tempLabel={t("mobile.places.new.tempLabel", { n: i + 1 })}
                title={[name, shelves, inIt].join(" · ")}
                zone={zone}
              />
            );
          })}
        </>
      ) : null}
    </>
  );
}

function ZoneFields({
  zone,
  name,
  title,
  tempLabel,
  start,
  temp,
  disabled,
  onPurpose,
  onTemp,
  t,
}: {
  zone: PlaceDesign["zones"][number];
  name: string;
  title: string;
  tempLabel: string;
  /** Where a set temperature starts once one is set: the template's own. */
  start: number;
  temp: (value: number) => string;
  disabled: boolean;
  onPurpose: (purpose: "storage" | "serving") => void;
  onTemp: (value: number | null) => void;
  t: Translate;
}) {
  return (
    <>
      <Text accessibilityRole="header" weight="semibold">
        {title}
      </Text>
      <Segmented
        disabled={disabled}
        label={`${name}, ${t("builder.zones.purpose")}`}
        onChange={onPurpose}
        options={[
          { value: "storage", label: t("builder.zones.storage") },
          { value: "serving", label: t("builder.zones.serving") },
        ]}
        value={zone.purpose}
      />
      <Segmented
        disabled={disabled}
        label={`${name}, ${t("builder.zones.setTemp")}`}
        onChange={(v) => onTemp(v === "set" ? (zone.targetTempC ?? start) : null)}
        options={[
          { value: "set", label: t("builder.zones.setTemp") },
          { value: "none", label: t("builder.zones.notSet") },
        ]}
        value={zone.targetTempC === null ? "none" : "set"}
      />
      {zone.targetTempC !== null ? (
        <Stepper
          disabled={disabled}
          format={temp}
          label={tempLabel}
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
