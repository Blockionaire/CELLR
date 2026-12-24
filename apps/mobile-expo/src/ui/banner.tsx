import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassFill } from "./glass";
import { Icon } from "./icon";
import { useReducedMotion } from "./motion";
import { Press } from "./press";
import { BannerRun, bannerAway, spoken, type BannerHost, type Said } from "./said";
import { useScreenReader } from "./screen-reader";
import { Text } from "./text";
import { makeStyles } from "./theme";
import { durations, MIN_TOUCH, radii, shadows, space, spacing, springs } from "./tokens";
import { Uncork } from "./uncork";

/** VoiceOver is told once the sheet that caused the outcome has finished closing, so its own words do not drown it. */
const ANNOUNCE_AFTER_MS = 600;

/**
 * "Saved", as a small pill floating at the foot of the page, as the web's toast does, instead of a block in it: a
 * check and the words on frosted glass of the raised surface, springing into view from below the screen's edge and
 * sinking back there after a few seconds, or at a tap (under Reduce Motion it appears and goes without moving). A bottle that was opened shows its cork lifting off
 * instead of the check (`flourish`), and one thing to do about it can stand beside the words (`action`: Undo), which
 * keeps the pill longer. Only what went well: a failure or "nothing has changed" stays a Notice in the page
 * (`said.ts`), and so does what must not go away by itself. VoiceOver hears the words once the sheet has closed, and
 * with VoiceOver on the pill stays until it is tapped or replaced. The pages that use it are pushed over the tabs, so
 * it floats just above the home indicator.
 */
export function SavedBanner({ said, onGone }: { said: Said | null; onGone: () => void }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const screenReader = useScreenReader();
  const screen = useWindowDimensions().height;
  // its own height, measured, so it waits out of sight however many lines the words take (bannerAway)
  const [tall, setTall] = useState<number | null>(null);
  // The motion and the timer, made once; they get the newest wish for stillness and onGone after each render.
  const [host] = useState(() => new AnimatedHost());
  const [run] = useState(() => new BannerRun(host));
  useLayoutEffect(() => {
    host.update(reduced, onGone);
  }, [host, reduced, onGone]);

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
      () => AccessibilityInfo.announceForAccessibilityWithOptions(spoken(said), { queue: true }),
      ANNOUNCE_AFTER_MS,
    );
    return () => {
      clearTimeout(told);
      run.cancel();
    };
  }, [said, run]);

  if (!said) return null;
  const { shown } = host;
  const bottom = insets.bottom + space.lg;
  // It moves and never fades: its glass may not draw under a fading parent (ui/glass.tsx). Under Reduce Motion the
  // change takes no time, so it simply appears and goes.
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
          { scale: shown.interpolate({ inputRange: [0, 1], outputRange: [SMALL, 1] }) },
        ],
      };
  return (
    <View pointerEvents="box-none" style={[styles.place, { bottom }]}>
      <Animated.View onLayout={(e) => setTall(e.nativeEvent.layout.height)} style={move}>
        <View style={[styles.banner, said.action ? styles.withAction : null]}>
          {/* frosted, as the web's toast: what scrolls behind it softens (solid under Reduce Transparency) */}
          <GlassFill radius={radii.pill} tone="raised" />
          <Pressable accessibilityRole="text" onPress={() => run.hide()} style={styles.said}>
            {said.flourish === "uncork" ? (
              <Uncork of={said} />
            ) : (
              <Icon color="readyInk" name="checkmark.circle.fill" size={18} weight="medium" />
            )}
            <Text style={styles.words} variant="small" weight="medium">
              {said.text}
            </Text>
          </Pressable>
          {said.action ? (
            <Press
              accessibilityRole="button"
              onPress={() => run.act()}
              scale={0.98}
              style={styles.action}
            >
              <Text tone="accent" variant="small" weight="medium">
                {said.action.label}
              </Text>
            </Press>
          ) : null}
        </View>
      </Animated.View>
    </View>
  );
}

/** How large it is while it waits below the edge: the web's toast (apps/web/src/ui/toast.tsx). */
const SMALL = 0.96;

/** The pill's motion on the native driver, and its timer: what BannerRun asks of the outside world. */
class AnimatedHost implements BannerHost {
  readonly shown = new Animated.Value(0);
  private reduced = false;
  private onGone: () => void = () => undefined;

  update(reduced: boolean, onGone: () => void) {
    this.reduced = reduced;
    this.onGone = onGone;
  }

  fadeIn() {
    if (this.reduced) {
      this.shown.setValue(1);
      return;
    }
    Animated.spring(this.shown, { toValue: 1, useNativeDriver: true, ...springs.snap }).start();
  }

  fadeOut(done: (finished: boolean) => void) {
    Animated.timing(this.shown, {
      toValue: 0,
      duration: this.reduced ? 0 : durations.base,
      easing: Easing.in(Easing.quad),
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

const useStyles = makeStyles(({ colors, scheme }) => ({
  place: {
    position: "absolute",
    left: spacing.gutter,
    right: spacing.gutter,
    alignItems: "center",
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.hairline,
    boxShadow: shadows.overlay[scheme],
  },
  said: {
    flexShrink: 1,
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
  withAction: { paddingRight: space.xs },
  action: {
    minHeight: MIN_TOUCH,
    marginVertical: space.xs,
    paddingHorizontal: space.lg,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
  },
  words: { flexShrink: 1, color: colors.ink },
}));
