import { BOTTLE_ART_SMALL, formatVintage } from "@cellr/domain";
import { Image } from "expo-image";
import { useState } from "react";
import { PixelRatio, View, type Animated, type StyleProp, type ViewStyle } from "react-native";
import { pictureLoaded } from "../../offline/picture-came";
import { BOTTLE_ASPECT, BottleGlyph, labelMark, useStage } from "../../ui/bottle";
import { Glow } from "../../ui/glow";
import { useReducedMotion } from "../../ui/motion";
import { makeStyles, useTheme } from "../../ui/theme";
import { pictureSource, type PictureToken } from "./image-source";
import type { PictureWine } from "./picture";
import { drawnGlass, pictureBody } from "./tilt";
import { Sheen } from "./tilt-stage";

/**
 * A bottle standing on the page, no box around it: the web's BottlePortrait
 * (apps/web/src/features/cellar/bottle-portrait.tsx). The library's finished bottle picture when the wine has one,
 * else CELLR's bottle typeset from the producer, in a soft pool of its kind's colour. `lit` adds, on Noir only, the
 * light behind it that keeps dark glass readable on a dark page. `pool: false` leaves the pool out (on the hero,
 * which brings its own candlelight).
 *
 * With `printAlt`, the household's own label photo (when the wine has one and no bottle picture) leans against the
 * bottle as a print, as on the web; then the photo is content and VoiceOver reads `printAlt`. Otherwise the portrait
 * is decoration: the name is written beside it. With `turn` (features/cellar/tilt-stage.tsx), light glides over the
 * drawn bottle's glass as it turns; on a library picture only the shade lies, on the middle of its body. Not
 * taken over: the web wraps a straightened label onto the drawn bottle; the app leans it against the bottle instead.
 */
export function BottlePortrait({
  wine,
  height,
  width,
  base,
  accessToken,
  lit = false,
  pool = true,
  printAlt,
  style,
  turn,
}: {
  /** `anyYear`: no one vintage is meant (a wish for any), so the drawn label carries no year. */
  wine: PictureWine & { producer: string; wineName: string; anyYear?: boolean };
  /** The bottle's height in points. */
  height: number;
  /** The box's width; by default as wide as the bottle. */
  width?: number;
  base: string;
  accessToken: PictureToken | null;
  lit?: boolean;
  pool?: boolean;
  printAlt?: string | undefined;
  style?: StyleProp<ViewStyle>;
  /** The bottle's turn in degrees, when a finger can turn it (TiltStage). */
  turn?: Animated.Value | undefined;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const tint = useStage(wine.type);
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  // only the bottle picture stands in for the drawn bottle: a label photo is a print, not a bottle
  const source = wine.art
    ? pictureSource(
        { image: null, art: wine.art },
        height * PixelRatio.get() > BOTTLE_ART_SMALL.edge ? "photo" : "thumb",
        base,
        accessToken,
      )
    : null;
  const showing = source !== null && failed !== source.tried;
  const aspect = source?.aspect ?? BOTTLE_ASPECT;
  const box = width ?? Math.max(height * aspect, height * BOTTLE_ASPECT);
  const print =
    printAlt && !wine.art && wine.image
      ? pictureSource({ image: wine.image, art: null }, "thumb", base, accessToken)
      : null;
  return (
    <View
      accessibilityElementsHidden={!print}
      importantForAccessibility={print ? "auto" : "no-hide-descendants"}
      pointerEvents="none"
      style={[styles.box, { width: box, height }, style]}
    >
      {pool ? (
        <Glow
          stops={[
            { offset: 0, color: tint },
            { offset: 1, color: tint, opacity: 0 },
          ]}
          style={{
            left: -box * 0.18,
            right: -box * 0.18,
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
          style={{ left: -box * 0.12, right: -box * 0.12, top: height * 0.04 }}
        />
      ) : null}
      {showing && loaded === source.cacheKey ? null : (
        <View style={print ? { transform: [{ translateX: -box * 0.3 }] } : null}>
          <BottleGlyph
            height={height}
            mark={labelMark(wine.producer, wine.wineName)}
            type={wine.type}
            year={wine.anyYear ? undefined : formatVintage(wine.year)}
          />
          {turn ? <Sheen glass={drawnGlass(wine.type, height)} turn={turn} /> : null}
        </View>
      )}
      {showing ? (
        <Image
          cachePolicy="memory-disk"
          contentFit="contain"
          onError={() => setFailed(source.tried)}
          onLoad={(event) => {
            setLoaded(source.cacheKey);
            pictureLoaded(event);
          }}
          recyclingKey={source.cacheKey}
          source={{ uri: source.uri, headers: source.headers, cacheKey: source.cacheKey }}
          style={{ position: "absolute", bottom: 0, width: box, height }}
          transition={reduced ? 0 : 220}
        />
      ) : null}
      {turn && showing && loaded === source.cacheKey ? (
        <Sheen glass={pictureBody(box, height, aspect)} light={false} turn={turn} />
      ) : null}
      {print ? (
        <View
          accessibilityLabel={printAlt}
          accessibilityRole="image"
          accessible
          style={[styles.print, { width: box * 0.46 }]}
        >
          <Image
            accessibilityIgnoresInvertColors
            cachePolicy="memory-disk"
            contentFit="cover"
            onLoad={pictureLoaded}
            recyclingKey={print.cacheKey}
            source={{ uri: print.uri, headers: print.headers, cacheKey: print.cacheKey }}
            style={[
              styles.printImage,
              print.blurColor ? { backgroundColor: print.blurColor } : null,
            ]}
            transition={reduced ? 0 : 150}
          />
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  box: { alignItems: "center", justifyContent: "flex-end" },
  // the web's print: a photo on paper, leaning against the bottle (rotate 4°, bottom right)
  print: {
    position: "absolute",
    bottom: "4%",
    right: "-4%",
    padding: 3,
    borderRadius: 5,
    backgroundColor: "#f4eee2",
    transform: [{ rotate: "4deg" }],
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 6 },
  },
  printImage: { width: "100%", aspectRatio: 4 / 5, borderRadius: 3 },
}));
