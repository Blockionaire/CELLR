import { PHASE_TONE, starsOf, type DrinkPhase, type PhaseTone } from "@cellr/domain";
import * as Haptics from "expo-haptics";
import { useEffect, useState } from "react";
import { Animated, Pressable, View, type AccessibilityActionEvent } from "react-native";
import {
  GestureDetector,
  useExclusiveGestures,
  usePanGesture,
  useTapGesture,
} from "react-native-gesture-handler";
import { useTranslations } from "use-intl";
import { useStarsNumber } from "../../i18n/stars";
import { Button } from "../../ui/button";
import { Icon } from "../../ui/icon";
import { useReducedMotion } from "../../ui/motion";
import { useSheetHold } from "../../ui/sheet";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, radii, space, type Palette } from "../../ui/tokens";
import { errorText, type ErrorText } from "./errors";
import {
  scoreAtX,
  SentScore,
  SLIDE_SLANT,
  SLIDE_START,
  slideEnd,
  STAR_GAP,
  starAtX,
  starFeel,
  stepStars,
  tapStar,
} from "./forms";

/**
 * The small pieces only the cellar's screens use: the drinking phase, stars and facts. Sheets, chips, notices,
 * fields and sections are the shared ones (src/ui).
 */

/** An error in the person's language (errors.ts). */
export function useErrorText(): (error: unknown) => string {
  const t = useTranslations("errors");
  return (error) => wordError(errorText(error), t);
}

export function wordError(text: ErrorText, t: (key: never) => string): string {
  return "text" in text ? text.text : t(text.key as never);
}

// ---- Wine type and drinking phase -------------------------------------------------------------------

const TONE_COLOURS: Record<
  PhaseTone,
  { dot: keyof Palette; bg: keyof Palette; ink: keyof Palette }
> = {
  young: { dot: "young", bg: "youngBg", ink: "youngInk" },
  ready: { dot: "ready", bg: "readyBg", ink: "readyInk" },
  peak: { dot: "peak", bg: "peakBg", ink: "peakInk" },
  fading: { dot: "fading", bg: "fadingBg", ink: "fadingInk" },
  danger: { dot: "danger", bg: "raised", ink: "danger" },
  muted: { dot: "ink3", bg: "raised", ink: "ink2" },
};

/** The colour of a drinking phase (the domain's PHASE_TONE): decoration beside the phase's words. */
export function usePhaseColours(phase: DrinkPhase) {
  const { colors } = useTheme();
  const tone = TONE_COLOURS[PHASE_TONE[phase]];
  return { dot: colors[tone.dot], bg: colors[tone.bg], ink: colors[tone.ink] };
}

/**
 * "● At its best", as the web's tinted pill (`web/features/cellar/drink-chart.tsx` `PhasePill`): on a solid surface
 * underneath, so the translucent Noir tints never take the colour of what is behind them. "Past its best" is the
 * web's drink-soon tint with a dot in the danger colour.
 */
export function PhasePill({ phase }: { phase: DrinkPhase }) {
  const styles = useStyles();
  const t = useTranslations("drink");
  const { colors } = useTheme();
  const colour = usePhaseColours(phase);
  const past = phase === "past";
  return (
    <View style={styles.pillUnder}>
      <View style={[styles.pill, { backgroundColor: past ? colors.fadingBg : colour.bg }]}>
        <View style={[styles.dot, { backgroundColor: colour.dot }]} />
        <Text
          style={{ color: past ? colors.fadingInk : colour.ink }}
          variant="caption"
          weight="semibold"
        >
          {t(`phase.${phase}`)}
        </Text>
      </View>
    </View>
  );
}

/** "● At its best" in a line of text, quietly. Nothing for a wine without a window. */
export function PhaseLabel({ phase }: { phase: DrinkPhase }) {
  const styles = useStyles();
  const t = useTranslations("drink");
  const colour = usePhaseColours(phase);
  if (phase === "unknown") return null;
  return (
    <View style={styles.inline}>
      <View style={[styles.dot, { backgroundColor: colour.dot }]} />
      <Text tone="ink2" variant="caption">
        {t(`phase.${phase}`)}
      </Text>
    </View>
  );
}

// ---- Stars -----------------------------------------------------------------------------------------

/** One star filled from the left by `fill` (0..1): the outline in the third ink, the fill in the accent (the web's). */
function StarGlyph({ fill, size }: { fill: number; size: number }) {
  const styles = useStyles();
  const share = Math.max(0, Math.min(1, fill));
  return (
    <View style={{ width: size, height: size }}>
      <Icon color="ink3" name="star" size={size} />
      {share > 0 ? (
        <View style={[styles.starFill, { width: size * share }]}>
          <View style={{ width: size, height: size }}>
            <Icon color="accentFg" name="star.fill" size={size} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Stars for a score (1..10, stars × 2), each filled to the tenth of a star, as the web's `Stars`. Decorative: the
 * label beside it says the number. `withNumber` writes the number after them ("4.2", Dutch "4,2") where nothing else
 * does.
 */
export function Stars({
  score,
  size = 16,
  withNumber = false,
}: {
  score: number;
  size?: number;
  withNumber?: boolean;
}) {
  const styles = useStyles();
  const number = useStarsNumber();
  const stars = starsOf(score);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.inline}
    >
      <View style={styles.starsTight}>
        {[0, 1, 2, 3, 4].map((i) => (
          <StarGlyph fill={stars - i} key={i} size={size} />
        ))}
      </View>
      {withNumber ? (
        <Text style={styles.figures} variant="caption" weight="medium">
          {number.score(score)}
        </Text>
      ) : null}
    </View>
  );
}

/** The slider's stars, in points, the narrowest the number above them is, and the room the − and + take. */
const STAR = 40;
const ROW = STAR * 5 + STAR_GAP * 4;
const NUMBER = 72;
const NUDGES = MIN_TOUCH * 2 + space.sm;

/** Haptics are a nicety: a phone without them (or the simulator) says nothing and nothing fails. */
function feel(kind: "none" | "tick" | "whole") {
  if (kind === "tick") void Haptics.selectionAsync().catch(() => undefined);
  if (kind === "whole")
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
}

const nothing = () => undefined;

/**
 * The slider behind `StarsInput`: what a tap, a slide and a nudge do, the haptics and the two springs. The score it
 * works from is the last one sent, not the last one drawn (`SentScore`), so a quick second move sees the first.
 * Positions are taken on the still row around the stars, never on the stars that spring, so a spring does not
 * move where a finger lands.
 */
class StarSlider {
  readonly follow = new Animated.Value(0);
  readonly pop = new Animated.Value(1);
  private readonly score: SentScore;
  private onChange: (score: number | null) => void = nothing;
  private hold: (held: boolean) => void = nothing;
  private reduced = false;
  private reach = ROW - NUMBER;
  private numberWidth = NUMBER;
  private before: number | null = null;

  constructor(score: number | null) {
    this.score = new SentScore(score);
  }

  update(
    score: number | null,
    onChange: (score: number | null) => void,
    reduced: boolean,
    hold: (held: boolean) => void,
  ) {
    this.score.rendered(score);
    this.onChange = onChange;
    this.reduced = reduced;
    this.hold = hold;
  }

  /**
   * How far the number may follow the finger: to the end of the stars, and never under the − and + (at large text
   * sizes they go to a line of their own, and the number has the whole width).
   */
  measure(rowWidth: number, numberWidth: number) {
    const besideNudges = numberWidth + NUDGES + space.md <= rowWidth;
    const room = rowWidth - numberWidth - (besideNudges ? NUDGES + space.md : 0);
    this.numberWidth = numberWidth;
    this.reach = Math.max(0, Math.min(ROW - numberWidth, room));
  }

  /** `quiet`: no haptics, for VoiceOver, which says the new value itself. */
  emit(next: number | null, quiet = false) {
    const before = this.score.shown;
    if (!this.score.send(next)) return;
    if (!quiet) feel(starFeel(before, next));
    this.onChange(next);
  }

  nudge(direction: 1 | -1, by: "half" | "tenth" = "tenth", quiet = false) {
    this.emit(stepStars(this.score.shown, direction, by), quiet);
    this.settle(!quiet);
  }

  tap(x: number) {
    this.emit(tapStar(this.score.shown, starAtX(x, STAR)));
    this.settle(true);
  }

  slideStart(x: number) {
    this.before = this.score.shown;
    this.hold(true);
    this.move(x);
  }

  slideMove(x: number) {
    this.move(x);
  }

  /** The finger let go (`canceled` false) or something else took the touch: back to what it was, as on the web. */
  slideEnd(x: number, canceled: boolean) {
    if (!canceled) this.move(x);
    this.emit(slideEnd(this.before, this.score.shown, canceled), canceled);
    this.settle(!canceled);
  }

  /** Every touch ends here, a slide or not: the sheet may scroll and close again. */
  release() {
    this.hold(false);
  }

  private settle(spring: boolean) {
    if (this.reduced) {
      this.follow.setValue(0);
      return;
    }
    Animated.spring(this.follow, { toValue: 0, useNativeDriver: true, speed: 14 }).start();
    if (!spring) return;
    this.pop.setValue(1.06);
    Animated.spring(this.pop, {
      toValue: 1,
      useNativeDriver: true,
      friction: 4,
      tension: 180,
    }).start();
  }

  private move(x: number) {
    if (!this.reduced)
      this.follow.setValue(Math.max(0, Math.min(this.reach, x - this.numberWidth / 2)));
    this.emit(scoreAtX(x, STAR));
  }
}

/**
 * Setting stars to a tenth, as the web's StarsInput (apps/web/src/ui/stars.tsx), made for a thumb: slide sideways
 * across the stars and they fill as you go, with the number above them following the finger and a light tick on
 * every tenth (a firmer one on a whole star); let go and the stars settle with a small spring. A touch becomes a
 * slide only after SLIDE_START points mostly sideways (forms.ts); one that goes up or down first is the
 * sheet's scroll and sets nothing, and while a slide lasts the sheet neither scrolls nor closes (`useSheetHold`). A
 * tap gives that many whole stars (tap the full star again for half a star less, never below one star); − and +
 * move a tenth. For VoiceOver it is one adjustable element: a swipe up or down moves half a star, its actions "a
 * tenth more" and "a tenth less" a tenth, and a double tap changes nothing. Under Reduce Motion nothing springs and
 * the number stays in its place. `disabled` while the rating is being saved.
 */
export function StarsInput({
  score,
  onChange,
  disabled = false,
}: {
  score: number | null;
  onChange: (score: number | null) => void;
  disabled?: boolean;
}) {
  const styles = useStyles();
  const t = useTranslations("tasting");
  const tCellar = useTranslations("mobile.cellar");
  const number = useStarsNumber();
  const reduced = useReducedMotion();
  const hold = useSheetHold();
  const stars = score === null ? null : starsOf(score);
  const value = score === null ? tCellar("noStars") : t("rated", { stars: number.score(score) });

  // The slider is made once and lives as long as the control; it gets the newest props after each render.
  const [slider] = useState(() => new StarSlider(score));
  useEffect(() => {
    slider.update(score, onChange, reduced, hold);
  }, [slider, score, onChange, reduced, hold]);
  const [widths, setWidths] = useState({ row: 0, number: NUMBER });
  useEffect(() => {
    if (widths.row > 0) slider.measure(widths.row, widths.number);
  }, [slider, widths]);
  // A touch that ends in the middle of a slide still lets the sheet go.
  useEffect(() => () => hold(false), [hold]);

  const slide = usePanGesture({
    runOnJS: true,
    enabled: !disabled,
    maxPointers: 1,
    activeOffsetX: [-SLIDE_START, SLIDE_START],
    failOffsetY: [-SLIDE_SLANT, SLIDE_SLANT],
    onActivate: (event) => slider.slideStart(event.x),
    onUpdate: (event) => slider.slideMove(event.x),
    onDeactivate: (event) => slider.slideEnd(event.x, event.canceled),
    onFinalize: () => slider.release(),
  });
  const tap = useTapGesture({
    runOnJS: true,
    enabled: !disabled,
    maxDistance: SLIDE_START,
    onActivate: (event) => slider.tap(event.x),
  });
  const touch = useExclusiveGestures(slide, tap);

  const onAction = (event: AccessibilityActionEvent) => {
    if (disabled) return;
    const name = event.nativeEvent.actionName;
    if (name === "increment") slider.nudge(1, "half", true);
    if (name === "decrement") slider.nudge(-1, "half", true);
    if (name === "tenthMore") slider.nudge(1, "tenth", true);
    if (name === "tenthLess") slider.nudge(-1, "tenth", true);
  };
  const off = (direction: 1 | -1) =>
    disabled || (direction < 0 ? score === null : score !== null && score >= 10);

  return (
    <View style={styles.group}>
      <View
        onLayout={(e) => {
          const row = e.nativeEvent.layout.width;
          setWidths((w) => (w.row === row ? w : { ...w, row }));
        }}
        style={styles.between}
      >
        <Animated.View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          onLayout={(e) => {
            const width = Math.max(NUMBER, e.nativeEvent.layout.width);
            setWidths((w) => (w.number === width ? w : { ...w, number: width }));
          }}
          style={[styles.number, { transform: [{ translateX: slider.follow }] }]}
        >
          <Text style={styles.figures} tone={stars === null ? "ink3" : "ink"} variant="display">
            {stars === null ? "–" : number.stars(stars)}
          </Text>
          <Text tone="ink3" variant="small">
            / 5
          </Text>
        </Animated.View>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.nudges}
        >
          {([-1, 1] as const).map((direction) => (
            <Pressable
              disabled={off(direction)}
              key={direction}
              onPress={() => slider.nudge(direction)}
              style={({ pressed }) => [
                styles.nudge,
                pressed ? styles.nudgePressed : null,
                off(direction) ? styles.nudgeOff : null,
              ]}
            >
              <Icon
                color="ink"
                name={direction < 0 ? "minus" : "plus"}
                size={16}
                weight="semibold"
              />
            </Pressable>
          ))}
        </View>
      </View>
      <GestureDetector gesture={touch}>
        <View
          // Only the custom actions are named: every name given here is read in the rotor; VoiceOver's swipes come as
          // increment and decrement without one.
          accessibilityActions={[
            { name: "tenthMore", label: tCellar("tenthMore") },
            { name: "tenthLess", label: tCellar("tenthLess") },
          ]}
          accessibilityHint={tCellar("starsHint")}
          accessibilityLabel={t("ratingLabel")}
          accessibilityRole="adjustable"
          accessibilityState={{ disabled }}
          accessibilityValue={{ text: value }}
          accessible
          onAccessibilityAction={onAction}
          // A double tap would land in the middle of the stars as a tap (3 stars): taking it here changes nothing.
          onAccessibilityTap={() => undefined}
          style={[styles.slider, disabled ? styles.nudgeOff : null]}
        >
          <Animated.View
            pointerEvents="none"
            style={[styles.sliderStars, { transform: [{ scale: slider.pop }] }]}
          >
            {[0, 1, 2, 3, 4].map((i) => (
              <StarGlyph fill={(stars ?? 0) - i} key={i} size={STAR} />
            ))}
          </Animated.View>
        </View>
      </GestureDetector>
      {score !== null ? (
        <View style={styles.clear}>
          <Button
            disabled={disabled}
            kind="quiet"
            label={tCellar("noStars")}
            onPress={() => slider.emit(null)}
          />
        </View>
      ) : null}
    </View>
  );
}

// ---- Sections, facts, notices, fields ---------------------------------------------------------------

/** Label and value rows ("Region · Bordeaux"), read as one by VoiceOver. */
export function Facts({ rows }: { rows: readonly (readonly [string, string])[] }) {
  const styles = useStyles();
  return (
    <View>
      {rows.map(([label, value]) => (
        <View accessibilityLabel={`${label}: ${value}`} accessible key={label} style={styles.fact}>
          <Text style={styles.fill} tone="ink2" variant="small">
            {label}
          </Text>
          <Text style={styles.factValue}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  fill: { flex: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  group: { gap: space.sm },
  pillUnder: { alignSelf: "flex-start", borderRadius: radii.pill, backgroundColor: colors.surface },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs + 2,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radii.pill,
  },
  inline: { flexDirection: "row", alignItems: "center", gap: space.xs + 2 },
  starsTight: { flexDirection: "row", gap: 2 },
  starFill: { position: "absolute", left: 0, top: 0, bottom: 0, overflow: "hidden" },
  figures: { fontVariant: ["tabular-nums"] },
  number: { flexDirection: "row", alignItems: "baseline", gap: space.xs, minWidth: NUMBER },
  nudges: { flexDirection: "row", gap: space.sm },
  nudge: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: MIN_TOUCH / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.raised,
  },
  nudgePressed: { opacity: 0.7 },
  nudgeOff: { opacity: 0.4 },
  // the stars take the whole touch: 40-point stars with room above and below to make a 56-point strip
  slider: { alignSelf: "flex-start", paddingVertical: space.sm },
  sliderStars: { flexDirection: "row", gap: STAR_GAP },
  clear: { alignItems: "flex-start" },
  between: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
  },
  fact: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space.md,
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  factValue: { flexShrink: 1, textAlign: "right" },
}));
