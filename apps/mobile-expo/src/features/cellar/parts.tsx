import { PHASE_TONE, formatStars, starsOf, type DrinkPhase, type PhaseTone } from "@cellr/domain";
import * as Haptics from "expo-haptics";
import { useEffect, useState } from "react";
import {
  Animated,
  PanResponder,
  Pressable,
  View,
  type AccessibilityActionEvent,
} from "react-native";
import { useTranslations } from "use-intl";
import { Button } from "../../ui/button";
import { Icon } from "../../ui/icon";
import { useReducedMotion } from "../../ui/motion";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, radii, space, type Palette } from "../../ui/tokens";
import { errorText, type ErrorText } from "./errors";
import { scoreAtX, STAR_GAP, starAtX, starFeel, stepStars, tapStar } from "./forms";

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

/** "● At its best", as a pill. */
export function PhasePill({ phase }: { phase: DrinkPhase }) {
  const styles = useStyles();
  const t = useTranslations("drink");
  const colour = usePhaseColours(phase);
  return (
    <View style={[styles.pill, { backgroundColor: colour.bg }]}>
      <View style={[styles.dot, { backgroundColor: colour.dot }]} />
      <Text style={{ color: colour.ink }} variant="caption" weight="semibold">
        {t(`phase.${phase}`)}
      </Text>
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
 * label beside it says the number. `withNumber` writes the number after them ("4.2") where nothing else does.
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
          {formatStars(score)}
        </Text>
      ) : null}
    </View>
  );
}

/** The slider's stars, in points, and the reach of the number that follows the finger. */
const STAR = 40;
const ROW = STAR * 5 + STAR_GAP * 4;
const NUMBER = 72;

/** Haptics are a nicety: a phone without them (or the simulator) says nothing and nothing fails. */
function feel(kind: "none" | "tick" | "whole") {
  if (kind === "tick") void Haptics.selectionAsync().catch(() => undefined);
  if (kind === "whole")
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
}

/**
 * The slider behind `StarsInput`: the touch, the haptics and the two springs. `shown` is the score as last sent
 * out, not as last rendered, so a quick second move sees the first one.
 */
class StarSlider {
  readonly follow = new Animated.Value(0);
  readonly pop = new Animated.Value(1);
  private shown: number | null;
  private onChange: (score: number | null) => void = () => undefined;
  private reduced = false;
  private touch = { left: 0, x: 0, moved: false, from: null as number | null };

  constructor(score: number | null) {
    this.shown = score;
  }

  update(score: number | null, onChange: (score: number | null) => void, reduced: boolean) {
    this.shown = score;
    this.onChange = onChange;
    this.reduced = reduced;
  }

  emit(next: number | null) {
    const before = this.shown;
    if (next === before) return;
    this.shown = next;
    feel(starFeel(before, next));
    this.onChange(next);
  }

  nudge(direction: 1 | -1) {
    this.emit(stepStars(this.shown, direction, "tenth"));
    this.settle(true);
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
    if (!this.reduced) this.follow.setValue(Math.max(0, Math.min(ROW - NUMBER, x - NUMBER / 2)));
    this.emit(scoreAtX(x, STAR));
  }

  readonly responder = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    // Once the finger slides sideways the stars keep it: the sheet must not scroll or close under it.
    onPanResponderTerminationRequest: () => !this.touch.moved,
    onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: (event) => {
      // The stars inside take no touches, so the location is always within the row.
      this.touch = {
        left: event.nativeEvent.pageX - event.nativeEvent.locationX,
        x: event.nativeEvent.locationX,
        moved: false,
        from: this.shown,
      };
    },
    onPanResponderMove: (_event, state) => {
      if (!this.touch.moved && Math.abs(state.dx) < 4) return;
      this.touch.moved = true;
      this.move(state.moveX - this.touch.left);
    },
    onPanResponderRelease: (_event, state) => {
      if (this.touch.moved) this.move(state.moveX - this.touch.left);
      else this.emit(tapStar(this.touch.from, starAtX(this.touch.x, STAR)));
      this.settle(true);
    },
    onPanResponderTerminate: () => {
      // Something else took the touch (a scroll): back to what it was, as on the web.
      if (this.touch.moved) this.emit(this.touch.from);
      this.settle(false);
    },
  });
}

/**
 * Setting stars to a tenth, as the web's StarsInput (apps/web/src/ui/stars.tsx), made for a thumb: slide across the
 * stars and they fill as you go, with the number above them following the finger and a light tick on every tenth
 * (a firmer one on a whole star); let go and the stars settle with a small spring. A tap gives that many whole stars
 * (tap the full star again for half a star less); − and + move a tenth. For VoiceOver it is one adjustable element
 * that goes up and down in tenths. Under Reduce Motion nothing springs and the number stays in its place.
 */
export function StarsInput({
  score,
  onChange,
}: {
  score: number | null;
  onChange: (score: number | null) => void;
}) {
  const styles = useStyles();
  const t = useTranslations("tasting");
  const tCellar = useTranslations("mobile.cellar");
  const reduced = useReducedMotion();
  const stars = score === null ? null : starsOf(score);
  const value = score === null ? tCellar("noStars") : t("rated", { stars: formatStars(score) });

  // The slider is made once and lives as long as the control; it gets the newest props after each render.
  const [slider] = useState(() => new StarSlider(score));
  useEffect(() => {
    slider.update(score, onChange, reduced);
  }, [slider, score, onChange, reduced]);
  const onAction = (event: AccessibilityActionEvent) => {
    if (event.nativeEvent.actionName === "increment") slider.nudge(1);
    if (event.nativeEvent.actionName === "decrement") slider.nudge(-1);
  };

  return (
    <View style={styles.group}>
      <View style={styles.between}>
        <Animated.View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.number, { transform: [{ translateX: slider.follow }] }]}
        >
          <Text style={styles.figures} tone={stars === null ? "ink3" : "ink"} variant="display">
            {stars === null ? "–" : stars.toFixed(1)}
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
              disabled={direction < 0 ? score === null : score !== null && score >= 10}
              key={direction}
              onPress={() => slider.nudge(direction)}
              style={({ pressed }) => [
                styles.nudge,
                pressed ? styles.nudgePressed : null,
                (direction < 0 ? score === null : score !== null && score >= 10)
                  ? styles.nudgeOff
                  : null,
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
      <Animated.View
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        accessibilityHint={tCellar("starsHint")}
        accessibilityLabel={t("ratingLabel")}
        accessibilityRole="adjustable"
        accessibilityValue={{ text: value }}
        accessible
        onAccessibilityAction={onAction}
        style={[styles.slider, { transform: [{ scale: slider.pop }] }]}
        {...slider.responder.panHandlers}
      >
        <View pointerEvents="none" style={styles.sliderStars}>
          {[0, 1, 2, 3, 4].map((i) => (
            <StarGlyph fill={(stars ?? 0) - i} key={i} size={STAR} />
          ))}
        </View>
      </Animated.View>
      {score !== null ? (
        <View style={styles.clear}>
          <Button kind="quiet" label={tCellar("noStars")} onPress={() => slider.emit(null)} />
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
  dot: { width: 10, height: 10, borderRadius: 5 },
  group: { gap: space.sm },
  pill: {
    alignSelf: "flex-start",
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
