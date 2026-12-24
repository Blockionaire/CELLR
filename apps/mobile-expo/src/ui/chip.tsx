import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { Icon } from "./icon";
import { Text } from "./text";
import { PRESSED, PRESSED_STILL, useReducedMotion } from "./motion";
import { makeStyles } from "./theme";
import { fonts, MIN_TOUCH, radii, space } from "./tokens";

/**
 * The web's chip is drawn 36 points high inside a target of 44 (a `hitSlop` would not reach past a parent that
 * clips, as a scrolling strip does): the 4 points above and below are part of the button.
 */
const HEIGHT = 36;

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
      onPress={onPress}
      style={styles.target}
    >
      {({ pressed }) => (
        <View
          style={[
            styles.chip,
            selected ? styles.chipOn : null,
            pressed ? (reduced ? styles.pressedStill : styles.pressed) : null,
            disabled && !selected ? styles.disabled : null,
          ]}
        >
          {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
          {/* A long name (a place, a producer) wraps inside the pill instead of running off the screen. */}
          <Text numberOfLines={2} style={styles.label} tone={tone} variant="small" weight="medium">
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
        </View>
      )}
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
  target: { minHeight: MIN_TOUCH, justifyContent: "center", maxWidth: "100%" },
  chip: {
    minHeight: HEIGHT,
    maxWidth: "100%",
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
  label: { flexShrink: 1 },
  count: { fontFamily: fonts.sans, fontVariant: ["tabular-nums"] },
  // the web's active:scale-[0.97]
  pressed: PRESSED,
  pressedStill: PRESSED_STILL,
  disabled: { opacity: 0.5 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  group: { gap: space.sm },
  // the targets' own 4 points above and below make the 8 between two rows of pills
  wrap: { flexDirection: "row", flexWrap: "wrap", columnGap: space.sm },
}));
