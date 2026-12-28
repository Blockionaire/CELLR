import {
  formatMoney,
  formatVintage,
  placeLine,
  type WishlistItem,
  type WishlistView,
} from "@cellr/domain";
import { useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { useLocale } from "use-intl";
import { wishlistKey } from "../../api/keys";
import { fetchWishlist } from "../../api/wishlist";
import { BottleTile, labelMark } from "../../ui/bottle";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { EmptyState } from "../../ui/empty-state";
import { Notice } from "../../ui/states";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, space } from "../../ui/tokens";
import { useAccountScope, useText, type AccountScope } from "../account/hooks";
import { useMounted } from "../add/hooks";
import { useRead, useRefreshingWrite, useSameHousehold } from "../mine/hooks";
import { ReadScreen, WriteFailed } from "../mine/read-screen";
import type { Translate } from "../places/copy";
import { EditWishSheet } from "./edit-wish-sheet";
import { createPutBack, takeOff, type PutBack } from "./writes";

/**
 * THE WISHLIST, as the web's (apps/web/src/features/wishlist/wishlist-screen.tsx): the wines the household would
 * like to buy, each with its vintage or any, the most it should cost, how many are in the cellar already and a note.
 * "Bought it" opens adding by hand with the wine chosen (app/add.tsx, `wish`); "Edit" a sheet; "Remove" takes it off
 * at once, with Undo in a bar under the list (the web's toast).
 */
export function WishlistScreen() {
  const scope = useAccountScope();
  if (!scope) return null;
  return <Wishlist key={scope.key} scope={scope} />;
}

/** What was done last, said in the bar under the list. */
type Outcome = { kind: "removed"; back: PutBack } | { kind: "updated" } | null;

function Wishlist({ scope }: { scope: AccountScope }) {
  const t = useText();
  const read = useRead<WishlistView>(scope, wishlistKey, fetchWishlist);
  const mounted = useMounted();
  const current = useSameHousehold(scope);
  const [editing, setEditing] = useState<WishlistItem | null>(null);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const removal = useRefreshingWrite<"removed">(scope, ["wishlist"]);
  const undo = useRefreshingWrite<"back">(scope, ["wishlist"]);
  /** The wish the removal is about: its card is busy, or says what went wrong. */
  const [target, setTarget] = useState<string | null>(null);

  const remove = async (item: WishlistItem) => {
    if (removal.busy() || undo.busy()) return;
    if (target !== item.id) removal.reset();
    setTarget(item.id);
    setOutcome(null);
    undo.reset();
    const done = await removal.run(() => takeOff(scope.api, item.id, current));
    if (done.status !== "done") return;
    removal.reset();
    setTarget(null);
    setOutcome({ kind: "removed", back: createPutBack(scope.api, item, mounted) });
  };

  const bringBack = async (back: PutBack) => {
    const done = await undo.run(back.send);
    if (done.status === "done") setOutcome(null);
  };

  const pinned =
    outcome === null ? undefined : outcome.kind === "updated" ? (
      <Notice message={t("wishlist.updated")} tone="ok" />
    ) : undo.state.status === "failed" ? (
      <WriteFailed
        note={outcome.back.open() ? t("mobile.mine.wishlist.checksFirst") : null}
        onRetry={() => void bringBack(outcome.back)}
        state={undo.state}
        t={t}
      />
    ) : (
      <Notice
        action={{
          label: t("wishlist.undo"),
          onPress: () => void bringBack(outcome.back),
          busy: undo.state.status === "pending",
        }}
        message={t("wishlist.removed")}
        tone="ok"
      />
    );

  return (
    <>
      <ReadScreen
        failed={t("mobile.mine.wishlist.failed")}
        loading={t("mobile.mine.wishlist.loading")}
        shape="list"
        pinned={pinned}
        read={read}
        scope={scope}
        t={t}
      >
        {(data) => (
          <WishlistBody
            data={data}
            target={target}
            onEdit={(item) => {
              setOutcome(null);
              setEditing(item);
            }}
            onRemove={(item) => void remove(item)}
            removal={removal.state}
            t={t}
          />
        )}
      </ReadScreen>
      {editing ? (
        <EditWishSheet
          currency={read.data?.currency ?? "EUR"}
          item={editing}
          key={editing.id}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setOutcome({ kind: "updated" });
          }}
          scope={scope}
          t={t}
        />
      ) : null}
    </>
  );
}

function WishlistBody({
  data,
  removal,
  target,
  onEdit,
  onRemove,
  t,
}: {
  data: WishlistView;
  removal: ReturnType<typeof useRefreshingWrite<"removed">>["state"];
  /** The wish `removal` is about. */
  target: string | null;
  onEdit: (item: WishlistItem) => void;
  onRemove: (item: WishlistItem) => void;
  t: Translate;
}) {
  const router = useRouter();
  const styles = useStyles();
  const add = (
    <Button
      needsConnection
      icon="plus"
      label={t("wishlist.add")}
      onPress={() => router.push("/wishlist/add")}
    />
  );
  if (!data.ready)
    return <EmptyState body={t("wishlist.notReadyBody")} title={t("wishlist.notReadyTitle")} />;
  if (data.items.length === 0)
    return (
      <EmptyState
        action={add}
        body={t("mobile.mine.wishlist.emptyBody")}
        title={t("wishlist.emptyTitle")}
      />
    );
  return (
    <>
      <Text tone="ink2">{t("wishlist.subtitle")}</Text>
      {add}
      <View accessibilityLabel={t("wishlist.listLabel")} style={styles.list}>
        {data.items.map((item) => (
          <WishCard
            busy={target === item.id && removal.status === "pending"}
            currency={data.currency}
            failed={
              target === item.id ? (
                <WriteFailed onRetry={() => onRemove(item)} state={removal} t={t} />
              ) : null
            }
            item={item}
            key={item.id}
            onBought={() => router.push({ pathname: "/add", params: { wish: item.id } })}
            onEdit={() => onEdit(item)}
            onRemove={() => onRemove(item)}
            t={t}
          />
        ))}
      </View>
    </>
  );
}

function WishCard({
  item,
  currency,
  busy,
  failed,
  onBought,
  onEdit,
  onRemove,
  t,
}: {
  item: WishlistItem;
  currency: string;
  busy: boolean;
  failed: ReactNode;
  onBought: () => void;
  onEdit: () => void;
  onRemove: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const where = placeLine(item.region, item.countryCode, locale);
  const vintage = item.year === null ? t("wishlist.anyVintage") : formatVintage(item.year);
  const price =
    item.maxPriceCents === null
      ? null
      : t("wishlist.upTo", { price: formatMoney(item.maxPriceCents, currency, locale) });
  const have = item.inCellar > 0 ? t("wishlist.inCellar", { count: item.inCellar }) : null;
  const wine = `${item.producer} ${item.wineName}`;
  return (
    <Card>
      <View
        accessibilityLabel={[wine, vintage, where, price, have, item.note]
          .filter(Boolean)
          .join(", ")}
        accessible
        style={styles.wine}
      >
        <View style={styles.head}>
          <BottleTile
            bottle={92}
            mark={labelMark(item.producer, item.wineName)}
            style={styles.tile}
            type={item.type}
          />
          <View style={styles.words}>
            <Eyebrow>{item.producer}</Eyebrow>
            <Text serif variant="title">
              {item.wineName}
            </Text>
            <Text tone="ink2" variant="small">
              {[vintage, where].filter(Boolean).join(" · ")}
            </Text>
            {price || have ? (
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
              </View>
            ) : null}
          </View>
        </View>
        {item.note ? (
          <View style={styles.note}>
            <Text>{item.note}</Text>
          </View>
        ) : null}
      </View>
      {failed}
      <View style={styles.actions}>
        <Button
          needsConnection
          accessibilityHint={t("mobile.mine.wishlist.boughtHint", { wine })}
          disabled={busy}
          label={t("wishlist.bought")}
          onPress={onBought}
        />
        <Button
          needsConnection
          accessibilityHint={wine}
          disabled={busy}
          kind="secondary"
          label={t("wishlist.edit")}
          onPress={onEdit}
        />
        <Button
          needsConnection
          accessibilityHint={wine}
          busy={busy}
          kind="quiet"
          label={t("wishlist.remove")}
          onPress={onRemove}
        />
      </View>
    </Card>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  list: { gap: space.md },
  wine: { gap: space.md },
  head: { flexDirection: "row", gap: space.lg },
  tile: { width: 72, height: 112 },
  words: { flex: 1, gap: space.xxs },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.sm },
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
  note: {
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radii.tile,
    borderCurve: "continuous",
    backgroundColor: colors.raised,
  },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
}));
