import { formatMoney, type WishlistItem } from "@cellr/domain";
import { View } from "react-native";
import { useLocale } from "use-intl";
import { Icon } from "../../ui/icon";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, space } from "../../ui/tokens";
import type { Translate } from "../places/copy";

/** What a wish's tags say, for VoiceOver as well: the most it may cost, and how many are in the cellar already. */
export function wishTags(
  t: Translate,
  item: Pick<WishlistItem, "maxPriceCents" | "inCellar">,
  { currency, locale }: { currency: string; locale: string },
): { price: string | null; have: string | null } {
  return {
    price:
      item.maxPriceCents === null
        ? null
        : t("wishlist.upTo", { price: formatMoney(item.maxPriceCents, currency, locale) }),
    have: item.inCellar > 0 ? t("wishlist.inCellar", { count: item.inCellar }) : null,
  };
}

/** The tags themselves, on the list's card and on the wine's full one. Draws nothing when there is nothing to say. */
export function WishTags({
  item,
  currency,
  suits = false,
  t,
}: {
  item: Pick<WishlistItem, "maxPriceCents" | "inCellar">;
  currency: string;
  /** It suits my own taste, by my stars (packages/domain/src/taste-match.ts). */
  suits?: boolean;
  t: Translate;
}) {
  const styles = useStyles();
  const { price, have } = wishTags(t, item, { currency, locale: useLocale() });
  if (!price && !have && !suits) return null;
  return (
    <View style={styles.tags}>
      {price ? (
        <View style={styles.tag}>
          <Text variant="caption" weight="semibold">
            {price}
          </Text>
        </View>
      ) : null}
      {have ? (
        <View style={[styles.tag, styles.have]}>
          <View style={styles.dot} />
          <Text style={styles.haveText} variant="caption" weight="semibold">
            {have}
          </Text>
        </View>
      ) : null}
      {suits ? (
        <View style={styles.tag}>
          <Icon name="star.fill" size={11} />
          <Text variant="caption" weight="semibold">
            {t("mobile.mine.taste.suits")}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  tags: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radii.pill,
    backgroundColor: colors.raised,
  },
  have: { backgroundColor: colors.readyBg },
  haveText: { color: colors.readyInk },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.ready },
}));
