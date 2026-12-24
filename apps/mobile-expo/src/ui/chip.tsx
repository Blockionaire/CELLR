import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { Icon } from "./icon";
import { Text } from "./text";
import { useReducedMotion } from "./motion";
import { makeStyles } from "./theme";
import { fonts, MIN_TOUCH, radii, space } from "./tokens";

/** The web's chip is 36 points high; the touch target above and below it makes up the 44. */
const HEIGHT = 36;
const SLOP = (MIN_TOUCH - HEIGHT) / 2;

export interface ChipProps {
  label: string;
  selected: boolean;
  onPress: () => void;
  count?: number;
  /** A colour beside the word (a wine's type): decoration only, the word carries the meaning. */
  dot?: string;
  accessibilityLabel?: string;
  /**
   * What the chip is for VoiceOver: `toggle` (a filter that is on or off, the default), `radio` (one of a
   * `ChipGroup radio`), or `remove` (an active filter taken off with a tap: a button with a ×).
   */
  role?: "toggle" | "radio" | "remove";
  disabled?: boolean;
}

/**
 * A pill-shaped choice, the web's (apps/web/src/ui/chip.tsx): 36 points high with a 44-point target, a hairline on
 * the surface, filled with the accent when it is on; a count in small figures after the word. Pressed, it shrinks a
 * little (dims instead under Reduce Motion).
 */
export function Chip({
  label,
  selected,
  onPress,
  count,
  dot,
  accessibilityLabel,
  role = "toggle",
  disabled = false,
}: ChipProps) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  const tone = selected ? "onAccent" : "ink2";
  return (
    <Pressable
      accessibilityLabel={
        accessibilityLabel ?? (count === undefined ? label : `${label}, ${count}`)
      }
      accessibilityRole={role === "remove" ? "button" : role === "radio" ? "radio" : "togglebutton"}
      accessibilityState={
        role === "remove"
          ? { disabled }
          : role === "radio"
            ? { selected, disabled }
            : { checked: selected, disabled }
      }
      disabled={disabled}
      hitSlop={{ top: SLOP, bottom: SLOP }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        selected ? styles.chipOn : null,
        pressed ? (reduced ? styles.pressedStill : styles.pressed) : null,
        disabled && !selected ? styles.disabled : null,
      ]}
    >
      {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
      <Text tone={tone} variant="small" weight="medium">
        {label}
      </Text>
      {count === undefined ? null : (
        <Text style={styles.count} tone={tone} variant="caption">
          {count}
        </Text>
      )}
      {role === "remove" ? (
        <Icon color={selected ? "accentInk" : "ink2"} name="xmark" size={12} />
      ) : null}
    </Pressable>
  );
}

/** Chips that wrap, under an optional label; `radio` makes them one radio group for VoiceOver. */
export function ChipGroup({
  title,
  radio = false,
  children,
}: {
  title?: string;
  radio?: boolean;
  children: ReactNode;
}) {
  const styles = useStyles();
  return (
    <View
      accessibilityLabel={radio ? title : undefined}
      accessibilityRole={radio ? "radiogroup" : undefined}
      style={styles.group}
    >
      {title ? (
        <Text
          accessibilityRole={radio ? undefined : "header"}
          tone="ink2"
          variant="small"
          weight="medium"
        >
          {title}
        </Text>
      ) : null}
      <View style={styles.wrap}>{children}</View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  chip: {
    minHeight: HEIGHT,
    borderCurve: "continuous",
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.xxs,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.accent, borderColor: "transparent" },
  count: { fontFamily: fonts.sans, fontVariant: ["tabular-nums"] },
  // the web's active:scale-[0.97]
  pressed: { transform: [{ scale: 0.97 }] },
  pressedStill: { opacity: 0.75 },
  disabled: { opacity: 0.5 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  group: { gap: space.sm },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
}));
