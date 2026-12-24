import type { WineType } from "@cellr/domain";
import { useEffect, useState } from "react";
import { Animated, Easing, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { tintOf } from "../../ui/bottle";
import { shapeFor, type BottleShape } from "../../ui/bottle-shapes";
import { makeStyles, useTheme } from "../../ui/theme";
import { labelPaper } from "../../ui/tokens";
import { bubbly } from "./bottle-fill";

/** The drawing's box: a bottle lying on its side, foot on the left, mouth on the right. */
const BOX = { w: 320, h: 144 } as const;
const MID = BOX.h / 2;
/** Height over width of the lying bottle. */
export const LYING_ASPECT = BOX.h / BOX.w;

/**
 * The three silhouettes of ui/bottle-shapes.ts lying down, fuller than the shelves' upright drawing so the wine reads
 * at a glance, with a short neck so the last stars still fill a body: a Bordeaux holds its width and turns in late
 * and round; a Burgundy slopes from early on; a Champagne is stouter with a thick ring at the mouth. Half-heights are
 * from the middle line.
 */
const LYING: Record<
  BottleShape,
  { body: number; bodyEnd: number; neckStart: number; neck: number; lip: number; round: number }
> = {
  bordeaux: { body: 56, bodyEnd: 214, neckStart: 256, neck: 13, lip: 15, round: 0.7 },
  burgundy: { body: 58, bodyEnd: 176, neckStart: 262, neck: 13, lip: 15, round: 0.3 },
  champagne: { body: 62, bodyEnd: 196, neckStart: 260, neck: 15, lip: 19, round: 0.5 },
};
const FOOT = 8;
const MOUTH = 312;
const LIP_START = 300;

/** The outline of a lying bottle, clockwise from the foot's top corner. */
function bodyPath(shape: BottleShape): string {
  const s = LYING[shape];
  const r = 12;
  const top = MID - s.body;
  const bottom = MID + s.body;
  const run = s.neckStart - s.bodyEnd;
  // the shoulder: held level for `round` of its run, then turning in to the neck
  const c1 = s.bodyEnd + run * s.round;
  const c2 = s.neckStart - run * 0.3;
  return [
    `M${FOOT + r} ${top}`,
    `L${s.bodyEnd} ${top}`,
    `C${c1} ${top} ${c2} ${MID - s.neck} ${s.neckStart} ${MID - s.neck}`,
    `L${LIP_START} ${MID - s.neck}`,
    `L${LIP_START} ${MID - s.lip}`,
    `Q${MOUTH} ${MID - s.lip} ${MOUTH} ${MID - s.neck}`,
    `L${MOUTH} ${MID + s.neck}`,
    `Q${MOUTH} ${MID + s.lip} ${LIP_START} ${MID + s.lip}`,
    `L${LIP_START} ${MID + s.neck}`,
    `L${s.neckStart} ${MID + s.neck}`,
    `C${c2} ${MID + s.neck} ${c1} ${bottom} ${s.bodyEnd} ${bottom}`,
    `L${FOOT + r} ${bottom}`,
    `Q${FOOT} ${bottom} ${FOOT} ${bottom - r}`,
    `L${FOOT} ${top + r}`,
    `Q${FOOT} ${top} ${FOOT + r} ${top}`,
    "Z",
  ].join(" ");
}

/** The wine as it looks through clear glass: the kinds' own tints, sparkling a little paler and cooler than white. */
const liquidOf = (type: WineType): string => (type === "sparkling" ? "#e2ddb4" : tintOf(type));

/** Cork and its darker end grain; the wire cage of a sparkling wine's cork. Decoration, the same in both appearances. */
const CORK = "#bf9163";
const CORK_END = "#94683f";
const WIRE = "#8c8a84";

/** The wine's surface: how far it swings at most (points). */
const WAVE = 10;

/** The bubbles: how far back from the surface (points), how high they start (share of the height), size, timing. */
const BUBBLES = [
  { back: 10, from: 0.7, size: 4.5, delay: 0, at: 0.45 },
  { back: 24, from: 0.6, size: 3.5, delay: 650, at: 0.2 },
  { back: 38, from: 0.72, size: 3, delay: 1300, at: 0.7 },
  { back: 56, from: 0.64, size: 4, delay: 300, at: 0.35 },
  { back: 78, from: 0.7, size: 3, delay: 1000, at: 0.85 },
  { back: 100, from: 0.62, size: 3.5, delay: 1600, at: 0.1 },
] as const;

export interface BottleMotion {
  /** How far the wine reaches from the foot, in points. */
  fill: Animated.Value;
  /** How much the surface curves: 0 straight, 1 a full swing. */
  surface: Animated.Value;
  /** Where the surface's wave is along its length, 0..1 a full wave. */
  drift: Animated.Value;
  /** 0 the cork in the bottle, 1 popped out. */
  cork: Animated.Value;
}

/**
 * The bottle the rating fills: CELLR's bottle lying on its side above the stars, as wide as their row, filling from
 * its foot with wine in the wine's colour as far as the stars are filled, a few bubbles rising in sparkling wine, and
 * the cork that pops out in an arc at five stars. Everything that moves is a transform on the native driver (no
 * drawing changes while it moves), so it keeps to 60 frames on an older iPhone: the wine is a plain coloured block
 * that slides in from the left behind the glass, and the outside of the bottle is painted over it in the page's own
 * colour (`backdrop`), which is why the wine shows only inside. Decoration: the stars' adjustable element says the
 * score.
 */
export function RatingBottle({
  type,
  width,
  motion,
  reduced,
  backdrop,
}: {
  type: WineType;
  width: number;
  motion: BottleMotion;
  reduced: boolean;
  /** The colour right behind the bottle (the sheet's). */
  backdrop?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const height = width * LYING_ASPECT;
  const k = width / BOX.w;
  const shape = shapeFor(type);
  const spec = LYING[shape];
  const body = bodyPath(shape);
  const wine = liquidOf(type);
  const behind = backdrop ?? colors.canvas;
  const sparkling = type === "sparkling";
  const period = height / 1.2;
  const strip = height + period * 2;
  const wave = wavePath(WAVE, strip, period);

  // The bubbles rise for as long as the sheet is open, on the native driver; none under Reduce Motion.
  const fizz = bubbly(type, reduced);
  // each bubble starts part-way up, so they are not all in a row before the first rise
  const [rise] = useState(() => BUBBLES.map((b) => new Animated.Value(b.at)));
  useEffect(() => {
    if (!fizz) return;
    const loops = rise.map((value, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(BUBBLES[i]!.delay),
          Animated.timing(value, { toValue: 0, duration: 0, useNativeDriver: true }),
          Animated.timing(value, {
            toValue: 1,
            duration: 1700,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
        ]),
      ),
    );
    for (const loop of loops) loop.start();
    return () => {
      for (const loop of loops) loop.stop();
    };
  }, [fizz, rise]);

  // the cork: still wines' plain cork stands a little out of the mouth; sparkling's head sits on the foil
  const cork = sparkling
    ? { x: 304, y: MID - 16, w: 24, h: 32 }
    : { x: 294, y: MID - spec.neck + 2, w: 26, h: (spec.neck - 2) * 2 };
  const label = { x: 84, y: MID - spec.body + 16, w: 96, h: (spec.body - 16) * 2 };

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={{ width, height }}
    >
      {/* the empty glass */}
      <Svg height={height} style={styles.layer} viewBox={`0 0 ${BOX.w} ${BOX.h}`} width={width}>
        <Path d={body} fill={colors.raised} />
      </Svg>

      {/* the wine: a block in its colour sliding in from the left, its leading edge the surface */}
      <View style={[styles.layer, styles.clip]}>
        <Animated.View
          style={[
            styles.wine,
            {
              left: -width,
              width,
              backgroundColor: wine,
              transform: [{ translateX: motion.fill }],
            },
          ]}
        >
          <View style={styles.sheen} />
          <Animated.View
            style={[
              styles.surface,
              {
                left: width,
                top: -period,
                width: WAVE,
                height: strip,
                transform: [
                  {
                    translateY: motion.drift.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, -period],
                    }),
                  },
                  { scaleX: motion.surface },
                ],
              },
            ]}
          >
            <Svg height={strip} width={WAVE}>
              <Path d={wave} fill={wine} />
            </Svg>
          </Animated.View>
          {fizz
            ? BUBBLES.map((b, i) => (
                <Animated.View
                  key={i}
                  style={[
                    styles.bubble,
                    {
                      right: b.back * k,
                      top: height * b.from,
                      width: b.size,
                      height: b.size,
                      borderRadius: b.size / 2,
                      opacity: rise[i]!.interpolate({
                        inputRange: [0, 0.15, 0.8, 1],
                        outputRange: [0, 0.9, 0.75, 0],
                      }),
                      transform: [
                        {
                          translateY: rise[i]!.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0, -height * 0.4],
                          }),
                        },
                      ],
                    },
                  ]}
                />
              ))
            : null}
        </Animated.View>
      </View>

      {/* the outside of the bottle in the page's colour, so the wine shows only inside; then the glass itself */}
      <Svg height={height} style={styles.layer} viewBox={`0 0 ${BOX.w} ${BOX.h}`} width={width}>
        <Path
          d={`M-10 -10H${BOX.w + 10}V${BOX.h + 10}H-10Z ${body}`}
          fill={behind}
          fillRule="evenodd"
        />
        {/* a hint of a label: paper you can see the wine through, with two lines of print */}
        <Rect
          fill={labelPaper.paper}
          fillOpacity={0.2}
          height={label.h}
          rx={4}
          stroke={labelPaper.paper}
          strokeOpacity={0.55}
          strokeWidth={1.2}
          width={label.w}
          x={label.x}
          y={label.y}
        />
        <Rect
          fill={labelPaper.ink}
          height={2.4}
          opacity={0.22}
          rx={1.2}
          width={label.w * 0.56}
          x={label.x + label.w * 0.22}
          y={MID - 6}
        />
        <Rect
          fill={labelPaper.ink}
          height={1.6}
          opacity={0.18}
          rx={0.8}
          width={label.w * 0.32}
          x={label.x + label.w * 0.34}
          y={MID + 4}
        />
        {/* the punt: the foot's glass pushed in */}
        <Path
          d={`M${FOOT + 3} ${MID - spec.body * 0.55} Q${FOOT + 17} ${MID} ${FOOT + 3} ${MID + spec.body * 0.55}`}
          fill="none"
          stroke={colors.ink3}
          strokeOpacity={0.35}
          strokeWidth={1.6}
        />
        <Path d={body} fill="none" stroke={colors.ink3} strokeOpacity={0.55} strokeWidth={2.2} />
        {/* light along the upper side of the glass */}
        <Rect
          fill="#fff"
          height={4}
          opacity={0.32}
          rx={2}
          width={spec.bodyEnd - 40}
          x={28}
          y={MID - spec.body + 9}
        />
        {sparkling ? (
          // the foil over the neck, under the cork's head
          <Path
            d={`M${spec.neckStart - 14} ${MID - spec.neck - 2} L${MOUTH + 1} ${MID - spec.lip - 1} L${MOUTH + 1} ${MID + spec.lip + 1} L${spec.neckStart - 14} ${MID + spec.neck + 2} Z`}
            fill={colors.foilSparkling}
          />
        ) : null}
      </Svg>

      {/* the cork: out at five stars in an arc, a small reward (it stays in under Reduce Motion) */}
      <Animated.View
        style={[
          styles.cork,
          sparkling ? styles.mushroom : { borderRadius: 3 * k },
          {
            left: cork.x * k,
            top: cork.y * k,
            width: cork.w * k,
            height: cork.h * k,
            transform: [
              {
                translateX: motion.cork.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, 24 * k],
                }),
              },
              {
                translateY: motion.cork.interpolate({
                  inputRange: [0, 0.6, 1],
                  outputRange: [0, -64 * k, -46 * k],
                }),
              },
              {
                rotate: motion.cork.interpolate({
                  inputRange: [0, 1],
                  outputRange: ["0deg", "-80deg"],
                }),
              },
            ],
          },
        ]}
      >
        {sparkling ? (
          <>
            <View style={[styles.wire, { left: 7 * k, width: 1.4 * k }]} />
            <View style={[styles.wire, { left: 14 * k, width: 1.4 * k }]} />
          </>
        ) : (
          <View style={[styles.corkEnd, { width: 3 * k }]} />
        )}
      </Animated.View>
    </View>
  );
}

/** A strip `width` wide whose right edge is a sine wave of `period` along its `height`, filled from the left. */
function wavePath(width: number, height: number, period: number): string {
  const steps = Math.ceil(height / 3);
  let d = "M0 0";
  for (let i = 0; i <= steps; i++) {
    const y = (height * i) / steps;
    const x = (width / 2) * (1 + Math.sin((2 * Math.PI * y) / period));
    d += `L${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  return `${d}L0 ${height.toFixed(2)}Z`;
}

const useStyles = makeStyles(() => ({
  layer: { position: "absolute", left: 0, top: 0 },
  clip: { right: 0, bottom: 0, overflow: "hidden" },
  wine: { position: "absolute", top: 0, bottom: 0 },
  // light on the upper side of the wine, as on a glass of it
  sheen: {
    position: "absolute",
    left: 0,
    right: 0,
    top: "20%",
    height: "12%",
    backgroundColor: "#ffffff",
    opacity: 0.16,
  },
  surface: { position: "absolute", transformOrigin: "left" },
  // white with a faint rim, so a bubble shows against pale wine too
  bubble: {
    position: "absolute",
    backgroundColor: "#ffffff",
    borderWidth: 0.75,
    borderColor: "rgba(110, 90, 30, 0.35)",
  },
  cork: {
    position: "absolute",
    backgroundColor: CORK,
    alignItems: "flex-end",
    overflow: "hidden",
  },
  // a sparkling wine's cork: the round head that stands on the foil
  mushroom: {
    borderTopLeftRadius: 4,
    borderBottomLeftRadius: 4,
    borderTopRightRadius: 14,
    borderBottomRightRadius: 14,
  },
  corkEnd: { height: "100%", backgroundColor: CORK_END },
  wire: { position: "absolute", top: 0, bottom: 0, backgroundColor: WIRE, opacity: 0.8 },
}));
