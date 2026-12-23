import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { Icon } from "./icon";
import { Text } from "./text";
import { makeStyles } from "./theme";
import { MIN_TOUCH, radii, space } from "./tokens";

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

/** A pill-shaped choice, at least 44 points high, filled with the accent when it is on. */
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
      style={({ pressed }) => [
        styles.chip,
        selected ? styles.chipOn : null,
        pressed ? styles.pressed : null,
        disabled && !selected ? styles.disabled : null,
      ]}
    >
      {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
      <Text tone={selected ? "onAccent" : "ink"} variant="small" weight="medium">
        {label}
        {count === undefined ? "" : `  ${count}`}
      </Text>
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
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.xs,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.5 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  group: { gap: space.sm },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
}));
