import { formatVintage, type BottleArtRef, type ImageRef, type WineType } from "@cellr/domain";
import { Image } from "expo-image";
import { useState } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { BottleGlyph, useStage } from "../../ui/bottle";
import { useReducedMotion } from "../../ui/motion";
import { makeStyles } from "../../ui/theme";
import { radii } from "../../ui/tokens";
import { pictureSource } from "./image-source";

export interface PictureWine {
  type: WineType;
  year: number | null;
  image: ImageRef | null;
  art?: BottleArtRef | null;
}

/**
 * A wine's picture (image-source.ts): its bottle picture or label photo, fetched with the bearer token in the
 * request's header; until it is there, or when there is none or it fails, CELLR's bottle in the wine's colour with
 * the year on its label, on the tile of its kind (ui/bottle.tsx), as the web draws it. Decorative unless `alt` is
 * given (the wine's page, where the photo is content).
 */
export function WinePicture({
  wine,
  size,
  base,
  accessToken,
  alt,
  style,
}: {
  wine: PictureWine;
  size: "thumb" | "photo";
  base: string;
  accessToken: string | null;
  alt?: string | undefined;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  const stage = useStage(wine.type);
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState<string | null>(null);
  const source = pictureSource(wine, size, base, accessToken);
  const showing = source !== null && failed !== source.cacheKey;
  return (
    <View
      accessibilityElementsHidden={!alt}
      accessibilityLabel={alt}
      accessibilityRole={alt ? "image" : undefined}
      accessible={Boolean(alt)}
      importantForAccessibility={alt ? "yes" : "no-hide-descendants"}
      style={[styles.frame, { backgroundColor: stage }, style]}
    >
      <View style={styles.fallback}>
        <BottleGlyph
          height={size === "thumb" ? 60 : 210}
          type={wine.type}
          year={formatVintage(wine.year)}
        />
      </View>
      {showing ? (
        <Image
          cachePolicy="memory-disk"
          contentFit={wine.art ? "contain" : "cover"}
          onError={() => setFailed(source.cacheKey)}
          recyclingKey={source.cacheKey}
          source={{ uri: source.uri, headers: source.headers, cacheKey: source.cacheKey }}
          style={[styles.image, source.blurColor ? { backgroundColor: source.blurColor } : null]}
          transition={reduced ? 0 : 150}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  frame: {
    overflow: "hidden",
    borderRadius: radii.tile,
    alignItems: "center",
    justifyContent: "center",
  },
  fallback: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: "6%",
  },
  image: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
}));
