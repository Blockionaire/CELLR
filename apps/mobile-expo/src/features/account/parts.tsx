import type { ReactNode } from "react";
import { Pressable, TextInput, View, type TextInputProps } from "react-native";
import { ApiError } from "../../api/client";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Icon } from "../../ui/icon";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import { errorText, type Translate } from "../places/copy";
import { useOffline } from "../places/states";
import type { Problem } from "./model";

/**
 * The Profile screens' own form parts: a labelled field, a choice, a titled group, and the failure states. Each is one
 * VoiceOver element with what it is and its value, 44 points or more, and grows with Dynamic Type. No base component
 * of src/ui has these yet; they stay here until a second area needs them.
 */

/** A titled group of rows or controls; `danger` for the part that cannot be undone. */
export function Section({
  title,
  children,
  tone = "default",
}: {
  title: string;
  children: ReactNode;
  tone?: "default" | "danger";
}) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <Eyebrow accessibilityRole="header" style={tone === "danger" ? styles.dangerTitle : null}>
        {title}
      </Eyebrow>
      <Card>{children}</Card>
    </View>
  );
}

/** A text field with its label above it, and its problem under it (read out when it appears). */
export function Field({
  label,
  value,
  onChange,
  problem,
  hint,
  disabled = false,
  style,
  ...input
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  problem?: string | null;
  hint?: string;
  disabled?: boolean;
} & Omit<TextInputProps, "value" | "onChange" | "onChangeText" | "editable">) {
  const { colors, shared } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.field}>
      <Text tone="ink2" variant="small" weight="medium">
        {label}
      </Text>
      <TextInput
        accessibilityHint={hint}
        accessibilityLabel={label}
        editable={!disabled}
        onChangeText={onChange}
        placeholderTextColor={colors.ink3}
        {...input}
        style={[shared.input, problem ? styles.inputProblem : null, style]}
        value={value}
      />
      {hint ? (
        <Text tone="ink3" variant="small">
          {hint}
        </Text>
      ) : null}
      {problem ? (
        <Text accessibilityLiveRegion="assertive" tone="danger" variant="small">
          {problem}
        </Text>
      ) : null}
    </View>
  );
}

/** One of a few choices (a language, a category): a row with a check when it is the one. */
export function Choice({
  label,
  selected,
  onPress,
  disabled = false,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.choice,
        selected ? styles.choiceSelected : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <Text style={styles.choiceText} tone={selected ? "ink" : "ink2"} weight="medium">
        {label}
      </Text>
      {selected ? <Icon name="checkmark" size={14} weight="semibold" /> : null}
    </Pressable>
  );
}

/** A form check that failed on the phone, before anything was sent. */
export function problemText(t: Translate, problem: Problem): string {
  return problem.kind === "known" ? t(`errors.known.${problem.key}`) : t("errors.VALIDATION");
}

/**
 * A read that failed with nothing to show: the web's "You're offline" when the phone has no connection, else what
 * went wrong; and "Try again". Says nothing when the session ended (the screen is going away).
 */
export function LoadFailed({
  error,
  onRetry,
  t,
  retrying = false,
}: {
  error: unknown;
  onRetry: () => void;
  t: Translate;
  retrying?: boolean;
}) {
  const styles = useStyles();
  const offline = useOffline();
  const text = errorText(t, error);
  if (text === null) return null;
  const notReached = offline && error instanceof ApiError && error.code === "NETWORK";
  return (
    <Card>
      <View accessibilityLiveRegion="polite" accessible style={styles.gap}>
        <Text variant="title">
          {notReached ? t("offline.title") : t("mobile.profile.loadFailed")}
        </Text>
        <Text tone={notReached ? "ink2" : "danger"}>{notReached ? t("offline.body") : text}</Text>
      </View>
      <Button busy={retrying} kind="secondary" label={t("offline.retry")} onPress={onRetry} />
    </Card>
  );
}

/** A write that failed: what went wrong and, when it may have gone through, what trying again does. */
export function WriteFailed({
  error,
  note,
  t,
}: {
  error: unknown;
  note?: string | null;
  t: Translate;
}) {
  const styles = useStyles();
  const text = errorText(t, error);
  if (text === null) return null;
  return (
    <View accessibilityLiveRegion="assertive" accessible style={styles.gap}>
      <Text tone="danger">{text}</Text>
      {note ? (
        <Text tone="ink2" variant="small">
          {note}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  section: { gap: space.sm },
  dangerTitle: { color: colors.danger },
  field: { gap: space.xs },
  inputProblem: { borderColor: colors.danger },
  choice: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.hairline,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
  choiceSelected: { borderColor: colors.accentFg, backgroundColor: colors.raised },
  choiceText: { flex: 1 },
  pressed: { opacity: 0.8 },
  gap: { gap: space.sm },
}));
