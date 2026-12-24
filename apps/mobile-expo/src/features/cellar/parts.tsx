import { PHASE_TONE, formatStars, type DrinkPhase, type PhaseTone } from "@cellr/domain";
import { Pressable, View, type AccessibilityActionEvent } from "react-native";
import { useTranslations } from "use-intl";
import { Button } from "../../ui/button";
import { Icon } from "../../ui/icon";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, radii, space, type Palette } from "../../ui/tokens";
import { errorText, type ErrorText } from "./errors";
import { stepStars, tapStar } from "./forms";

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

/** Stars for a score (1..10, half stars): full, half or empty. Decorative: the label says the number. */
export function Stars({ score, size = 16 }: { score: number; size?: number }) {
  const styles = useStyles();
  const stars = score / 2;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.inline}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <Icon
          color="accentFg"
          key={n}
          name={stars >= n ? "star.fill" : stars >= n - 0.5 ? "star.leadinghalf.filled" : "star"}
          size={size}
        />
      ))}
    </View>
  );
}

/**
 * Setting stars: five targets of 44 points (tap a star; tap it again for half a star), and for VoiceOver one
 * adjustable element that goes up and down in half stars.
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
  const stars = score === null ? 0 : score / 2;
  const value = score === null ? tCellar("noStars") : t("rated", { stars: formatStars(score) });
  const onAction = (event: AccessibilityActionEvent) => {
    if (event.nativeEvent.actionName === "increment") onChange(stepStars(score, 1));
    if (event.nativeEvent.actionName === "decrement") onChange(stepStars(score, -1));
  };
  return (
    <View style={styles.group}>
      <View
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        accessibilityHint={tCellar("starsHint")}
        accessibilityLabel={t("ratingLabel")}
        accessibilityRole="adjustable"
        accessibilityValue={{ text: value }}
        accessible
        onAccessibilityAction={onAction}
        style={styles.starsRow}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable
            hitSlop={2}
            key={n}
            onPress={() => onChange(tapStar(score, n))}
            style={styles.starTarget}
          >
            <Icon
              color="accentFg"
              name={
                stars >= n ? "star.fill" : stars >= n - 0.5 ? "star.leadinghalf.filled" : "star"
              }
              size={32}
            />
          </Pressable>
        ))}
      </View>
      <View style={styles.between}>
        <Text tone="ink2" variant="small">
          {value}
        </Text>
        {score !== null ? (
          <Button kind="quiet" label={tCellar("noStars")} onPress={() => onChange(null)} />
        ) : null}
      </View>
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
  starsRow: { flexDirection: "row", justifyContent: "center", gap: space.xs },
  starTarget: {
    minWidth: MIN_TOUCH + 8,
    minHeight: MIN_TOUCH + 8,
    alignItems: "center",
    justifyContent: "center",
  },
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
