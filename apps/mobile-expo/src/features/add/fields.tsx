import {
  countryName,
  grapeNotes,
  grapesEdit,
  namesToChoose,
  placeIssue,
  placeSentence,
  WINE_COUNTRIES,
  WINE_TYPES,
  type DraftFields,
  type FieldOrigin,
  type FieldSource,
  type NewWineField,
  type PlaceFields,
  type PlaceIssue,
  type RecordDifference,
  type WineType,
} from "@cellr/domain";
import { useState, type ReactNode } from "react";
import { Pressable, Switch, View } from "react-native";
import { useLocale } from "use-intl";
import { Button } from "../../ui/button";
import { tintOf } from "../../ui/bottle";
import { Choice } from "../../ui/choice";
import { Chip, ChipGroup } from "../../ui/chip";
import { Field, type FieldProps } from "../../ui/field";
import { Icon } from "../../ui/icon";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import type { Translate } from "./copy";

/**
 * THE FORM PARTS of adding a bottle: a labelled text field, the kind as chips, a country list, the vintage with NV,
 * and the new wine's fields with the web's quiet line under each that says where its value comes from ("From the
 * label", "Worked out from the label, check it", "Typed by you" is not said). Built from the shared parts (ui/field.tsx,
 * ui/chip.tsx, ui/choice.tsx); each is one VoiceOver element or a group with its label, 44 points or more, and grows
 * with Dynamic Type. Nothing animates.
 */

/** Under a field: where its value comes from. Nothing for what the person typed, or for an empty field. */
export function SourceTag({ source, t }: { source: FieldSource; t: Translate }) {
  if (source === "typed" || source === "unknown") return null;
  return (
    <Text
      tone={source === "suggested" || source === "record" ? "accent" : "ink3"}
      variant="caption"
    >
      {t(`scan.source.${source}`)}
    </Text>
  );
}

/** The shared Field (ui/field.tsx), without iOS's autofill: a wine's fields are no address or name. */
export function TextField(props: FieldProps) {
  return <Field autoComplete="off" {...props} />;
}

/** The kind of wine as selectable chips (radio buttons for VoiceOver). */
export function TypeChips({
  value,
  onChange,
  t,
  tag,
  disabled = false,
}: {
  value: WineType | null;
  onChange: (type: WineType) => void;
  t: Translate;
  tag?: ReactNode;
  disabled?: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={styles.field}>
      <ChipGroup radio title={t("addBottle.typeLabel")}>
        {WINE_TYPES.map((type) => (
          <Chip
            disabled={disabled}
            dot={tintOf(type)}
            key={type}
            label={t(`wineTypes.${type}`)}
            onPress={() => onChange(type)}
            role="radio"
            selected={value === type}
          />
        ))}
      </ChipGroup>
      {tag}
    </View>
  );
}

/** The country: its name, and a list to choose from (the web's countries), with "Not sure". */
export function CountryField({
  value,
  onChange,
  t,
  tag,
  disabled = false,
}: {
  value: string;
  onChange: (code: string) => void;
  t: Translate;
  tag?: ReactNode;
  disabled?: boolean;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const name = value ? (countryName(value, locale) ?? value) : t("addBottle.countryNone");
  const options = ["", ...WINE_COUNTRIES];
  return (
    <View style={styles.field}>
      <Pressable
        accessibilityHint={t("mobile.add.fields.country")}
        accessibilityLabel={`${t("addBottle.countryLabel")}, ${name}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: open, disabled }}
        disabled={disabled}
        onPress={() => setOpen((o) => !o)}
        style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
      >
        <View style={styles.rowText}>
          <Text weight="medium">{t("addBottle.countryLabel")}</Text>
          <Text tone="ink2" variant="small">
            {name} · {t("addBottle.countryHint")}
          </Text>
        </View>
        <Icon
          color="ink3"
          name={open ? "chevron.up" : "chevron.down"}
          size={14}
          weight="semibold"
        />
      </Pressable>
      {tag}
      {open ? (
        <View accessibilityRole="radiogroup" style={styles.list}>
          {options.map((code) => {
            const selected = code === value;
            const label = code ? (countryName(code, locale) ?? code) : t("addBottle.countryNone");
            return (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                key={code || "none"}
                onPress={() => {
                  onChange(code);
                  setOpen(false);
                }}
                style={({ pressed }) => [styles.option, pressed ? styles.pressed : null]}
              >
                <Text weight={selected ? "semibold" : "regular"}>{label}</Text>
                {selected ? <Icon name="checkmark" size={16} weight="semibold" /> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

/** The vintage: four digits, or NV. */
export function YearField({
  year,
  nv,
  onYear,
  onNv,
  t,
  tag,
  error,
  disabled = false,
  autoFocus = false,
}: {
  year: string;
  nv: boolean;
  onYear: (text: string) => void;
  onNv: (nv: boolean) => void;
  t: Translate;
  tag?: ReactNode;
  error?: string | null;
  disabled?: boolean;
  /** Opened for this field: the keyboard comes up on it. */
  autoFocus?: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={styles.field}>
      {nv ? (
        <Text weight="medium">{`${t("addBottle.yearLabel")}: ${t("addBottle.nv")}`}</Text>
      ) : (
        <TextField
          autoFocus={autoFocus}
          disabled={disabled}
          error={error ?? null}
          inputMode="numeric"
          keyboardType="number-pad"
          label={t("addBottle.yearLabel")}
          maxLength={4}
          onChange={(text) => onYear(text.replace(/\D/g, ""))}
          placeholder={t("addBottle.yearPlaceholder")}
          returnKeyType="done"
          value={year}
        />
      )}
      <View style={styles.switchRow}>
        <Text style={styles.rowText}>{t("addBottle.nv")}</Text>
        <Switch
          accessibilityLabel={t("addBottle.nv")}
          disabled={disabled}
          onValueChange={onNv}
          value={nv}
        />
      </View>
      {tag}
    </View>
  );
}

/** What does not fit in a wine's country, region and appellation, in words (the web's sentences). */
export function placeIssueText(issue: PlaceIssue, locale: string, t: Translate): string {
  const names = placeNames(issue, locale);
  return t(`addBottle.placeCheck.${placeSentence(issue)}`, {
    name: issue.because,
    place: namesToChoose(names, locale),
    count: names.length,
  });
}

const placeNames = (issue: PlaceIssue, locale: string) =>
  issue.options.map((o) => (issue.field === "countryCode" ? (countryName(o, locale) ?? o) : o));

/**
 * Under the country, region and appellation: what does not fit together ("Alsace is in France"), with one tap to put
 * it right. Only a suggestion (the domain's wine-places): what was read or typed stays until the person changes it,
 * and the wine can be saved as it is.
 */
export function PlaceCheck({
  value,
  onChange,
  t,
  disabled = false,
}: {
  value: PlaceFields;
  onChange: (patch: { countryCode?: string; region?: string }) => void;
  t: Translate;
  disabled?: boolean;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const issue = placeIssue(value);
  if (!issue) return null;
  const names = placeNames(issue, locale);
  return (
    <View style={styles.field}>
      <Text accessibilityLiveRegion="polite" variant="small">
        {placeIssueText(issue, locale, t)}
      </Text>
      {issue.options.map((option, i) => (
        <Button
          disabled={disabled}
          key={option}
          kind="secondary"
          label={t("addBottle.placeCheck.use", { value: names[i]! })}
          onPress={() => onChange({ [issue.field]: option })}
        />
      ))}
    </View>
  );
}

/** The fields of a new wine, each with where its value comes from (when `origins` is given: a scan). */
export function NewWineFields({
  fields,
  onChange,
  origins,
  record = null,
  t,
  disabled = false,
  focus = null,
}: {
  fields: DraftFields;
  onChange: (fields: DraftFields) => void;
  origins?: Record<NewWineField, FieldOrigin> | null;
  /** The external source a record of is used, and where that record says something else than the fields. */
  record?: { provider: string; differs: readonly RecordDifference[] } | null;
  t: Translate;
  disabled?: boolean;
  /** The field the keyboard comes up on (a scan opened at what could not be read). */
  focus?: "producer" | "name" | null;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const set = (patch: Partial<DraftFields>) => onChange({ ...fields, ...patch });
  const tag = (field: NewWineField) => {
    const other = record?.differs.find((d) => d.field === field)?.value;
    const said =
      other === undefined
        ? null
        : field === "type"
          ? t(`wineTypes.${other}`)
          : field === "countryCode"
            ? (countryName(other, locale) ?? other)
            : other;
    return (
      <>
        {origins ? <SourceTag source={origins[field].source} t={t} /> : null}
        {said !== null ? (
          <>
            <Text accessibilityLiveRegion="polite" variant="small">
              {t("mobile.add.record.differs", { provider: record!.provider, value: said })}
            </Text>
            <Button
              disabled={disabled}
              kind="secondary"
              label={t("addBottle.placeCheck.use", { value: said })}
              onPress={() => set({ [field]: other })}
            />
          </>
        ) : null}
      </>
    );
  };
  return (
    <View style={styles.form}>
      <TextField
        autoCapitalize="words"
        autoCorrect={false}
        autoFocus={focus === "producer"}
        disabled={disabled}
        label={t("addBottle.producerLabel")}
        maxLength={120}
        onChange={(producer) => set({ producer })}
        placeholder={t("addBottle.producerPlaceholder")}
        tag={tag("producer")}
        value={fields.producer}
      />
      <TextField
        autoCapitalize="words"
        autoCorrect={false}
        autoFocus={focus === "name"}
        disabled={disabled}
        label={t("addBottle.nameLabel")}
        maxLength={160}
        onChange={(name) => set({ name })}
        placeholder={t("addBottle.namePlaceholder")}
        tag={tag("name")}
        value={fields.name}
      />
      <TypeChips
        disabled={disabled}
        onChange={(type) => set({ type })}
        t={t}
        tag={tag("type")}
        value={fields.type}
      />
      <CountryField
        disabled={disabled}
        onChange={(countryCode) => set({ countryCode })}
        t={t}
        tag={tag("countryCode")}
        value={fields.countryCode}
      />
      <TextField
        autoCapitalize="words"
        autoCorrect={false}
        disabled={disabled}
        hint={t("addBottle.regionHint")}
        label={t("addBottle.regionLabel")}
        maxLength={120}
        onChange={(region) => set({ region })}
        placeholder={t("addBottle.regionPlaceholder")}
        tag={tag("region")}
        value={fields.region}
      />
      <TextField
        autoCapitalize="words"
        autoCorrect={false}
        disabled={disabled}
        hint={t("addBottle.regionHint")}
        label={t("vintage.appellation")}
        maxLength={160}
        onChange={(appellation) => set({ appellation })}
        tag={tag("appellation")}
        value={fields.appellation ?? ""}
      />
      <PlaceCheck disabled={disabled} onChange={set} t={t} value={fields} />
      <GrapesField
        disabled={disabled}
        onChange={(grapes) => set({ grapes })}
        t={t}
        tag={tag("grapes")}
        value={fields.grapes ?? ""}
      />
    </View>
  );
}

/**
 * The grapes, with commas between them, and under it what is saved under another name ("Shiraz is saved as Syrah")
 * and what is not saved because CELLR does not know it. Unknown is never called wrong: the list is not complete.
 */
export function GrapesField({
  value,
  onChange,
  t,
  tag,
  disabled = false,
  kept = [],
  told = false,
}: {
  value: string;
  onChange: (grapes: string) => void;
  t: Translate;
  tag?: ReactNode;
  disabled?: boolean;
  /** An edit: the grapes the wine has. One taken out stays while another in the text is not known, and that is said. */
  kept?: readonly string[] | undefined;
  /** The form was about to save, and says so with these notes: they are there while the person is still typing too. */
  told?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const typing = focused && !told;
  const { renamed, unknown } = grapeNotes(value, typing, kept);
  const held = typing ? [] : grapesEdit(kept, value).held;
  const notes = [
    ...renamed.map(({ written, name }) => t("addBottle.grapesSavedAs", { written, name })),
    ...(unknown.length > 0
      ? [t("addBottle.grapesUnknown", { names: unknown.join(", "), count: unknown.length })]
      : []),
    ...(held.length > 0
      ? [t("addBottle.grapesHeld", { names: held.join(", "), count: held.length })]
      : []),
  ];
  return (
    <TextField
      autoCapitalize="words"
      autoCorrect={false}
      disabled={disabled}
      hint={t("addBottle.grapesHint")}
      label={t("addBottle.grapesLabel")}
      maxLength={400}
      onBlur={() => setFocused(false)}
      onChange={onChange}
      onFocus={() => setFocused(true)}
      tag={
        <>
          {tag}
          {notes.map((note) => (
            <Text key={note} tone="ink2" variant="small">
              {note}
            </Text>
          ))}
        </>
      }
      value={value}
    />
  );
}

/** A wine to choose: its name, a line under it, and whether it is the one chosen (a radio for VoiceOver). */
export function WineOption({
  title,
  detail,
  selected,
  onPress,
  disabled = false,
}: {
  title: string;
  detail?: string | null;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Choice
      detail={detail ?? null}
      disabled={disabled}
      label={title}
      onPress={onPress}
      selected={selected}
    />
  );
}

const useStyles = makeStyles(({ colors }) => ({
  form: { gap: space.lg },
  field: { gap: space.sm },
  pressed: { opacity: 0.8 },
  row: {
    minHeight: MIN_TOUCH + 8,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.sm,
  },
  rowText: { flex: 1, gap: space.xxs },
  switchRow: { minHeight: MIN_TOUCH, flexDirection: "row", alignItems: "center", gap: space.md },
  list: {
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
    paddingHorizontal: space.md,
  },
  option: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
  },
}));
