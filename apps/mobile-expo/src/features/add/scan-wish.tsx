import { formatVintage, type WishlistItem } from "@cellr/domain";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import type { ScanDraft } from "../../scan/store";
import { say, useAnnounce } from "../../ui/announce";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Icon } from "../../ui/icon";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useRefreshingWrite } from "../mine/hooks";
import { WriteFailed } from "../mine/read-screen";
import { EarlierWish } from "../wishlist/earlier-wish";
import { alreadyThere, createWishAdd, takeOff, type WishAdded } from "../wishlist/writes";
import type { Translate } from "./copy";
import { useMounted, type AddScope } from "./hooks";
import { wishOf } from "./wish-of-scan";

/**
 * A SCANNED WINE TO THE WISHLIST instead of the cellar (the web's "Not buying it? Save to wishlist"), for a bottle in a
 * shop or a restaurant: one tap in the review, with the wine and the vintage as they stand there. The writes and their
 * rules (one wish per wine and vintage, a lost answer, the household it began in) are the wishlist's own
 * (features/wishlist/writes.ts). The scan stays behind it until the person goes on, so Undo brings the review back as it was.
 */
export function useScanWish(scope: AddScope, onWished: (wished: boolean) => void) {
  const mounted = useMounted();
  const [add] = useState(() => createWishAdd(scope.api, mounted));
  const save = useRefreshingWrite<WishAdded>(scope, ["wishlist"]);
  const removal = useRefreshingWrite<"removed">(scope, ["wishlist"]);
  const [wished, setWished] = useState<{ wish: WishlistItem; mine: boolean } | null>(null);
  const [earlier, setEarlier] = useState<{ wish: WishlistItem; exact: boolean } | null>(null);
  return {
    busy: save.state.status === "pending",
    /** An attempt may have gone through: the next one looks on the list first. */
    unsettled: add.open(),
    state: save.state,
    wished,
    earlier,
    removing: removal.state,
    async send(draft: ScanDraft, vintageReady: boolean) {
      if (!draft.choice || draft.busy || save.busy()) return;
      setEarlier(null);
      const outcome = await save.run(add.send(draft.choice, wishOf(draft, vintageReady)));
      if (outcome.status !== "done") return;
      save.reset();
      const { result } = outcome;
      if (result.kind === "earlier") return setEarlier(result);
      removal.reset();
      setWished(result);
      onWished(true);
    },
    async undo(said: string) {
      if (!wished) return;
      const outcome = await removal.run(() => takeOff(scope.api, wished.wish.id, mounted));
      if (outcome.status !== "done") return;
      setWished(null);
      onWished(false);
      say(said);
    },
  };
}
export type ScanWish = ReturnType<typeof useScanWish>;

/** In the review, before the bottles' own details: nobody scrolls past the places for a wine they do not buy. */
export function ToWishlist({
  wish,
  draft,
  vintageReady,
  t,
}: {
  wish: ScanWish;
  draft: ScanDraft;
  vintageReady: boolean;
  t: Translate;
}) {
  const styles = useStyles();
  const router = useRouter();
  const { choice } = draft;
  const { year } = wishOf(draft, vintageReady);
  const there = wish.state.status === "failed" && alreadyThere(wish.state.error);
  return (
    <View style={styles.part}>
      <Button
        needsConnection
        accessibilityHint={t("mobile.add.wish.hint")}
        busy={wish.busy}
        disabled={!choice || draft.busy !== null}
        icon="heart"
        kind="secondary"
        label={t("mobile.add.wish.action")}
        onPress={() => void wish.send(draft, vintageReady)}
      />
      <Text tone="ink2" variant="small">
        {choice
          ? t("mobile.add.wish.as", {
              wine: `${choice.wine.producer} ${choice.wine.name}`,
              vintage: year === null ? t("wishlist.anyVintage") : formatVintage(year),
            })
          : t("scan.review.pickFirst")}
      </Text>
      {there ? (
        <Notice
          action={{
            label: t("wishlist.seeWishlist"),
            onPress: () => router.dismissTo("/wishlist"),
          }}
          message={t("errors.known.onWishlist")}
          tone="info"
        />
      ) : (
        <WriteFailed
          note={wish.unsettled ? t("mobile.mine.wishlist.checksFirst") : null}
          state={wish.state}
          t={t}
        />
      )}
      {wish.earlier ? <EarlierWish earlier={wish.earlier} t={t} /> : null}
    </View>
  );
}

/** It is on the wishlist: what is on it, and the ways on. */
export function WishedDone({
  wish,
  wished: { wish: item, mine },
  onAnother,
  t,
}: {
  wish: ScanWish;
  wished: { wish: WishlistItem; mine: boolean };
  onAnother: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const router = useRouter();
  const wine = `${item.producer} ${item.wineName}`;
  const vintage = item.year === null ? t("wishlist.anyVintage") : formatVintage(item.year);
  const removing = wish.removing.status === "pending";
  useAnnounce(`${t("wishlist.savedTitle")}. ${wine}, ${vintage}`);
  return (
    <Card>
      <View accessible style={styles.done}>
        <Icon name="checkmark.circle.fill" size={30} />
        <View style={styles.words}>
          <Text tone="ink2" variant="small" weight="medium">
            {t("wishlist.savedTitle")}
          </Text>
          <Text variant="headline">{wine}</Text>
          <Text tone="ink2">{vintage}</Text>
        </View>
      </View>
      <Button disabled={removing} label={t("scan.another")} onPress={onAnother} />
      <Button
        disabled={removing}
        kind="secondary"
        label={t("wishlist.seeWishlist")}
        onPress={() => router.dismissTo("/wishlist")}
      />
      {mine ? (
        <Button
          needsConnection
          accessibilityHint={t("mobile.add.wish.undoHint")}
          busy={removing}
          kind="quiet"
          label={t("wishlist.undo")}
          onPress={() => void wish.undo(t("wishlist.boughtRemoved"))}
        />
      ) : null}
      <WriteFailed state={wish.removing} t={t} />
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  part: { gap: space.sm },
  done: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  words: { flex: 1, gap: space.xxs },
}));
