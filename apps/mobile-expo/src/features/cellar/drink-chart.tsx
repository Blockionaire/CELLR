import type { DrinkSummary } from "@cellr/domain";
import * as Haptics from "expo-haptics";
import { useId, useLayoutEffect, useState } from "react";
import { View, type AccessibilityActionEvent } from "react-native";
import {
  GestureDetector,
  useExclusiveGestures,
  usePanGesture,
  useTapGesture,
} from "react-native-gesture-handler";
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { useTranslations } from "use-intl";
import { useSheetHold } from "../../ui/sheet";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { radii, space } from "../../ui/tokens";
import { chartModel, keepYear, phaseForYear, YearScrub } from "./drink-chart-model";
import { usePhaseColours } from "./parts";

/** The plot's height in points (the web's `h-40`), and on the drinking window's own sheet (`h-56`). */
const PLOT = 160;
const PLOT_LARGE = 224;
/** How far a finger goes sideways before it moves through the years (a scroll begun on the chart stays a scroll). */
const SCRUB_START = 4;
const SCRUB_SLANT = 12;
/** How long a finger rests on the chart before its point is picked up to inspect, as on the web (ms). */
const LONG_PRESS = 450;

/**
 * A wine's life as a picture, the web's DrinkChart (apps/web/src/features/cellar/drink-chart.tsx): how good it is
 * over the years as a soft curve with its stretches tinted behind it (opening up, at its best, drink soon), today
 * marked on it, a dot where each bottle was opened, and the years under it. The same estimate as the words beside
 * it, drawn: never a promise. One image for VoiceOver, with the web's sentence; the legend says it in words too.
 *
 * With `explore` (the drinking window's sheet), a year is chosen on it, as on the web: a tap picks the year under the
 * finger, a sideways drag (or a finger resting on it, then moving) goes through the years, its year written above
 * the finger, with a light tick for each year passed. The chosen year has a line down to the axis and a ringed point that grows while the finger holds it.
 * For VoiceOver it is then an adjustable control: swipe up or down for the next or the previous year.
 */
export function DrinkChart({
  drink,
  year,
  opened,
  size = "page",
  explore,
}: {
  drink: DrinkSummary;
  year: number | null;
  opened: readonly { openedAt: string | null }[];
  size?: "page" | "large";
  explore?: { selected: number; onSelect: (year: number) => void; label: string } | undefined;
}) {
  const t = useTranslations("drink");
  const styles = useStyles();
  const { colors } = useTheme();
  const peakInk = usePhaseColours("peak").ink;
  const legendDots = {
    opening: usePhaseColours("developing").dot,
    best: usePhaseColours("peak").dot,
    ready: usePhaseColours("ready").dot,
  };
  const gradient = `curve${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [width, setWidth] = useState(0);
  const plot = size === "large" ? PLOT_LARGE : PLOT;
  const model = chartModel(drink, year, opened, Math.max(1, width), plot);
  const chosen = explore && model ? keepYear(explore.selected, model.pick) : null;
  // the drag and the lift hold the sheet each under its own name, so the one that loses never frees it while the
  // other goes on; each hold also goes when the chart unmounts mid-gesture (useSheetHold)
  const [holding, setHolding] = useState({ drag: false, lift: false });
  const holdDrag = useSheetHold();
  const holdLift = useSheetHold();
  const [scrub] = useState(() => new YearScrub(chosen ?? 0));
  useLayoutEffect(() => {
    if (chosen !== null) scrub.set(chosen);
  }, [chosen, scrub]);
  // `tick` false: the finger's own tick has just been given (picking the point up), so no second one with it
  const move = (px: number, tick = true) => {
    if (!explore || !model) return;
    const next = scrub.to(model.pick, px);
    if (next === null) return;
    if (tick) void Haptics.selectionAsync().catch(() => undefined);
    explore.onSelect(next);
  };
  const drag = usePanGesture({
    runOnJS: true,
    enabled: explore !== undefined,
    maxPointers: 1,
    activeOffsetX: [-SCRUB_START, SCRUB_START],
    failOffsetY: [-SCRUB_SLANT, SCRUB_SLANT],
    onActivate: (event) => {
      setHolding((was) => ({ ...was, drag: true }));
      holdDrag(true);
      move(event.x);
    },
    onUpdate: (event) => move(event.x),
    onFinalize: () => {
      setHolding((was) => ({ ...was, drag: false }));
      holdDrag(false);
    },
  });
  // resting on the chart picks the point up (a firmer tick), and the finger then moves it through the years
  const lift = usePanGesture({
    runOnJS: true,
    enabled: explore !== undefined,
    maxPointers: 1,
    activateAfterLongPress: LONG_PRESS,
    onActivate: (event) => {
      setHolding((was) => ({ ...was, lift: true }));
      holdLift(true);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      move(event.x, false);
    },
    onUpdate: (event) => move(event.x),
    onFinalize: () => {
      setHolding((was) => ({ ...was, lift: false }));
      holdLift(false);
    },
  });
  const tap = useTapGesture({
    runOnJS: true,
    enabled: explore !== undefined,
    onActivate: (event) => move(event.x),
  });
  const touch = useExclusiveGestures(drag, lift, tap);
  if (!model) return null;
  const tints = { opening: colors.ready, best: colors.peak, ready: colors.fading } as const;
  const opacity = { opening: 0.1, best: 0.15, ready: 0.1 } as const;
  const marks = opened.filter((o) => o.openedAt).length;
  const sentence = t("chartLabel", {
    from: model.from,
    until: model.until,
    bestFrom: model.bestFrom,
    bestUntil: model.bestUntil,
  });
  const point = chosen === null ? null : model.pick.pointOf(chosen);
  const phase = chosen === null ? null : (phaseForYear(drink, chosen) ?? "unknown");
  const step = (event: AccessibilityActionEvent) => {
    if (!explore || chosen === null) return;
    const by = event.nativeEvent.actionName === "increment" ? 1 : -1;
    const next = keepYear(chosen + by, model.pick);
    if (next !== chosen) explore.onSelect(next);
  };
  const drawing = (
    <View collapsable={false} style={{ height: plot }}>
      {width > 0 ? (
        <Svg height={plot} width={width}>
          <Defs>
            <LinearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <Stop offset="0" stopColor={colors.peak} stopOpacity={0.4} />
              <Stop offset="1" stopColor={colors.peak} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          {model.bands.map((band) => (
            <Rect
              fill={tints[band.kind]}
              fillOpacity={opacity[band.kind]}
              height={plot}
              key={band.kind}
              rx={band.kind === "best" ? 0 : 10}
              width={band.width}
              x={band.x}
              y={0}
            />
          ))}
          <Path d={model.area} fill={`url(#${gradient})`} />
          <Path
            d={model.line}
            fill="none"
            stroke={colors.peak}
            strokeLinecap="round"
            strokeOpacity={0.14}
            strokeWidth={8}
          />
          <Path
            d={model.line}
            fill="none"
            stroke={colors.peak}
            strokeLinecap="round"
            strokeWidth={2.5}
          />
          <Line
            stroke={colors.ink3}
            strokeOpacity={0.4}
            x1={(12 / 320) * width}
            x2={width - (12 / 320) * width}
            y1={model.base}
            y2={model.base}
          />
          <Line
            stroke={colors.accentFg}
            strokeDasharray="3 3"
            strokeWidth={1.25}
            x1={model.today.x}
            x2={model.today.x}
            y1={0}
            y2={model.base}
          />
          {model.marks.map((mark, i) => (
            <Circle
              cx={mark.x}
              cy={mark.y}
              fill={colors.surface}
              key={i}
              r={6}
              stroke={colors.ink}
              strokeWidth={2}
            />
          ))}
          <Circle
            cx={model.today.x}
            cy={model.today.y}
            fill={colors.accentFg}
            fillOpacity={0.2}
            r={12}
          />
          <Circle
            cx={model.today.x}
            cy={model.today.y}
            fill={colors.accentFg}
            r={7}
            stroke={colors.surface}
            strokeWidth={2}
          />
          {point ? (
            <>
              {/* the chosen year: a line down to the axis, its point ringed, larger while held */}
              <Line
                stroke={colors.ink}
                strokeOpacity={0.5}
                x1={point.x}
                x2={point.x}
                y1={0}
                y2={model.base}
              />
              <Circle
                cx={point.x}
                cy={point.y}
                fill={colors.ink}
                fillOpacity={0.15}
                r={holding.drag || holding.lift ? 20 : 14}
              />
              <Circle
                cx={point.x}
                cy={point.y}
                fill={colors.surface}
                r={6.5}
                stroke={colors.ink}
                strokeWidth={3}
              />
            </>
          ) : null}
        </Svg>
      ) : null}
      {model.peakLabel !== null && width > 0 ? (
        <View style={[styles.peak, { left: model.peakLabel - 60 }]}>
          <Text
            maxFontSizeMultiplier={1.4}
            style={[styles.center, { color: peakInk }]}
            variant="caption"
            weight="semibold"
          >
            {t("phase.peak")}
          </Text>
          <Text
            maxFontSizeMultiplier={1.4}
            style={[styles.center, { color: peakInk }]}
            variant="caption"
            weight="semibold"
          >
            {model.legend.best}
          </Text>
        </View>
      ) : null}
      {point && chosen !== null && width > 0 ? (
        // the chosen year, written above the finger and following it
        <View pointerEvents="none" style={[styles.chosen, { left: point.x - 32 }]}>
          <Text
            maxFontSizeMultiplier={1.4}
            style={styles.center}
            variant="caption"
            weight="semibold"
          >
            {String(chosen)}
          </Text>
        </View>
      ) : null}
    </View>
  );
  return (
    <View style={styles.figure}>
      <View
        accessibilityLabel={explore ? undefined : sentence}
        accessibilityRole={explore ? undefined : "image"}
        accessible={!explore}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      >
        <View style={styles.todayRow}>
          {width > 0 ? (
            <Text
              style={[styles.todayWord, { left: model.todayLabel * width - 40 }]}
              tone="accent"
              maxFontSizeMultiplier={1.4}
              variant="caption"
              weight="semibold"
            >
              {t("today")}
            </Text>
          ) : null}
        </View>
        {explore && chosen !== null ? (
          <GestureDetector gesture={touch}>
            <View
              accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
              accessibilityHint={sentence}
              accessibilityLabel={explore.label}
              accessibilityRole="adjustable"
              accessibilityValue={{
                min: model.pick.first,
                max: model.pick.last,
                now: chosen,
                text: `${chosen}: ${t(`phase.${phase ?? "unknown"}`)}`,
              }}
              accessible
              collapsable={false}
              onAccessibilityAction={step}
            >
              {drawing}
            </View>
          </GestureDetector>
        ) : (
          drawing
        )}
        <View style={styles.years}>
          {model.years.map((label) => (
            <Text
              key={label.label}
              maxFontSizeMultiplier={1.4}
              style={[styles.year, { left: label.x - 40 }]}
              tone="ink2"
              variant="caption"
            >
              {label.label}
            </Text>
          ))}
        </View>
      </View>
      <View style={styles.legend}>
        <Legend
          colour={legendDots.opening}
          label={t("phase.developing")}
          years={model.legend.opening}
        />
        <Legend colour={legendDots.best} label={t("phase.peak")} years={model.legend.best} />
        <Legend colour={legendDots.ready} label={t("phase.ready")} years={model.legend.ready} />
        {marks > 0 ? (
          <Text tone="ink2" variant="caption">
            {t("openedLegend", { count: marks })}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function Legend({ colour, label, years }: { colour: string; label: string; years: string }) {
  const styles = useStyles();
  return (
    <View style={styles.legendItem}>
      <View style={[styles.dot, { backgroundColor: colour }]} />
      <Text tone="ink2" variant="caption">
        {label} {years}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  figure: { gap: space.md, marginTop: space.sm },
  todayRow: { height: 24 },
  // centred over its point: an 80-point box, the word in its middle
  todayWord: { position: "absolute", width: 80, textAlign: "center", top: 0 },
  // the chosen year above its line, as a small raised label
  chosen: {
    position: "absolute",
    top: 2,
    width: 64,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  peak: { position: "absolute", top: "27%", width: 120 },
  center: { textAlign: "center" },
  years: { height: 20, marginTop: space.sm },
  year: { position: "absolute", width: 80, textAlign: "center" },
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: space.lg, rowGap: space.xs },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
}));
