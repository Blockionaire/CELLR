import { labelMark, markWidth, type WineType } from "@cellr/domain";
import { useId } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import Svg, {
  Defs,
  Ellipse,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from "react-native-svg";
import { MARK_LEADING, SHAPES, shapeFor } from "./bottle-shapes";
import { Settle } from "./settle";
import { makeStyles, useTheme } from "./theme";
import { labelPaper, radii, wineTints, type Palette } from "./tokens";

/**
 * CELLR's bottle where there is no picture: the web's BottleGlyph (apps/web/src/ui/bottle-glyph.tsx) drawn with the
 * same paths in react-native-svg. Glass in the wine's colour (lighter on Noir), a capsule with cylinder shading, a
 * paper label typeset from the producer and the year, a highlight, and its shadow on the floor. Never an imitation of
 * a real label. Always decoration: VoiceOver reads the words beside it. bottle.test.ts keeps the shapes and where the
 * label's words stand equal to the web's; which words is the domain's labelMark for both.
 */

export { labelMark, shapeFor };

const capital = (type: WineType) => `${type[0]!.toUpperCase()}${type.slice(1)}`;
const glassOf = (type: WineType) => `glass${capital(type)}` as keyof Palette;
const foilOf = (type: WineType) => `foil${capital(type)}` as keyof Palette;
const stageOf = (type: WineType) => `stage${capital(type)}` as keyof Palette;

/** The colour of a kind of wine, beside its name (a dot): never the only carrier of meaning. */
export const tintOf = (type: WineType): string =>
  wineTints[`wine${capital(type)}` as keyof typeof wineTints];

/** The soft tile behind a bottle of this kind, in the current appearance. */
export function useStage(type: WineType): string {
  const { colors } = useTheme();
  return colors[stageOf(type)];
}

/** Width over height of the drawing. */
export const BOTTLE_ASPECT = 100 / 320;

/**
 * The bottle itself, `height` points tall. `mark` (from labelMark) and `year` are printed on the label, as the web
 * prints them; the year only with a mark.
 */
export function BottleGlyph({
  type,
  height,
  year,
  mark,
}: {
  type: WineType;
  height: number;
  year?: string | undefined;
  mark?: string | undefined;
}) {
  const { colors } = useTheme();
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const k = SHAPES[shapeFor(type)];
  const [nl, nr] = k.neck;
  const [bl, br] = k.wall;
  const lx = bl + 3;
  const lw = br - bl - 6;
  const lines = (mark ?? "").trim().split("\n");
  const text = lines.join(" ");
  const fontSize = Math.min(6.2, (lw - 4) / (markWidth(lines.join("\n")) * 0.8));
  const shade = `shade${id}`;
  const foil = `M${nl - 1.4} 6H${nr + 1.4}V${k.foilEnd}H${nl - 1.4}Z`;
  const width = height * BOTTLE_ASPECT;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width, height }}
    >
      <Svg height={height} viewBox="0 0 100 320" width={width}>
        <Defs>
          <LinearGradient id={shade} x1="0" x2="1" y1="0" y2="0">
            <Stop offset="0" stopColor="#000" stopOpacity={0.4} />
            <Stop offset="0.3" stopColor="#000" stopOpacity={0} />
            <Stop offset="0.7" stopColor="#000" stopOpacity={0} />
            <Stop offset="1" stopColor="#000" stopOpacity={0.48} />
          </LinearGradient>
        </Defs>
        <Ellipse cx={50} cy={316} fill="#000" opacity={0.16} rx={30} ry={3.2} />
        <Path d={k.body} fill={colors[glassOf(type)]} />
        <Path d={foil} fill={colors[foilOf(type)]} />
        <Path d={foil} fill={`url(#${shade})`} />
        <Rect fill={labelPaper.paper} height={k.label.h} rx={1.6} width={lw} x={lx} y={k.label.y} />
        <Rect
          fill={labelPaper.ink}
          height={0.9}
          opacity={0.55}
          width={lw - 12}
          x={lx + 6}
          y={k.label.y + k.label.h * 0.2}
        />
        {text
          ? lines.map((line, i) => (
              <SvgText
                key={i}
                fill={labelPaper.ink}
                fontFamily="Georgia"
                fontSize={fontSize}
                fontWeight="700"
                letterSpacing={0.3}
                textAnchor="middle"
                x={50}
                y={k.label.y + k.label.h * 0.52 - (lines.length - 1 - i) * MARK_LEADING}
              >
                {line}
              </SvgText>
            ))
          : null}
        {text && year ? (
          <SvgText
            fill={labelPaper.ink}
            fontFamily="Georgia"
            fontSize={6}
            textAnchor="middle"
            x={50}
            y={k.label.y + k.label.h * 0.78}
          >
            {year}
          </SvgText>
        ) : null}
        <Path d={k.body} fill={`url(#${shade})`} />
        <Rect
          fill="#fff"
          height={k.gloss.h}
          opacity={0.26}
          rx={1.6}
          width={3.2}
          x={bl + 5}
          y={k.gloss.y}
        />
        <Rect
          fill="#fff"
          height={k.gloss.h}
          opacity={0.12}
          rx={0.7}
          width={1.4}
          x={br - 9}
          y={k.gloss.y}
        />
      </Svg>
    </View>
  );
}

/**
 * A bottle on its kind's tile, as the web's WinePicture draws a wine without a picture: the tint of its kind, a pale
 * disc of light rising behind the bottle, and the bottle standing near the foot. The empty states' little rack uses
 * it too.
 */
export function BottleTile({
  type,
  year,
  mark,
  style,
  bottle,
  settle = false,
}: {
  type: WineType;
  year?: string | undefined;
  mark?: string | undefined;
  /** The tile's size and shape. */
  style?: StyleProp<ViewStyle>;
  /** The bottle's height in points. */
  bottle: number;
  /** It has just been put there: it comes down and settles, once (ui/settle.tsx). */
  settle?: boolean;
}) {
  const styles = useStyles();
  const glyph = <BottleGlyph height={bottle} mark={mark} type={type} year={year} />;
  return (
    <View style={[styles.tile, { backgroundColor: useStage(type) }, style]}>
      <View style={styles.disc} />
      {settle ? <Settle>{glyph}</Settle> : glyph}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  tile: {
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: "6%",
    borderRadius: radii.tile,
    borderCurve: "continuous",
  },
  // the web's `bg-surface/45` disc: 78 % of the width, its centre below the bottle's foot
  disc: {
    position: "absolute",
    width: "78%",
    aspectRatio: 1,
    bottom: "-18%",
    alignSelf: "center",
    borderRadius: 999,
    backgroundColor: colors.surface,
    opacity: 0.45,
  },
}));
