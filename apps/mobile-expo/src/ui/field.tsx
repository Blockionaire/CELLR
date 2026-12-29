import type { ReactNode, Ref } from "react";
import { TextInput, View, type TextInputInstance, type TextInputProps } from "react-native";
import { useAnnounce } from "./announce";
import { Text } from "./text";
import { makeStyles, useTheme } from "./theme";
import { space } from "./tokens";

export interface FieldProps extends Omit<
  TextInputProps,
  "value" | "onChange" | "onChangeText" | "editable" | "style" | "placeholderTextColor"
> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** The return key: "done", "next" or "send" by `returnKeyType`. */
  onSubmit?: () => void;
  /** A line under the field that helps fill it in; VoiceOver reads it as the field's hint. */
  hint?: string | null;
  /** What is wrong with the value: under the field, in the danger colour, said by VoiceOver when it appears. */
  error?: string | null;
  disabled?: boolean;
  /** A line under the field about its value (where it comes from: "From the label"). */
  tag?: ReactNode;
  /** The input itself, to bring the keyboard up on it. */
  ref?: Ref<TextInputInstance> | undefined;
}

/**
 * A labelled text field, the web's Field (apps/web/src/ui/field.tsx): the label always above it (never a placeholder
 * alone), a hint under it until there is an error, and the error in its place. One VoiceOver element whose label is
 * the label and whose hint is the hint and the error; the error is announced when it appears. At least 48 points
 * high, in Geist, growing with Dynamic Type; `multiline` for a note.
 */
export function Field({
  label,
  value,
  onChange,
  onSubmit,
  hint,
  error,
  disabled = false,
  tag,
  multiline,
  ref,
  ...input
}: FieldProps) {
  const styles = useStyles();
  const { colors, shared } = useTheme();
  useAnnounce(error);
  return (
    <View style={styles.field}>
      <Text tone="ink2" variant="small" weight="medium">
        {label}
      </Text>
      <TextInput
        accessibilityHint={[hint, error].filter(Boolean).join(". ") || undefined}
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        editable={!disabled}
        multiline={multiline}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        placeholderTextColor={colors.ink3}
        ref={ref}
        returnKeyType={multiline ? "default" : "done"}
        style={[
          shared.input,
          multiline ? styles.multiline : null,
          error ? styles.inputError : null,
          disabled ? styles.disabled : null,
        ]}
        value={value}
        {...input}
      />
      {hint && !error ? (
        <Text tone="ink3" variant="caption">
          {hint}
        </Text>
      ) : null}
      {tag}
      {error ? (
        <Text tone="danger" variant="small">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  field: { gap: space.xs + 2 },
  multiline: { minHeight: 112, textAlignVertical: "top", paddingTop: space.md },
  inputError: { borderColor: colors.danger },
  disabled: { opacity: 0.6 },
}));
