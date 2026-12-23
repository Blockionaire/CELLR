import type { DrinkSummary } from "@cellr/domain";
import { useId, useState } from "react";
import { View } from "react-native";
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { useTranslations } from "use-intl";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { chartModel } from "./drink-chart-model";
import { usePhaseColours } from "./parts";

/** The plot's height in points (the web's `h-40`). */
const PLOT = 160;

/**
 * A wine's life as a picture, the web's DrinkChart (apps/web/src/features/cellar/drink-chart.tsx): how good it is
 * over the years as a soft curve with its stretches tinted behind it (opening up, at its best, drink soon), today
 * marked on it, a dot where each bottle was opened, and the years under it. The same estimate as the words beside
 * it, drawn: never a promise. One image for VoiceOver, with the web's sentence; the legend says it in words too.
 * Not taken over: exploring the years by dragging (the web's own screen for it is not in v1).
 */
export function DrinkChart({
  drink,
  year,
  opened,
}: {
  drink: DrinkSummary;
  year: number | null;
  opened: readonly { openedAt: string | null }[];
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
  const model = chartModel(drink, year, opened, Math.max(1, width), PLOT);
  if (!model) return null;
  const tints = { opening: colors.ready, best: colors.peak, ready: colors.fading } as const;
  const opacity = { opening: 0.1, best: 0.15, ready: 0.1 } as const;
  const marks = opened.filter((o) => o.openedAt).length;
  return (
    <View style={styles.figure}>
      <View
        accessibilityLabel={t("chartLabel", {
          from: model.from,
          until: model.until,
          bestFrom: model.bestFrom,
          bestUntil: model.bestUntil,
        })}
        accessibilityRole="image"
        accessible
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
        <View style={styles.plot}>
          {width > 0 ? (
            <Svg height={PLOT} width={width}>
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
                  height={PLOT}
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
        </View>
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

const useStyles = makeStyles(() => ({
  figure: { gap: space.md, marginTop: space.sm },
  todayRow: { height: 24 },
  // centred over its point: an 80-point box, the word in its middle
  todayWord: { position: "absolute", width: 80, textAlign: "center", top: 0 },
  plot: { height: PLOT },
  peak: { position: "absolute", top: "27%", width: 120 },
  center: { textAlign: "center" },
  years: { height: 20, marginTop: space.sm },
  year: { position: "absolute", width: 80, textAlign: "center" },
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: space.lg, rowGap: space.xs },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
}));
