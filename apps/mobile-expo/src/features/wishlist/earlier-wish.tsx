import { formatVintage, type WishlistItem } from "@cellr/domain";
import { Notice } from "../../ui/states";
import type { Translate } from "../places/copy";

/**
 * After an earlier try with other details: what is on the list for that wine and vintage now (writes.ts, `earlier`).
 * Where "See your wishlist" goes is the screen's: a scan stays under it, a form that came from the list goes back to it.
 */
export function EarlierWish({
  earlier,
  onSee,
  note,
  t,
}: {
  earlier: { wish: WishlistItem; exact: boolean };
  onSee: () => void;
  /** What the person can still do where they are. */
  note?: string;
  t: Translate;
}) {
  const { wish, exact } = earlier;
  return (
    <Notice
      action={{ label: t("wishlist.seeWishlist"), onPress: onSee }}
      message={t(exact ? "mobile.mine.wishlist.earlier" : "mobile.mine.wishlist.already", {
        wine: `${wish.producer} ${wish.wineName}`,
        vintage: wish.year === null ? t("wishlist.anyVintage") : formatVintage(wish.year),
      })}
      note={[t("mobile.mine.wishlist.earlierNote"), note].filter(Boolean).join(" ")}
      tone="info"
    />
  );
}
