import { formatVintage, type BottleArtRef, type ImageRef, type WineType } from "@cellr/domain";
import { Image } from "expo-image";
import { useState } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { tintOf } from "../../ui/bottle";
import { Icon } from "../../ui/icon";
import { useReducedMotion } from "../../ui/motion";
import { Text } from "../../ui/text";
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
 * request's header; until it is there, or when there is none or it fails, the wine's colour with a bottle and the
 * year. Decorative unless `alt` is given (the wine's page, where the photo is content).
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
      style={[styles.frame, { backgroundColor: tintOf(wine.type) }, style]}
    >
      <View style={styles.fallback}>
        <Icon color="accentInk" name="wineglass" size={size === "thumb" ? 20 : 40} />
        {size === "photo" ? (
          <Text tone="onAccent" variant="title" serif>
            {formatVintage(wine.year)}
          </Text>
        ) : null}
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
    justifyContent: "center",
    gap: 4,
    opacity: 0.85,
  },
  image: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
}));
