import type { WishlistItem } from "@cellr/domain";
import { useCallback, useEffect } from "react";
import { Notice } from "../../ui/states";
import { useRefreshingWrite, useSameHousehold } from "../mine/hooks";
import { WriteFailed } from "../mine/read-screen";
import type { AddScope } from "../add/hooks";
import type { Translate } from "../places/copy";
import { takeOff } from "./writes";

/**
 * After "Bought it": the bottles are in the cellar, so the wish comes off the list, once, as this appears over the
 * add's last step (the web does it there too). A failure is said with a way to try again; the bottles stay saved
 * either way, and the wish can always be removed from the list by hand.
 */
export function BoughtWish({
  wish,
  scope,
  t,
}: {
  wish: WishlistItem;
  scope: AddScope;
  t: Translate;
}) {
  const { state, run } = useRefreshingWrite<"removed">(scope, ["wishlist"]);
  const { api } = scope;
  const current = useSameHousehold(scope);
  const take = useCallback(
    () => void run(() => takeOff(api, wish.id, current)),
    [run, api, wish.id, current],
  );
  useEffect(take, [take]);
  if (state.status === "done") return <Notice message={t("wishlist.boughtRemoved")} tone="ok" />;
  return <WriteFailed onRetry={take} state={state} t={t} />;
}
