import {
  countryName,
  WINE_COUNTRIES,
  WINE_TYPES,
  type DraftFields,
  type FieldOrigin,
  type FieldSource,
  type WineField,
  type WineType,
} from "@cellr/domain";
import { useState, type ReactNode } from "react";
import { Pressable, Switch, TextInput, View, type TextInputProps } from "react-native";
import { useLocale } from "use-intl";
import { Icon } from "../../ui/icon";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import type { Translate } from "./copy";

/**
 * THE FORM PARTS of adding a bottle: a labelled text field, the kind as chips, a country list, the vintage with NV,
 * and the new wine's fields with the web's quiet line under each that says where its value comes from ("From the
 * label", "Suggested from the grape, check it", "Typed by you" is not said). Each part is one VoiceOver element or a
 * group with its label, 44 points or more, and grows with Dynamic Type. Nothing animates.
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

export function TextField({
  label,
  value,
  onChange,
  hint,
  error,
  tag,
  ...input
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string | null;
  error?: string | null;
  /** A line under the field (where its value comes from). */
  tag?: ReactNode;
} & Omit<TextInputProps, "value" | "onChange" | "onChangeText" | "style">) {
  const { colors, shared } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.field}>
      <Text weight="medium">{label}</Text>
      <TextInput
        accessibilityHint={hint ?? undefined}
        accessibilityLabel={label}
        autoComplete="off"
        onChangeText={onChange}
        placeholderTextColor={colors.ink3}
        style={[shared.input, error ? styles.inputError : null]}
        value={value}
        {...input}
      />
      {hint ? (
        <Text tone="ink2" variant="small">
          {hint}
        </Text>
      ) : null}
      {tag}
      {error ? (
        <Text accessibilityLiveRegion="polite" tone="danger" variant="small">
          {error}
        </Text>
      ) : null}
    </View>
  );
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
    <View accessibilityRole="radiogroup" style={styles.field}>
      <Text weight="medium">{t("addBottle.typeLabel")}</Text>
      <View style={styles.chips}>
        {WINE_TYPES.map((type) => {
          const selected = value === type;
          return (
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ selected, disabled }}
              disabled={disabled}
              key={type}
              onPress={() => onChange(type)}
              style={({ pressed }) => [
                styles.chip,
                selected ? styles.chipSelected : null,
                pressed ? styles.pressed : null,
              ]}
            >
              <Text weight={selected ? "semibold" : "regular"}>{t(`wineTypes.${type}`)}</Text>
            </Pressable>
          );
        })}
      </View>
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
}: {
  year: string;
  nv: boolean;
  onYear: (text: string) => void;
  onNv: (nv: boolean) => void;
  t: Translate;
  tag?: ReactNode;
  error?: string | null;
  disabled?: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={styles.field}>
      {nv ? (
        <Text weight="medium">{`${t("addBottle.yearLabel")}: ${t("addBottle.nv")}`}</Text>
      ) : (
        <TextField
          editable={!disabled}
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

/** The fields of a new wine, each with where its value comes from (when `origins` is given: a scan). */
export function NewWineFields({
  fields,
  onChange,
  origins,
  t,
  disabled = false,
}: {
  fields: DraftFields;
  onChange: (fields: DraftFields) => void;
  origins?: Record<WineField, FieldOrigin> | null;
  t: Translate;
  disabled?: boolean;
}) {
  const styles = useStyles();
  const tag = (field: WineField) =>
    origins ? <SourceTag source={origins[field].source} t={t} /> : null;
  const set = (patch: Partial<DraftFields>) => onChange({ ...fields, ...patch });
  return (
    <View style={styles.form}>
      <TextField
        autoCapitalize="words"
        autoCorrect={false}
        editable={!disabled}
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
        editable={!disabled}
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
        editable={!disabled}
        hint={t("addBottle.regionHint")}
        label={t("addBottle.regionLabel")}
        maxLength={120}
        onChange={(region) => set({ region })}
        placeholder={t("addBottle.regionPlaceholder")}
        tag={tag("region")}
        value={fields.region}
      />
    </View>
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
  const styles = useStyles();
  return (
    <Pressable
      accessibilityLabel={[title, detail].filter(Boolean).join(", ")}
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.wine,
        selected ? styles.chipSelected : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <View style={styles.rowText}>
        <Text weight="medium">{title}</Text>
        {detail ? (
          <Text tone="ink2" variant="small">
            {detail}
          </Text>
        ) : null}
      </View>
      {selected ? <Icon name="checkmark.circle.fill" size={20} /> : null}
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  form: { gap: space.lg },
  field: { gap: space.sm },
  inputError: { borderColor: colors.danger },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: {
    minHeight: MIN_TOUCH,
    justifyContent: "center",
    paddingHorizontal: space.lg,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
  },
  chipSelected: { borderColor: colors.accentFg, borderWidth: 2, backgroundColor: colors.raised },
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
  wine: {
    minHeight: MIN_TOUCH + 8,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
  },
}));
