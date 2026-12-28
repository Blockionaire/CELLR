import { useLayoutEffect, useState, type ReactNode } from "react";
import { Animated, LayoutAnimation, Pressable, View } from "react-native";
import { Icon } from "./icon";
import { useReducedMotion } from "./motion";
import { Text } from "./text";
import { makeStyles } from "./theme";
import { durations, MIN_TOUCH, space, springs } from "./tokens";

/**
 * How what follows makes room, the web's `glide` spring: iOS moves the frames itself (a height cannot run on the native
 * driver of Animated), for the one change of layout that opens or folds the part.
 */
const MAKE_ROOM = {
  duration: durations.slow,
  update: { type: "spring", springDamping: 0.97 },
} as const;

/**
 * A part of a page that stays folded until it is asked for (the web's <details>): its serif title and one quiet line,
 * the whole row the target, with a chevron that points the way. VoiceOver reads it as one button that says whether it is
 * open.
 *
 * It opens as the web's does: the page below glides down on a spring while the content fades in and the chevron turns,
 * and back when it folds. Under Reduce Motion it is open, or folded, at once.
 *
 * Its content is made at the first opening and then only hidden (from VoiceOver too) while folded: what is under way or
 * waiting in it, a photo that could not be saved, is still there when it is opened again.
 */
export function Fold({
  title,
  description,
  initiallyOpen = false,
  onToggle,
  children,
}: {
  title: string;
  description?: string;
  initiallyOpen?: boolean;
  /** Told each time it is opened or folded. */
  onToggle?: (open: boolean) => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(initiallyOpen);
  const [made, setMade] = useState(initiallyOpen);
  const reduced = useReducedMotion();
  const [shown] = useState(() => new Animated.Value(initiallyOpen ? 1 : 0));
  useLayoutEffect(() => {
    const toValue = open ? 1 : 0;
    if (reduced) shown.setValue(toValue);
    else Animated.spring(shown, { toValue, useNativeDriver: true, ...springs.glide }).start();
  }, [open, reduced, shown]);
  const turn = shown.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] });
  return (
    <View style={styles.fold}>
      <Pressable
        accessibilityLabel={[title, description].filter(Boolean).join(". ")}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          if (!reduced) LayoutAnimation.configureNext(MAKE_ROOM);
          setOpen(!open);
          setMade(true);
          onToggle?.(!open);
        }}
        style={({ pressed }) => [styles.header, pressed ? styles.pressed : null]}
      >
        <View style={styles.words}>
          <Text serif variant="title">
            {title}
          </Text>
          {description ? (
            <Text tone="ink2" variant="small">
              {description}
            </Text>
          ) : null}
        </View>
        <Animated.View style={{ transform: [{ rotate: turn }] }}>
          <Icon color="ink3" name="chevron.down" size={16} weight="semibold" />
        </Animated.View>
      </Pressable>
      {/* Folded it has no height and clips; the content keeps its own size in it, so opening only shows more of it. */}
      <View
        accessibilityElementsHidden={!open}
        importantForAccessibility={open ? "auto" : "no-hide-descendants"}
        style={open ? styles.panel : styles.folded}
      >
        {made ? (
          <Animated.View style={[styles.content, { opacity: shown }]}>{children}</Animated.View>
        ) : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  fold: { paddingTop: space.lg, borderTopWidth: 1, borderTopColor: colors.hairline },
  header: { minHeight: MIN_TOUCH, flexDirection: "row", alignItems: "center", gap: space.md },
  pressed: { opacity: 0.7 },
  words: { flex: 1, gap: space.xxs },
  panel: { overflow: "hidden" },
  folded: { overflow: "hidden", height: 0 },
  content: { gap: space.xl, paddingTop: space.md },
}));
