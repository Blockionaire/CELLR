import { PHASE_TONE, starsOf, type DrinkPhase, type PhaseTone, type WineType } from "@cellr/domain";
import * as Haptics from "expo-haptics";
import { useEffect, useState } from "react";
import {
  Animated,
  Easing,
  Pressable,
  useWindowDimensions,
  View,
  type AccessibilityActionEvent,
} from "react-native";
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
import { MIN_TOUCH, radii, space, spacing, type Palette } from "../../ui/tokens";
import {
  Calm,
  corkChange,
  fillWidth,
  FULL,
  starRow,
  surfaceAtRest,
  surfaceOf,
  type StarRow,
} from "./bottle-fill";
import { errorText, type ErrorText } from "./errors";
import {
  BOTTLE_SLIDE_START,
  scoreAtX,
  SentScore,
  SLIDE_SLANT,
  SLIDE_START,
  slideEnd,
  starAtX,
  starFeel,
  stepStars,
  tapStar,
} from "./forms";
import { RatingBottle, type BottleMotion } from "./rating-bottle";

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

/** The narrowest the number above the stars is, and the room the − and + take. */
const NUMBER = 72;
const NUDGES = MIN_TOUCH * 2 + space.sm;

/** Haptics are a nicety: a phone without them (or the simulator) says nothing and nothing fails. */
function feel(kind: "none" | "tick" | "whole" | "cork") {
  if (kind === "tick") void Haptics.selectionAsync().catch(() => undefined);
  if (kind === "whole")
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
  // the cork popping at five stars: the firmest of the three
  if (kind === "cork")
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
}

const nothing = () => undefined;

/**
 * The slider behind `StarsInput`: what a tap, a slide and a nudge do, the haptics and the two springs. The score it
 * works from is the last one sent, not the last one drawn (`SentScore`), so a quick second move sees the first.
 * Positions are taken on the still row around the stars, never on the stars that spring, so a spring does not
 * move where a finger lands.
 */
class StarSlider implements BottleMotion {
  readonly follow = new Animated.Value(0);
  readonly pop = new Animated.Value(1);
  // the rating bottle (rating-bottle.tsx): how far the wine reaches, its surface, the surface's wave and the cork
  readonly fill: Animated.Value;
  readonly surface = new Animated.Value(surfaceAtRest(false));
  readonly drift = new Animated.Value(0);
  readonly cork: Animated.Value;
  private sliding = false;
  private waving: Animated.CompositeAnimation | null = null;
  /** Which coming to rest may stop the wave (bottle-fill.ts `Calm`). */
  private readonly calm = new Calm();
  /** The score the bottle shows, its wine and its cork. */
  private drawn: number | null;
  private readonly score: SentScore;
  private onChange: (score: number | null) => void = nothing;
  private hold: (held: boolean) => void = nothing;
  private reduced = false;
  /** The stars' size and spacing, across the sheet's width (bottle-fill.ts `starRow`). */
  private row: StarRow;
  private reach = 0;
  private numberWidth = NUMBER;
  private before: number | null = null;

  /** `rowWidth`: the room for the stars as far as it is known before the first layout. */
  constructor(score: number | null, rowWidth: number) {
    this.score = new SentScore(score);
    this.drawn = score;
    this.row = starRow(rowWidth);
    this.fill = new Animated.Value(this.fillOf(score));
    this.cork = new Animated.Value(score !== null && score >= FULL ? 1 : 0);
  }

  update(
    score: number | null,
    onChange: (score: number | null) => void,
    reduced: boolean,
    hold: (held: boolean) => void,
  ) {
    this.score.rendered(score);
    this.onChange = onChange;
    if (reduced && !this.reduced) {
      // Reduce Motion came on: no wave, a straight, still surface and the cork in
      this.calm.end();
      this.stopWave();
      this.surface.setValue(surfaceAtRest(true));
      this.cork.setValue(0);
    }
    this.reduced = reduced;
    this.hold = hold;
    // a score set from outside (a failed save put back, a newer one loaded): the wine and the cork go there too
    if (!this.sliding && this.score.shown !== this.drawn) this.draw(this.score.shown);
  }

  /** The control went away: nothing keeps moving. */
  stop() {
    this.calm.end();
    this.stopWave();
  }

  /**
   * How far the number may follow the finger: to the end of the stars, and never under the − and + (at large text
   * sizes they go to a line of their own, and the number has the whole width).
   */
  measure(rowWidth: number, numberWidth: number) {
    const besideNudges = numberWidth + NUDGES + space.md <= rowWidth;
    const room = rowWidth - numberWidth - (besideNudges ? NUDGES + space.md : 0);
    this.numberWidth = numberWidth;
    this.row = starRow(rowWidth);
    this.reach = Math.max(0, Math.min(this.row.width - numberWidth, room));
    if (!this.sliding) this.fill.setValue(this.fillOf(this.score.shown));
  }

  /** `quiet`: no haptics, for VoiceOver, which says the new value itself. */
  emit(next: number | null, quiet = false) {
    const before = this.score.shown;
    if (!this.score.send(next)) return;
    const cork = corkChange(before, next, this.reduced);
    if (!quiet) feel(cork === "out" ? "cork" : starFeel(before, next));
    this.draw(next);
    this.onChange(next);
  }

  /** The bottle shows `score`: the cork comes out or goes in as it changes, and the wine goes there. */
  private draw(score: number | null) {
    const cork = corkChange(this.drawn, score, this.reduced);
    if (cork) this.popCork(cork === "out");
    this.drawn = score;
    // while a finger slides, the wine follows the finger itself (move)
    if (!this.sliding) this.fillTo(score);
  }

  nudge(direction: 1 | -1, by: "half" | "tenth" = "tenth", quiet = false) {
    this.emit(stepStars(this.score.shown, direction, by), quiet);
    this.settle(!quiet);
  }

  tap(x: number) {
    this.emit(tapStar(this.score.shown, starAtX(x, this.row.size, this.row.gap)));
    this.settle(true);
  }

  slideStart(x: number) {
    this.before = this.score.shown;
    this.hold(true);
    this.sliding = true;
    this.startWave();
    this.move(x, 0);
  }

  slideMove(x: number, velocity: number) {
    this.move(x, velocity);
  }

  /** The finger let go (`canceled` false) or something else took the touch: back to what it was, as on the web. */
  slideEnd(x: number, canceled: boolean) {
    if (!canceled) this.move(x, 0);
    this.sliding = false;
    this.emit(slideEnd(this.before, this.score.shown, canceled), canceled);
    this.fillTo(this.score.shown);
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
    this.rest();
    if (!spring) return;
    this.pop.setValue(1.06);
    Animated.spring(this.pop, {
      toValue: 1,
      useNativeDriver: true,
      friction: 4,
      tension: 180,
    }).start();
  }

  /**
   * The wine's surface rocks a little (from `kick`, when given) and comes to rest, then its wave stops. Whatever cuts
   * the spring short, the newest rest still stops the wave, and an older one never does (Calm).
   */
  private rest(kick?: number) {
    if (this.reduced) return;
    const turn = this.calm.begin();
    if (kick !== undefined) this.surface.setValue(kick);
    this.startWave();
    Animated.spring(this.surface, {
      toValue: surfaceAtRest(false),
      useNativeDriver: true,
      friction: 3,
      tension: 50,
    }).start(() => {
      if (this.calm.stops(turn, this.sliding)) this.stopWave();
    });
  }

  private move(x: number, velocity: number) {
    this.emit(scoreAtX(x, this.row.size, this.row.gap));
    if (this.reduced) {
      // under Reduce Motion the wine steps with the score, its surface straight
      this.fill.setValue(this.fillOf(this.score.shown));
      return;
    }
    this.follow.setValue(Math.max(0, Math.min(this.reach, x - this.numberWidth / 2)));
    // the wine under the finger, never below one star (the lowest score) nor out of the bottle
    this.fill.setValue(Math.max(this.fillOf(2), Math.min(this.row.width, x)));
    this.surface.setValue(surfaceOf(velocity, false));
  }

  /** The wine goes to where the score says: at once under Reduce Motion, with a short glide otherwise. */
  private fillTo(score: number | null) {
    const toValue = this.fillOf(score);
    if (this.reduced) {
      this.fill.setValue(toValue);
      return;
    }
    Animated.spring(this.fill, {
      toValue,
      useNativeDriver: true,
      speed: 16,
      bounciness: 3,
    }).start();
    if (!this.sliding) this.rest(surfaceOf(600, false));
  }

  /** How far the wine reaches for a score, on the row as it is now. */
  private fillOf(score: number | null) {
    return fillWidth(score, this.row.size, this.row.gap);
  }

  /** Out in an arc, up and over (rating-bottle.tsx draws the arc); back in with a short spring. */
  private popCork(out: boolean) {
    if (out)
      Animated.timing(this.cork, {
        toValue: 1,
        duration: 620,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    else
      Animated.spring(this.cork, {
        toValue: 0,
        useNativeDriver: true,
        friction: 8,
        tension: 90,
      }).start();
  }

  private startWave() {
    if (this.reduced || this.waving) return;
    this.drift.setValue(0);
    this.waving = Animated.loop(
      Animated.timing(this.drift, {
        toValue: 1,
        duration: 900,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    this.waving.start();
  }

  private stopWave() {
    this.waving?.stop();
    this.waving = null;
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
 *
 * With the wine's `type`, a bottle lies on its side above the stars and fills as they do (rating-bottle.tsx): the
 * wine follows the finger, its surface swings with the finger's speed and settles when it lets go, sparkling wine
 * has bubbles, and at five stars the cork pops with a firmer tap and lands on the neck. The bottle can be slid too, but
 * only once a touch on it is clearly sideways (BOTTLE_SLIDE_START), and a tap on it sets nothing: a scroll begun there
 * never changes a score. Under Reduce Motion the wine steps with the score, its surface straight with a line along
 * it, without bubbles, and the cork stays in.
 */
export function StarsInput({
  score,
  onChange,
  disabled = false,
  type,
}: {
  score: number | null;
  onChange: (score: number | null) => void;
  disabled?: boolean;
  /** The wine's kind, for the rating bottle; without it, the stars alone. */
  type?: WineType | undefined;
}) {
  const styles = useStyles();
  const t = useTranslations("tasting");
  const tCellar = useTranslations("mobile.cellar");
  const number = useStarsNumber();
  const reduced = useReducedMotion();
  const hold = useSheetHold();
  const stars = score === null ? null : starsOf(score);
  const value = score === null ? tCellar("noStars") : t("rated", { stars: number.score(score) });

  // Before the first layout the row is the screen less the sheet's margins, so nothing jumps when it is measured.
  const screen = useWindowDimensions().width;
  const estimate = Math.max(0, screen - spacing.gutter * 2);
  // The slider is made once and lives as long as the control; it gets the newest props after each render.
  const [slider] = useState(() => new StarSlider(score, estimate));
  useEffect(() => {
    slider.update(score, onChange, reduced, hold);
  }, [slider, score, onChange, reduced, hold]);
  const [widths, setWidths] = useState(() => ({ row: estimate, number: NUMBER }));
  const row = starRow(widths.row);
  useEffect(() => {
    if (widths.row > 0) slider.measure(widths.row, widths.number);
  }, [slider, widths]);
  // A touch that ends in the middle of a slide still lets the sheet go.
  useEffect(() => () => hold(false), [hold]);
  useEffect(() => () => slider.stop(), [slider]);

  const slide = usePanGesture({
    runOnJS: true,
    enabled: !disabled,
    maxPointers: 1,
    activeOffsetX: [-SLIDE_START, SLIDE_START],
    failOffsetY: [-SLIDE_SLANT, SLIDE_SLANT],
    onActivate: (event) => slider.slideStart(event.x),
    onUpdate: (event) => slider.slideMove(event.x, event.velocityX),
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
  // On the bottle a touch only slides, and only once it is clearly sideways: a tap there or a scroll begun there sets
  // nothing.
  const bottleSlide = usePanGesture({
    runOnJS: true,
    enabled: !disabled,
    maxPointers: 1,
    activeOffsetX: [-BOTTLE_SLIDE_START, BOTTLE_SLIDE_START],
    failOffsetY: [-SLIDE_SLANT, SLIDE_SLANT],
    onActivate: (event) => slider.slideStart(event.x),
    onUpdate: (event) => slider.slideMove(event.x, event.velocityX),
    onDeactivate: (event) => slider.slideEnd(event.x, event.canceled),
    onFinalize: () => slider.release(),
  });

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
        {type ? (
          <GestureDetector gesture={bottleSlide}>
            <View collapsable={false}>
              <RatingBottle
                motion={slider}
                rated={score !== null}
                reduced={reduced}
                type={type}
                width={row.width}
              />
            </View>
          </GestureDetector>
        ) : null}
        {/* a tap sets stars only here, on the stars' own row */}
        <GestureDetector gesture={touch}>
          <View collapsable={false} style={styles.starsTouch}>
            <Animated.View
              pointerEvents="none"
              style={[styles.sliderStars, { gap: row.gap, transform: [{ scale: slider.pop }] }]}
            >
              {[0, 1, 2, 3, 4].map((i) => (
                <StarGlyph fill={(stars ?? 0) - i} key={i} size={row.size} />
              ))}
            </Animated.View>
          </View>
        </GestureDetector>
      </View>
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

/** Label and value rows ("Region · Bordeaux"), read as one by VoiceOver; a third text is read instead of the value. */
export function Facts({
  rows,
}: {
  rows: readonly (readonly [label: string, value: string, spoken?: string])[];
}) {
  const styles = useStyles();
  return (
    <View>
      {rows.map(([label, value, spoken = value]) => (
        <View accessibilityLabel={`${label}: ${spoken}`} accessible key={label} style={styles.fact}>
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
  slider: { alignSelf: "flex-start", paddingVertical: space.sm, gap: space.md },
  sliderStars: { flexDirection: "row" },
  starsTouch: { minHeight: MIN_TOUCH, justifyContent: "center" },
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
