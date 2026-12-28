import { View } from "react-native";
import { useTranslations } from "use-intl";
import { tick } from "./feel";
import { Icon } from "./icon";
import { Press } from "./press";
import { Text } from "./text";
import { makeStyles } from "./theme";
import { MIN_TOUCH, radii, space } from "./tokens";

/**
 * A whole number from `min` to `max` with − and + (the web's Stepper): for VoiceOver one adjustable value, swiped up
 * or down, whose buttons are not separate stops. The buttons are 44 points, give under the finger as the web's do
 * (`active:scale-95`), and each step is felt as a small tick.
 */
export function Stepper({
  label,
  value,
  onChange,
  min = 1,
  max,
  disabled = false,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max: number;
  disabled?: boolean;
}) {
  const styles = useStyles();
  const t = useTranslations("common");
  const set = (next: number) => {
    const kept = Math.min(max, Math.max(min, next));
    if (disabled) return;
    if (kept !== value) tick();
    onChange(kept);
  };
  return (
    <View
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      accessibilityLabel={label}
      accessibilityRole="adjustable"
      accessibilityState={{ disabled }}
      accessibilityValue={{ min, max, now: value }}
      accessible
      onAccessibilityAction={(event) =>
        set(value + (event.nativeEvent.actionName === "increment" ? 1 : -1))
      }
      style={styles.row}
    >
      <Text style={styles.label}>{label}</Text>
      <View style={styles.stepper}>
        <StepButton
          disabled={disabled || value <= min}
          label={t("oneFewer")}
          name="minus"
          onPress={() => set(value - 1)}
        />
        <Text style={styles.value} variant="title" weight="semibold">
          {value}
        </Text>
        <StepButton
          disabled={disabled || value >= max}
          label={t("oneMore")}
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
    <Press
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      scale={0.95}
      style={[styles.button, disabled ? styles.buttonOff : null]}
    >
      <Icon name={name} size={18} weight="semibold" />
    </Press>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  row: {
    minHeight: MIN_TOUCH + 12,
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: space.md,
    paddingLeft: space.lg,
    paddingRight: space.sm,
    paddingVertical: space.xs,
    borderRadius: radii.tile,
    borderCurve: "continuous",
    backgroundColor: colors.raised,
  },
  label: { flexShrink: 1 },
  stepper: { flexDirection: "row", alignItems: "center", gap: space.sm },
  value: { minWidth: 36, textAlign: "center" },
  button: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: MIN_TOUCH / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  buttonOff: { opacity: 0.4 },
}));
