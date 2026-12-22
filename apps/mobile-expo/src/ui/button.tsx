import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Icon, type IconProps } from "./icon";
import { Text } from "./text";
import { makeStyles, useTheme } from "./theme";
import { MIN_TOUCH, radii, space } from "./tokens";

export type ButtonKind = "primary" | "secondary" | "quiet" | "danger";

export interface ButtonProps {
  label: string;
  onPress: () => void;
  kind?: ButtonKind;
  busy?: boolean;
  disabled?: boolean;
  icon?: IconProps["name"];
  /** What happens, when the label alone does not say it (VoiceOver reads it after the label). */
  accessibilityHint?: string;
  testID?: string;
}

/**
 * CELLR's button: a pill, at least 44 points high, that grows with Dynamic Type. Primary is the accent fill
 * (burgundy in Maison, brass in Noir); secondary is outlined; quiet is text only; danger is for what cannot be
 * undone. While busy it keeps its label for VoiceOver and shows a spinner.
 */
export function Button({
  label,
  onPress,
  kind = "primary",
  busy = false,
  disabled = false,
  icon,
  accessibilityHint,
  testID,
}: ButtonProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const inactive = disabled || busy;
  const ink =
    kind === "primary" ? colors.accentInk : kind === "danger" ? colors.danger : colors.accentFg;
  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      hitSlop={kind === "quiet" ? 8 : 0}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        styles[kind],
        pressed && !inactive ? styles.pressed : null,
        disabled && !busy ? styles.disabled : null,
      ]}
      testID={testID}
    >
      {icon ? (
        <Icon
          color={kind === "primary" ? "accentInk" : kind === "danger" ? "danger" : "accentFg"}
          name={icon}
          size={18}
          weight="medium"
        />
      ) : null}
      <Text
        style={[{ color: ink, textAlign: "center" }, busy ? styles.hidden : null]}
        weight="semibold"
      >
        {label}
      </Text>
      {busy ? (
        <View style={styles.spinner}>
          <ActivityIndicator color={ink} />
        </View>
      ) : null}
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  base: {
    minHeight: MIN_TOUCH + 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    borderRadius: radii.pill,
    paddingHorizontal: space.xl,
    paddingVertical: space.md,
  },
  primary: { backgroundColor: colors.accent },
  secondary: { borderWidth: 1, borderColor: colors.accentFg },
  quiet: { minHeight: MIN_TOUCH, paddingHorizontal: space.md },
  danger: { borderWidth: 1, borderColor: colors.danger },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.45 },
  // The label keeps the button's size while the spinner shows over it; VoiceOver reads the button's own label.
  hidden: { opacity: 0 },
  spinner: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
}));
