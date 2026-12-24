import { LinearGradient } from "expo-linear-gradient";
import { memo, useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import Svg, { Defs, Line, Path, Rect, Stop, LinearGradient as SvgGradient } from "react-native-svg";
import { useTranslations } from "use-intl";
import { APP_NAME } from "../../config/app-name";
import { BottleGlyph, useStage } from "../../ui/bottle";
import { Glow } from "../../ui/glow";
import { Icon } from "../../ui/icon";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { radii, space } from "../../ui/tokens";
import { FlatBottle } from "../places/spot-map";
import {
  ARRIVAL_MS,
  best,
  boardAt,
  BOTTLE,
  bottle,
  CHART,
  chart,
  curve,
  FLAT,
  FRAME,
  frame,
  LABEL_Y,
  mark,
  PICKED,
  RACK,
  rack,
  READ,
  read,
  SCENE,
  settleOf,
  SPOT,
  spotAt,
  type Track,
} from "./scene";

/** A track as something a view can follow on the native side; `length` is how far `value` goes for one stop. */
export const along = (
  value: Animated.Value,
  { stops, values }: Track,
  unit = 1,
  length = 1,
): Animated.AnimatedInterpolation<number> =>
  value.interpolate({
    inputRange: stops.map((stop) => stop * length),
    outputRange: values.map((v) => v * unit),
    extrapolate: "clamp",
  });

/** A track tied to the swipe. */
export type Follow = (track: Track, unit?: number) => Animated.AnimatedInterpolation<number>;

/**
 * The introduction's one drawing, behind the pages (scene.ts has its numbers): the rack, the bottle that comes out of
 * it, the frame that reads its label and the window it is opened in. `follow` ties each part to the swipe; `u` is the
 * size of the scene's unit in points. Made of the app's own bottles and rack. Decoration: the words say it all. In `memo`: turning a page draws only the words again.
 */
export const IntroScene = memo(function IntroScene({
  follow,
  u,
  still,
}: {
  follow: Follow;
  u: number;
  still: boolean;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const pool = useStage("red");
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={{ width: SCENE * u, height: SCENE * u }}
    >
      <Rack follow={follow} still={still} u={u} />
      <Window follow={follow} u={u} />
      <Animated.View
        style={[
          styles.bottle,
          {
            left: ((SCENE - BOTTLE) / 2) * u,
            top: ((SCENE - BOTTLE) / 2) * u,
            width: BOTTLE * u,
            height: BOTTLE * u,
            opacity: follow(bottle.opacity),
            transform: [
              { translateX: follow(bottle.x, u) },
              { translateY: follow(bottle.y, u) },
              { rotate: degrees(follow(bottle.degrees)) },
              { scale: follow(bottle.scale) },
            ],
          },
        ]}
      >
        {/* the pool of its kind's colour, and on dark the light that keeps the glass readable */}
        <Glow
          stops={[
            { offset: 0, color: pool },
            { offset: 1, color: pool, opacity: 0 },
          ]}
        />
        <Glow
          rx={0.36}
          stops={[
            { offset: 0, color: colors.bottleHalo },
            { offset: 1, color: colors.bottleHalo, opacity: 0 },
          ]}
        />
        <BottleGlyph height={BOTTLE * u} mark={APP_NAME.toUpperCase()} type="red" year="2019" />
      </Animated.View>
      <Label follow={follow} u={u} />
    </View>
  );
});

/** "−9" as "-9deg", for a rotation that follows. */
const degrees = (value: Animated.AnimatedInterpolation<number>) =>
  value.interpolate({ inputRange: [-90, 90], outputRange: ["-90deg", "90deg"] });

/** The rack: the app's own round spots and boards. Its bottles settle in when the app opens, unless `still`. */
function Rack({ follow, u, still }: { follow: Follow; u: number; still: boolean }) {
  const styles = useStyles();
  const [arrival] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (still) {
      arrival.setValue(1);
      return;
    }
    const settling = Animated.timing(arrival, {
      toValue: 1,
      duration: ARRIVAL_MS,
      // the first screen's first frames, and whether motion is reduced, come before it
      delay: 200,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    settling.start();
    return () => settling.stop();
  }, [arrival, still]);
  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        {
          opacity: follow(rack.opacity),
          transform: [{ translateX: follow(rack.x, u) }, { scale: follow(rack.scale) }],
        },
      ]}
    >
      {RACK.map((shelf, row) => {
        const board = boardAt(row);
        return (
          <View key={row}>
            <View
              style={[
                styles.board,
                { left: board.x * u, top: board.y * u, width: board.width * u, height: 3 * u },
              ]}
            />
            {shelf.map((type, col) => {
              const at = spotAt(row, col);
              const settle = settleOf(row, col);
              const picked = row === PICKED.row && col === PICKED.col;
              return (
                <Spot
                  key={col}
                  left={at.x * u}
                  picked={picked}
                  size={SPOT * u}
                  top={at.y * u}
                  type={type}
                >
                  {type ? (
                    <Animated.View
                      style={{
                        opacity: along(arrival, settle.opacity),
                        transform: [{ translateY: along(arrival, settle.y, u) }],
                      }}
                    >
                      <Animated.View style={picked ? { opacity: follow(rack.picked) } : null}>
                        <FlatBottle height={FLAT * u} type={type} />
                      </Animated.View>
                    </Animated.View>
                  ) : null}
                </Spot>
              );
            })}
          </View>
        );
      })}
    </Animated.View>
  );
}

function Spot({
  type,
  picked,
  left,
  top,
  size,
  children,
}: {
  type: (typeof RACK)[number][number];
  picked: boolean;
  left: number;
  top: number;
  size: number;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const stage = useStage(type ?? "red");
  return (
    <View
      style={[
        styles.spot,
        { left, top, width: size, height: size, borderRadius: size / 2 },
        type ? { backgroundColor: stage } : styles.free,
        picked ? styles.picked : null,
      ]}
    >
      {children}
    </View>
  );
}

/** The frame around the label, the light that passes down it, and the card with what was read. */
function Label({ follow, u }: { follow: Follow; u: number }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const size = FRAME * u;
  // four corners, as a viewfinder has
  const c = 18;
  const e = FRAME - 1.5;
  const corners =
    `M1.5 ${c}V10Q1.5 1.5 10 1.5H${c}M${FRAME - c} 1.5H${FRAME - 10}Q${e} 1.5 ${e} 10V${c}` +
    `M${e} ${FRAME - c}V${FRAME - 10}Q${e} ${e} ${FRAME - 10} ${e}H${FRAME - c}` +
    `M${c} ${e}H10Q1.5 ${e} 1.5 ${FRAME - 10}V${FRAME - c}`;
  return (
    <>
      <Animated.View
        style={{
          position: "absolute",
          left: (SCENE * u - size) / 2,
          top: LABEL_Y * u - size / 2,
          width: size,
          height: size,
          opacity: follow(frame.opacity),
          transform: [{ scale: follow(frame.scale) }],
        }}
      >
        <Svg height={size} viewBox={`0 0 ${FRAME} ${FRAME}`} width={size}>
          <Path
            d={corners}
            fill="none"
            stroke={colors.accentFg}
            strokeLinecap="round"
            strokeWidth={3}
          />
        </Svg>
        <Animated.View
          style={[
            styles.light,
            {
              top: size / 2 - 1,
              left: 6 * u,
              right: 6 * u,
              opacity: follow(frame.lightOpacity),
              transform: [{ translateY: follow(frame.light, u) }],
            },
          ]}
        >
          <LinearGradient
            colors={["#d9b87300", "#d9b873", "#d9b87300"]}
            end={{ x: 1, y: 0 }}
            start={{ x: 0, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      </Animated.View>
      <Animated.View
        style={[
          styles.read,
          {
            left: READ.x * u,
            top: READ.y * u,
            width: READ.width * u,
            opacity: follow(read.opacity),
            transform: [{ translateX: follow(read.x, u) }],
          },
        ]}
      >
        <Icon name="checkmark" size={14} weight="semibold" />
        {read.lines.map(({ part, write }) => (
          <Animated.View
            key={part}
            style={[
              styles.readLine,
              { width: `${part * 100}%`, transform: [{ scaleX: follow(write) }] },
            ]}
          />
        ))}
      </Animated.View>
    </>
  );
}

/** The drinking window: the domain's curve, its best years tinted, and the mark that climbs to them. */
function Window({ follow, u }: { follow: Follow; u: number }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const t = useTranslations("drink");
  const [drawn] = useState(curve);
  const size = SCENE * u;
  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        { opacity: follow(chart.opacity), transform: [{ translateY: follow(chart.y, u) }] },
      ]}
    >
      <Svg height={size} viewBox={`0 0 ${SCENE} ${SCENE}`} width={size}>
        <Defs>
          <SvgGradient id="introWindow" x1="0" x2="0" y1="0" y2="1">
            <Stop offset="0" stopColor={colors.peak} stopOpacity={0.4} />
            <Stop offset="1" stopColor={colors.peak} stopOpacity={0} />
          </SvgGradient>
        </Defs>
        <Rect
          fill={colors.peak}
          fillOpacity={0.14}
          height={CHART.base - CHART.top + 10}
          rx={10}
          width={drawn.best.width}
          x={drawn.best.x}
          y={CHART.top - 10}
        />
        <Path d={drawn.area} fill="url(#introWindow)" />
        <Path
          d={drawn.line}
          fill="none"
          stroke={colors.peak}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2.5}
        />
        <Line
          stroke={colors.ink3}
          strokeOpacity={0.4}
          x1={CHART.left}
          x2={CHART.right}
          y1={CHART.base}
          y2={CHART.base}
        />
      </Svg>
      <Animated.View
        style={[
          styles.mark,
          {
            opacity: follow(mark.opacity),
            transform: [{ translateX: follow(mark.x, u) }, { translateY: follow(mark.y, u) }],
          },
        ]}
      />
      <Animated.View
        style={[
          styles.best,
          {
            left: best.x * u - BEST_WIDTH / 2,
            top: CHART.top * u - 46,
            opacity: follow(best.opacity),
            transform: [{ scale: follow(best.scale) }],
          },
        ]}
      >
        <Text
          maxFontSizeMultiplier={1.2}
          numberOfLines={1}
          style={[styles.bestWord, { color: colors.peakInk }]}
          variant="small"
          weight="semibold"
        >
          {t("phase.peak")}
        </Text>
      </Animated.View>
    </Animated.View>
  );
}

const BEST_WIDTH = 140;
const MARK = 16;

const useStyles = makeStyles(({ colors }) => ({
  bottle: { position: "absolute", alignItems: "center", justifyContent: "center" },
  board: { position: "absolute", borderRadius: 2, backgroundColor: colors.hairline },
  spot: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  free: { borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.ink3 },
  picked: { borderWidth: 2, borderColor: colors.accentFg },
  light: { position: "absolute", height: 2 },
  read: {
    position: "absolute",
    gap: 6,
    padding: space.sm + space.xxs,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
  },
  readLine: {
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.ink3,
    opacity: 0.55,
    transformOrigin: "0% 50%",
  },
  // its middle on the scene's corner, from where the tracks carry it
  mark: {
    position: "absolute",
    left: -MARK / 2,
    top: -MARK / 2,
    width: MARK,
    height: MARK,
    borderRadius: MARK / 2,
    borderWidth: 2,
    borderColor: colors.surface,
    backgroundColor: colors.accentFg,
  },
  best: { position: "absolute", width: BEST_WIDTH, alignItems: "center" },
  bestWord: {
    overflow: "hidden",
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: 14,
    backgroundColor: colors.peakBg,
  },
}));
