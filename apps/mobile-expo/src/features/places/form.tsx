import { STORAGE_KINDS, type StorageKind } from "@cellr/domain";
import { Pressable, TextInput, View } from "react-native";
import { Icon } from "../../ui/icon";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import type { Translate } from "./copy";
import { KIND_SYMBOL } from "./kinds";

/**
 * The form parts of the place screens, after the web's new-place sheet: the kind as selectable cards, a name, and
 * steppers for shelves and positions. Each is one VoiceOver element with what it is and its value, 44 points or
 * more, and grows with Dynamic Type. No base component of src/ui has these yet; they stay here until a second area
 * needs them.
 */

export function KindPicker({
  value,
  onChange,
  t,
  disabled = false,
}: {
  value: StorageKind;
  onChange: (kind: StorageKind) => void;
  t: Translate;
  disabled?: boolean;
}) {
  const styles = useStyles();
  return (
    <View accessibilityRole="radiogroup" style={styles.kinds}>
      <Text tone="ink2" variant="small" weight="medium">
        {t("newPlace.kindLabel")}
      </Text>
      <View style={styles.kindGrid}>
        {STORAGE_KINDS.map((kind) => {
          const selected = value === kind;
          return (
            <Pressable
              accessibilityLabel={t(`storageKinds.${kind}`)}
              accessibilityRole="radio"
              accessibilityState={{ selected, disabled }}
              disabled={disabled}
              key={kind}
              onPress={() => onChange(kind)}
              style={[styles.kind, selected ? styles.kindSelected : null]}
            >
              <Icon color={selected ? "accentFg" : "ink2"} name={KIND_SYMBOL[kind]} size={20} />
              <Text style={styles.kindText} tone={selected ? "ink" : "ink2"} weight="medium">
                {t(`storageKinds.${kind}`)}
              </Text>
              {selected ? <Icon name="checkmark" size={14} weight="semibold" /> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function NameField({
  value,
  onChange,
  t,
  placeholder,
  onSubmit,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  t: Translate;
  placeholder?: string;
  onSubmit?: () => void;
  disabled?: boolean;
}) {
  const { colors, shared } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.field}>
      <Text tone="ink2" variant="small" weight="medium">
        {t("newPlace.nameLabel")}
      </Text>
      <TextInput
        accessibilityLabel={t("newPlace.nameLabel")}
        autoCapitalize="sentences"
        autoComplete="off"
        autoCorrect={false}
        editable={!disabled}
        maxLength={40}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        placeholder={placeholder}
        placeholderTextColor={colors.ink3}
        returnKeyType="done"
        style={shared.input}
        value={value}
      />
    </View>
  );
}

/** A number from 1 to `max` with − and +, read by VoiceOver as one adjustable value (swipe up or down). */
export function Stepper({
  label,
  value,
  onChange,
  max,
  t,
  disabled = false,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  max: number;
  t: Translate;
  disabled?: boolean;
}) {
  const styles = useStyles();
  const set = (next: number) => onChange(Math.min(max, Math.max(1, next)));
  return (
    <View
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      accessibilityLabel={label}
      accessibilityRole="adjustable"
      accessibilityValue={{ min: 1, max, now: value }}
      accessible
      onAccessibilityAction={(event) =>
        set(value + (event.nativeEvent.actionName === "increment" ? 1 : -1))
      }
      style={styles.stepRow}
    >
      <Text style={styles.stepLabel}>{label}</Text>
      <View style={styles.stepper}>
        <StepButton
          disabled={disabled || value <= 1}
          label={t("common.oneFewer")}
          name="minus"
          onPress={() => set(value - 1)}
        />
        <Text style={styles.stepValue} variant="title" weight="semibold">
          {value}
        </Text>
        <StepButton
          disabled={disabled || value >= max}
          label={t("common.oneMore")}
          name="plus"
          onPress={() => set(value + 1)}
        />
      </View>
    </View>
  );
}

function StepButton({
  name,
  label,
  onPress,
  disabled,
}: {
  name: "minus" | "plus";
  label: string;
  onPress: () => void;
  disabled: boolean;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.stepButton,
        disabled ? styles.stepDisabled : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <Icon name={name} size={18} weight="semibold" />
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  kinds: { gap: space.sm },
  kindGrid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  kind: {
    minHeight: MIN_TOUCH + 4,
    flexGrow: 1,
    flexBasis: "45%",
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
  },
  kindSelected: { borderColor: colors.accentFg, borderWidth: 2, backgroundColor: colors.raised },
  kindText: { flex: 1 },
  field: { gap: space.sm },
  stepRow: {
    minHeight: MIN_TOUCH + 12,
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: space.md,
    paddingLeft: space.lg,
    paddingRight: space.sm,
    paddingVertical: space.xs,
    borderRadius: radii.card,
    backgroundColor: colors.raised,
  },
  stepLabel: { flexShrink: 1 },
  stepper: { flexDirection: "row", alignItems: "center", gap: space.sm },
  stepValue: { minWidth: 36, textAlign: "center" },
  stepButton: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: MIN_TOUCH / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  stepDisabled: { opacity: 0.4 },
  pressed: { opacity: 0.7 },
}));
