import {
  saysWhoAdded,
  tasteMatcher,
  wishedWines,
  type TasteProfileView,
  type WishlistItem,
  type WishlistView,
} from "@cellr/domain";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { View } from "react-native";
import { useLocale } from "use-intl";
import { tasteKey, wishlistKey } from "../../api/keys";
import { fetchTasteProfile } from "../../api/taste";
import { fetchWishlist } from "../../api/wishlist";
import { Button } from "../../ui/button";
import { EmptyState } from "../../ui/empty-state";
import { useOpenOnce } from "../../ui/open-once";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useAccountScope, useText, type AccountScope } from "../account/hooks";
import { useMounted } from "../add/hooks";
import { SearchField } from "../cellar/search-bar";
import { useRead, useRefreshingWrite, useSameHousehold } from "../mine/hooks";
import { ReadScreen, WriteFailed } from "../mine/read-screen";
import type { Translate } from "../places/copy";
import { ArrangeSheet } from "./arrange-sheet";
import {
  firstWish,
  groupTitle,
  WISH_START,
  wishChoices,
  wishGroups,
  type WishChoice,
} from "./card";
import { EditWishSheet } from "./edit-wish-sheet";
import { WishedWineCard } from "./wine-card";
import { createPutBack, takeOff, type PutBack } from "./writes";

/**
 * THE WISHLIST, as the web's (apps/web/src/features/wishlist/wishlist-screen.tsx): the wines the household would
 * like to buy, each with its vintage or any, the most it should cost, how many are in the cellar already and a note.
 * "Bought it" opens adding by hand with the wine chosen (app/add.tsx, `wish`); "Edit" a sheet; "Remove" takes it off
 * at once, with Undo in a bar under the list (the web's toast).
 *
 * The app's own on top of that: a tap on a wine opens its full card (wish-screen.tsx), the wishes for one wine stand on
 * one card, and with more than one wine the list can be searched, ordered and put in groups. Who added a wish is said
 * once more than one person did.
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
  // only for a tag on a card: without it the list is whole
  const taste = useRead<TasteProfileView>(scope, tasteKey, fetchTasteProfile);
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
            taste={taste.data}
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
  taste,
  t,
}: {
  data: WishlistView;
  /** My own taste profile, once it is there. */
  taste: TasteProfileView | undefined;
  removal: ReturnType<typeof useRefreshingWrite<"removed">>["state"];
  /** The wish `removal` is about. */
  target: string | null;
  onEdit: (item: WishlistItem) => void;
  onRemove: (item: WishlistItem) => void;
  t: Translate;
}) {
  const router = useRouter();
  const openOnce = useOpenOnce();
  const locale = useLocale();
  const styles = useStyles();
  const [choice, setChoice] = useState<WishChoice>(WISH_START);
  const [arranging, setArranging] = useState(false);
  // made once per profile: the list is drawn again at every key typed in its search
  const reasonFor = useMemo(() => (taste ? tasteMatcher(taste) : () => null), [taste]);
  const { groups, found } = wishGroups(data, choice, locale);
  const active = wishChoices(choice);
  const several = wishedWines(data.items).length > 1;
  const saysWho = saysWhoAdded(data.items);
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
      <EmptyState action={add} body={t("wishlist.emptyBody")} title={t("wishlist.emptyTitle")} />
    );
  return (
    <>
      <Text tone="ink2">{t("wishlist.subtitle")}</Text>
      {add}
      {several || choice !== WISH_START ? (
        <SearchField
          active={active}
          filterLabel={
            active > 0
              ? t("mobile.mine.wishlist.arranged", { count: active })
              : t("mobile.mine.wishlist.arrange")
          }
          label={t("mobile.mine.wishlist.searchLabel")}
          onFilters={() => setArranging(true)}
          onQuery={(query) => setChoice({ ...choice, query })}
          placeholder={t("mobile.mine.wishlist.searchPlaceholder")}
          query={choice.query}
        />
      ) : null}
      {found === 0 ? (
        <EmptyState
          action={
            <Button
              kind="secondary"
              label={t("mobile.mine.wishlist.clearSearch")}
              onPress={() => setChoice({ ...choice, query: "" })}
            />
          }
          body={t("mobile.mine.wishlist.noMatchBody")}
          illustration={false}
          title={t("mobile.mine.wishlist.noMatch")}
        />
      ) : null}
      <View accessibilityLabel={t("wishlist.listLabel")} style={styles.list}>
        {groups.map((group) => {
          const title = groupTitle(t, group, { locale, currency: data.currency });
          return (
            <View key={group.key} style={styles.list}>
              {title === null ? null : (
                <Text accessibilityRole="header" style={styles.group} variant="title">
                  {title}
                </Text>
              )}
              {group.wines.map((wine) => (
                <WishedWineCard
                  busyWith={removal.status === "pending" ? target : null}
                  currency={data.currency}
                  failed={(wish) =>
                    target === wish.id ? (
                      <WriteFailed onRetry={() => onRemove(wish)} state={removal} t={t} />
                    ) : null
                  }
                  key={wine.wineId}
                  onBought={(wish) => router.push({ pathname: "/add", params: { wish: wish.id } })}
                  onEdit={onEdit}
                  onOpen={(wish) =>
                    openOnce(() =>
                      router.push({ pathname: "/wishlist/[id]", params: { id: wish.id } }),
                    )
                  }
                  onRemove={onRemove}
                  saysWho={saysWho}
                  suits={reasonFor(firstWish(wine)) !== null}
                  t={t}
                  wine={wine}
                />
              ))}
            </View>
          );
        })}
      </View>
      <ArrangeSheet
        choice={choice}
        found={found}
        onChange={setChoice}
        onClose={() => setArranging(false)}
        open={arranging}
        t={t}
      />
    </>
  );
}

const useStyles = makeStyles(() => ({
  list: { gap: space.md },
  group: { marginTop: space.md },
}));
