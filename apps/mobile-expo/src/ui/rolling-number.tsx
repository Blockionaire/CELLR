import { useEffect, useRef, useState } from "react";
import { Animated, Easing, View } from "react-native";
import { useReducedMotion } from "./motion";
import { rollingParts, rollOffset } from "./rolling";
import { Text, type Tone } from "./text";
import { makeStyles } from "./theme";
import { durations, type TypeVariant } from "./tokens";

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
/** The web's `--ease-cellr`. */
const EASE = Easing.bezier(0.2, 0.8, 0.2, 1);

/**
 * The web's RollingNumber (Design System 2.0): a written number whose digits roll to their new value when it
 * CHANGES (a bottle added, a price filled in). It always shows the real value and ends exactly on it; it never counts
 * for show, and it does not roll in when it first appears. Each digit keeps its own width, as the type sets it.
 * Transforms only, on the native driver; under Reduce Motion the value simply changes. VoiceOver reads `text` once.
 */
export function RollingNumber({
  text,
  variant = "display",
  tone = "ink",
}: {
  /** The number as the language writes it ("€ 1.234", "48"). */
  text: string;
  variant?: TypeVariant;
  tone?: Tone;
}) {
  const styles = useStyles();
  return (
    <View accessibilityLabel={text} accessibilityRole="text" accessible style={styles.row}>
      {rollingParts(text).map((part) =>
        part.kind === "digit" ? (
          <Digit digit={part.digit} key={part.key} tone={tone} variant={variant} />
        ) : (
          <Text key={part.key} tone={tone} variant={variant}>
            {part.text}
          </Text>
        ),
      )}
    </View>
  );
}

/**
 * One digit: a column one line high showing a strip of the ten digits, moved up to the one it shows. The column is
 * sized by the digit itself (invisible once the strip is there), so it is as wide as that digit and as high as a line
 * at the reader's text size.
 */
function Digit({ digit, variant, tone }: { digit: number; variant: TypeVariant; tone: Tone }) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  const [line, setLine] = useState(0);
  const [y] = useState(() => new Animated.Value(0));
  // the line height the strip was last placed for: a new one (first layout, another text size) places it at once
  const placedFor = useRef(0);

  useEffect(() => {
    if (line <= 0) return;
    const toValue = rollOffset(digit, line);
    if (reduced || placedFor.current !== line) {
      placedFor.current = line;
      y.setValue(toValue);
      return;
    }
    const roll = Animated.timing(y, {
      toValue,
      duration: durations.slow,
      easing: EASE,
      useNativeDriver: true,
    });
    roll.start();
    return () => roll.stop();
  }, [digit, line, reduced, y]);

  return (
    <View style={styles.column}>
      <Text
        onLayout={(e) => {
          const height = e.nativeEvent.layout.height;
          setLine((old) => (old === height ? old : height));
        }}
        style={line > 0 ? styles.sizer : null}
        tone={tone}
        variant={variant}
      >
        {digit}
      </Text>
      {line > 0 ? (
        <Animated.View style={[styles.strip, { transform: [{ translateY: y }] }]}>
          {DIGITS.map((d) => (
            <Text key={d} style={[styles.cell, { height: line }]} tone={tone} variant={variant}>
              {d}
            </Text>
          ))}
        </Animated.View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  row: { flexDirection: "row", alignItems: "flex-start" },
  column: { overflow: "hidden" },
  sizer: { opacity: 0 },
  strip: { position: "absolute", left: 0, right: 0, top: 0 },
  cell: { textAlign: "center" },
}));
