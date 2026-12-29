import { useRouter } from "expo-router";
import { useWindowDimensions, View } from "react-native";
import { Icon, type IconProps } from "../../ui/icon";
import { useOpenOnce } from "../../ui/open-once";
import { Press } from "../../ui/press";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, shadows, space } from "../../ui/tokens";
import { useText } from "../places/hooks";
import { ONE_COLUMN_SCALE } from "./grid";

/** The three ways on from the cellar, in the order they are shown; `about` is what VoiceOver says of each. */
export const TILES = [
  {
    to: "/wishlist",
    icon: "heart",
    title: "wishlist.title",
    about: "mobile.mine.wishlist.row",
  },
  {
    to: "/taste-profile",
    icon: "slider.horizontal.3",
    title: "mobile.cellar.tiles.taste",
    about: "taste.entryBody",
  },
  {
    to: "/insights",
    icon: "chart.bar",
    title: "insightsEntry.title",
    about: "mobile.mine.insights.row",
  },
] as const satisfies readonly {
  to: string;
  icon: IconProps["name"];
  title: string;
  about: string;
}[];

/**
 * A row of three tiles at the top of the Cellar: the wishlist, my taste and Insights, which are also in Profile. Side by
 * side and equally wide; at the largest text sizes under each other, so that no name is squeezed or cut off.
 */
export function CellarTiles() {
  const styles = useStyles();
  const t = useText();
  const router = useRouter();
  const openOnce = useOpenOnce();
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale >= ONE_COLUMN_SCALE;
  return (
    <View style={stacked ? styles.column : styles.row}>
      {TILES.map(({ to, icon, title, about }) => (
        <Press
          accessibilityHint={t(about)}
          accessibilityLabel={t(title)}
          accessibilityRole="button"
          key={to}
          onPress={() => openOnce(() => router.push(to))}
          style={[styles.tile, stacked ? styles.wide : styles.third]}
        >
          <View style={styles.round}>
            <Icon color="accentFg" name={icon} size={18} />
          </View>
          <Text style={stacked ? styles.name : styles.center} variant="small" weight="semibold">
            {t(title)}
          </Text>
        </Press>
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ colors, scheme }) => ({
  row: { flexDirection: "row", gap: space.sm },
  column: { gap: space.sm },
  tile: {
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.sm,
    paddingVertical: space.md,
    borderRadius: radii.card,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
    boxShadow: scheme === "dark" ? undefined : shadows.raised,
  },
  third: { flex: 1 },
  wide: { flexDirection: "row", gap: space.md, paddingHorizontal: space.lg },
  round: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.raised,
  },
  center: { textAlign: "center" },
  name: { flex: 1 },
}));
