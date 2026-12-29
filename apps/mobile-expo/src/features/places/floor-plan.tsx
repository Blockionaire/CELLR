import type { PlacedBottle, RackUnit } from "@cellr/domain";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef } from "react";
import { Animated, Image, Pressable, StyleSheet, View } from "react-native";
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  RadialGradient,
  Rect,
  Stop,
  Text as SvgText,
} from "react-native-svg";
import mark from "../../../assets/brand/logo-mark.png";
import { useLocaleChoice } from "../../i18n/provider";
import { Text } from "../../ui/text";
import { spotLabel, type Translate } from "./copy";
import { highlightKey, litCount, litOf, type Highlight, type PhaseOf } from "./floor-model";
import {
  frontDrawing,
  frontLayout,
  RING,
  RING_EDGE,
  spotCentre,
  TAP_CELL,
  type FrontDrawing,
  type FrontLayout,
  type Shape,
  type SpotFill,
} from "./front-model";
import { shelvesOf, type Cell } from "./model";
import { tempText, zoneWords, type Cooler } from "./templates";

export interface FloorPlanProps {
  unit: RackUnit;
  t: Translate;
  /** How wide the plan may be, in points. */
  width: number;
  highlight: Highlight;
  phaseOf: PhaseOf;
  /** Reduce Motion: what a highlight lights is ringed at once, without the pulse. */
  reduced: boolean;
  /** VoiceOver: the plan is one button that opens the place, which reads every spot. */
  screenReader: boolean;
  /** A tapped bottle: its wine. */
  onBottle: (bottle: PlacedBottle) => void;
  /** A bottle held: choose another spot for it. */
  onHold: (bottle: PlacedBottle) => void;
  /** A tapped empty spot: put a bottle in it (fill-spot-sheet.tsx). Absent: empty spots are only looked at. */
  onFree?: ((cell: Cell) => void) | undefined;
  /** The empty spot of this place whose sheet is open now: it is ringed in gold. Null: none. */
  asking?: { row: number; col: number } | null;
  /** The place itself, spot by spot (and for spots too small to tap). */
  onOpen: () => void;
  /** The wine cooler the place is built as on the website (templates.ts), or null: drawn as its kind. */
  cooler?: Cooler | null;
}

/** The CELLR mark's own proportion (assets/brand/logo-mark.png, the website's). */
const MARK_RATIO = 291 / 547;

/**
 * A PLACE SEEN STRAIGHT FROM THE FRONT, in the Cellar's racks view: the rack, cabinet, shelving, fridge or wall mount
 * in its own materials, and in each spot the round end of a bottle lying in it (its glass, its capsule in the wine's
 * colours, the CELLR mark pressed into the capsule where the spot is big enough) or an empty hollow waiting for one.
 * The drawing itself is front-model.ts. A highlight ("Ready now", a kind of wine) dims the rest to 22% and rings what
 * it lights in gold, which glows up once. A tapped bottle opens its wine, a held one is moved, an empty spot takes one,
 * and a pressed spot lights up under the finger; spots too small to tap open the place instead.
 *
 * Light: one SVG per place, drawn again only when the place or the highlight changes (no GL, so never a second 3D
 * context beside the 3D view), the glow on the native driver, nothing running between changes. Under Reduce Motion the
 * rings come at once. With VoiceOver the plan is one button with what it holds, which opens the place, where each spot
 * is read.
 */
export function FloorPlan({
  unit,
  t,
  width,
  highlight,
  phaseOf,
  reduced,
  screenReader,
  onBottle,
  onHold,
  onFree,
  asking = null,
  onOpen,
  cooler = null,
}: FloorPlanProps) {
  const { locale } = useLocaleChoice();
  const shelves = useMemo(() => shelvesOf(unit), [unit]);
  const layout = useMemo(
    () => frontLayout(unit.kind, unit.rows, unit.cols, width, cooler),
    [unit.kind, unit.rows, unit.cols, width, cooler],
  );
  const whole = screenReader || layout.size < TAP_CELL;
  const drawing = useMemo(() => {
    const spots: SpotFill[] = [];
    for (const cells of shelves)
      for (const cell of cells)
        spots.push({
          row: cell.row,
          col: cell.col,
          type: cell.bottle?.type ?? null,
          lit: cell.bottle ? litOf(cell.bottle, highlight, phaseOf) : null,
        });
    return frontDrawing(unit.kind, layout, spots, cooler);
  }, [shelves, highlight, phaseOf, unit.kind, layout, cooler]);

  // The newest handlers, behind callbacks that stay the same, so that a spot's press area is made again only when its
  // bottle changes (a highlight renders the page, and with it every plan).
  const latest = useRef({ onBottle, onHold, onFree });
  useLayoutEffect(() => {
    latest.current = { onBottle, onHold, onFree };
  });
  const tapBottle = useCallback((b: PlacedBottle) => latest.current.onBottle(b), []);
  const holdBottle = useCallback((b: PlacedBottle) => latest.current.onHold(b), []);
  const tapFree = useCallback((cell: Cell) => latest.current.onFree?.(cell), []);

  // The gold rings of what a highlight lights glow up once, for each new highlight: a new value for each, that starts
  // unseen (so the new rings never flash at full strength for a frame before the glow begins), or at once under
  // Reduce Motion.
  const key = highlightKey(highlight);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new value for each new highlight
  const glow = useMemo(() => new Animated.Value(reduced ? 1 : 0), [key, reduced]);
  useEffect(() => {
    if (key === null || reduced) return;
    const once = Animated.sequence([
      Animated.timing(glow, { toValue: 1, duration: 260, useNativeDriver: true }),
      Animated.timing(glow, { toValue: 0.45, duration: 220, useNativeDriver: true }),
      Animated.timing(glow, { toValue: 1, duration: 300, useNativeDriver: true }),
    ]);
    once.start();
    return () => once.stop();
  }, [key, reduced, glow]);

  const lit = litCount(unit, highlight, phaseOf);
  // a cooler's zones, in words: what its displays show, readable at any text size and by VoiceOver
  const zones = zoneWords(t, cooler ?? null, locale);
  const label = [
    t("mobile.places.floor.label", { unit: unit.label }),
    t("racks.unitMeta", { used: unit.used, capacity: unit.capacity, free: unit.free }),
    ...zones,
    highlight ? t("mobile.places.floor.lit", { count: lit }) : null,
  ]
    .filter(Boolean)
    .join(". ");

  const picture = (
    <View style={{ width: layout.width, height: layout.height }}>
      <FrontPicture drawing={drawing} locale={locale} />
      <Marks drawing={drawing} />
      {drawing.rings.length > 0 ? (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: glow }]}>
          <Rings drawing={drawing} />
        </Animated.View>
      ) : null}
      {whole
        ? null
        : shelves.map((cells) =>
            cells.map((cell) =>
              cell.bottle ? (
                <Spot
                  bottle={cell.bottle}
                  cell={cell}
                  key={`${cell.row}:${cell.col}`}
                  layout={layout}
                  onBottle={tapBottle}
                  onHold={holdBottle}
                  t={t}
                />
              ) : onFree ? (
                <FreeSpot
                  asked={asking?.row === cell.row && asking.col === cell.col}
                  col={cell.col}
                  key={`${cell.row}:${cell.col}`}
                  layout={layout}
                  onFree={tapFree}
                  row={cell.row}
                  t={t}
                />
              ) : null,
            ),
          )}
    </View>
  );

  return (
    <View style={styles.plan}>
      {whole ? (
        <Pressable
          accessibilityHint={t("mobile.places.openHint")}
          accessibilityLabel={label}
          accessibilityRole="button"
          onPress={onOpen}
          style={({ pressed }) => [styles.frame, pressed ? styles.pressed : null]}
        >
          {picture}
        </Pressable>
      ) : (
        <View style={styles.frame}>{picture}</View>
      )}
      {zones.length > 0 ? (
        <View
          accessibilityElementsHidden={screenReader}
          importantForAccessibility={screenReader ? "no-hide-descendants" : "auto"}
        >
          {zones.map((line) => (
            <Text key={line} tone="ink2" variant="small">
              {line}
            </Text>
          ))}
        </View>
      ) : null}
      {/* what a tap here does: a spot's wine, or (spots too small to tap) the place; VoiceOver has the button's hint */}
      <Text
        accessibilityElementsHidden={screenReader}
        importantForAccessibility={screenReader ? "no-hide-descendants" : "auto"}
        tone="ink3"
        variant="caption"
      >
        {whole ? t("mobile.places.floor.openPlanHint") : t("mobile.places.floor.tapHint")}
        {!whole && onFree && unit.free > 0 ? ` ${t("mobile.places.fill.tapHint")}` : null}
      </Text>
    </View>
  );
}

/** One SVG shape of the drawing, its gradients under this plan's own ids. */
function shapeOf(shape: Shape, i: number, ids: string) {
  const paint = (v: string) => v.replace("url(#", `url(#${ids}`);
  const common = {
    fill: shape.fill ? paint(shape.fill) : "none",
    opacity: shape.opacity ?? 1,
    // an outline only where the drawing has one
    ...(shape.stroke ? { stroke: paint(shape.stroke), strokeWidth: shape.strokeWidth ?? 1 } : {}),
  };
  if (shape.type === "rect")
    return (
      <Rect
        height={shape.h}
        key={i}
        rx={shape.rx ?? 0}
        width={shape.w}
        x={shape.x}
        y={shape.y}
        {...common}
      />
    );
  if (shape.type === "circle")
    return <Circle cx={shape.cx} cy={shape.cy} key={i} r={shape.r} {...common} />;
  return (
    <Line
      key={i}
      strokeLinecap="round"
      x1={shape.x1}
      x2={shape.x2}
      y1={shape.y1}
      y2={shape.y2}
      {...common}
    />
  );
}

const pct = (v: number) => `${v * 100}%`;

/**
 * The place and its bottles, as one SVG: drawn again only for a new drawing. Also the new-place preview's picture
 * (place-preview.tsx). Hidden from VoiceOver: whoever shows it says what it is.
 */
export const FrontPicture = memo(function FrontPicture({
  drawing,
  locale,
  scale = 1,
}: {
  drawing: FrontDrawing;
  locale: string;
  /** Drawn this much smaller (or larger), every part alike: the new-place preview fits its box this way. */
  scale?: number;
}) {
  const ids = `front${useId().replace(/[^a-zA-Z0-9]/g, "")}-`;
  return (
    <Svg
      accessibilityElementsHidden
      height={drawing.height * scale}
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      viewBox={`0 0 ${drawing.width} ${drawing.height}`}
      width={drawing.width * scale}
    >
      <Defs>
        {drawing.gradients.map((g) => {
          const stops = g.stops.map((s) => (
            <Stop
              key={s.offset}
              offset={s.offset}
              stopColor={s.color}
              stopOpacity={s.opacity ?? 1}
            />
          ));
          return g.type === "radial" ? (
            <RadialGradient
              cx={pct(g.cx)}
              cy={pct(g.cy)}
              fx={pct(g.fx)}
              fy={pct(g.fy)}
              id={`${ids}${g.id}`}
              key={g.id}
              r={pct(g.r)}
            >
              {stops}
            </RadialGradient>
          ) : (
            <LinearGradient
              id={`${ids}${g.id}`}
              key={g.id}
              x1={pct(g.x1)}
              x2={pct(g.x2)}
              y1={pct(g.y1)}
              y2={pct(g.y2)}
            >
              {stops}
            </LinearGradient>
          );
        })}
      </Defs>
      {drawing.shapes.map((shape, i) => shapeOf(shape, i, ids))}
      {/* a cooler's displays: the temperature each zone is set to, as its own display shows it */}
      {drawing.displays.map((d) => (
        <SvgText
          fill="#cfe9ff"
          fontSize={d.size}
          fontWeight="600"
          key={d.zone}
          textAnchor="middle"
          x={d.x}
          y={d.y + d.size * 0.36}
        >
          {d.tempC === null ? "–" : `${tempText(d.tempC, locale)}°`}
        </SvgText>
      ))}
    </Svg>
  );
});

/**
 * The CELLR mark pressed into each capsule big enough for it: the logo's own shape tinted twice, a dark edge a half
 * point down and to the right under a light face.
 */
const Marks = memo(function Marks({ drawing }: { drawing: FrontDrawing }) {
  if (drawing.marks.length === 0) return null;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
    >
      {drawing.marks.map((m) => {
        const w = m.h * MARK_RATIO;
        const at = { left: m.x - w / 2, top: m.y - m.h / 2, width: w, height: m.h };
        return [
          <Image
            key={`${m.x}:${m.y}:edge`}
            resizeMode="contain"
            source={mark}
            style={[
              styles.mark,
              at,
              {
                left: at.left + 0.5,
                top: at.top + 0.5,
                tintColor: m.shadow,
                opacity: 0.7 * m.opacity,
              },
            ]}
          />,
          <Image
            key={`${m.x}:${m.y}:face`}
            resizeMode="contain"
            source={mark}
            style={[styles.mark, at, { tintColor: m.face, opacity: m.opacity }]}
          />,
        ];
      })}
    </View>
  );
});

/** The gold rings round what a highlight lights: one fixed gold with a dark edge, clear on light wood and dark glass. */
const Rings = memo(function Rings({ drawing }: { drawing: FrontDrawing }) {
  return (
    <Svg height={drawing.height} width={drawing.width}>
      {drawing.rings.map((r) => [
        <Circle
          cx={r.x}
          cy={r.y}
          fill="none"
          key={`${r.x}:${r.y}:edge`}
          r={r.r}
          stroke={RING_EDGE}
          strokeWidth={4}
        />,
        <Circle
          cx={r.x}
          cy={r.y}
          fill="none"
          key={`${r.x}:${r.y}`}
          r={r.r}
          stroke={RING}
          strokeWidth={2}
        />,
      ])}
    </Svg>
  );
});

interface SpotProps {
  cell: Cell;
  bottle: PlacedBottle;
  layout: FrontLayout;
  t: Translate;
  onBottle: (bottle: PlacedBottle) => void;
  onHold: (bottle: PlacedBottle) => void;
}

/** Made again only when what it opens or says changed: a highlight leaves the press areas as they are. */
const sameSpot = (a: SpotProps, b: SpotProps) =>
  a.bottle.bottleId === b.bottle.bottleId &&
  // what a tap opens, and what its label says
  a.bottle.vintageId === b.bottle.vintageId &&
  a.bottle.wineName === b.bottle.wineName &&
  a.bottle.producer === b.bottle.producer &&
  a.bottle.year === b.bottle.year &&
  a.bottle.type === b.bottle.type &&
  a.cell.row === b.cell.row &&
  a.cell.col === b.cell.col &&
  a.layout === b.layout &&
  a.t === b.t &&
  a.onBottle === b.onBottle &&
  a.onHold === b.onHold;

/** A bottle's press area over the drawing: a tap opens its wine, a hold moves it, a finger on it lights it up. */
const Spot = memo(function Spot({ cell, bottle, layout, t, onBottle, onHold }: SpotProps) {
  const { x, y } = spotCentre(layout, cell.row, cell.col);
  const size = layout.size;
  return (
    <Pressable
      accessibilityHint={t("mobile.places.floor.spotHint")}
      accessibilityLabel={spotLabel(t, cell)}
      accessibilityRole="button"
      hitSlop={layout.gap / 2}
      onLongPress={() => onHold(bottle)}
      onPress={() => onBottle(bottle)}
      style={({ pressed }) => [
        styles.spot,
        {
          left: x - size / 2,
          top: y - size / 2,
          width: size,
          height: size,
          borderRadius: size / 2,
        },
        pressed ? styles.touched : null,
      ]}
    />
  );
}, sameSpot);

/** An empty spot's press area: a tap chooses the bottle that goes in it. */
const FreeSpot = memo(function FreeSpot({
  row,
  col,
  layout,
  t,
  onFree,
  asked,
}: {
  /** Its sheet is open. */
  asked: boolean;
  row: number;
  col: number;
  layout: FrontLayout;
  t: Translate;
  onFree: (cell: Cell) => void;
}) {
  const { x, y } = spotCentre(layout, row, col);
  const size = layout.size;
  const cell: Cell = { row, col, bottle: null };
  return (
    <Pressable
      accessibilityHint={t("mobile.places.fill.hint")}
      accessibilityLabel={spotLabel(t, cell)}
      accessibilityRole="button"
      hitSlop={layout.gap / 2}
      onPress={() => onFree(cell)}
      style={({ pressed }) => [
        styles.spot,
        {
          left: x - size / 2,
          top: y - size / 2,
          width: size,
          height: size,
          borderRadius: size / 2,
        },
        asked ? styles.asked : null,
        pressed ? styles.touched : null,
      ]}
    />
  );
});

const styles = StyleSheet.create({
  plan: { gap: 4 },
  frame: { alignItems: "center", paddingVertical: 8 },
  mark: { position: "absolute" },
  spot: { position: "absolute" },
  // a bottle under a finger catches the light
  touched: { backgroundColor: "rgba(255,255,255,0.22)" },
  // the empty spot whose sheet is open: the highlight's gold ring with its dark edge
  asked: {
    borderWidth: 2.5,
    borderColor: RING,
    backgroundColor: "rgba(255,255,255,0.22)",
    boxShadow: `0 0 0 1px ${RING_EDGE}, 0 0 8px 2px ${RING}`,
  },
  pressed: { opacity: 0.85 },
});
