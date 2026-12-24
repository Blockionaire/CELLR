import type { WineType } from "@cellr/domain";
import { useEffect, useState } from "react";
import { Animated, Easing, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { shapeFor } from "../../ui/bottle-shapes";
import { makeStyles, useTheme } from "../../ui/theme";
import { labelPaper } from "../../ui/tokens";
import {
  bodyPath,
  BOX,
  CORK_PEAK_AT,
  CORK_TURN,
  corkFlight,
  corkIn,
  emptyGlass,
  levelLine,
  liquidOf,
  LYING,
  LYING_ASPECT,
  MID,
  MOUTH,
  FOOT,
  waveEdge,
  wavePath,
} from "./bottle-drawing";
import { bubbly, SURFACE_REST } from "./bottle-fill";

/** Cork and its darker end grain; the wire cage of a sparkling wine's cork. Decoration, the same in both appearances. */
const CORK = "#bf9163";
const CORK_END = "#94683f";
const WIRE = "#8c8a84";

/** The wine's surface: how far it swings at most (points). */
const WAVE = 10;
/**
 * The line along the surface, in points while the wine is still. It is drawn on the wave, which the surface's swing
 * stretches sideways, so it is drawn wider by as much as the still surface is narrowed (a little bolder in a swing).
 */
const LINE = 1.5;
const LINE_DRAWN = LINE / SURFACE_REST;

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
  rated,
  backdrop,
}: {
  type: WineType;
  width: number;
  motion: BottleMotion;
  reduced: boolean;
  /** Whether there is a score, so wine in the bottle (no bubbles in an empty one). */
  rated: boolean;
  /** The colour right behind the bottle (the sheet's). */
  backdrop?: string;
}) {
  const styles = useStyles();
  const { colors, scheme } = useTheme();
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
  // the wave starts half a line in, so the line along it is whole in its troughs too
  const wave = wavePath(WAVE, strip, period, LINE_DRAWN / 2);
  const edge = waveEdge(WAVE, strip, period, LINE_DRAWN / 2);
  const line = levelLine(colors);

  // The bubbles rise for as long as the sheet is open and there is wine, on the native driver; none under Reduce
  // Motion.
  const fizz = bubbly(type, reduced, rated);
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

  // the cork in the mouth, and its flight onto the neck at five stars (bottle-drawing.ts keeps both inside the box)
  const cork = corkIn(shape, sparkling);
  const flight = corkFlight(cork);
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
        <Path d={body} fill={emptyGlass(scheme, colors)} />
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
          {/* under Reduce Motion the surface is straight and the wave has no width: the line stands on the edge */}
          {reduced ? <View style={[styles.level, { width: LINE, backgroundColor: line }]} /> : null}
          <Animated.View
            style={[
              styles.surface,
              {
                left: width,
                top: -period,
                width: WAVE + LINE_DRAWN,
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
            <Svg height={strip} width={WAVE + LINE_DRAWN}>
              <Path d={wave} fill={wine} />
              <Path d={edge} fill="none" stroke={line} strokeWidth={LINE_DRAWN} />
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

      {/* the cork: out at five stars in an arc onto the neck, a small reward (it stays in under Reduce Motion) */}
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
                  inputRange: [0, CORK_PEAK_AT, 1],
                  outputRange: [0, flight.peak.x * k, flight.land.x * k],
                }),
              },
              {
                translateY: motion.cork.interpolate({
                  inputRange: [0, CORK_PEAK_AT, 1],
                  outputRange: [0, flight.peak.y * k, flight.land.y * k],
                }),
              },
              {
                rotate: motion.cork.interpolate({
                  inputRange: [0, 1],
                  outputRange: ["0deg", `${CORK_TURN}deg`],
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
  level: { position: "absolute", top: 0, bottom: 0, right: 0 },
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
