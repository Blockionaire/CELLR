import { useEffect, useState } from "react";
import { Animated, Easing, View } from "react-native";
import { useTranslations } from "use-intl";
import { refused as feelRefused } from "../../ui/feel";
import { Icon } from "../../ui/icon";
import { useReducedMotion } from "../../ui/motion";
import { Press } from "../../ui/press";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { fonts, MIN_TOUCH, radii, shadows, space } from "../../ui/tokens";
import { PIN_LENGTH } from "./pin-choice";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "back"] as const;

export interface PinPadProps {
  value: string;
  onChange: (pin: string) => void;
  /** Called once with all six digits: the caller sends or checks it and clears `value`. */
  onComplete: (pin: string) => void;
  /** What is asked, read by VoiceOver ("Enter your PIN"). */
  label: string;
  disabled?: boolean;
  /**
   * The PIN just typed was not taken (wrong, too easy, not the same twice). The caller says why in words and clears
   * this when typing starts again; each time it turns true the dots shake.
   */
  refused?: boolean;
}

/**
 * Six dots and the app's own number pad, like the web's PinPad: no text field, so iOS has nothing to offer to save in
 * the iCloud Keychain or to fill in, no keyboard cache and no text selection to copy from. The digits live in the
 * caller's state until it sends them, and the caller clears them then, when the screen loses focus and when the app
 * leaves the foreground.
 *
 * The keys are the web's: round, raised, the digits in the serif, giving a little under the finger. A PIN that is not
 * taken shakes the dots, turns them red and is felt; under Reduce Motion they only turn red.
 *
 * VoiceOver: the group says what is asked and how many digits are in ("3 of 6 digits"), never which; each key is a
 * button named after its digit, as on the system's own passcode pad, and pressing it announces nothing more.
 */
export function PinPad({
  value,
  onChange,
  onComplete,
  label,
  disabled = false,
  refused = false,
}: PinPadProps) {
  const styles = useStyles();
  const t = useTranslations("pin");
  const shake = useShake(refused);
  const press = (key: (typeof KEYS)[number]) => {
    if (disabled || key === "") return;
    if (key === "back") return onChange(value.slice(0, -1));
    if (value.length >= PIN_LENGTH) return;
    const next = value + key;
    onChange(next);
    if (next.length === PIN_LENGTH) onComplete(next);
  };
  const progress = t("progress", { count: value.length, total: PIN_LENGTH });

  return (
    <View style={styles.wrap}>
      <Animated.View style={{ transform: [{ translateX: shake }] }}>
        <View
          accessibilityLabel={label}
          accessibilityLiveRegion="polite"
          accessibilityValue={{ text: progress }}
          accessible
          style={styles.dots}
        >
          {Array.from({ length: PIN_LENGTH }, (_, i) => (
            <View
              key={i}
              style={[
                styles.dot,
                i < value.length ? styles.filled : null,
                refused ? styles.wrong : null,
              ]}
            />
          ))}
        </View>
      </Animated.View>
      <View style={styles.grid}>
        {KEYS.map((key, i) => {
          if (key === "") return <View key={`gap-${i}`} style={styles.key} />;
          const back = key === "back";
          const off = disabled || (back && value.length === 0);
          return (
            <Press
              accessibilityLabel={back ? t("delete") : key}
              accessibilityRole="button"
              accessibilityState={{ disabled: off }}
              disabled={off}
              key={key}
              onPress={() => press(key)}
              scale={0.94}
              style={[styles.key, back ? null : styles.button, off ? styles.off : null]}
            >
              {back ? (
                <Icon color="ink2" name="delete.left" size={26} />
              ) : (
                <Text maxFontSizeMultiplier={1.4} style={styles.digit}>
                  {key}
                </Text>
              )}
            </Press>
          );
        })}
      </View>
    </View>
  );
}

/** The web's `shake`: 8 points to either side, then 5, in 0.35 s. */
const SHAKE = [-8, 8, -5, 5, 0] as const;
const SHAKE_MS = 350;

function useShake(refused: boolean): Animated.Value {
  const reduced = useReducedMotion();
  const [x] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (refused) feelRefused();
  }, [refused]);
  useEffect(() => {
    if (!refused || reduced) return;
    const shake = Animated.sequence(
      SHAKE.map((toValue) =>
        Animated.timing(x, {
          toValue,
          duration: SHAKE_MS / SHAKE.length,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ),
    );
    shake.start();
    return () => {
      shake.stop();
      x.setValue(0);
    };
  }, [refused, reduced, x]);
  return x;
}

const KEY = 72;
const BETWEEN = space.xl;

const useStyles = makeStyles(({ colors, scheme }) => ({
  wrap: { alignItems: "center", gap: space.lg },
  dots: { flexDirection: "row", justifyContent: "center", gap: 14, minHeight: MIN_TOUCH },
  dot: {
    width: 14,
    height: 14,
    borderRadius: radii.pill,
    borderWidth: 2,
    borderColor: colors.ink3,
    alignSelf: "center",
  },
  filled: { backgroundColor: colors.accent, borderColor: colors.accent },
  wrong: { borderColor: colors.danger },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    columnGap: BETWEEN,
    rowGap: space.md,
    width: KEY * 3 + BETWEEN * 2,
  },
  key: { width: KEY, height: KEY, alignItems: "center", justifyContent: "center" },
  button: {
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
    boxShadow: scheme === "dark" ? undefined : shadows.raised,
  },
  digit: { fontFamily: fonts.display, fontSize: 28, lineHeight: 34 },
  off: { opacity: 0.4 },
}));
