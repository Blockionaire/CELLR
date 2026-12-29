import { formatVintage, type WishlistItem } from "@cellr/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { wishlistKey } from "../../api/keys";
import { fetchWishlist } from "../../api/wishlist";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useMounted, type AddScope } from "../add/hooks";
import { useRefreshingWrite, useSameHousehold } from "../mine/hooks";
import { WriteFailed } from "../mine/read-screen";
import type { Translate } from "../places/copy";
import { wishesMet, type Saved } from "./after-add";
import { createPutBack, takeOff, type PutBack } from "./writes";

/**
 * BOTTLES WERE ADDED OF A WINE THAT IS ON THE WISHLIST, by hand or by scan, from "Bought it" or not: take the wish off,
 * or keep it for next time? Nothing leaves the list unasked; whoever goes on without an answer keeps the wish. The
 * bottles are saved either way. When the list cannot be read nothing is asked: the wish is there to remove by hand.
 */
export function WishesAfterAdd({
  scope,
  saved,
  asked = null,
  t,
}: {
  scope: AddScope;
  saved: readonly Saved[];
  /** The wish "Bought it" was tapped on: asked about at once, and also when another vintage was bought. */
  asked?: WishlistItem | null;
  t: Translate;
}) {
  const household = scope.householdId;
  const list = useQuery({
    queryKey: wishlistKey(scope.userId, household ?? "none"),
    queryFn: ({ signal }) => fetchWishlist(scope.api, signal),
    enabled: household !== null && saved.length > 0,
  });
  const [known, setKnown] = useState<readonly WishlistItem[]>(() => (asked ? [asked] : []));
  const met = wishesMet(known, list.data?.items, saved);
  if (met !== known) setKnown(met);
  return met.map((wish) => (
    <WishQuestion key={`${wish.wineId}:${wish.year}`} scope={scope} t={t} wish={wish} />
  ));
}

function WishQuestion({ wish, scope, t }: { wish: WishlistItem; scope: AddScope; t: Translate }) {
  const styles = useStyles();
  const mounted = useMounted();
  const current = useSameHousehold(scope);
  const removal = useRefreshingWrite<"removed">(scope, ["wishlist"]);
  const undo = useRefreshingWrite<"back">(scope, ["wishlist"]);
  const [kept, setKept] = useState(false);
  const [removed, setRemoved] = useState<PutBack | null>(null);
  const pending = removal.state.status === "pending";

  const take = async () => {
    if (removal.busy()) return;
    const done = await removal.run(() => takeOff(scope.api, wish.id, current));
    if (done.status === "done") setRemoved(createPutBack(scope.api, wish, mounted));
  };
  const bringBack = async (back: PutBack) => {
    if (undo.busy()) return;
    const done = await undo.run(back.send);
    if (done.status !== "done") return;
    setRemoved(null);
    setKept(true);
  };

  const vintage = wish.year === null ? t("wishlist.anyVintage") : formatVintage(wish.year);
  if (kept) return <Notice message={t("mobile.mine.wishlist.after.kept")} tone="ok" />;
  if (removed)
    return (
      <Card>
        <Notice message={t("wishlist.boughtRemoved")} tone="ok" />
        <Button
          busy={undo.state.status === "pending"}
          kind="quiet"
          label={t("wishlist.undo")}
          needsConnection
          onPress={() => void bringBack(removed)}
        />
        <WriteFailed
          note={removed.open() ? t("mobile.mine.wishlist.checksFirst") : null}
          state={undo.state}
          t={t}
        />
      </Card>
    );
  return (
    <Card>
      <View accessible style={styles.words}>
        <Text variant="headline">{t("mobile.mine.wishlist.after.title")}</Text>
        <Text tone="ink2">{`${wish.producer} ${wish.wineName}, ${vintage}`}</Text>
        <Text tone="ink2">{t("mobile.mine.wishlist.after.question")}</Text>
      </View>
      <Button
        busy={pending}
        label={t("mobile.mine.wishlist.after.takeOff")}
        needsConnection
        onPress={() => void take()}
      />
      <Button
        disabled={pending}
        kind="secondary"
        label={t("mobile.mine.wishlist.after.keep")}
        onPress={() => setKept(true)}
      />
      <WriteFailed state={removal.state} t={t} />
    </Card>
  );
}

const useStyles = makeStyles(() => ({ words: { gap: space.xs } }));
