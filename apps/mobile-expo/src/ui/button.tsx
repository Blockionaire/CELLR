import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Icon, type IconProps } from "./icon";
import { Press } from "./press";
import { Text } from "./text";
import { makeStyles, useTheme } from "./theme";
import { MIN_TOUCH, radii, shadows, space } from "./tokens";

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
 * CELLR's button, the web's (apps/web/src/ui/button.tsx): a pill 48 points high that grows with Dynamic Type.
 * Primary is the accent fill (burgundy in Maison, brass with a soft glow in Noir); secondary sits on the raised
 * beige fill; quiet is text only, in the second ink; danger is red text, for what cannot be undone. Pressed, it
 * shrinks a little (dims instead under Reduce Motion). While busy it keeps its label for VoiceOver and shows a
 * spinner.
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
  const tone = INK[kind];
  const ink = colors[tone];
  return (
    <Press
      accessibilityHint={accessibilityHint}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      hitSlop={kind === "quiet" ? 8 : 0}
      onPress={onPress}
      // the web's active:scale-[0.98]
      scale={0.98}
      style={[styles.base, styles[kind], disabled && !busy ? styles.disabled : null]}
      testID={testID}
    >
      {icon ? <Icon color={tone} name={icon} size={18} weight="medium" /> : null}
      <Text
        style={[{ color: ink, textAlign: "center" }, busy ? styles.hidden : null]}
        weight="medium"
      >
        {label}
      </Text>
      {busy ? (
        <View style={styles.spinner}>
          <ActivityIndicator color={ink} />
        </View>
      ) : null}
    </Press>
  );
}

/** The label's colour per kind, as on the web. */
const INK = {
  primary: "accentInk",
  secondary: "ink",
  quiet: "ink2",
  danger: "danger",
} as const satisfies Record<ButtonKind, string>;

const useStyles = makeStyles(({ colors, scheme }) => ({
  base: {
    // the web's h-12; quiet keeps 44, the smallest target
    minHeight: 48,
    borderCurve: "continuous",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    borderRadius: radii.pill,
    paddingHorizontal: space.xl,
    paddingVertical: space.md,
  },
  // the web's `glow`: none on paper, a brass halo on noir
  primary: {
    backgroundColor: colors.accent,
    boxShadow: scheme === "dark" ? shadows.glow : undefined,
  },
  secondary: { backgroundColor: colors.raised },
  quiet: { minHeight: MIN_TOUCH, paddingHorizontal: space.md },
  danger: {},
  disabled: { opacity: 0.45 },
  // The label keeps the button's size while the spinner shows over it; VoiceOver reads the button's own label.
  hidden: { opacity: 0 },
  spinner: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
}));
