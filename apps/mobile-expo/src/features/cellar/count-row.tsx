import type { SFSymbol } from "expo-symbols";
import { View } from "react-native";
import { useTranslations } from "use-intl";
import { Icon } from "../../ui/icon";
import { Press } from "../../ui/press";
import { RollingNumber } from "../../ui/rolling-number";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, space } from "../../ui/tokens";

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
  onMore: () => void;
  /** One more is on its way: plus waits for its answer. */
  adding: boolean;
  /** A bottle is on its way back (Undo): nothing else leaves or comes until it is there. */
  disabled: boolean;
}) {
  const styles = useStyles();
  const t = useTranslations("mobile.cellar.again");
  return (
    <View style={styles.row}>
      <Step disabled={disabled} icon="minus" label={t("less")} onPress={onLess} />
      <View accessibilityLabel={t("count", { count })} accessible style={styles.middle}>
        <RollingNumber text={String(count)} variant="title" weight="medium" />
      </View>
      <Step
        busy={adding}
        disabled={disabled || adding}
        hint={t("moreHint")}
        icon="plus"
        label={t("more")}
        onPress={onMore}
      />
    </View>
  );
}

/**
 * A number between a minus and a plus, as the count's ("how many to open" in the open sheet): it stays within `min` and
 * `max`, and says the number, not the buttons, as its value.
 */
export function Stepper({
  value,
  min,
  max,
  onChange,
  label,
  disabled = false,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  /** What the number is, read with it: "2 bottles to open". */
  label: string;
  disabled?: boolean;
}) {
  const styles = useStyles();
  const t = useTranslations("mobile.cellar.again");
  return (
    <View style={styles.row}>
      <Step
        disabled={disabled || value <= min}
        icon="minus"
        label={t("fewer")}
        onPress={() => onChange(Math.max(min, value - 1))}
      />
      <View accessibilityLabel={label} accessible style={styles.middle}>
        <RollingNumber text={String(value)} variant="title" weight="medium" />
      </View>
      <Step
        disabled={disabled || value >= max}
        icon="plus"
        label={t("oneMore")}
        onPress={() => onChange(Math.min(max, value + 1))}
      />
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
}: {
  icon: SFSymbol;
  label: string;
  hint?: string;
  onPress: () => void;
  disabled: boolean;
  busy?: boolean;
}) {
  const styles = useStyles();
  return (
    <Press
      accessibilityHint={hint}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.step, disabled ? styles.off : null]}
    >
      <Icon color="ink" name={icon} size={18} weight="medium" />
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
