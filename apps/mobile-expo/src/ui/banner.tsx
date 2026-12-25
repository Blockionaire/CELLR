import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Pressable, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassFill } from "./glass";
import { Icon } from "./icon";
import { useDurations, useReducedMotion } from "./motion";
import { BannerRun, bannerAway, type BannerHost, type Said } from "./said";
import { useScreenReader } from "./screen-reader";
import { Text } from "./text";
import { makeStyles } from "./theme";
import { radii, space, spacing } from "./tokens";

/** VoiceOver is told once the sheet that caused the outcome has finished closing, so its own words do not drown it. */
const ANNOUNCE_AFTER_MS = 600;

/**
 * "Saved", as a small banner floating at the foot of the page, as the web's toast does, instead of a block in it: a
 * check and the words on frosted glass of the raised surface, rising into view from the screen's edge and sinking
 * again after a few seconds, or at a tap (under Reduce Motion it appears and goes without moving). Only a real save: a failure, "nothing has changed", or
 * anything with a button (Undo) stays a Notice in the page (`said.ts`). VoiceOver hears the words once the sheet has
 * closed, and with VoiceOver on the banner stays until it is tapped or replaced. The pages that use it are pushed
 * over the tabs, so it floats just above the home indicator.
 */
export function SavedBanner({
  said,
  onGone,
  clear,
}: {
  said: Said | null;
  onGone: () => void;
  /** Something already stands this tall at the foot of the page (a pinned bar): the banner floats just above it. */
  clear?: number | undefined;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const durations = useDurations();
  const screenReader = useScreenReader();
  const screen = useWindowDimensions().height;
  // its own height, measured, so it waits out of sight however many lines the words take (bannerAway)
  const [tall, setTall] = useState<number | null>(null);
  // The fade and the timer, made once; they get the newest duration and onGone after each render.
  const [host] = useState(() => new AnimatedHost());
  const [run] = useState(() => new BannerRun(host));
  useLayoutEffect(() => {
    host.update(durations.base, onGone);
  }, [host, durations.base, onGone]);

  const reader = useRef(screenReader);
  useEffect(() => {
    reader.current = screenReader;
    // VoiceOver came on while a banner is up: it stays now.
    if (screenReader) run.keep();
  }, [screenReader, run]);

  useEffect(() => {
    if (!said) return;
    run.show(said, reader.current);
    const told = setTimeout(
      () => AccessibilityInfo.announceForAccessibilityWithOptions(said.text, { queue: true }),
      ANNOUNCE_AFTER_MS,
    );
    return () => {
      clearTimeout(told);
      run.cancel();
    };
  }, [said, run]);

  if (!said) return null;
  const { shown } = host;
  const bottom = clear ? clear + space.sm : insets.bottom + space.lg;
  // It rises from below the screen's edge and sinks back there: its glass is never under a fading parent, where a
  // blur may not draw. Under Reduce Motion the change takes no time, so it simply appears and goes.
  const move = reduced
    ? { opacity: shown }
    : {
        transform: [
          {
            translateY: shown.interpolate({
              inputRange: [0, 1],
              outputRange: [bannerAway(bottom, tall, screen), 0],
            }),
          },
        ],
      };
  return (
    <View pointerEvents="box-none" style={[styles.place, { bottom }]}>
      <Animated.View onLayout={(e) => setTall(e.nativeEvent.layout.height)} style={move}>
        <Pressable accessibilityRole="text" onPress={() => run.hide()} style={styles.banner}>
          {/* frosted, as the web's toast: what scrolls behind it softens (solid under Reduce Transparency) */}
          <GlassFill radius={radii.pill} tone="raised" />
          <Icon color="readyInk" name="checkmark.circle.fill" size={18} weight="medium" />
          <Text style={styles.words} variant="small" weight="medium">
            {said.text}
          </Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

/** The banner's fade on the native driver, and its timer: what BannerRun asks of the outside world. */
class AnimatedHost implements BannerHost {
  readonly shown = new Animated.Value(0);
  private duration = 0;
  private onGone: () => void = () => undefined;

  update(duration: number, onGone: () => void) {
    this.duration = duration;
    this.onGone = onGone;
  }

  fadeIn() {
    Animated.timing(this.shown, {
      toValue: 1,
      duration: this.duration,
      useNativeDriver: true,
    }).start();
  }

  fadeOut(done: (finished: boolean) => void) {
    Animated.timing(this.shown, {
      toValue: 0,
      duration: this.duration,
      useNativeDriver: true,
    }).start(({ finished }) => done(finished));
  }

  stop() {
    this.shown.stopAnimation();
    this.shown.setValue(0);
  }

  setTimer(run: () => void, ms: number) {
    return setTimeout(run, ms);
  }

  clearTimer(timer: unknown) {
    clearTimeout(timer as ReturnType<typeof setTimeout>);
  }

  gone() {
    this.onGone();
  }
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
    borderWidth: 1,
    borderColor: colors.hairline,
    boxShadow: "0 6px 18px rgba(0, 0, 0, 0.12)",
  },
  words: { flexShrink: 1, color: colors.ink },
}));
