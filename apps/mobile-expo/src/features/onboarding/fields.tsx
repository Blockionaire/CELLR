import { Pressable, TextInput, View, type TextInputProps } from "react-native";
import { Icon } from "../../ui/icon";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { fonts, MIN_TOUCH, radii, space, typeScale } from "../../ui/tokens";

/**
 * Onboarding's form parts: a labelled text field, a choice of two, and a tick box. Each is 44 points or more, grows
 * with Dynamic Type and is one VoiceOver element that says what it is and its state. No base component of src/ui
 * has these yet (places/form.tsx has its own); they stay here until a third area needs them.
 */

export function Field({
  label,
  value,
  onChange,
  onSubmit,
  placeholder,
  hint,
  error,
  disabled = false,
  ...input
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  placeholder?: string;
  hint?: string;
  error?: string | null;
  disabled?: boolean;
} & Pick<
  TextInputProps,
  "autoCapitalize" | "autoComplete" | "autoCorrect" | "maxLength" | "textContentType"
>) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.field}>
      <Text variant="small" weight="medium">
        {label}
      </Text>
      <TextInput
        accessibilityHint={[hint, error].filter(Boolean).join(". ") || undefined}
        accessibilityLabel={label}
        editable={!disabled}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        placeholder={placeholder}
        placeholderTextColor={colors.ink3}
        returnKeyType="done"
        style={[styles.input, error ? styles.inputError : null]}
        value={value}
        {...input}
      />
      {hint ? (
        <Text tone="ink2" variant="small">
          {hint}
        </Text>
      ) : null}
      {error ? (
        <Text accessibilityLiveRegion="assertive" tone="danger" variant="small">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/** Two choices side by side, one selected ("Start one" or "Join with a code"). */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const styles = useStyles();
  return (
    <View accessibilityLabel={label} accessibilityRole="radiogroup" style={styles.choice}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            accessibilityLabel={option.label}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            key={option.value}
            onPress={() => onChange(option.value)}
            style={[styles.option, selected ? styles.optionOn : null]}
          >
            <Text
              style={{ textAlign: "center" }}
              tone={selected ? "onAccent" : "ink"}
              weight="medium"
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A tick box with its sentence; the whole row is the target. */
export function TickBox({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={() => onChange(!checked)}
      style={styles.tick}
    >
      <View style={[styles.box, checked ? styles.boxOn : null]}>
        {checked ? <Icon color="accentInk" name="checkmark" size={16} weight="semibold" /> : null}
      </View>
      <Text style={{ flex: 1 }}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  field: { gap: space.xs },
  input: {
    minHeight: MIN_TOUCH + 6,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
    color: colors.ink,
    fontFamily: fonts.sans,
    fontSize: typeScale.body.fontSize, // grows with Dynamic Type (allowFontScaling is on)
  },
  inputError: { borderColor: colors.danger },
  choice: {
    flexDirection: "row",
    gap: space.xs,
    padding: space.xs,
    borderRadius: radii.pill,
    backgroundColor: colors.raised,
  },
  option: {
    flex: 1,
    minHeight: MIN_TOUCH,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.md,
    borderRadius: radii.pill,
  },
  optionOn: { backgroundColor: colors.accent },
  tick: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.sm,
  },
  box: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: colors.accentFg,
    alignItems: "center",
    justifyContent: "center",
  },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
}));
