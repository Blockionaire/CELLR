import { formatVintage, type WishlistItem } from "@cellr/domain";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { wishlistKey } from "../../api/keys";
import { fetchWishlist } from "../../api/wishlist";
import { say } from "../../ui/announce";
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
import { createWishQuestion, wishesMet, type Saved, type WishAnswer } from "./after-add";
import { createPutBack } from "./writes";

/**
 * BOTTLES WERE ADDED OF A WINE THAT IS ON THE WISHLIST, by hand or by scan, from "Bought it" or not: take the wish off,
 * or keep it for next time? Nothing leaves the list unasked; whoever goes on without an answer keeps the wish. The
 * bottles are saved either way. When the list cannot be read nothing is asked: the wish is there to remove by hand.
 *
 * It comes when the list is read, a moment after the rest: it stands under the page's buttons, and VoiceOver says that
 * it is there.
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
    <Question key={`${wish.wineId}:${wish.year}`} scope={scope} t={t} wish={wish} />
  ));
}

function Question({ wish, scope, t }: { wish: WishlistItem; scope: AddScope; t: Translate }) {
  const styles = useStyles();
  const mounted = useMounted();
  const current = useSameHousehold(scope);
  const [question] = useState(() => createWishQuestion(scope.api, wish, current));
  const [back] = useState(() => createPutBack(scope.api, wish, mounted));
  const answering = useRefreshingWrite<WishAnswer>(scope, ["wishlist"]);
  const undo = useRefreshingWrite<"back">(scope, ["wishlist"]);
  const [answer, setAnswer] = useState<WishAnswer | null>(null);
  const { state } = answering;
  const pending = state.status === "pending";
  /** The removal may have gone through: "Keep it" asks the list before it says anything. */
  const unsure = state.status !== "idle" && state.status !== "done" && state.uncertain;

  const take = async () => {
    if (answering.busy()) return;
    const done = await answering.run(question.take);
    if (done.status === "done") setAnswer(done.result);
  };
  const keep = async () => {
    if (answering.busy()) return;
    if (!question.unsure()) return setAnswer("kept");
    const done = await answering.run(question.keep);
    if (done.status === "done") setAnswer(done.result);
  };
  const bringBack = async () => {
    if (undo.busy()) return;
    const done = await undo.run(back.send);
    if (done.status === "done") setAnswer("kept");
  };

  const vintage = wish.year === null ? t("wishlist.anyVintage") : formatVintage(wish.year);
  const wine = `${wish.producer} ${wish.wineName}, ${vintage}`;
  const title = t("mobile.mine.wishlist.after.title");
  const ask = t("mobile.mine.wishlist.after.question");
  // after what was added, which is being said now
  const spoken = `${title} ${wine}. ${ask}`;
  useEffect(() => say(spoken), [spoken]);

  if (answer === "kept") return <Notice message={t("mobile.mine.wishlist.after.kept")} tone="ok" />;
  if (answer === "removed")
    return (
      <Card>
        <Notice message={t("wishlist.boughtRemoved")} tone="ok" />
        <Button
          busy={undo.state.status === "pending"}
          kind="quiet"
          label={t("wishlist.undo")}
          needsConnection
          onPress={() => void bringBack()}
        />
        <WriteFailed
          note={back.open() ? t("mobile.mine.wishlist.checksFirst") : null}
          state={undo.state}
          t={t}
        />
      </Card>
    );
  return (
    <Card>
      <View accessible style={styles.words}>
        <Text variant="headline">{title}</Text>
        <Text tone="ink2">{wine}</Text>
        <Text tone="ink2">{ask}</Text>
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
        needsConnection={unsure}
        onPress={() => void keep()}
      />
      <WriteFailed
        note={unsure ? t("mobile.mine.wishlist.after.unsure") : null}
        state={state}
        t={t}
      />
    </Card>
  );
}

const useStyles = makeStyles(() => ({ words: { gap: space.xs } }));
