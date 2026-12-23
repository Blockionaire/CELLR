import type { WineType } from "@cellr/domain";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { Text } from "./text";
import { makeStyles, useTheme } from "./theme";
import { fonts, labelPaper, radii, wineTints, type Palette } from "./tokens";

/**
 * CELLR's bottle where there is no photo, after the web's BottleGlyph (apps/web/src/ui/bottle-glyph.tsx): glass in the
 * wine's colour, a brass capsule and a paper label, on the soft tile of the wine's kind (the web's `--stage-*`).
 * Drawn with views (the app has no SVG), so it scales with any size and looks the same in both appearances, apart
 * from the tile. Always decoration: VoiceOver reads the words beside it.
 */

const TINT: Record<WineType, string> = {
  red: wineTints.wineRed,
  white: wineTints.wineWhite,
  rose: wineTints.wineRose,
  sparkling: wineTints.wineSparkling,
  orange: wineTints.wineOrange,
  dessert: wineTints.wineDessert,
  fortified: wineTints.wineFortified,
};

const STAGE: Record<WineType, keyof Palette> = {
  red: "stageRed",
  white: "stageWhite",
  rose: "stageRose",
  sparkling: "stageSparkling",
  orange: "stageOrange",
  dessert: "stageDessert",
  fortified: "stageFortified",
};

/** The colour of a kind of wine, beside its name (a dot, a bottle): never the only carrier of meaning. */
export const tintOf = (type: WineType): string => TINT[type];

/** The soft tile behind a bottle of this kind, in the current appearance. */
export function useStage(type: WineType): string {
  const { colors } = useTheme();
  return colors[STAGE[type]];
}

/**
 * The bottle itself, `height` points tall (a Bordeaux bottle's proportions, about 1 : 3.4). With `year` and room
 * for it, the year is printed on the label.
 */
export function BottleGlyph({
  type,
  height,
  year,
}: {
  type: WineType;
  height: number;
  year?: string;
}) {
  const styles = useStyles();
  const width = height * 0.3;
  const glass = TINT[type];
  const neck = width * 0.26;
  const printed = year !== undefined && height >= 120;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width, height, alignItems: "center" }}
    >
      <View style={{ width: neck, height: height * 0.16, backgroundColor: glass }}>
        <View style={[styles.capsule, { height: height * 0.1 }]} />
      </View>
      <View
        style={{
          width,
          height: height * 0.17,
          backgroundColor: glass,
          borderTopLeftRadius: width / 2,
          borderTopRightRadius: width / 2,
        }}
      />
      <View
        style={{
          width,
          flex: 1,
          backgroundColor: glass,
          borderBottomLeftRadius: width * 0.18,
          borderBottomRightRadius: width * 0.18,
          alignItems: "center",
          paddingTop: height * 0.1,
        }}
      >
        <View style={[styles.label, { width, height: height * 0.3 }]}>
          {printed ? (
            <Text
              maxFontSizeMultiplier={1}
              style={[styles.year, { fontSize: height * 0.075, lineHeight: height * 0.09 }]}
            >
              {year}
            </Text>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** A bottle on its kind's tile: the picture of a wine without a photo, and the empty states' little rack. */
export function BottleTile({
  type,
  year,
  style,
  bottle,
}: {
  type: WineType;
  year?: string;
  /** The tile's size and shape. */
  style?: StyleProp<ViewStyle>;
  /** The bottle's height in points. */
  bottle: number;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.tile, { backgroundColor: useStage(type) }, style]}>
      <BottleGlyph height={bottle} type={type} {...(year === undefined ? {} : { year })} />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  capsule: { backgroundColor: colors.bronze, opacity: 0.9 },
  label: {
    backgroundColor: labelPaper.paper,
    alignItems: "center",
    justifyContent: "center",
    opacity: 0.95,
  },
  year: { color: labelPaper.ink, fontFamily: fonts.display, textAlign: "center" },
  tile: {
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: "8%",
    borderRadius: radii.tile,
    borderCurve: "continuous",
  },
}));
