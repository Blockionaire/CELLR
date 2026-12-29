import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Icon, type IconProps } from "./icon";
import { Press } from "./press";
import { Text } from "./text";
import { makeStyles, useTheme } from "./theme";
import { MIN_TOUCH, radii, shadows, space } from "./tokens";
import { useConnected } from "./use-connection";

export type ButtonKind = "primary" | "secondary" | "quiet" | "danger";

export interface ButtonProps {
  label: string;
  onPress: () => void;
  kind?: ButtonKind;
  busy?: boolean;
  disabled?: boolean;
  icon?: IconProps["name"];
  /**
   * It changes something, or opens a page that is only for that: without a connection it is off and says why
   * (docs/mobile/SAVED-CELLAR.md; the wiring is checked in offline/needs-connection.test.ts).
   */
  needsConnection?: boolean;
  /** What happens, when the label alone does not say it (VoiceOver reads it after the label). */
  accessibilityHint?: string;
  testID?: string;
}

/**
 * CELLR's button, the web's (apps/web/src/ui/button.tsx): a pill 48 points high that grows with Dynamic Type.
 * Primary is the accent fill (burgundy in Maison, brass with a soft glow in Noir); secondary sits on the raised
 * beige fill; quiet is text only, in the second ink; danger is red text, for what cannot be undone. Pressed, it
 * shrinks a little (dims instead under Reduce Motion). While busy it keeps its label for VoiceOver and shows a
 * spinner. One that needs a connection and has none is off, flat, with the reason in a second line, at the same height:
 * it can happen while someone looks, and nothing under it may move. One pressed while its page still waits for the
 * server's answer is busy until that is there (ui/held-press.ts).
 */
export function Button({ needsConnection = false, ...props }: ButtonProps) {
  // Two components, not a condition in one: the crashed-screen page draws a button outside the language provider.
  return needsConnection ? <ConnectedButton {...props} /> : <PlainButton {...props} />;
}

type PlainProps = Omit<ButtonProps, "needsConnection">;

function ConnectedButton(props: PlainProps) {
  const { reason, waits, press } = useConnected({
    needsConnection: true,
    what: props.label,
    off: props.disabled === true || props.busy === true,
    onPress: props.onPress,
  });
  const busy = props.busy === true || waits;
  // one already on its way shows its own outcome
  return <PlainButton {...props} busy={busy} onPress={press} reason={busy ? null : reason} />;
}

function PlainButton({
  label,
  onPress,
  kind = "primary",
  busy = false,
  disabled = false,
  icon,
  accessibilityHint,
  testID,
  reason = null,
}: PlainProps & { reason?: string | null }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const off = reason !== null;
  const inactive = disabled || busy || off;
  const tone = off ? "ink2" : INK[kind];
  const ink = colors[tone];
  return (
    <Press
      accessibilityHint={off ? undefined : accessibilityHint}
      accessibilityLabel={off ? `${label}, ${reason}` : label}
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      hitSlop={kind === "quiet" ? 8 : 0}
      onPress={onPress}
      // the web's active:scale-[0.98]
      scale={0.98}
      style={[
        styles.base,
        off ? styles[OFF[kind]] : styles[kind],
        off ? styles.twoLines : null,
        disabled && !busy && !off ? styles.disabled : null,
      ]}
      testID={testID}
    >
      {icon ? <Icon color={tone} name={icon} size={18} weight="medium" /> : null}
      <View style={styles.words}>
        <Text
          style={[{ color: ink, textAlign: "center" }, busy ? styles.hidden : null]}
          weight="medium"
        >
          {label}
        </Text>
        {off ? (
          <Text style={styles.reason} tone="ink2" variant="small">
            {reason}
          </Text>
        ) : null}
      </View>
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

/** Off for want of a connection: no accent and no glow, but every word still readable. */
const OFF = {
  primary: "secondary",
  secondary: "secondary",
  quiet: "quiet",
  danger: "danger",
} as const satisfies Record<ButtonKind, ButtonKind>;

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
  // the label and the reason in the height of the label alone
  twoLines: { paddingVertical: space.xxs },
  words: { flexShrink: 1 },
  reason: { textAlign: "center" },
  // The label keeps the button's size while the spinner shows over it; VoiceOver reads the button's own label.
  hidden: { opacity: 0 },
  spinner: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
}));
