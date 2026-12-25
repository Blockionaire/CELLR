import { Children, useState, type ReactNode } from "react";
import { Animated, Pressable, View } from "react-native";
import { useGlide } from "./glide";
import { Icon, type IconProps } from "./icon";
import { SEGMENT_MIN } from "./segment-width";
import { Text } from "./text";
import { makeStyles } from "./theme";
import { MIN_TOUCH, radii, shadows, space } from "./tokens";

/**
 * Choosing: one of a few as rows (`ChoiceGroup` of `Choice`), one of two or three side by side (`Segmented`), and a
 * tick box. Every option is a radio (or a checkbox) for VoiceOver with its state, 44 points or more, and grows with
 * Dynamic Type; the selected one is told by more than colour (a check, a fill).
 */

export interface ChoiceProps {
  label: string;
  /** A line under the label ("Domaine Fictif · 2019"). */
  detail?: string | null;
  icon?: IconProps["name"];
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
}

/** One option of a `ChoiceGroup`: a row with its label, and a check when it is the one. */
export function Choice({ label, detail, icon, selected, onPress, disabled = false }: ChoiceProps) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityLabel={[label, detail].filter(Boolean).join(", ")}
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.choice,
        selected ? styles.choiceOn : null,
        pressed ? styles.pressed : null,
        disabled && !selected ? styles.disabled : null,
      ]}
    >
      {icon ? <Icon color={selected ? "accentFg" : "ink2"} name={icon} size={20} /> : null}
      <View style={styles.text}>
        <Text tone={selected ? "ink" : "ink2"} weight="medium">
          {label}
        </Text>
        {detail ? (
          <Text tone="ink2" variant="small">
            {detail}
          </Text>
        ) : null}
      </View>
      {/* An empty ring is the control itself: a firmer line than the thin symbols, to be seen at 3:1 or more. */}
      <Icon
        color={selected ? "accentFg" : "ink2"}
        name={selected ? "checkmark.circle.fill" : "circle"}
        size={22}
        weight="regular"
      />
    </Pressable>
  );
}

/**
 * A set of `Choice` rows under a label, one radio group for VoiceOver. `columns={2}` sets short options (the kinds of a
 * place) two to a row; they wrap to one a row when the type is large.
 */
export function ChoiceGroup({
  label,
  columns = 1,
  children,
}: {
  label?: string;
  columns?: 1 | 2;
  children: ReactNode;
}) {
  const styles = useStyles();
  return (
    <View accessibilityLabel={label} accessibilityRole="radiogroup" style={styles.group}>
      {label ? (
        <Text tone="ink2" variant="small" weight="medium">
          {label}
        </Text>
      ) : null}
      <View style={columns === 2 ? styles.grid : styles.list}>
        {columns === 2
          ? Children.map(children, (child) => <View style={styles.cell}>{child}</View>)
          : children}
      </View>
    </View>
  );
}

/**
 * Two or three choices side by side, one selected ("Start one" or "Join with a code"): the web's segmented switch
 * (apps/web/src/ui/segmented.tsx), a raised track with the chosen one on a lifted surface pill, 36 points high with a
 * 44-point target. The pill glides to the next choice (ui/glide.ts). It is drawn where the chosen option was laid out,
 * so it also finds its way when large type puts the options on two lines; until that is known the option wears it.
 */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
  minOptionWidth,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  /**
   * A narrower minimum per choice than the 120 points, with less padding at the sides, for a switch of four short
   * words (ui/segment-width.ts). Leave it out for two or three.
   */
  minOptionWidth?: number;
}) {
  const styles = useStyles();
  const [places, setPlaces] = useState<Partial<Record<T, Place>>>({});
  const place = places[value];
  const laidOut = (option: T, { x, y, width, height }: Place) =>
    setPlaces((known) => ({ ...known, [option]: { x, y, width, height } }));
  return (
    <View accessibilityLabel={label} accessibilityRole="radiogroup" style={styles.segmented}>
      {place ? <Pill chosen={value} place={place} /> : null}
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            accessibilityLabel={option.label}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            hitSlop={{ top: space.xs, bottom: space.xs }}
            key={option.value}
            onLayout={(event) => laidOut(option.value, event.nativeEvent.layout)}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [
              styles.segment,
              selected && !place ? styles.segmentOn : null,
              pressed && !selected ? styles.pressed : null,
              minOptionWidth === undefined
                ? null
                : { minWidth: minOptionWidth, paddingHorizontal: space.sm },
            ]}
          >
            <Text
              style={styles.centered}
              tone={selected ? "ink" : "ink2"}
              variant="small"
              weight="medium"
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The lifted surface under the chosen option of a `Segmented`. Decoration: the options say which one is chosen. */
function Pill({ place, chosen }: { place: Place; chosen: string }) {
  const styles = useStyles();
  const at = useGlide(place, chosen);
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[
        styles.pill,
        styles.segmentOn,
        { width: place.width, height: place.height },
        { transform: at.getTranslateTransform() },
      ]}
    />
  );
}

/** A tick box with its sentence; the whole row is the target. */
export function TickBox({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={({ pressed }) => [styles.tick, pressed ? styles.pressed : null]}
    >
      <View style={[styles.box, checked ? styles.boxOn : null]}>
        {checked ? <Icon color="accentInk" name="checkmark" size={16} weight="semibold" /> : null}
      </View>
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors, scheme }) => ({
  group: { gap: space.sm },
  list: { gap: space.sm },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  cell: { flexGrow: 1, flexBasis: "45%", minWidth: 150 },
  choice: {
    minHeight: MIN_TOUCH + 8,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radii.control,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
  },
  choiceOn: { borderColor: colors.accentFg, backgroundColor: colors.raised },
  text: { flex: 1, gap: space.xxs },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.5 },
  segmented: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: space.xs,
    borderCurve: "continuous",
    padding: space.xs,
    // a pill on one line; on two (large type, three choices) the ends keep the same round corners
    borderRadius: MIN_TOUCH / 2,
    backgroundColor: colors.raised,
  },
  segment: {
    flexGrow: 1,
    flexBasis: 0,
    minWidth: SEGMENT_MIN,
    // the web's h-9; with the track's 4 points above and below, the target is 44
    minHeight: MIN_TOUCH - 2 * space.xs,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.lg,
    paddingVertical: space.xxs,
    borderRadius: radii.pill,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: "transparent",
  },
  pill: {
    position: "absolute",
    left: 0,
    top: 0,
    borderRadius: radii.pill,
    borderCurve: "continuous",
    borderWidth: 1,
  },
  // The web's sliding pill: the surface, with the raised shadow on paper. On noir the surface is barely darker than
  // the track (about 1.1 : 1), so the chosen one also has an edge in the third ink (about 5 : 1), where the web has
  // none.
  segmentOn: {
    backgroundColor: colors.surface,
    borderColor: scheme === "dark" ? colors.ink3 : "transparent",
    boxShadow: scheme === "dark" ? undefined : shadows.raised,
  },
  centered: { textAlign: "center" },
  tick: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.sm,
  },
  box: {
    width: 28,
    height: 28,
    borderRadius: radii.chip,
    borderWidth: 2,
    borderColor: colors.accentFg,
    alignItems: "center",
    justifyContent: "center",
  },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
}));
