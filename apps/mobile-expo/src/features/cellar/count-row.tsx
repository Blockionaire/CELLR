import type { SFSymbol } from "expo-symbols";
import { ActivityIndicator, View } from "react-native";
import { useTranslations } from "use-intl";
import { Icon } from "../../ui/icon";
import { Press } from "../../ui/press";
import { RollingNumber } from "../../ui/rolling-number";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, space } from "../../ui/tokens";
import { useConnected } from "../../ui/use-connection";

/**
 * How many bottles of this vintage are in the cellar, between a minus and a plus, as the old Wijnkelder app had them on
 * a wine's card: minus takes one out (the take-out sheet, which asks why, with Undo), plus adds one more "the same
 * again" (same-again.ts), said on the screen with Undo. The number rolls when it changes (not under Reduce Motion).
 */
export function CountRow({
  count,
  onLess,
  onMore,
  adding,
  disabled,
}: {
  count: number;
  onLess: () => void;
  /** None when it cannot be "the same" (its size is not known): then there is no plus, never a wrong bottle. */
  onMore?: (() => void) | undefined;
  /** One more is on its way: plus waits for its answer. */
  adding: boolean;
  /** A bottle is on its way back (Undo): nothing else leaves or comes until it is there. */
  disabled: boolean;
}) {
  const styles = useStyles();
  const t = useTranslations("mobile.cellar.again");
  // both change the cellar; the reason is on the page (the bar under it), and read here
  const less = useConnected({
    needsConnection: true,
    what: t("less"),
    off: disabled,
    onPress: onLess,
  });
  const more = useConnected({
    needsConnection: true,
    what: t("more"),
    off: disabled || adding,
    onPress: () => onMore?.(),
  });
  const { reason } = less;
  const named = (label: string) => (reason ? `${label}, ${reason}` : label);
  const off = disabled || reason !== null;
  return (
    <View style={styles.row}>
      <Step
        disabled={off}
        icon="minus"
        label={named(t("less"))}
        onPress={less.press}
        waits={less.waits}
      />
      <View accessibilityLabel={t("count", { count })} accessible style={styles.middle}>
        <RollingNumber text={String(count)} variant="title" weight="medium" />
      </View>
      {onMore ? (
        <Step
          busy={adding}
          disabled={off || adding}
          hint={t("moreHint")}
          icon="plus"
          label={named(t("more"))}
          onPress={more.press}
          waits={more.waits}
        />
      ) : null}
    </View>
  );
}

/**
 * A number between a minus and a plus, as the count's ("how many to open" in the open sheet): it stays within `min` and
 * `max`. For VoiceOver it is one adjustable element, as iOS's own steppers are: swiping up or down changes it, and
 * VoiceOver reads the new number at once (`valueText`); the two buttons are for the finger.
 */
export function Stepper({
  value,
  min,
  max,
  onChange,
  label,
  valueText,
  disabled = false,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  /** What it asks: "How many?". */
  label: string;
  /** The number as it is read: "2 bottles to open". */
  valueText: string;
  disabled?: boolean;
}) {
  const styles = useStyles();
  const t = useTranslations("mobile.cellar.again");
  const less = () => onChange(Math.max(min, Math.min(max, value) - 1));
  const more = () => onChange(Math.min(max, value + 1));
  return (
    <View
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      accessibilityLabel={label}
      accessibilityRole="adjustable"
      accessibilityState={{ disabled }}
      accessibilityValue={{ text: valueText }}
      accessible
      onAccessibilityAction={({ nativeEvent }) => {
        if (disabled) return;
        if (nativeEvent.actionName === "increment") more();
        else if (nativeEvent.actionName === "decrement") less();
      }}
      style={styles.row}
    >
      <Step disabled={disabled || value <= min} icon="minus" label={t("fewer")} onPress={less} />
      <View style={styles.middle}>
        <RollingNumber text={String(value)} variant="title" weight="medium" />
      </View>
      <Step disabled={disabled || value >= max} icon="plus" label={t("oneMore")} onPress={more} />
    </View>
  );
}

function Step({
  icon,
  label,
  hint,
  onPress,
  disabled,
  busy = false,
  waits = false,
}: {
  icon: SFSymbol;
  label: string;
  hint?: string;
  onPress: () => void;
  disabled: boolean;
  busy?: boolean;
  /** Pressed, and waiting for the page's own answer (ui/held-press.ts). */
  waits?: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Press
      accessibilityHint={hint}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || waits, busy: busy || waits }}
      disabled={disabled || waits}
      onPress={onPress}
      style={[styles.step, disabled ? styles.off : null]}
    >
      {waits ? (
        <ActivityIndicator color={colors.ink} />
      ) : (
        <Icon color="ink" name={icon} size={18} weight="medium" />
      )}
    </Press>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  row: { flexDirection: "row", alignItems: "center", gap: space.lg, alignSelf: "flex-start" },
  middle: { minWidth: MIN_TOUCH, alignItems: "center" },
  step: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: MIN_TOUCH / 2,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.raised,
  },
  off: { opacity: 0.4 },
}));
