import { formatVintage, placeLine, type WishedWine, type WishlistItem } from "@cellr/domain";
import type { ReactNode } from "react";
import { View } from "react-native";
import { useLocale } from "use-intl";
import { BottleTile, labelMark } from "../../ui/bottle";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Press } from "../../ui/press";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, space } from "../../ui/tokens";
import type { Translate } from "../places/copy";
import { addedByLine, firstWish } from "./card";
import { WishTags, wishTags } from "./wish-tags";

/** What can be done with a wish, on its card in the list. */
export interface WishActions {
  onOpen: (wish: WishlistItem) => void;
  onBought: (wish: WishlistItem) => void;
  onEdit: (wish: WishlistItem) => void;
  onRemove: (wish: WishlistItem) => void;
}

/**
 * One wine on the wishlist. A tap on it opens the full card (wish-screen.tsx). With one wish for it, that is all in one;
 * with several (any vintage, and a year), each has its own line under the wine, which opens that wish, and its own
 * buttons.
 */
export function WishedWineCard({
  wine,
  currency,
  saysWho,
  suits,
  busyWith,
  failed,
  t,
  ...actions
}: {
  wine: WishedWine;
  currency: string;
  /** Whether several people put wines on this list, so that a card says who. */
  saysWho: boolean;
  /** Whether it suits the taste of whoever looks. */
  suits: boolean;
  /** The wish that is being taken off. */
  busyWith: string | null;
  /** What went wrong with a wish's removal, under that wish. */
  failed: (wish: WishlistItem) => ReactNode;
  t: Translate;
} & WishActions) {
  const styles = useStyles();
  const locale = useLocale();
  const name = `${wine.producer} ${wine.wineName}`;
  const where = placeLine(wine.region, wine.countryCode, locale);
  const first = firstWish(wine);
  const only = wine.wishes.length === 1 ? first : null;
  const vintageOf = ({ year }: WishlistItem) =>
    year === null ? t("wishlist.anyVintage") : formatVintage(year);
  const who = (wish: WishlistItem) => (saysWho ? addedByLine(t, wish) : null);
  // with several wishes the wine says what holds for all of them, and each line what is its own
  const top = only ?? { maxPriceCents: null, inCellar: wine.inCellar };
  const topTags = wishTags(t, top, { currency, locale });

  const buttons = (wish: WishlistItem) => {
    const about = only ? name : `${name}, ${vintageOf(wish)}`;
    const busy = busyWith === wish.id;
    return (
      <View style={styles.actions}>
        <Button
          needsConnection
          accessibilityHint={t("mobile.mine.wishlist.boughtHint", { wine: about })}
          disabled={busy}
          label={t("wishlist.bought")}
          onPress={() => actions.onBought(wish)}
        />
        <Button
          needsConnection
          accessibilityHint={about}
          disabled={busy}
          kind="secondary"
          label={t("wishlist.edit")}
          onPress={() => actions.onEdit(wish)}
        />
        <Button
          needsConnection
          accessibilityHint={about}
          busy={busy}
          kind="quiet"
          label={t("wishlist.remove")}
          onPress={() => actions.onRemove(wish)}
        />
      </View>
    );
  };

  return (
    <Card>
      <Press
        accessibilityHint={t("mobile.mine.wishlist.openHint")}
        accessibilityLabel={[
          name,
          only ? vintageOf(only) : null,
          where,
          topTags.price,
          topTags.have,
          suits ? t("mobile.mine.taste.suits") : null,
          only?.note,
          only ? who(only) : null,
        ]
          .filter(Boolean)
          .join(", ")}
        accessibilityRole="button"
        onPress={() => actions.onOpen(first)}
        style={styles.wine}
      >
        <View style={styles.head}>
          <BottleTile
            bottle={92}
            mark={labelMark(wine.producer, wine.wineName)}
            style={styles.tile}
            type={wine.type}
          />
          <View style={styles.words}>
            <Eyebrow>{wine.producer}</Eyebrow>
            <Text serif variant="title">
              {wine.wineName}
            </Text>
            <Text tone="ink2" variant="small">
              {[only ? vintageOf(only) : null, where].filter(Boolean).join(" · ")}
            </Text>
            {topTags.price || topTags.have || suits ? (
              <View style={styles.tags}>
                <WishTags currency={currency} item={top} suits={suits} t={t} />
              </View>
            ) : null}
          </View>
        </View>
        {only ? <Own note={only.note} who={who(only)} /> : null}
      </Press>
      {only ? (
        <>
          {failed(only)}
          {buttons(only)}
        </>
      ) : (
        wine.wishes.map((wish) => (
          <View key={wish.id} style={styles.wish}>
            <Press
              accessibilityHint={t("mobile.mine.wishlist.openHint")}
              accessibilityLabel={[
                vintageOf(wish),
                wishTags(t, wish, { currency, locale }).price,
                wish.note,
                who(wish),
              ]
                .filter(Boolean)
                .join(", ")}
              accessibilityRole="button"
              onPress={() => actions.onOpen(wish)}
              style={styles.wine}
            >
              <View style={styles.line}>
                <Text weight="semibold">{vintageOf(wish)}</Text>
                <WishTags
                  currency={currency}
                  item={{ maxPriceCents: wish.maxPriceCents, inCellar: 0 }}
                  t={t}
                />
              </View>
              <Own note={wish.note} who={who(wish)} />
            </Press>
            {failed(wish)}
            {buttons(wish)}
          </View>
        ))
      )}
    </Card>
  );
}

/** What is somebody's own about a wish: the note, and who put it on the list. */
function Own({ note, who }: { note: string | null; who: string | null }) {
  const styles = useStyles();
  return (
    <>
      {note ? (
        <View style={styles.note}>
          <Text>{note}</Text>
        </View>
      ) : null}
      {who ? (
        <Text tone="ink2" variant="caption">
          {who}
        </Text>
      ) : null}
    </>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  wine: { gap: space.md },
  head: { flexDirection: "row", gap: space.lg },
  tile: { width: 72, height: 112 },
  words: { flex: 1, gap: space.xxs },
  tags: { marginTop: space.sm },
  line: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.md },
  wish: {
    gap: space.md,
    paddingTop: space.lg,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
  },
  note: {
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radii.tile,
    borderCurve: "continuous",
    backgroundColor: colors.raised,
  },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
}));
