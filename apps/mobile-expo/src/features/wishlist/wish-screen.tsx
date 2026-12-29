import {
  formatDay,
  formatVintage,
  placeLine,
  suitsTaste,
  type TasteProfileView,
  type TasteReason,
  type WishCardView,
  type WishlistItem,
  type WishlistView,
} from "@cellr/domain";
import { useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useMemo, useState, type ReactNode } from "react";
import { Animated, RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocale } from "use-intl";
import { tasteKey, wishKey, wishlistKey, wishRatingsKey, wishSourcesKey } from "../../api/keys";
import { fetchTasteProfile } from "../../api/taste";
import { fetchWish } from "../../api/wishlist";
import { starsAloud } from "../../i18n/stars";
import { SavedBanner } from "../../ui/banner";
import { tintOf } from "../../ui/bottle";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { EmptyState } from "../../ui/empty-state";
import { FLOATING_BAR, FloatingBar } from "../../ui/floating";
import { ListRow } from "../../ui/list-row";
import { Loading } from "../../ui/loading";
import { OfflineFoot } from "../../ui/offline-banner";
import { useOpenOnce } from "../../ui/open-once";
import { usePageLight } from "../../ui/page-light";
import { saved, type Said } from "../../ui/said";
import { Section } from "../../ui/section";
import { LoadFailed, Notice, StaleNote } from "../../ui/states";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { space, spacing } from "../../ui/tokens";
import { useAccountScope, useText, type AccountScope } from "../account/hooks";
import { useMounted } from "../add/hooks";
import { useAccessToken, useCellarContext, type CellarContext } from "../cellar/hooks";
import { Facts } from "../cellar/parts";
import { BottlePortrait } from "../cellar/portrait";
import { PairsSection, Profile, ProfileNote, TasteSection } from "../cellar/profile-section";
import { RatingsSection } from "../cellar/ratings-section";
import { SourcesSection } from "../cellar/sources-section";
import { TastingItem } from "../cellar/tasting-item";
import { TiltStage } from "../cellar/tilt-stage";
import { useWineScroll } from "../cellar/use-wine-scroll";
import { BarButton, BarMain, WineBar } from "../cellar/wine-bar";
import { nameSize, useFaceStyles } from "../cellar/wine-face";
import { STAGE_BOTTLE } from "../cellar/wine-scroll";
import { WineTitle } from "../cellar/wine-title";
import { useRead, useRefreshingWrite, useSameHousehold } from "../mine/hooks";
import { WriteFailed } from "../mine/read-screen";
import { errorText, type Translate } from "../places/copy";
import { ReportButton } from "../report/report-button";
import { reasonLine } from "../taste/copy";
import { cardFromList, profileInAnother, profileYear, sourcedCard, sourcedProfile } from "./card";
import { EditWishSheet } from "./edit-wish-sheet";
import { leaveWish, otherWishes, wishPage } from "./wish-page";
import { WishTags } from "./wish-tags";
import { createPutBack, takeOff, type PutBack } from "./writes";

/**
 * A WISH AS A FULL WINE CARD: `GET /wishlist/:id`, laid out as a wine's own page (features/cellar/wine-screen.tsx) and made
 * of its parts, so a wine you would like to have looks like one you have: the bottle on its stage, the name, what it is
 * and how it tastes, what the household said about it before, the vintages of it in the cellar, its ratings and its
 * sources. On top of that comes what is the wish's: the vintage, the most it may cost, the note and who added it.
 *
 * Opening it only reads. A profile is shown when there is one; none is asked for here, so a card never costs anything.
 * The wine and the wish are there at once, from the list; the rest follows. "Bought it" opens adding with this wine, and
 * removing it is said here, with Undo.
 */
export function WishScreen({ wishId }: { wishId: string }) {
  const scope = useAccountScope();
  const context = useCellarContext();
  if (!scope || !context) return null;
  return <Wish context={context} key={`${scope.key}:${wishId}`} scope={scope} wishId={wishId} />;
}

function Wish({
  scope,
  context,
  wishId,
}: {
  scope: AccountScope;
  context: CellarContext;
  wishId: string;
}) {
  const t = useText();
  const router = useRouter();
  const client = useQueryClient();
  const mounted = useMounted();
  const current = useSameHousehold(scope);
  const household = scope.householdId ?? "none";
  const read = useRead<WishCardView>(
    scope,
    (userId, householdId) => wishKey(userId, householdId, wishId),
    (api, signal) => fetchWish(api, wishId, signal),
  );
  const taste = useRead<TasteProfileView>(scope, tasteKey, fetchTasteProfile);
  const [editing, setEditing] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const [removed, setRemoved] = useState<PutBack | null>(null);
  const removal = useRefreshingWrite<"removed">(scope, ["wishlist"]);
  const undo = useRefreshingWrite<"back">(scope, ["wishlist"]);
  const leave = () => leaveWish(router);

  const list = client.getQueryData<WishlistView>(wishlistKey(scope.userId, household));
  const card = read.data ?? cardFromList(list, wishId);

  const remove = async (wish: WishlistItem) => {
    if (removal.busy()) return;
    const done = await removal.run(() => takeOff(scope.api, wish.id, current));
    if (done.status === "done") setRemoved(createPutBack(scope.api, wish, mounted));
  };
  // what comes back is a new wish with the same words, so this page is not its page: the list has it
  const bringBack = async (back: PutBack) => {
    const done = await undo.run(back.send);
    if (done.status === "done") leave();
  };

  const failure = read.error ?? (scope.householdId === null ? scope.me.error : null);
  const page = wishPage({
    removed: removed !== null,
    removal: removal.state,
    error: failure,
    hasCard: card !== null,
  });

  if (removed)
    return (
      <Plain title={t("wishlist.title")}>
        <EmptyState
          action={
            <Button
              busy={undo.state.status === "pending"}
              label={t("wishlist.undo")}
              needsConnection
              onPress={() => void bringBack(removed)}
            />
          }
          body={t("mobile.mine.wishlist.card.removedBody")}
          title={t("wishlist.removed")}
        />
        <WriteFailed
          note={removed.open() ? t("mobile.mine.wishlist.checksFirst") : null}
          state={undo.state}
          t={t}
        />
      </Plain>
    );
  if (page === "gone")
    return (
      <Plain title={t("wishlist.title")}>
        <EmptyState
          action={<Button label={t("wishlist.seeWishlist")} onPress={leave} />}
          body={t("mobile.mine.wishlist.card.goneBody")}
          title={t("mobile.mine.wishlist.card.gone")}
        />
      </Plain>
    );
  if (!card) {
    const again = () => void (scope.householdId === null ? scope.me.refetch() : read.refetch());
    return (
      <Plain title={t("wishlist.title")}>
        {page === "failed" ? (
          <LoadFailed
            error={failure}
            message={errorText(t, failure)}
            onRetry={again}
            retrying={read.isFetching}
            title={t("mobile.mine.wishlist.card.failed")}
          />
        ) : (
          <Loading label={t("mobile.mine.wishlist.card.loading")} />
        )}
      </Plain>
    );
  }
  return (
    <>
      <FullCard
        also={otherWishes(list?.items, card.wish)}
        busy={removal.state.status === "pending"}
        card={card}
        context={context}
        failed={<WriteFailed onRetry={() => void remove(card.wish)} state={removal.state} t={t} />}
        onEdit={() => {
          setSaid(null);
          setEditing(true);
        }}
        onRemove={() => void remove(card.wish)}
        onSaidGone={() => setSaid(null)}
        read={read}
        said={said}
        suits={taste.data ? suitsTaste(taste.data, card.wish) : null}
        t={t}
      />
      {editing ? (
        <EditWishSheet
          currency={card.currency}
          item={card.wish}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setSaid(saved(t("wishlist.updated")));
          }}
          scope={scope}
          t={t}
        />
      ) : null}
    </>
  );
}

/** The page without a wine on it: on its way, failed, gone or just removed. */
function Plain({ title, children }: { title: string; children: ReactNode }) {
  const styles = useStyles();
  const light = usePageLight();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, light]}>
      <Stack.Screen options={{ title }} />
      <View style={[styles.centered, { paddingTop: insets.top + FLOATING_BAR }]}>{children}</View>
      <OfflineFoot />
      <FloatingBar lit />
    </View>
  );
}

function FullCard({
  card,
  also,
  read,
  context,
  busy,
  failed,
  said,
  onSaidGone,
  onEdit,
  onRemove,
  suits,
  t,
}: {
  card: WishCardView;
  /** Why this wine suits my taste; null when nothing says so. */
  suits: TasteReason | null;
  /** The other wishes for this wine. */
  also: WishlistItem[];
  /** The card's own answer: until it is there, `card` is what the list knew. */
  read: UseQueryResult<WishCardView>;
  context: CellarContext;
  /** It is being taken off the list. */
  busy: boolean;
  failed: ReactNode;
  said: Said | null;
  onSaidGone: () => void;
  onEdit: () => void;
  onRemove: () => void;
  t: Translate;
}) {
  const styles = { ...useFaceStyles(), ...useStyles() };
  const { colors } = useTheme();
  const light = usePageLight();
  const insets = useSafeAreaInsets();
  const locale = useLocale();
  const router = useRouter();
  const openOnce = useOpenOnce();
  const scroll = useWineScroll();
  const accessToken = useAccessToken(context.runtime.session, context.userId);
  const [barHeight, setBarHeight] = useState(0);
  const [pulling, setPulling] = useState(false);
  const refresh = async () => {
    setPulling(true);
    try {
      await read.refetch();
    } finally {
      setPulling(false);
    }
  };

  const { wish, wine, vintages, tastings, profile } = card;
  const household = context.householdId ?? "none";
  // one key for as long as the page is about this wish: the sources ask again whenever theirs changes
  const [ratingsAt, sourcesAt] = useMemo(
    () => [
      wishRatingsKey(context.userId, household, wish.id),
      wishSourcesKey(context.userId, household, wish.id),
    ],
    [context.userId, household, wish.id],
  );
  const name = `${wish.producer} ${wish.wineName}`;
  const vintageOf = (year: number | null) =>
    year === null ? t("wishlist.anyVintage") : formatVintage(year);
  const vintage = vintageOf(wish.year);
  const where = placeLine(wish.region, wish.countryCode, locale);
  const writtenFor = profileYear(card);
  const writtenIn = profileInAnother(card, locale);
  const who = !wish.addedBy
    ? null
    : wish.addedBy.mine
      ? t("mobile.mine.wishlist.card.you")
      : (wish.addedBy.name ?? t("mobile.mine.wishlist.card.someone"));

  return (
    <View style={[styles.screen, light]}>
      <Stack.Screen options={{ title: name }} />
      <Animated.ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + spacing.gutter, paddingBottom: space.xxl + barHeight },
        ]}
        onScroll={scroll.onScroll}
        refreshControl={
          <RefreshControl
            onRefresh={() => void refresh()}
            progressViewOffset={insets.top}
            refreshing={pulling}
            tintColor={colors.accentFg}
          />
        }
        scrollEventThrottle={16}
      >
        <Animated.View style={[styles.stage, scroll.stage]}>
          {/* the year large and faint behind the bottle, as on a wine's own page; for any vintage there is none */}
          {wish.year === null ? null : (
            <Text
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              maxFontSizeMultiplier={1}
              numberOfLines={1}
              style={styles.bigYear}
              variant="hero"
            >
              {vintage}
            </Text>
          )}
          <TiltStage shows={false} take={context.runtime.turnHint.take}>
            {(turn) => (
              <BottlePortrait
                accessToken={accessToken}
                base={context.runtime.config.apiBaseUrl}
                height={STAGE_BOTTLE.height}
                printAlt={card.image ? t("mobile.cellar.photoAlt", { wine: name }) : undefined}
                turn={turn}
                width={STAGE_BOTTLE.width}
                wine={{
                  type: wish.type,
                  producer: wish.producer,
                  wineName: wish.wineName,
                  year: wish.year,
                  anyYear: wish.year === null,
                  image: card.image,
                  art: card.art,
                }}
              />
            )}
          </TiltStage>
        </Animated.View>
        {card.image && !card.art ? (
          <View style={styles.middle}>
            <ReportButton
              api={context.runtime.api}
              target={{
                kind: "photo",
                id: card.image.id,
                authorId: card.image.addedBy,
                householdId: context.householdId,
                refs: { wine: wish.wineId },
              }}
              userId={context.userId}
            />
          </View>
        ) : null}

        <View onLayout={scroll.hero} style={styles.hero}>
          <Eyebrow style={[styles.center, styles.producer]}>{wish.producer}</Eyebrow>
          <Text
            onLayout={scroll.name}
            style={[styles.center, nameSize(wish.wineName)]}
            variant="display"
          >
            {wish.wineName}
          </Text>
          <Text style={styles.center} tone="ink2">
            <Text
              accessibilityRole="text"
              serif
              style={styles.vintage}
              tone="accent"
              variant="headline"
            >
              {vintage}
            </Text>
            {where ? `  ${where}` : ""}
          </Text>
          <View style={styles.badges}>
            <View style={styles.inline}>
              <View style={[styles.dot, { backgroundColor: tintOf(wish.type) }]} />
              <Text tone="ink2" variant="small">
                {t(`wineTypes.${wish.type}`)}
              </Text>
            </View>
            <WishTags currency={card.currency} item={wish} suits={suits !== null} t={t} />
          </View>
        </View>

        {failed}
        {read.error && read.data ? (
          <StaleNote message={errorText(t, read.error)} stale={t("mobile.mine.stale")} />
        ) : null}

        {wish.note || who || suits || also.length > 0 ? (
          <Section title={t("wishlist.detailsTitle")}>
            {wish.note ? (
              <Card padding="sm" variant="tile">
                <Text>{wish.note}</Text>
              </Card>
            ) : null}
            <Facts
              rows={[
                ...(suits
                  ? [
                      [
                        t("mobile.mine.taste.suits"),
                        reasonLine(t, suits),
                        starsAloud(t, reasonLine(t, suits)),
                      ] as const,
                    ]
                  : []),
                ...(who
                  ? [
                      [
                        t("mobile.mine.wishlist.card.added"),
                        `${who} · ${formatDay(wish.addedAt, locale)}`,
                      ] as const,
                    ]
                  : []),
                ...(also.length > 0
                  ? [
                      [
                        t("mobile.mine.wishlist.card.also"),
                        also.map(({ year }) => vintageOf(year)).join(", "),
                      ] as const,
                    ]
                  : []),
              ]}
            />
          </Section>
        ) : null}

        {vintages.length > 0 ? (
          <Section title={t("mobile.mine.wishlist.card.inCellar")}>
            <View>
              {vintages.map((v) => (
                <ListRow
                  accessibilityHint={t("mobile.mine.wishlist.openHint")}
                  key={v.vintageId}
                  onPress={() =>
                    openOnce(() =>
                      router.push({
                        pathname: "/wine/[vintageId]",
                        params: { vintageId: v.vintageId },
                      }),
                    )
                  }
                  title={formatVintage(v.year)}
                  value={t("cellar.bottlesLabel", { count: v.count })}
                />
              ))}
            </View>
          </Section>
        ) : null}

        <Section title={t("vintage.about")}>
          {profile ? (
            <View style={styles.profile}>
              {writtenFor === null ? null : (
                <Text tone="ink2" variant="small">
                  {t("mobile.mine.wishlist.card.writtenFor", { year: String(writtenFor) })}
                </Text>
              )}
              <Profile out={profile.output} />
              {writtenIn === null ? null : (
                <Text tone="ink2" variant="small">
                  {t("insights.writtenIn", { language: t(`insights.languages.${writtenIn}`) })}
                </Text>
              )}
              <ProfileNote generatedAt={profile.generatedAt} out={profile.output} />
            </View>
          ) : null}
          <Facts
            rows={[
              [t("vintage.style"), t(`wineTypes.${wish.type}`)],
              ...(wish.region ? [[t("vintage.region"), wish.region] as const] : []),
              ...(wine.appellation ? [[t("vintage.appellation"), wine.appellation] as const] : []),
              ...(wine.grapes.length > 0
                ? [[t("vintage.grapes"), wine.grapes.join(", ")] as const]
                : []),
              ...(wish.countryCode
                ? [[t("vintage.country"), placeLine(null, wish.countryCode, locale)] as const]
                : []),
            ]}
          />
        </Section>

        {read.data ? null : read.error ? (
          <Notice
            action={{
              label: t("offline.retry"),
              onPress: () => void read.refetch(),
              busy: read.isFetching,
            }}
            message={t("mobile.mine.wishlist.card.moreFailed")}
            note={errorText(t, read.error)}
            tone="info"
          />
        ) : (
          <Loading label={t("mobile.mine.wishlist.card.more")} shape="lines" />
        )}

        <TasteSection out={profile?.output ?? null} />
        <PairsSection out={profile?.output ?? null} />

        {tastings.length > 0 ? (
          <Section title={t("tasting.sectionTitle")}>
            {tastings.map((tasting) => (
              <TastingItem
                about={formatVintage(tasting.year)}
                context={context}
                key={tasting.id}
                tasting={tasting}
              />
            ))}
          </Section>
        ) : null}

        <RatingsSection
          context={context}
          queryKey={ratingsAt}
          vintageId={wish.wineId}
          wineId={wish.wineId}
          year={wish.year}
        />
        {read.data ? (
          <SourcesSection
            context={context}
            detail={sourcedCard(card)}
            insight={sourcedProfile(card)}
            queryKey={sourcesAt}
          />
        ) : null}
      </Animated.ScrollView>
      <FloatingBar lit title={<WineTitle rise={scroll.rise} text={wish.wineName} />} />
      <WineBar onHeight={setBarHeight} savedAt={undefined}>
        <BarMain>
          <Button
            needsConnection
            accessibilityHint={t("mobile.mine.wishlist.boughtHint", { wine: name })}
            disabled={busy}
            icon="checkmark"
            label={t("wishlist.bought")}
            onPress={() =>
              openOnce(() => router.push({ pathname: "/add", params: { wish: wish.id } }))
            }
          />
        </BarMain>
        <BarButton
          needsConnection
          disabled={busy}
          icon="pencil"
          label={t("wishlist.edit")}
          onPress={onEdit}
        />
        <BarButton
          needsConnection
          disabled={busy}
          icon="trash"
          label={t("wishlist.remove")}
          onPress={onRemove}
        />
      </WineBar>
      <SavedBanner clear={barHeight} onGone={onSaidGone} said={said} />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  centered: { flex: 1, justifyContent: "center", padding: spacing.gutter, gap: space.lg },
  middle: { alignItems: "center" },
  profile: { gap: space.lg },
}));
