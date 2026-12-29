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
import {
  answered,
  asking,
  canUndo,
  NO_WISH,
  stillAsked,
  wishOf,
  type WishStand,
} from "./wish-of-scan";

/**
 * A SCANNED WINE TO THE WISHLIST instead of the cellar (the web's "Not buying it? Save to wishlist"), for a bottle in a
 * shop or a restaurant: one tap in the review, with the wine and the vintage as they stand there. The writes and their
 * rules (one wish per wine and vintage, a lost answer, the household it began in) are the wishlist's own
 * (features/wishlist/writes.ts), where it stands is wish-of-scan.ts. The scan stays behind it until the person goes on,
 * so Undo brings the review back as it was. `onBusy`: the way out is held while a request is on its way.
 */
export function useScanWish(
  scope: AddScope,
  { onWished, onBusy }: { onWished: (wished: boolean) => void; onBusy: (busy: boolean) => void },
) {
  const mounted = useMounted();
  const [add] = useState(() => createWishAdd(scope.api, mounted));
  const save = useRefreshingWrite<WishAdded>(scope, ["wishlist"]);
  const removal = useRefreshingWrite<"removed">(scope, ["wishlist"]);
  const [stand, setStand] = useState<WishStand>(NO_WISH);
  const held = async <T,>(work: Promise<T>): Promise<T> => {
    onBusy(true);
    try {
      return await work;
    } finally {
      onBusy(false);
    }
  };
  return {
    busy: save.state.status === "pending",
    /** An attempt may have gone through: the next one looks on the list first. */
    unsettled: add.open(),
    state: save.state,
    stand,
    removing: removal.state,
    async send(draft: ScanDraft, vintageReady: boolean) {
      if (!draft.choice || draft.busy || save.busy()) return;
      const asked = asking(draft, vintageReady);
      setStand(asked);
      const outcome = await held(save.run(add.send(draft.choice, wishOf(draft, vintageReady))));
      if (outcome.status !== "done") return;
      save.reset();
      const now = answered(asked, outcome.result);
      setStand(now);
      if (!now.wished) return;
      removal.reset();
      onWished(true);
    },
    async undo(said: string) {
      const { wished } = stand;
      if (!wished || !canUndo(stand)) return;
      const outcome = await held(removal.run(() => takeOff(scope.api, wished.wish.id, mounted)));
      if (outcome.status !== "done") return;
      setStand(NO_WISH);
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
  const onList = wish.state.status === "failed" && alreadyThere(wish.state.error);
  // what the list had is said of the wine and vintage that were asked for, not of another
  const asked = stillAsked(wish.stand, draft, vintageReady);
  const { earlier } = wish.stand;
  // over the scanner, never instead of it: "back" is this review again
  const seeWishlist = () => router.push("/wishlist");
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
      {onList ? (
        asked ? (
          <Notice
            action={{ label: t("wishlist.seeWishlist"), onPress: seeWishlist }}
            message={t("errors.known.onWishlist")}
            note={t("mobile.add.wish.stillHere")}
            tone="info"
          />
        ) : null
      ) : (
        <WriteFailed
          note={wish.unsettled ? t("mobile.mine.wishlist.checksFirst") : null}
          state={wish.state}
          t={t}
        />
      )}
      {earlier && asked ? (
        <EarlierWish
          earlier={earlier}
          note={t("mobile.add.wish.stillHere")}
          onSee={seeWishlist}
          t={t}
        />
      ) : null}
    </View>
  );
}

/** It is on the wishlist: what is on it, and the ways on. */
export function WishedDone({
  wish,
  item,
  onAnother,
  t,
}: {
  wish: ScanWish;
  item: WishlistItem;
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
      {canUndo(wish.stand) ? (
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
