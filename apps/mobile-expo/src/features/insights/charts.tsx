import { ringSegments, valueLineShape, windowAxis, type WineType } from "@cellr/domain";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import {
  GestureDetector,
  GestureHandlerRootView,
  useExclusiveGestures,
  usePanGesture,
  useTapGesture,
} from "react-native-gesture-handler";
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Stop } from "react-native-svg";
import { BottleTile, labelMark } from "../../ui/bottle";
import { tick } from "../../ui/feel";
import { Meter, MeterRow } from "../../ui/meter";
import { RollingNumber } from "../../ui/rolling-number";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, space } from "../../ui/tokens";
import { faded } from "../mine/mix";
import { monthRead, monthUnder, SLIDE_SLANT, SLIDE_START } from "./value-scrub";

/**
 * THE CHARTS OF INSIGHTS, as the web's (apps/web/src/features/stats/charts.tsx), drawn with react-native-svg and
 * plain views. What is drawn where comes from the domain (stats.ts), so both clients draw the same. For VoiceOver
 * every row and column is an element with its figures in words; a drawing is never the only source, and colour never
 * the only carrier.
 */

/** From this text size on, columns become rows: their small figures would no longer fit side by side. */
const LARGE_TYPE = 1.35;

// ---- Bars ------------------------------------------------------------------------------------------

/** Things with a count each, biggest first. */
export function BarList({
  rows,
  max: scale = 0,
}: {
  rows: readonly { key: string; label: string; count: number; colour?: string }[];
  /** The value a full bar stands for, when it is not simply the biggest row (stars out of 5). */
  max?: number;
}) {
  const styles = useStyles();
  const max = Math.max(1, scale, ...rows.map((r) => r.count));
  return (
    <View style={styles.list}>
      {rows.map((r) => (
        <MeterRow
          colour={r.colour}
          figure={String(r.count)}
          key={r.key}
          label={r.label}
          share={r.count / max}
          spoken={`${r.label}: ${r.count}`}
        />
      ))}
    </View>
  );
}

/** Amounts of money above full-width bars, so that the bars line up. */
export function StackedBars({
  rows,
}: {
  rows: readonly { key: string; label: string; value: number; text: string; colour?: string }[];
}) {
  const styles = useStyles();
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <View style={styles.list}>
      {rows.map((r) => (
        <View
          accessibilityLabel={`${r.label}: ${r.text}`}
          accessible
          key={r.key}
          style={styles.gap}
        >
          <View style={styles.between}>
            <Text tone="ink2" variant="small">
              {r.label}
            </Text>
            <Text serif variant="title">
              {r.text}
            </Text>
          </View>
          <View style={styles.meter}>
            <Meter colour={r.colour} share={r.value / max} />
          </View>
        </View>
      ))}
    </View>
  );
}

// ---- Columns ---------------------------------------------------------------------------------------

export interface Column {
  key: string;
  label: string;
  value: number;
  /** A part of the value, drawn in its own colour at the foot of the column. */
  part?: number;
  /** What VoiceOver reads. */
  text: string;
}

const COLUMN_HEIGHT = 120;

/** A year or a month each, side by side; `highlight` is the one that is "now". */
export function Columns({
  label,
  columns,
  highlight,
  partColour,
}: {
  label: string;
  columns: readonly Column[];
  highlight: number;
  partColour?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const max = Math.max(1, ...columns.map((c) => c.value));
  const soft = faded(colors.accent, 0.4);
  if (fontScale > LARGE_TYPE)
    return (
      <View accessibilityLabel={label} style={styles.list}>
        {columns.map((c) => (
          <MeterRow
            figure={String(c.value)}
            key={c.key}
            label={c.label}
            share={c.value / max}
            spoken={c.text}
          />
        ))}
      </View>
    );
  return (
    <View accessibilityLabel={label} style={styles.columns}>
      {columns.map((c, i) => {
        const on = i === highlight;
        const height = c.value === 0 ? 2 : Math.max(4, (c.value / max) * COLUMN_HEIGHT);
        return (
          <View accessibilityLabel={c.text} accessible key={c.key} style={styles.column}>
            <Text
              style={styles.tiny}
              tone={on ? "ink" : "ink2"}
              weight={on ? "semibold" : "regular"}
            >
              {c.value > 0 ? c.value : ""}
            </Text>
            <View
              style={[
                styles.columnBar,
                {
                  height,
                  backgroundColor:
                    c.value === 0
                      ? colors.hairline
                      : on && partColour === undefined
                        ? colors.accent
                        : soft,
                },
              ]}
            >
              {c.part ? (
                <View
                  style={{
                    height: (c.part / c.value) * height,
                    backgroundColor: partColour ?? colors.peak,
                  }}
                />
              ) : null}
            </View>
            <Text
              numberOfLines={1}
              style={styles.tiny}
              tone={on ? "ink" : "ink3"}
              weight={on ? "semibold" : "regular"}
            >
              {c.label}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

// ---- A ring ----------------------------------------------------------------------------------------

const RING_R = 54;
const RING_AROUND = 2 * Math.PI * RING_R;

/** A ring split by share with the total in the middle, and its legend: swatch, name, count and share. */
export function Donut({
  summary,
  unit,
  rows,
}: {
  /** The ring in one sentence, for VoiceOver ("What you have: Red 12, White 4"). */
  summary: string;
  /** What is counted, under the total ("bottles"). */
  unit: string;
  rows: readonly { key: string; label: string; count: number; share: string; colour: string }[];
}) {
  const styles = useStyles();
  const total = rows.reduce((sum, r) => sum + r.count, 0);
  const segments = ringSegments(
    rows.map((r) => r.count),
    RING_AROUND,
  );
  return (
    <View style={styles.donut}>
      <View accessibilityLabel={summary} accessibilityRole="image" accessible style={styles.ring}>
        <Svg height="100%" viewBox="0 0 140 140" width="100%">
          <G origin="70, 70" rotation={-90}>
            {rows.map((r, i) => {
              const { dash, rest, offset } = segments[i]!;
              return (
                <Circle
                  cx={70}
                  cy={70}
                  fill="none"
                  key={r.key}
                  r={RING_R}
                  stroke={r.colour}
                  strokeDasharray={[dash, rest]}
                  strokeDashoffset={offset}
                  strokeWidth={16}
                />
              );
            })}
          </G>
        </Svg>
        <View style={styles.ringMiddle}>
          <Text maxFontSizeMultiplier={1.2} variant="headline">
            {total}
          </Text>
          <Text maxFontSizeMultiplier={1.2} tone="ink2" variant="caption">
            {unit}
          </Text>
        </View>
      </View>
      <View style={styles.legend}>
        {rows.map((r) => (
          <View
            accessibilityLabel={`${r.label}: ${r.count}, ${r.share}`}
            accessible
            key={r.key}
            style={styles.legendRow}
          >
            <Swatch colour={r.colour} />
            <Text style={styles.name} variant="small">
              {r.label}
            </Text>
            <Text variant="small" weight="medium">
              {r.count}
            </Text>
            <Text style={styles.share} tone="ink2" variant="caption">
              {r.share}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** The small square of a legend. */
export function Swatch({ colour }: { colour: string }) {
  const styles = useStyles();
  return <View style={[styles.swatch, { backgroundColor: colour }]} />;
}

// ---- Drinking windows ------------------------------------------------------------------------------

export interface TimelineRow {
  key: string;
  name: string;
  /** "2016" or "NV". */
  vintage: string;
  type: WineType;
  producer: string;
  from: number;
  until: number;
  /** The wine's stage today: the word with its dot, and its colour for the bar. */
  phase: string;
  colour: string;
  /** "2024–2031". */
  range: string;
}

/** A window per wine on ONE shared year axis, with a tick for today. A row opens its wine. */
export function WindowTimeline({
  label,
  rows,
  now,
  todayLabel,
  hint,
  onOpen,
}: {
  label: string;
  rows: readonly TimelineRow[];
  /** Today as a fractional year (2026.78). */
  now: number;
  todayLabel: string;
  hint: string;
  onOpen: (vintageId: string) => void;
}) {
  const styles = useStyles();
  const { at, ticks } = windowAxis(rows, now);
  return (
    <View accessibilityLabel={label} style={styles.list}>
      {rows.map((r) => {
        const left = at(r.from);
        const width = Math.max(at(r.until + 1) - left, 1.5);
        return (
          <Pressable
            accessibilityHint={hint}
            accessibilityLabel={`${r.producer} ${r.name} ${r.vintage}, ${r.phase}, ${r.range}`}
            accessibilityRole="button"
            key={r.key}
            onPress={() => onOpen(r.key)}
            style={({ pressed }) => [styles.window, pressed ? styles.pressed : null]}
          >
            <BottleTile
              bottle={40}
              mark={labelMark(r.producer, r.name)}
              style={styles.windowTile}
              type={r.type}
            />
            <View style={styles.windowBody}>
              <View style={styles.windowHead}>
                <Text style={styles.name} variant="small">
                  {r.name}{" "}
                  <Text tone="ink3" variant="small">
                    {r.vintage}
                  </Text>
                </Text>
                <View style={styles.phase}>
                  <View style={[styles.dot, { backgroundColor: r.colour }]} />
                  <Text tone="ink2" variant="caption">
                    {r.phase}
                  </Text>
                </View>
              </View>
              <View style={styles.track}>
                <View
                  style={[
                    styles.windowBar,
                    { left: `${left}%`, width: `${width}%`, backgroundColor: r.colour },
                  ]}
                />
                <View style={[styles.today, { left: `${at(now)}%` }]} />
              </View>
              <Text tone="ink3" variant="caption">
                {r.range}
              </Text>
            </View>
          </Pressable>
        );
      })}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.axis}
      >
        <View style={styles.ticks}>
          {ticks.map((year) => (
            <Text
              key={year}
              maxFontSizeMultiplier={1.2}
              style={[
                styles.tick,
                { left: `${at(year)}%`, transform: [{ translateX: -(at(year) / 100) * TICK }] },
              ]}
              tone="ink3"
              variant="caption"
            >
              {year}
            </Text>
          ))}
        </View>
        <View style={styles.phase}>
          <View style={styles.todayKey} />
          <Text tone="ink2" variant="caption">
            {todayLabel}
          </Text>
        </View>
      </View>
    </View>
  );
}

/** The width kept for a year under the axis, so that the last one ends at the edge. */
const TICK = 34;

// ---- A value over time -----------------------------------------------------------------------------

const LINE_HEIGHT = 144;
/** Room around the line, so that the ring under a finger is whole at both ends. */
const LINE_PAD = 12;

/**
 * The value month by month: a calm area under a line, with the first and last month and the lowest and highest
 * amount written out. Where no value is known the line stops and goes on after it: no zero, and no line across. Above it stands the month that is read, the latest at first: a finger that slides over the chart
 * (or taps it) reads the month under it, with a light tick for each one, and the amount rolls along. A touch that goes
 * up or down is the page's scroll. A month of which no value is known says so in words. For VoiceOver one adjustable element: swiping up or down walks through the months,
 * the dot going along.
 */
export function ValueLine({
  label,
  hint,
  points,
  low,
  high,
}: {
  label: string;
  hint: string;
  /** Each month by its `key` ("2026-10"); `text` is its amount, or, when it is not `known`, that it is not. */
  points: readonly { key: string; month: string; cents: number; text: string; known: boolean }[];
  low: string;
  high: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  // by its month, not by its place: the numbers may be read again when a new month has begun
  const [chosen, setChosen] = useState<string | null>(null);
  const last = points.length - 1;
  const index = monthRead(points, chosen);
  const shape = valueLineShape(
    points.map((p) => (p.known ? p.cents : null)),
    { width: Math.max(1, width), height: LINE_HEIGHT, pad: LINE_PAD },
  );
  const dot = shape.points[index];
  const point = points[index];
  // the month that is read, for a finger that goes faster than the page draws: one tick for each
  const read = useRef(index);
  useLayoutEffect(() => {
    read.current = index;
  }, [index]);
  const [held, setHeld] = useState(false);
  const to = (x: number) => {
    const month = width > 0 ? monthUnder(shape.points, x, read.current) : null;
    if (month === null) return;
    read.current = month;
    tick();
    setChosen(points[month]!.key);
  };
  const slide = usePanGesture({
    runOnJS: true,
    maxPointers: 1,
    activeOffsetX: [-SLIDE_START, SLIDE_START],
    failOffsetY: [-SLIDE_SLANT, SLIDE_SLANT],
    onActivate: (event) => {
      setHeld(true);
      to(event.x);
    },
    onUpdate: (event) => to(event.x),
    onFinalize: () => setHeld(false),
  });
  const tap = useTapGesture({ runOnJS: true, onActivate: (event) => to(event.x) });
  const touch = useExclusiveGestures(slide, tap);
  if (!point) return null;
  return (
    <View
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      accessibilityHint={hint}
      accessibilityLabel={label}
      accessibilityRole="adjustable"
      accessibilityValue={{ text: `${point.month}: ${point.text}` }}
      accessible
      onAccessibilityAction={({ nativeEvent }) => {
        const next = index + (nativeEvent.actionName === "increment" ? 1 : -1);
        setChosen(points[Math.max(0, Math.min(last, next))]!.key);
      }}
      style={styles.gap}
    >
      <View>
        {point.known ? (
          <RollingNumber text={point.text} variant="headline" />
        ) : (
          <Text variant="headline">{point.text}</Text>
        )}
        <Text tone="ink2" variant="caption">
          {point.month}
        </Text>
      </View>
      <GestureHandlerRootView style={styles.touch}>
        <GestureDetector gesture={touch}>
          <View
            collapsable={false}
            onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
            style={{ height: LINE_HEIGHT }}
          >
            {width > 0 && dot ? (
              <Svg height={LINE_HEIGHT} width={width}>
                <Defs>
                  <LinearGradient id="value-area" x1="0" x2="0" y1="0" y2="1">
                    <Stop offset="0" stopColor={colors.accent} stopOpacity={0.28} />
                    <Stop offset="1" stopColor={colors.accent} stopOpacity={0} />
                  </LinearGradient>
                </Defs>
                <Path d={shape.area} fill="url(#value-area)" />
                <Path
                  d={shape.line}
                  fill="none"
                  stroke={colors.accentFg}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2.25}
                />
                {shape.alone.map(({ x, y }) => (
                  <Circle cx={x} cy={y} fill={colors.accentFg} key={x} r={2.25} />
                ))}
                {held || dot.y === null ? (
                  <>
                    <Line
                      stroke={colors.ink}
                      strokeOpacity={0.4}
                      x1={dot.x}
                      x2={dot.x}
                      y1={0}
                      y2={LINE_HEIGHT}
                    />
                    {dot.y === null ? null : (
                      <Circle
                        cx={dot.x}
                        cy={dot.y}
                        fill={colors.accentFg}
                        fillOpacity={0.2}
                        r={LINE_PAD}
                      />
                    )}
                  </>
                ) : null}
                {dot.y === null ? null : (
                  <Circle cx={dot.x} cy={dot.y} fill={colors.accentFg} r={held ? 6 : 3.5} />
                )}
              </Svg>
            ) : null}
          </View>
        </GestureDetector>
      </GestureHandlerRootView>
      <View style={styles.between}>
        <Text tone="ink3" variant="caption">
          {points[0]!.month}
        </Text>
        <Text tone="ink3" variant="caption">
          {low} – {high}
        </Text>
        <Text tone="ink3" variant="caption">
          {points[last]!.month}
        </Text>
      </View>
    </View>
  );
}

/** A quiet line of legend: a swatch and what it stands for. */
export function LegendItem({ colour, children }: { colour: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View accessible style={styles.phase}>
      <Swatch colour={colour} />
      <Text tone="ink2" variant="caption">
        {children}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  list: { gap: space.md },
  gap: { gap: space.sm },
  touch: { flex: 0 },
  meter: { flexDirection: "row" },
  between: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: space.sm,
  },
  name: { flexGrow: 1, flexShrink: 1 },
  columns: { flexDirection: "row", alignItems: "flex-end", gap: space.xs },
  column: { flex: 1, minWidth: 0, alignItems: "center", gap: space.xs },
  columnBar: {
    alignSelf: "stretch",
    justifyContent: "flex-end",
    overflow: "hidden",
    borderTopLeftRadius: 5,
    borderTopRightRadius: 5,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  tiny: { fontSize: 10, lineHeight: 13 },
  donut: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.lg },
  ring: { width: 128, height: 128 },
  ringMiddle: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  legend: { flexGrow: 1, flexShrink: 1, flexBasis: 150, gap: space.sm + 2 },
  legendRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  share: { minWidth: 34, textAlign: "right" },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  window: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  windowTile: { width: 36, height: 48, borderRadius: 10 },
  windowBody: { flex: 1, gap: 6 },
  windowHead: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: space.md,
  },
  phase: { flexDirection: "row", alignItems: "center", gap: 6 },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.raised },
  windowBar: { position: "absolute", top: 0, bottom: 0, borderRadius: 4 },
  today: {
    position: "absolute",
    top: -4,
    bottom: -4,
    width: 2,
    marginLeft: -1,
    borderRadius: 1,
    backgroundColor: colors.ink,
  },
  axis: { marginLeft: 48, gap: space.sm },
  ticks: { height: 20 },
  tick: { position: "absolute", top: 0, width: TICK },
  todayKey: { width: 2, height: 12, borderRadius: 1, backgroundColor: colors.ink },
  pressed: { opacity: 0.7 },
}));
