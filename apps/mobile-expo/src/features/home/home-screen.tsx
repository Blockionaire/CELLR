import type { PictureToken } from "../cellar/image-source";
import {
  formatVintage,
  reminderWhen,
  type CellarItem,
  type OpenedEntry,
  type Reminder,
} from "@cellr/domain";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  Animated,
  Pressable,
  RefreshControl,
  ScrollView,
  useWindowDimensions,
  View,
  type ScrollViewInstance,
} from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { Button } from "../../ui/button";
import { EmptyState } from "../../ui/empty-state";
import { Icon } from "../../ui/icon";
import { useLargeText } from "../../ui/large-text";
import { shelfWidth } from "../../ui/large-text-model";
import { ListRow } from "../../ui/list-row";
import { Loading } from "../../ui/loading";
import { useReducedMotion } from "../../ui/motion";
import { Press } from "../../ui/press";
import { Reveal } from "../../ui/reveal";
import { Screen } from "../../ui/screen";
import { Section } from "../../ui/section";
import { LoadFailed, StaleNote } from "../../ui/states";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, radii, space, spacing } from "../../ui/tokens";
import { useCopyState } from "../../ui/use-connection";
import { useAccessToken } from "../cellar/hooks";
import { Stars } from "../cellar/parts";
import { WinePicture } from "../cellar/picture";
import { BottlePortrait } from "../cellar/portrait";
import { useWineFlight } from "../cellar/wine-flight";
import { DinnerOnHome } from "../dinner/entry";
import { FriendsOnHome, useFriendsWaiting } from "../friends/entry";
import { errorText } from "../places/copy";
import {
  figures,
  greeting,
  openedWhen,
  phaseColour,
  phaseWord,
  ratingsLine,
  reminderText,
  spaceLine,
  todayLine,
  unplacedLine,
  wineLine,
  type Translate,
} from "./copy";
import { useHome, useHomeScope, useNow, useReminders, type HomeScope } from "./hooks";
import { Lift } from "./lift";
import { homeModel, type HomeModel } from "./model";
import { Tonight } from "./tonight";
import { shelfStops } from "./tonight-motion";
import { scoreNumber } from "../../i18n/stars";

/**
 * HOME (WP7), dressed as the web's Home on a phone (apps/web/src/features/home/home-screen.tsx): the day and the
 * greeting, the cellar in one line, what waits from friends (features/friends/entry.tsx, in builds with that area),
 * tonight's bottle in the deep-wine card with the bottle standing taller than it, what to drink with dinner
 * (features/dinner/entry.tsx), a bottle opened lately to rate,
 * what is coming up, the bottles to open standing on the page, the newest additions as a shelf of pictures and what
 * was opened lately; each leads to its tab or screen. From `GET /home` and
 * `GET /reminders`, pulled down to refresh. The rules of what shows are in model.ts, the words in copy.ts. Without
 * what v1 leaves out: the Sommelier's "Help me choose" and the bottle-photo invitation.
 */
export function HomeScreen() {
  const scope = useHomeScope();
  if (!scope) return null;
  return <Home key={scope.key} scope={scope} />;
}

function useText(): Translate {
  return useTranslations() as unknown as Translate;
}

/** What a picture needs: the API origin and the token for its header (features/cellar/image-source.ts). */
interface Pictures {
  base: string;
  accessToken: PictureToken | null;
}

function Home({ scope }: { scope: HomeScope }) {
  const t = useText();
  const locale = useLocale();
  const now = useNow();
  const router = useRouter();
  const saved = useCopyState() === "shown";
  const { colors } = useTheme();
  const styles = useStyles();
  const home = useHome(scope);
  const reminders = useReminders(scope);
  const friends = useFriendsWaiting(scope);
  const accessToken = useAccessToken(scope.pictures.session, scope.userId);
  const pictures: Pictures = { base: scope.pictures.base, accessToken };
  const { scrolled, page } = useScrolled();
  const refresh = () => {
    void scope.me.refetch();
    void home.refetch();
    void reminders.refetch();
    friends.refetch();
  };

  const header = (
    <View style={styles.header}>
      <Eyebrow style={styles.today}>{todayLine(locale, now)}</Eyebrow>
      <Text style={styles.greeting} variant="display">
        {greeting(t, scope.displayName, now.getHours())}
      </Text>
      {scope.household ? (
        <Text tone="ink2" variant="small">
          {scope.household.name}
        </Text>
      ) : null}
    </View>
  );

  if (home.data === undefined) {
    const failure = scope.me.error ?? home.error;
    const loading = failure === null && (scope.me.isPending || home.isPending);
    return (
      <Screen scroller={{ ref: page, scrollEventThrottle: 16 }}>
        {header}
        {loading ? (
          <Loading label={t("mobile.home.loading")} />
        ) : (
          <LoadFailed
            error={failure}
            message={errorText(t, failure)}
            onRetry={refresh}
            // Home itself is not in the saved copy; the cellar is
            other={
              saved
                ? {
                    label: t("mobile.shell.toCellar"),
                    onPress: () => router.navigate("/cellar"),
                  }
                : null
            }
            retrying={home.isFetching || scope.me.isFetching}
            title={t("mobile.home.failed")}
          />
        )}
      </Screen>
    );
  }

  const model = homeModel(home.data, reminders.data?.items ?? null);
  return (
    <Screen
      refreshControl={
        <RefreshControl
          onRefresh={refresh}
          refreshing={home.isRefetching}
          tintColor={colors.accentFg}
        />
      }
      scroller={{ ref: page, scrollEventThrottle: 16 }}
    >
      {header}
      {model.empty ? null : (
        <Figures label={figures(t, home.data, locale)} hint={t("mobile.home.figuresHint")} />
      )}
      {home.error ? (
        <StaleNote message={errorText(t, home.error)} stale={t("mobile.home.stale")} />
      ) : null}
      <FriendsOnHome scope={scope} waiting={friends} />
      <HomeBody
        model={model}
        now={Date.parse(home.data.generatedAt)}
        pictures={pictures}
        scrolled={scrolled}
        t={t}
      />
    </Screen>
  );
}

/**
 * How far the page has scrolled, for tonight's bottle to lean with it. The scroll drives the value on the native side
 * (no render, nothing for JavaScript to do per frame); under Reduce Motion it is not followed at all. `Screen` keeps
 * the one ScrollView while Home loads and after, so it is attached once.
 */
function useScrolled() {
  const reduced = useReducedMotion();
  const page = useRef<ScrollViewInstance>(null);
  const [scrolled] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) {
      scrolled.setValue(0);
      return;
    }
    const following = Animated.attachNativeEvent(
      page.current,
      "onScroll",
      [{ nativeEvent: { contentOffset: { y: scrolled } } }],
      null,
    );
    return () => following.detach();
  }, [reduced, scrolled]);
  return { scrolled, page };
}

/** The shelves' items and the room between them: what they snap to (tonight-motion.ts, shelfStops). */
const STANDING = { width: 112, gap: space.sm } as const;
const CARD = { width: 140, gap: 14 } as const;

/** Where each part of Home leads. Wines open over the tabs; Cellar and Places are tabs of their own. */
function useLinks() {
  const router = useRouter();
  return {
    wine: (vintageId: string) =>
      router.push({ pathname: "/wine/[vintageId]", params: { vintageId } }),
    cellar: () => router.navigate("/cellar"),
    insights: () => router.push("/insights"),
    ratings: () => router.push("/ratings"),
    places: () => router.navigate("/places"),
    scan: () => router.push("/scan"),
    add: () => router.push("/add"),
  };
}

function HomeBody({
  model,
  now,
  pictures,
  scrolled,
  t,
}: {
  model: HomeModel;
  now: number;
  pictures: Pictures;
  scrolled: Animated.Value;
  t: Translate;
}) {
  const locale = useLocale();
  const go = useLinks();
  const styles = useStyles();
  const { width: screen, fontScale } = useWindowDimensions();
  const standing = shelfWidth(STANDING.width, fontScale, screen);
  const card = shelfWidth(CARD.width, fontScale, screen);
  const { toRate, reminders, unplaced } = model.attention;
  return (
    <>
      {model.tonight.length > 0 ? (
        <Tonight {...pictures} onOpen={go.wine} picks={model.tonight} scrolled={scrolled} t={t} />
      ) : null}

      {model.empty ? null : <DinnerOnHome />}

      {toRate ? (
        <RateNudge
          entry={toRate}
          onPress={() => go.wine(toRate.vintageId)}
          pictures={pictures}
          t={t}
          when={openedWhen(t, toRate.openedAt, now, locale)}
        />
      ) : null}

      {model.toOpen.length > 0 ? (
        <Section title={t("home.toOpen")} variant="page">
          <ScrollView
            contentContainerStyle={styles.shelf}
            decelerationRate="fast"
            horizontal
            showsHorizontalScrollIndicator={false}
            snapToOffsets={shelfStops(model.toOpen.length, standing, STANDING.gap)}
            style={styles.bleed}
          >
            {model.toOpen.map((item, i) => (
              <Reveal index={i} key={item.vintageId}>
                <StandingBottle
                  item={item}
                  onPress={() => go.wine(item.vintageId)}
                  pictures={pictures}
                  t={t}
                  width={standing}
                />
              </Reveal>
            ))}
          </ScrollView>
          {model.pastNote ? (
            <Text tone="ink2" variant="small">
              {t("home.pastNote")}
            </Text>
          ) : null}
        </Section>
      ) : null}

      {reminders.length > 0 ? (
        <Section title={t("home.comingUp")} variant="page">
          <View>
            {reminders.map((reminder) => (
              <ReminderRow
                key={reminder.bottleId}
                onPress={() => go.wine(reminder.vintageId)}
                reminder={reminder}
                t={t}
              />
            ))}
          </View>
        </Section>
      ) : null}

      {unplaced > 0 ? (
        <ListRow
          accessibilityHint={t("mobile.home.unplacedHint")}
          icon="square.grid.3x3"
          onPress={go.places}
          title={unplacedLine(t, unplaced)}
        />
      ) : null}

      {model.empty ? (
        <EmptyState
          action={
            <>
              <Button
                needsConnection
                icon="camera.viewfinder"
                label={t("home.emptyAction")}
                onPress={go.scan}
              />
              <Button needsConnection kind="quiet" label={t("home.addBottle")} onPress={go.add} />
            </>
          }
          body={t("home.emptyBody")}
          title={t("home.emptyTitle")}
        />
      ) : model.recentlyAdded.length > 0 ? (
        <Section
          action={
            <Pressable
              accessibilityHint={t("mobile.home.seeAllHint")}
              accessibilityRole="link"
              hitSlop={8}
              onPress={go.cellar}
              style={styles.more}
            >
              <Text tone="accent" variant="small" weight="medium">
                {t("home.seeAll")}
              </Text>
              <Icon name="chevron.right" size={12} weight="semibold" />
            </Pressable>
          }
          title={t("home.recentlyAdded")}
          variant="page"
        >
          <ScrollView
            contentContainerStyle={styles.cards}
            decelerationRate="fast"
            horizontal
            showsHorizontalScrollIndicator={false}
            snapToOffsets={shelfStops(model.recentlyAdded.length, card, CARD.gap)}
            style={styles.bleed}
          >
            {model.recentlyAdded.map((item, i) => (
              <Reveal index={i} key={item.vintageId}>
                <ShelfCard
                  item={item}
                  onPress={() => go.wine(item.vintageId)}
                  pictures={pictures}
                  t={t}
                  width={card}
                />
              </Reveal>
            ))}
          </ScrollView>
        </Section>
      ) : null}

      {model.recentlyOpened.length > 0 ? (
        <Section title={t("home.openedLately")} variant="page">
          <View>
            {model.recentlyOpened.map((entry) => (
              <OpenedRow
                entry={entry}
                key={entry.bottleId}
                onPress={() => go.wine(entry.vintageId)}
                pictures={pictures}
                t={t}
                when={openedWhen(t, entry.openedAt, now, locale)}
              />
            ))}
          </View>
        </Section>
      ) : null}

      {model.ratings ? (
        <ListRow
          icon="star"
          onPress={go.ratings}
          subtitle={ratingsLine(t, model.ratings)}
          title={t("home.ratingsTitle")}
        />
      ) : null}

      {model.space ? (
        <ListRow
          accessibilityHint={t("mobile.home.spaceHint")}
          icon="square.grid.3x3"
          onPress={go.places}
          title={spaceLine(t, model.space)}
        />
      ) : null}
    </>
  );
}

/** The cellar in one line of type under the greeting: the way into Insights, as on the web. */
function Figures({ label, hint }: { label: string; hint: string }) {
  const go = useLinks();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityHint={hint}
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={go.insights}
      style={({ pressed }) => [styles.figures, pressed ? styles.pressed : null]}
    >
      <Text style={styles.flex} tone="ink2">
        {label}
      </Text>
      <Icon color="ink3" name="chevron.right" size={14} weight="semibold" />
    </Pressable>
  );
}

/** "How was the …?": a bottle opened in the last few days that nobody has said anything about yet. */
function RateNudge({
  entry,
  when,
  onPress,
  pictures,
  t,
}: {
  entry: OpenedEntry;
  when: string;
  onPress: () => void;
  pictures: Pictures;
  t: Translate;
}) {
  const styles = useStyles();
  const large = useLargeText();
  const rate = (
    <Pressable
      accessibilityHint={t("mobile.home.rateHint")}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.smallButton,
        large ? styles.under : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <Text tone="onAccent" variant="small" weight="semibold">
        {t("home.rateIt")}
      </Text>
    </Pressable>
  );
  return (
    <View style={styles.nudge}>
      <WinePicture
        accessToken={pictures.accessToken}
        base={pictures.base}
        bottle={52}
        size="thumb"
        style={styles.nudgePicture}
        wine={{ ...entry, image: null }}
      />
      <View style={styles.flex}>
        <View accessible>
          <Eyebrow>{t("home.nudgeWhen", { when })}</Eyebrow>
          <Text serif variant="title">
            {t("home.nudge", { wine: entry.wineName })}
          </Text>
          <Text numberOfLines={large ? 0 : 1} tone="ink2" variant="small">
            {wineLine(entry)}
          </Text>
        </View>
        {large ? rate : null}
      </View>
      {large ? null : rate}
    </View>
  );
}

/**
 * A wine to open, as its own bottle standing on the page, no card around it: the whole of it leads to the wine's
 * page; where it is in its window is said in words (the dot only decorates).
 */
function StandingBottle({
  item,
  onPress,
  pictures,
  width,
  t,
}: {
  item: CellarItem;
  onPress: () => void;
  pictures: Pictures;
  width: number;
  t: Translate;
}) {
  const styles = useStyles();
  const large = useLargeText();
  const { colors } = useTheme();
  const phase = phaseWord(t, item.drink);
  const label = [item.wineName, wineLine(item), phase].filter(Boolean).join(", ");
  // the bottle flies to the wine page's stage (features/cellar/wine-flight.tsx)
  const {
    ref: flightRef,
    style: inFlight,
    launch,
  } = useWineFlight(item, pictures.base, pictures.accessToken);
  const picture = (
    <BottlePortrait
      accessToken={pictures.accessToken}
      base={pictures.base}
      height={128}
      lit
      wine={item}
    />
  );
  return (
    <Lift
      accessibilityHint={t("mobile.home.wineHint")}
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={() => {
        launch(picture);
        onPress();
      }}
      style={[styles.standing, { width }]}
    >
      <View collapsable={false} ref={flightRef} style={inFlight}>
        {picture}
      </View>
      <Text numberOfLines={large ? 0 : 2} serif style={styles.standingName}>
        {item.wineName}
      </Text>
      <Text tone="ink2" variant="caption">
        {formatVintage(item.year)}
      </Text>
      {phase ? (
        <View style={styles.phase}>
          <View style={[styles.dot, { backgroundColor: colors[phaseColour(item.drink.phase)] }]} />
          <Text numberOfLines={large ? 0 : 1} style={styles.shrink} tone="ink2" variant="caption">
            {phase}
          </Text>
        </View>
      ) : null}
    </Lift>
  );
}

/** A wine on the shelf of new arrivals: its picture is the card; the words sit quietly underneath. */
function ShelfCard({
  item,
  onPress,
  pictures,
  width,
  t,
}: {
  item: CellarItem;
  onPress: () => void;
  pictures: Pictures;
  width: number;
  t: Translate;
}) {
  const styles = useStyles();
  const large = useLargeText();
  const {
    ref: flightRef,
    style: inFlight,
    launch,
  } = useWineFlight(item, pictures.base, pictures.accessToken);
  const picture = (
    <WinePicture
      accessToken={pictures.accessToken}
      base={pictures.base}
      bottle={140}
      size="thumb"
      stage="wine"
      style={styles.cardPicture}
      wine={item}
    />
  );
  return (
    <Press
      accessibilityHint={t("mobile.home.wineHint")}
      accessibilityLabel={[item.wineName, wineLine(item)].join(", ")}
      accessibilityRole="button"
      onPress={() => {
        launch(picture);
        onPress();
      }}
      style={[styles.card, { width }]}
    >
      <View collapsable={false} ref={flightRef} style={[styles.cardShadow, inFlight]}>
        {picture}
      </View>
      <Eyebrow numberOfLines={large ? 0 : 1} style={styles.cardProducer}>
        {item.producer}
      </Eyebrow>
      <Text numberOfLines={large ? 0 : 2} serif variant="title">
        {item.wineName}
      </Text>
      <Text tone="ink2" variant="small">
        {formatVintage(item.year)}
      </Text>
    </Press>
  );
}

/** A bottle kept for a day: what it is kept for, which wine, and when (overdue in the danger colour). */
function ReminderRow({
  reminder,
  onPress,
  t,
}: {
  reminder: Reminder;
  onPress: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const large = useLargeText();
  const when = reminderText(t, reminder);
  const overdue = reminderWhen(reminder.daysUntil) === "overdue";
  const line = `${reminder.wineName} · ${formatVintage(reminder.year)}`;
  const due = (
    <Text tone={overdue ? "danger" : "accent"} variant="small" weight="medium">
      {when}
    </Text>
  );
  return (
    <Pressable
      accessibilityHint={t("mobile.home.reminderHint")}
      accessibilityLabel={[reminder.title, line, when].join(", ")}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? styles.pressedRow : null]}
    >
      <View style={styles.flex}>
        <Text serif variant="title">
          {reminder.title}
        </Text>
        <Text tone="ink2" variant="small">
          {line}
        </Text>
        {large ? due : null}
      </View>
      {large ? null : due}
    </Pressable>
  );
}

/** A bottle opened lately: its picture, which wine, when, and the stars given or "Rate it". */
function OpenedRow({
  entry,
  when,
  onPress,
  pictures,
  t,
}: {
  entry: OpenedEntry;
  when: string;
  onPress: () => void;
  pictures: Pictures;
  t: Translate;
}) {
  const styles = useStyles();
  const large = useLargeText();
  const stars =
    entry.myScore === null ? null : t("home.ratedStars", { stars: scoreNumber(t, entry.myScore) });
  const rate = entry.myScore === null && !entry.rated ? t("home.rateIt") : null;
  const end = (
    <View style={large ? styles.openedUnder : styles.openedEnd}>
      <Text tone="ink2" variant="small">
        {when}
      </Text>
      {entry.myScore !== null ? (
        <Stars score={entry.myScore} size={14} withNumber />
      ) : rate ? (
        <Text tone="accent" variant="small" weight="medium">
          {rate}
        </Text>
      ) : null}
    </View>
  );
  return (
    <Pressable
      accessibilityHint={t("mobile.home.wineHint")}
      accessibilityLabel={[entry.wineName, wineLine(entry), when, stars ?? rate]
        .filter(Boolean)
        .join(", ")}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? styles.pressedRow : null]}
    >
      <WinePicture
        accessToken={pictures.accessToken}
        base={pictures.base}
        bottle={48}
        size="thumb"
        style={styles.rowPicture}
        wine={{ ...entry, image: null }}
      />
      <View style={styles.flex}>
        <Text numberOfLines={large ? 0 : 2} serif variant="title">
          {entry.wineName}
        </Text>
        <Text numberOfLines={large ? 0 : 1} tone="ink2" variant="small">
          {wineLine(entry)}
        </Text>
        {large ? end : null}
      </View>
      {large ? null : end}
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  header: { gap: space.xs, paddingTop: space.sm },
  today: { letterSpacing: 1.7 },
  // the web's phone greeting: 2.1rem on 2.4rem
  greeting: { fontSize: 34, lineHeight: 38 },
  flex: { flex: 1 },
  figures: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    marginTop: -space.sm,
  },
  pressed: { opacity: 0.7 },
  more: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.xxs,
  },
  // a row that runs to the screen's edges, its first item in line with the page
  bleed: { marginHorizontal: -spacing.gutter },
  shelf: { paddingHorizontal: spacing.gutter, gap: STANDING.gap, paddingTop: space.xs },
  cards: { paddingHorizontal: spacing.gutter, gap: CARD.gap, paddingBottom: space.sm },

  // the bottle opened lately to rate
  nudge: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  nudgePicture: { width: 48, height: 64, borderRadius: 10 },
  smallButton: {
    minHeight: MIN_TOUCH,
    justifyContent: "center",
    paddingHorizontal: space.lg,
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
  },

  // a standing bottle
  standing: { alignItems: "center", gap: 2, paddingTop: space.xs },
  standingName: {
    marginTop: space.md,
    fontSize: 17,
    lineHeight: 20,
    textAlign: "center",
  },
  phase: { flexDirection: "row", alignItems: "center", gap: space.xs, maxWidth: "100%" },
  dot: { width: 8, height: 8, borderRadius: 4 },

  // a card on the shelf
  card: { gap: 2 },
  cardShadow: {
    // the picture's own width, also where large text makes the card wider
    alignSelf: "flex-start",
    borderRadius: 18,
    shadowColor: "rgb(60, 30, 30)",
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
  },
  cardPicture: {
    width: CARD.width,
    aspectRatio: 3 / 4,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  cardProducer: { marginTop: space.sm, letterSpacing: 1.4 },

  // a row: a reminder, a bottle opened lately
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: space.lg,
    paddingVertical: space.sm,
  },
  pressedRow: { backgroundColor: colors.raised, borderRadius: radii.tile },
  rowPicture: { width: 44, height: 56, borderRadius: 10 },
  openedEnd: { alignItems: "flex-end", gap: space.xs },
  openedUnder: { alignItems: "flex-start", gap: space.xs, marginTop: space.xs },
  under: { alignSelf: "flex-start", marginTop: space.sm },
  shrink: { flexShrink: 1 },
}));
