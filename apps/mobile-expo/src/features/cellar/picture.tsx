import { formatVintage, type BottleArtRef, type ImageRef, type WineType } from "@cellr/domain";
import { Image } from "expo-image";
import { useState } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { BottleGlyph, labelMark, useStage } from "../../ui/bottle";
import { Glow } from "../../ui/glow";
import { useReducedMotion } from "../../ui/motion";
import { pictureLoaded } from "../../offline/picture-came";
import { makeStyles, useTheme } from "../../ui/theme";
import { artWine, radii } from "../../ui/tokens";
import { pictureSource, type PictureToken } from "./image-source";

export interface PictureWine {
  type: WineType;
  year: number | null;
  image: ImageRef | null;
  art?: BottleArtRef | null;
  /** For the mark typeset on the drawn bottle's label (ui/bottle.tsx, labelMark). */
  producer?: string;
  wineName?: string;
}

/**
 * A wine's picture, as the web's WinePicture (apps/web/src/features/cellar/wine-picture.tsx) chooses it
 * (image-source.ts): the library's finished bottle picture on its stage, else the household's label photo, fetched
 * with the bearer token in the request's header. Until it is there, or when there is none or it fails, CELLR's bottle
 * in the wine's colour, its mark and year on the label, on the tint of its kind with a pale disc of light behind it.
 * Without internet a bottle picture that was never seen gives way to the label photo, which the saved cellar keeps.
 * Decorative unless `alt` is given (the wine's page, where the photo is content).
 *
 * `stage` is what stands behind a bottle picture: the neutral field (light on paper, dark on Noir), or the wine
 * cards' burgundy. A photo and the drawn bottle are never affected.
 */
export function WinePicture({
  wine,
  size,
  base,
  accessToken,
  alt,
  style,
  bottle,
  stage = "neutral",
}: {
  wine: PictureWine;
  size: "thumb" | "photo";
  base: string;
  accessToken: PictureToken | null;
  alt?: string | undefined;
  style?: StyleProp<ViewStyle>;
  /** The drawn bottle's height in points (default: 60 for a thumb, 210 for a photo). */
  bottle?: number;
  stage?: "neutral" | "wine";
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const tint = useStage(wine.type);
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState<string | null>(null);
  const [noArt, setNoArt] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const source = pictureSource(wine, size, base, accessToken, noArt);
  const showing = source !== null && failed !== source.tried;
  // A bottle picture is a cut-out: once it is there the drawn bottle steps aside instead of showing through.
  const art = showing && source.cacheKey.startsWith("art:");
  const drawn = !(art && loaded === source?.cacheKey);
  const year = formatVintage(wine.year);
  return (
    <View
      accessibilityElementsHidden={!alt}
      accessibilityLabel={alt}
      accessibilityRole={alt ? "image" : undefined}
      accessible={Boolean(alt)}
      importantForAccessibility={alt ? "yes" : "no-hide-descendants"}
      style={[
        styles.frame,
        { backgroundColor: art ? (stage === "wine" ? artWine.lo : colors.artStageLo) : tint },
        style,
      ]}
    >
      {art ? (
        stage === "wine" ? (
          <>
            <Glow
              cy={0.38}
              rx={0.575}
              ry={0.475}
              stops={[
                { offset: 0, color: artWine.hi },
                { offset: 0.55, color: artWine.mid },
                { offset: 1, color: artWine.lo },
              ]}
            />
            <Glow
              cy={0.46}
              rx={0.31}
              ry={0.23}
              stops={[
                { offset: 0, color: artWine.glow },
                { offset: 0.72, color: artWine.glow, opacity: 0 },
              ]}
            />
          </>
        ) : (
          <Glow
            cy={0.32}
            rx={0.45}
            ry={0.375}
            stops={[
              { offset: 0, color: colors.artStageHi },
              { offset: 1, color: colors.artStageLo },
            ]}
          />
        )
      ) : null}
      {drawn ? (
        <View style={styles.fallback}>
          {art ? null : <View style={styles.disc} />}
          <BottleGlyph
            height={bottle ?? (size === "thumb" ? 60 : 210)}
            mark={
              wine.producer !== undefined
                ? labelMark(wine.producer, wine.wineName ?? "")
                : undefined
            }
            type={wine.type}
            year={year}
          />
        </View>
      ) : null}
      {showing ? (
        <Image
          cachePolicy="memory-disk"
          contentFit={art ? "contain" : "cover"}
          onError={() => {
            setFailed(source.tried);
            if (art) setNoArt(source.tried);
          }}
          onLoad={(event) => {
            setLoaded(source.cacheKey);
            pictureLoaded(event);
          }}
          recyclingKey={source.cacheKey}
          source={{ uri: source.uri, headers: source.headers, cacheKey: source.cacheKey }}
          style={[
            art ? styles.art : styles.image,
            !art && source.blurColor ? { backgroundColor: source.blurColor } : null,
          ]}
          transition={reduced ? 0 : 150}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  frame: {
    overflow: "hidden",
    borderRadius: radii.tile,
    borderCurve: "continuous",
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
  // the web's `bg-surface/45` disc, rising behind the drawn bottle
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
  image: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  // a bottle picture stands on the stage's floor, 88 % of its height, as on the web
  art: { position: "absolute", left: "4%", right: "4%", top: "6%", bottom: "6%" },
}));
