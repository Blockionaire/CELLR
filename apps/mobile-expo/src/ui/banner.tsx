import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Animated, Pressable, View } from "react-native";
import { useAnnounce } from "./announce";
import { Icon } from "./icon";
import { useDurations, useReducedMotion } from "./motion";
import { Text } from "./text";
import { makeStyles } from "./theme";
import { radii, space, spacing } from "./tokens";

/** How long a saved banner stays before it goes by itself. */
export const BANNER_MS = 3500;

/**
 * "Saved", as a small banner floating at the top of the page instead of a block in it: a check and the words on the
 * raised surface, sliding down into view and up again after a few seconds, or at a tap (under Reduce Motion it
 * appears and goes without moving). VoiceOver hears the words once when they appear. Only for an outcome that needs nothing more: a failure,
 * or anything with a button (Undo), stays a Notice in the page. `top` is where it floats, below the page's buttons.
 */
export function SavedBanner({
  message,
  onGone,
  top,
}: {
  message: string | null;
  onGone: () => void;
  top: number;
}) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  const durations = useDurations();
  const [shown] = useState(() => new Animated.Value(0));
  useAnnounce(message);
  // The newest onGone, without starting the banner again when the page draws itself anew.
  const gone = useRef(onGone);
  useLayoutEffect(() => {
    gone.current = onGone;
  }, [onGone]);

  useEffect(() => {
    if (!message) return;
    shown.setValue(0);
    Animated.timing(shown, {
      toValue: 1,
      duration: durations.base,
      useNativeDriver: true,
    }).start();
    const timer = setTimeout(() => {
      Animated.timing(shown, {
        toValue: 0,
        duration: durations.base,
        useNativeDriver: true,
      }).start(() => gone.current());
    }, BANNER_MS);
    return () => clearTimeout(timer);
  }, [message, shown, durations.base]);

  if (!message) return null;
  const slide = reduced
    ? []
    : [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] }) }];
  return (
    <View pointerEvents="box-none" style={[styles.place, { top }]}>
      <Animated.View style={{ opacity: shown, transform: slide }}>
        <Pressable accessibilityRole="text" onPress={onGone} style={styles.banner}>
          <Icon color="readyInk" name="checkmark.circle.fill" size={18} weight="medium" />
          <Text style={styles.words} variant="small" weight="medium">
            {message}
          </Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  place: {
    position: "absolute",
    left: spacing.gutter,
    right: spacing.gutter,
    alignItems: "center",
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm + space.xxs,
    borderRadius: radii.pill,
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.hairline,
    boxShadow: "0 6px 18px rgba(0, 0, 0, 0.12)",
  },
  words: { flexShrink: 1, color: colors.ink },
}));
