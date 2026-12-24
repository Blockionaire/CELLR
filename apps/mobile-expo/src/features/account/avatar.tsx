import { Image } from "expo-image";
import { useState } from "react";
import { View } from "react-native";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import type { PictureToken } from "../cellar/image-source";
import { avatarSource, initialOf } from "./avatar-source";

/**
 * A person as a round picture, as the web's PersonAvatar (apps/web/src/features/account/avatar.tsx): their profile photo
 * when there is one, otherwise the first letter of their name. Decorative: the name is always written beside it.
 *
 * The photo is private to the person and their households, and the server says so again for every request (`no-store`),
 * so it is fetched with the bearer token and never kept in the image caches: someone who left the household is not
 * shown from memory.
 */
export function PersonAvatar({
  name,
  url,
  base,
  accessToken,
  size,
}: {
  name: string;
  /** As the API gives it: a path of its own, or null. */
  url: string | null;
  base: string;
  accessToken: PictureToken | null;
  size: number;
}) {
  const styles = useStyles();
  const [broken, setBroken] = useState<string | null>(null);
  const source = avatarSource(url, base, accessToken);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.circle, { width: size, height: size, borderRadius: size / 2 }]}
    >
      <Text
        maxFontSizeMultiplier={1}
        serif
        style={{ fontSize: size * 0.5, lineHeight: size * 0.62 }}
        tone="onAccent"
      >
        {initialOf(name)}
      </Text>
      {source && broken !== source.uri ? (
        <Image
          cachePolicy="none"
          contentFit="cover"
          onError={() => setBroken(source.uri)}
          source={source}
          style={styles.photo}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  circle: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    backgroundColor: colors.accent,
  },
  photo: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
}));
