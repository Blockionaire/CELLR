import type { VintageDetail } from "@cellr/domain";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { wishlistKey } from "../../api/keys";
import { fetchWishlist } from "../../api/wishlist";
import { Button } from "../../ui/button";
import { useOpenOnce } from "../../ui/open-once";
import type { CellarContext } from "../cellar/hooks";
import { useText } from "../places/hooks";
import { wishFor } from "./after-add";

/**
 * "WANT AGAIN" ON A WINE'S PAGE, also of one that is finished (History opens it): the wishlist's own add with this wine
 * chosen, for any vintage unless the person types one. When there is a wish for it already, the way to that wish. Until
 * the list is read, or when it cannot be, it offers to add: the server refuses a second wish for the same wine.
 */
export function WantAgain({ context, detail }: { context: CellarContext; detail: VintageDetail }) {
  const t = useText();
  const router = useRouter();
  const openOnce = useOpenOnce();
  const list = useQuery({
    queryKey: wishlistKey(context.userId, context.householdId ?? "none"),
    queryFn: ({ signal }) => fetchWishlist(context.runtime.api, signal),
    enabled: context.householdId !== null,
  });
  const wish = wishFor(list.data?.items, { wineId: detail.wine.id, year: detail.year });
  if (wish)
    return (
      <Button
        icon="heart.fill"
        kind="secondary"
        label={t("wishlist.savedTitle")}
        onPress={() =>
          openOnce(() => router.push({ pathname: "/wishlist/[id]", params: { id: wish.id } }))
        }
      />
    );
  return (
    <Button
      accessibilityHint={t("mobile.mine.wishlist.againHint")}
      icon="heart"
      kind="secondary"
      label={t("mobile.mine.wishlist.again")}
      needsConnection
      onPress={() =>
        openOnce(() =>
          router.push({ pathname: "/wishlist/add", params: { vintage: detail.vintageId } }),
        )
      }
    />
  );
}
