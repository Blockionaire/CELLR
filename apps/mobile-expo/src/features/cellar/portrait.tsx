import { formatVintage } from "@cellr/domain";
import { Image } from "expo-image";
import { useState } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { BOTTLE_ASPECT, BottleGlyph, labelMark, useStage } from "../../ui/bottle";
import { Glow } from "../../ui/glow";
import { useReducedMotion } from "../../ui/motion";
import { useTheme } from "../../ui/theme";
import { pictureSource } from "./image-source";
import type { PictureWine } from "./picture";

/**
 * A bottle standing on the page, no box around it: the web's BottlePortrait
 * (apps/web/src/features/cellar/bottle-portrait.tsx). The library's finished bottle picture when the wine has one,
 * else CELLR's bottle typeset from the producer, in a soft pool of its kind's colour. `lit` adds, on Noir only, the
 * light behind it that keeps dark glass readable on a dark page. `pool: false` leaves the pool out (on the hero,
 * which brings its own candlelight). Always decoration: the name is written beside it.
 *
 * Not taken over from the web: a straightened label photo wrapped onto the drawn bottle, and an unstraightened one
 * leaning against it. The app shows the drawn bottle there; the wine's page shows the photo itself.
 */
export function BottlePortrait({
  wine,
  height,
  base,
  accessToken,
  lit = false,
  pool = true,
  style,
}: {
  wine: PictureWine & { producer: string; wineName: string };
  /** The bottle's height in points; the portrait is as wide as the picture needs. */
  height: number;
  base: string;
  accessToken: string | null;
  lit?: boolean;
  pool?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const tint = useStage(wine.type);
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  // only the bottle picture stands in for the drawn bottle here: a label photo is a print, not a bottle
  const source = wine.art
    ? pictureSource({ image: null, art: wine.art }, "thumb", base, accessToken)
    : null;
  const showing = source !== null && failed !== source.cacheKey;
  const aspect = source?.aspect ?? BOTTLE_ASPECT;
  const width = Math.max(height * aspect, height * BOTTLE_ASPECT);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[{ width, height, alignItems: "center", justifyContent: "flex-end" }, style]}
    >
      {pool ? (
        <Glow
          stops={[
            { offset: 0, color: tint },
            { offset: 1, color: tint, opacity: 0 },
          ]}
          style={{
            left: -width * 0.18,
            right: -width * 0.18,
            top: height * 0.08,
            bottom: -height * 0.04,
          }}
        />
      ) : null}
      {lit ? (
        <Glow
          stops={[
            { offset: 0, color: colors.bottleHalo },
            { offset: 1, color: colors.bottleHalo, opacity: 0 },
          ]}
          style={{ left: -width * 0.12, right: -width * 0.12, top: height * 0.04 }}
        />
      ) : null}
      {showing && loaded === source.cacheKey ? null : (
        <BottleGlyph
          height={height}
          mark={labelMark(wine.producer, wine.wineName)}
          type={wine.type}
          year={formatVintage(wine.year)}
        />
      )}
      {showing ? (
        <Image
          cachePolicy="memory-disk"
          contentFit="contain"
          onError={() => setFailed(source.cacheKey)}
          onLoad={() => setLoaded(source.cacheKey)}
          recyclingKey={source.cacheKey}
          source={{ uri: source.uri, headers: source.headers, cacheKey: source.cacheKey }}
          style={{ position: "absolute", bottom: 0, width, height }}
          transition={reduced ? 0 : 220}
        />
      ) : null}
    </View>
  );
}
