import { formatVintage, type WishlistItem } from "@cellr/domain";
import { useRouter } from "expo-router";
import { Notice } from "../../ui/states";
import type { Translate } from "../places/copy";

/** After an earlier try with other details: what is on the list for that wine and vintage now (writes.ts, `earlier`). */
export function EarlierWish({
  earlier,
  t,
}: {
  earlier: { wish: WishlistItem; exact: boolean };
  t: Translate;
}) {
  const router = useRouter();
  const { wish, exact } = earlier;
  return (
    <Notice
      action={{
        label: t("wishlist.seeWishlist"),
        onPress: () => router.dismissTo("/wishlist"),
      }}
      message={t(exact ? "mobile.mine.wishlist.earlier" : "mobile.mine.wishlist.already", {
        wine: `${wish.producer} ${wish.wineName}`,
        vintage: wish.year === null ? t("wishlist.anyVintage") : formatVintage(wish.year),
      })}
      note={t("mobile.mine.wishlist.earlierNote")}
      tone="info"
    />
  );
}
