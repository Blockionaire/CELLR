import {
  formatDay,
  matchesFriendFilter,
  placeLine,
  type FriendCellarWine,
  type FriendRating,
  type FriendView,
  type ShareItem,
} from "@cellr/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigation, useRouter } from "expo-router";
import { useState, type ReactElement } from "react";
import { Alert, FlatList, RefreshControl, View } from "react-native";
import { useLocale } from "use-intl";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Segmented } from "../../ui/choice";
import { Field } from "../../ui/field";
import { Loading } from "../../ui/loading";
import { OfflineBanner } from "../../ui/offline-banner";
import { PageLight } from "../../ui/page-light";
import { Screen } from "../../ui/screen";
import { Section } from "../../ui/section";
import { LoadFailed, Notice, StaleNote } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { radii, space, spacing } from "../../ui/tokens";
import { useAccountScope, useText } from "../account/hooks";
import { Stars } from "../cellar/parts";
import { errorText } from "../places/copy";
import { SpotMap } from "../places/spot-map";
import { AFTER_REMOVAL, refreshFriends, removeAndEvict } from "./cache";
import { nameOf, oneDecimal, sinceLine, underName } from "./copy";
import { useFriend, useFriendWrite, type FriendScope } from "./hooks";
import {
  bottleCount,
  drawnRacks,
  firstShared,
  leaveFriend,
  noLongerFriends,
  rackUnit,
} from "./model";
import { PersonAvatar, Quiet, WineRow, Words } from "./parts";
import { SafetyButton, SafetySheet, type SafetyAbout } from "./safety-sheet";
import { Taste } from "./taste";
import { starsNumber } from "../../i18n/stars";

/**
 * A FRIEND'S PAGE (`/friends/:userId`), as the web's (apps/web/src/features/friends/friend-screen.tsx): their taste,
 * their ratings and their cellar, as far as they share each with me; removing them, and reporting or blocking. The server decides what is in
 * the answer. Only an answer of this visit is shown, never an earlier one, and nothing once we are no longer friends.
 */
export function FriendScreen({ friendId }: { friendId: string }) {
  const scope = useAccountScope();
  if (!scope) return null;
  return <Friend friendId={friendId} key={`${scope.userId}:${friendId}`} scope={scope} />;
}

function Friend({ scope, friendId }: { scope: FriendScope; friendId: string }) {
  const t = useText();
  const styles = useStyles();
  const router = useRouter();
  const navigation = useNavigation();
  const { query: friend, view } = useFriend(scope, friendId);
  const [removed, setRemoved] = useState(false);
  // Here and not in the page: what is typed in it stays when the page has to be read again.
  const [safety, setSafety] = useState<SafetyAbout | null>(null);
  const over = removed || noLongerFriends(friend.error);
  /** I removed them: this page closes, unless something else is on screen by now. */
  const onRemoved = () => {
    setRemoved(true);
    if (navigation.isFocused()) leaveFriend(router);
  };
  // After a block nothing of them is on the page any more. It closes with the sheet, which first says what happened.
  const sheet = (
    <SafetySheet
      about={safety}
      onBlocked={() => setRemoved(true)}
      onClose={() => {
        setSafety(null);
        if (removed) onRemoved();
      }}
      scope={scope}
    />
  );

  if (view && !over)
    return (
      <View style={styles.screen}>
        <OfflineBanner />
        <Page
          onRemoved={onRemoved}
          onSafety={setSafety}
          refetch={() => void friend.refetch()}
          refreshing={friend.isRefetching}
          scope={scope}
          stale={friend.error}
          view={view}
        />
        {sheet}
      </View>
    );
  return (
    <View style={styles.screen}>
      <OfflineBanner />
      <Screen edges={[]}>
        {over ? (
          <Card>
            <Text variant="title">{t("errors.known.notFriends")}</Text>
            <Button
              kind="secondary"
              label={t("friends.back")}
              onPress={() => leaveFriend(router)}
            />
          </Card>
        ) : friend.error ? (
          <LoadFailed
            error={friend.error}
            message={errorText(t, friend.error)}
            onRetry={() => void friend.refetch()}
            retrying={friend.isFetching}
            title={t("mobile.friends.friendFailed")}
          />
        ) : (
          <Loading label={t("mobile.friends.friendLoading")} />
        )}
      </Screen>
      {sheet}
    </View>
  );
}

/** A list longer than this gets a filter, as on the web. */
const FILTER_ABOVE = 6;

type Row =
  | { kind: "rating"; key: string; rating: FriendRating }
  | { kind: "wine"; key: string; wine: FriendCellarWine };

function Page({
  scope,
  view,
  stale,
  refetch,
  refreshing,
  onRemoved,
  onSafety,
}: {
  scope: FriendScope;
  view: FriendView;
  stale: unknown;
  refetch: () => void;
  refreshing: boolean;
  onRemoved: () => void;
  onSafety: (about: SafetyAbout) => void;
}) {
  const t = useText();
  const locale = useLocale();
  const styles = useStyles();
  const { colors } = useTheme();
  const client = useQueryClient();
  const [tab, setTab] = useState<ShareItem>(firstShared(view.access) ?? "taste");
  const [cellarView, setCellarView] = useState<"list" | "racks">("list");
  const [filter, setFilter] = useState("");
  const removal = useFriendWrite<{ ok: true }>(() =>
    refreshFriends(client, scope.userId, AFTER_REMOVAL),
  );
  const { person } = view;
  const name = nameOf(t, person);

  const remove = () =>
    removal.run(person.userId, async () => {
      const done = await removeAndEvict(scope.api, client, scope.userId, person.userId);
      onRemoved(); // before the lists are fetched again, which may take long or fail
      return done;
    });
  const confirmRemove = () =>
    Alert.alert(t("friends.unfriendTitle", { name }), t("friends.unfriendBody", { name }), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("friends.unfriend"), style: "destructive", onPress: () => void remove() },
    ]);

  const shared = view.access[tab];
  const ratings = view.ratings ?? [];
  const wines = view.cellar?.wines ?? [];
  const racks = drawnRacks(view.cellar?.racks ?? []);
  const asRacks = tab === "cellar" && cellarView === "racks" && racks.length > 0;

  // What the list under the header holds: every rating or every wine, as long as they are, drawn as they scroll in.
  let rows: Row[] = [];
  let total = 0;
  if (shared && tab === "ratings") {
    total = ratings.length;
    rows = ratings
      .filter((r) => matchesFriendFilter(filter, r.producer, r.wine, r.year, r.region, r.note))
      .map((rating) => ({ kind: "rating", key: rating.id, rating }));
  } else if (shared && tab === "cellar" && !asRacks) {
    total = wines.length;
    rows = wines
      .filter((w) => matchesFriendFilter(filter, w.producer, w.wine, w.year, w.region))
      .map((wine) => ({
        kind: "wine",
        key: [wine.producer, wine.wine, wine.year, wine.type].join("|"),
        wine,
      }));
  }

  let part: ReactElement | null = null;
  if (!shared) part = <Quiet text={t(`friends.notShared.${tab}`, { name })} />;
  else if (tab === "taste") part = <Taste taste={view.taste} />;
  else if (tab === "ratings")
    part = ratings.length === 0 ? <Quiet text={t("friends.ratingsEmpty")} /> : null;
  else if (wines.length === 0) part = <Quiet text={t("friends.cellarEmpty")} />;
  else
    part = (
      <>
        <Text tone="ink2" variant="small">
          {t("friends.cellarSummary", { bottles: bottleCount(wines), wines: wines.length })}
        </Text>
        {racks.length > 0 ? (
          <Segmented
            label={t("friends.cellarViewLabel")}
            onChange={setCellarView}
            options={[
              { value: "list", label: t("friends.viewList") },
              { value: "racks", label: t("friends.viewRacks") },
            ]}
            value={cellarView}
          />
        ) : null}
        {asRacks
          ? racks.map((rack) => (
              <Section
                action={
                  <Text tone="ink3" variant="small">
                    {t("friends.rackFilled", {
                      count: rack.bottles.length,
                      total: rack.rows * rack.cols,
                    })}
                  </Text>
                }
                key={rack.label}
                title={rack.label}
                variant="card"
              >
                {/* To look at: nothing on a friend's map can be tapped. */}
                <SpotMap canTap={() => false} t={t} unit={rackUnit(rack)} />
              </Section>
            ))
          : null}
      </>
    );

  const header = (
    <View style={styles.header}>
      {stale ? <StaleNote message={errorText(t, stale)} stale={t("mobile.friends.stale")} /> : null}
      <View style={styles.who}>
        <PersonAvatar person={person} size={80} />
        <Text style={styles.centre} variant="headline">
          {name}
        </Text>
        <Text style={styles.centre} tone="ink2" variant="small">
          {underName(t, person, sinceLine(t, view.since, locale, "long"))}
        </Text>
      </View>
      <Numbers view={view} />
      <Segmented
        label={t("friends.sectionsLabel")}
        onChange={(next) => {
          setTab(next);
          setFilter("");
        }}
        options={[
          { value: "taste", label: t("friends.tabTaste") },
          { value: "ratings", label: t("friends.tabRatings") },
          { value: "cellar", label: t("friends.tabCellar") },
        ]}
        value={tab}
      />
      {part}
      {total > FILTER_ABOVE ? (
        <Field
          autoCorrect={false}
          label={t("friends.filterLabel")}
          onChange={setFilter}
          placeholder={t("friends.filterPlaceholder")}
          returnKeyType="search"
          value={filter}
        />
      ) : null}
      {total > 0 && rows.length === 0 ? (
        <Text accessibilityLiveRegion="polite" style={styles.centre} tone="ink3">
          {t("friends.noMatch")}
        </Text>
      ) : null}
    </View>
  );
  const footer = (
    <View style={styles.footer}>
      {removal.state.status === "failed" ? (
        <Notice
          message={errorText(t, removal.state.error)}
          note={removal.state.uncertain ? t("mobile.friends.safeAgain") : null}
        />
      ) : null}
      <Button
        busy={removal.busy}
        kind="danger"
        label={t("friends.unfriend")}
        onPress={confirmRemove}
      />
      <SafetyButton about={{ kind: "person", id: person.userId, person }} onOpen={onSafety} />
    </View>
  );

  return (
    <View style={styles.screen}>
      <PageLight under="bar" />
      <FlatList
        ListFooterComponent={footer}
        ListHeaderComponent={header}
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic"
        data={rows}
        keyExtractor={(row) => row.key}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl onRefresh={refetch} refreshing={refreshing} tintColor={colors.accentFg} />
        }
        renderItem={({ item }) =>
          item.kind === "rating" ? (
            <RatingCard onSafety={onSafety} person={person} rating={item.rating} />
          ) : (
            <CellarRow wine={item.wine} />
          )
        }
      />
    </View>
  );
}

/** Up to three numbers under the name: what there is to look at. */
function Numbers({ view }: { view: FriendView }) {
  const t = useText();
  const locale = useLocale();
  const styles = useStyles();
  const cells: { label: string; value: string }[] = [];
  if (view.ratings)
    cells.push({ label: t("friends.statRatings"), value: String(view.ratings.length) });
  if (view.taste && view.taste.average !== null)
    cells.push({ label: t("friends.statAverage"), value: oneDecimal(view.taste.average, locale) });
  if (view.cellar)
    cells.push({
      label: t("friends.statBottles"),
      value: String(bottleCount(view.cellar.wines)),
    });
  if (cells.length === 0) return null;
  return (
    <View style={styles.numbers}>
      {cells.map((cell) => (
        <View
          accessibilityLabel={`${cell.label}: ${cell.value}`}
          accessible
          key={cell.label}
          style={styles.number}
        >
          <Text variant="headline">{cell.value}</Text>
          <Text tone="ink3" variant="caption">
            {cell.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** One rating of theirs. The words they wrote with it can be reported. */
function RatingCard({
  rating,
  person,
  onSafety,
}: {
  rating: FriendRating;
  person: FriendView["person"];
  onSafety: (about: SafetyAbout) => void;
}) {
  const t = useText();
  const locale = useLocale();
  const styles = useStyles();
  const under = [
    formatDay(rating.tastedAt, locale),
    placeLine(rating.region, rating.countryCode, locale),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Card>
      <WineRow
        label={
          rating.stars === null
            ? null
            : t("friends.starsLabel", { stars: starsNumber(t, rating.stars) })
        }
        under={under}
        wine={rating}
      >
        {rating.stars === null ? null : <Stars score={rating.stars * 2} size={14} />}
      </WineRow>
      {rating.words.length > 0 ? <Words words={rating.words.map((word) => ({ word }))} /> : null}
      {rating.note ? (
        <>
          <View style={styles.note}>
            <Text>{rating.note}</Text>
          </View>
          <SafetyButton
            about={{ kind: "note", id: rating.id, person }}
            hint={t("mobile.report.noteHint", {
              name: nameOf(t, person),
              wine: [rating.producer, rating.wine, rating.year].filter(Boolean).join(" "),
            })}
            onOpen={onSafety}
          />
        </>
      ) : null}
    </Card>
  );
}

function CellarRow({ wine }: { wine: FriendCellarWine }) {
  const t = useText();
  const locale = useLocale();
  const styles = useStyles();
  const under = [placeLine(wine.region, wine.countryCode, locale), wine.places.join(", ")]
    .filter(Boolean)
    .join(" · ");
  return (
    <WineRow
      end={
        <View style={styles.count}>
          <Text variant="small" weight="semibold">
            ×{wine.bottles}
          </Text>
        </View>
      }
      label={t("friends.bottlesLabel", { count: wine.bottles })}
      under={under}
      wine={wine}
    />
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.gutter, gap: space.lg },
  header: { gap: space.lg },
  who: { alignItems: "center", gap: space.sm },
  centre: { textAlign: "center" },
  numbers: { flexDirection: "row", justifyContent: "center", gap: space.xxl },
  number: { alignItems: "center" },
  footer: { gap: space.sm, paddingTop: space.xl },
  note: {
    padding: space.lg,
    borderRadius: radii.tile,
    borderCurve: "continuous",
    backgroundColor: colors.raised,
  },
  count: {
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radii.pill,
    backgroundColor: colors.raised,
  },
}));
