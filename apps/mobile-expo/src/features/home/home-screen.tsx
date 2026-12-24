import type { PictureToken } from "../cellar/image-source";
import {
  PHASE_TONE,
  formatVintage,
  reminderWhen,
  type CellarItem,
  type DrinkPhase,
  type OpenedEntry,
  type Reminder,
} from "@cellr/domain";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { Button } from "../../ui/button";
import { EmptyState } from "../../ui/empty-state";
import { Glow } from "../../ui/glow";
import { Icon } from "../../ui/icon";
import { ListRow } from "../../ui/list-row";
import { Loading } from "../../ui/loading";
import { Reveal } from "../../ui/reveal";
import { Screen } from "../../ui/screen";
import { Section } from "../../ui/section";
import { LoadFailed, StaleNote } from "../../ui/states";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, hero, radii, space, spacing, type Palette } from "../../ui/tokens";
import { useAccessToken } from "../cellar/hooks";
import { Stars } from "../cellar/parts";
import { WinePicture } from "../cellar/picture";
import { BottlePortrait } from "../cellar/portrait";
import { FriendsOnHome, useFriendsWaiting } from "../friends/entry";
import { errorText } from "../places/copy";
import {
  figures,
  greeting,
  openedWhen,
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
import { homeModel, type HomeModel } from "./model";
import { scoreNumber } from "../../i18n/stars";

/**
 * HOME (WP7), dressed as the web's Home on a phone (apps/web/src/features/home/home-screen.tsx): the day and the
 * greeting, the cellar in one line, what waits from friends (features/friends/entry.tsx, in builds with that area),
 * tonight's bottle in the deep-wine card with the bottle standing taller than it, a bottle opened lately to rate,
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
  const { colors } = useTheme();
  const styles = useStyles();
  const home = useHome(scope);
  const reminders = useReminders(scope);
  const friends = useFriendsWaiting(scope);
  const accessToken = useAccessToken(scope.pictures.session, scope.userId);
  const pictures: Pictures = { base: scope.pictures.base, accessToken };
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
      <Screen>
        {header}
        {loading ? (
          <Loading label={t("mobile.home.loading")} />
        ) : (
          <LoadFailed
            error={failure}
            message={errorText(t, failure)}
            onRetry={refresh}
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
    >
      {header}
      {model.empty ? null : (
        <Figures label={figures(t, home.data, locale)} hint={t("mobile.home.figuresHint")} />
      )}
      {home.error ? (
        <StaleNote message={errorText(t, home.error)} stale={t("mobile.home.stale")} />
      ) : null}
      <FriendsOnHome scope={scope} waiting={friends} />
      <HomeBody model={model} now={Date.parse(home.data.generatedAt)} pictures={pictures} t={t} />
    </Screen>
  );
}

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
  t,
}: {
  model: HomeModel;
  now: number;
  pictures: Pictures;
  t: Translate;
}) {
  const locale = useLocale();
  const go = useLinks();
  const styles = useStyles();
  const { toRate, reminders, unplaced } = model.attention;
  return (
    <>
      {model.tonight.length > 0 ? (
        <Tonight picks={model.tonight} pictures={pictures} t={t} />
      ) : null}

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
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.bleed}
          >
            {model.toOpen.map((item, i) => (
              <Reveal index={i} key={item.vintageId}>
                <StandingBottle
                  item={item}
                  onPress={() => go.wine(item.vintageId)}
                  pictures={pictures}
                  t={t}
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
              <Button icon="camera.viewfinder" label={t("home.emptyAction")} onPress={go.scan} />
              <Button kind="quiet" label={t("home.addBottle")} onPress={go.add} />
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
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.bleed}
          >
            {model.recentlyAdded.map((item, i) => (
              <Reveal index={i} key={item.vintageId}>
                <ShelfCard
                  item={item}
                  onPress={() => go.wine(item.vintageId)}
                  pictures={pictures}
                  t={t}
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

/**
 * Tonight, as the web's TonightPick: one bottle of the household's own cellar on the deep-wine card that is the same
 * in both appearances, the bottle itself standing taller than the card in its candlelight, and why it is put forward
 * (where it is in its window, that window, how many are left). The server's suggestions, best first; "Something
 * else" walks through them and the words change in place. The web's "Help me choose" (the Sommelier) is not in v1.
 */
function Tonight({
  picks,
  pictures,
  t,
}: {
  picks: CellarItem[];
  pictures: Pictures;
  t: Translate;
}) {
  const go = useLinks();
  const styles = useStyles();
  const { colors } = useTheme();
  const [turn, setTurn] = useState(0);
  const pick = picks[turn % picks.length]!;
  const phase = phaseWord(t, pick.drink);
  const window =
    pick.drink.from !== null && pick.drink.until !== null && !pick.drink.uncertain
      ? t("drink.window", { from: pick.drink.from, until: pick.drink.until })
      : null;
  const count = pick.count === 1 ? t("home.pickLast") : t("home.pickCount", { count: pick.count });
  const why = [phase, window, count].filter(Boolean).join(" · ");
  const view = () => go.wine(pick.vintageId);
  return (
    <View style={styles.tonight}>
      <LinearGradient
        colors={[hero.from, hero.to]}
        end={{ x: 1, y: 1 }}
        start={{ x: 0, y: 0 }}
        style={styles.hero}
      >
        {/* candlelight where the bottle stands */}
        <Glow
          cx={0.85}
          cy={0.3}
          rx={0.6}
          ry={0.8}
          stops={[
            { offset: 0, color: "rgb(255, 214, 170)", opacity: 0.22 },
            { offset: 0.7, color: "rgb(255, 214, 170)", opacity: 0 },
          ]}
        />
        <View accessible style={styles.words}>
          <Text
            style={[styles.heroEyebrow, { color: hero.gold }]}
            variant="caption"
            weight="medium"
          >
            {t("home.heroEyebrow")}
          </Text>
          <Text numberOfLines={1} style={styles.heroProducer} variant="caption">
            {pick.producer}
          </Text>
          {/* Live: "Something else" brings another bottle, and VoiceOver hears which. */}
          <Text
            accessibilityLiveRegion="polite"
            numberOfLines={3}
            style={[styles.heroName, { color: hero.ink }]}
            variant="display"
          >
            {pick.wineName}
          </Text>
          <Text serif style={{ color: hero.gold }} variant="title">
            {formatVintage(pick.year)}
          </Text>
          <View style={styles.why}>
            {phase ? (
              <View
                style={[styles.heroDot, { backgroundColor: colors[phaseColour(pick.drink.phase)] }]}
              />
            ) : null}
            <Text style={[styles.flex, styles.heroWhy]} variant="small">
              {why}
            </Text>
          </View>
        </View>
        <View style={styles.heroActions}>
          <Pressable
            accessibilityHint={t("mobile.home.tonightHint")}
            accessibilityRole="button"
            onPress={view}
            style={({ pressed }) => [styles.gold, pressed ? styles.pressedPill : null]}
          >
            <Text style={styles.goldLabel} variant="small" weight="semibold">
              {t("home.pickView")}
            </Text>
            <Icon name="chevron.right" size={12} tint={GOLD_INK} weight="semibold" />
          </Pressable>
          {picks.length > 1 ? (
            <Pressable
              accessibilityHint={t("home.pickOtherLabel")}
              accessibilityRole="button"
              hitSlop={4}
              onPress={() => setTurn((n) => n + 1)}
              style={styles.other}
            >
              <Text style={styles.otherLabel} variant="small" weight="medium">
                {t("home.pickOther")}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </LinearGradient>
      {/* the bottle itself: decoration, the button says where it leads */}
      <View pointerEvents="none" style={styles.heroBottle}>
        <Glow
          cy={0.55}
          stops={[
            { offset: 0, color: "rgb(255, 226, 178)", opacity: 0.26 },
            { offset: 0.55, color: "rgb(255, 226, 178)", opacity: 0.08 },
            { offset: 1, color: "rgb(255, 226, 178)", opacity: 0 },
          ]}
          style={styles.heroHalo}
        />
        <View style={styles.heroFloor} />
        <BottlePortrait
          accessToken={pictures.accessToken}
          base={pictures.base}
          height={HERO_BOTTLE}
          key={pick.vintageId}
          pool={false}
          wine={pick}
        />
      </View>
    </View>
  );
}

/** The gold pill's ink on the hero (the web's `text-[#2b0b14]`). */
const GOLD_INK = "#2b0b14";
const HERO_BOTTLE = 216;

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
      <View accessible style={styles.flex}>
        <Eyebrow>{t("home.nudgeWhen", { when })}</Eyebrow>
        <Text serif variant="title">
          {t("home.nudge", { wine: entry.wineName })}
        </Text>
        <Text numberOfLines={1} tone="ink2" variant="small">
          {wineLine(entry)}
        </Text>
      </View>
      <Pressable
        accessibilityHint={t("mobile.home.rateHint")}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [styles.smallButton, pressed ? styles.pressed : null]}
      >
        <Text tone="onAccent" variant="small" weight="semibold">
          {t("home.rateIt")}
        </Text>
      </Pressable>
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
  t,
}: {
  item: CellarItem;
  onPress: () => void;
  pictures: Pictures;
  t: Translate;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const phase = phaseWord(t, item.drink);
  const label = [item.wineName, wineLine(item), phase].filter(Boolean).join(", ");
  return (
    <Pressable
      accessibilityHint={t("mobile.home.wineHint")}
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.standing, pressed ? styles.lifted : null]}
    >
      <BottlePortrait
        accessToken={pictures.accessToken}
        base={pictures.base}
        height={128}
        lit
        wine={item}
      />
      <Text numberOfLines={2} serif style={styles.standingName}>
        {item.wineName}
      </Text>
      <Text tone="ink2" variant="caption">
        {formatVintage(item.year)}
      </Text>
      {phase ? (
        <View style={styles.phase}>
          <View style={[styles.dot, { backgroundColor: colors[phaseColour(item.drink.phase)] }]} />
          <Text numberOfLines={1} tone="ink2" variant="caption">
            {phase}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/** A wine on the shelf of new arrivals: its picture is the card; the words sit quietly underneath. */
function ShelfCard({
  item,
  onPress,
  pictures,
  t,
}: {
  item: CellarItem;
  onPress: () => void;
  pictures: Pictures;
  t: Translate;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityHint={t("mobile.home.wineHint")}
      accessibilityLabel={[item.wineName, wineLine(item)].join(", ")}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed ? styles.pressedCard : null]}
    >
      <View style={styles.cardShadow}>
        <WinePicture
          accessToken={pictures.accessToken}
          base={pictures.base}
          bottle={140}
          size="thumb"
          stage="wine"
          style={styles.cardPicture}
          wine={item}
        />
      </View>
      <Eyebrow numberOfLines={1} style={styles.cardProducer}>
        {item.producer}
      </Eyebrow>
      <Text numberOfLines={2} serif variant="title">
        {item.wineName}
      </Text>
      <Text tone="ink2" variant="small">
        {formatVintage(item.year)}
      </Text>
    </Pressable>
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
  const when = reminderText(t, reminder);
  const overdue = reminderWhen(reminder.daysUntil) === "overdue";
  const line = `${reminder.wineName} · ${formatVintage(reminder.year)}`;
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
      </View>
      <Text tone={overdue ? "danger" : "accent"} variant="small" weight="medium">
        {when}
      </Text>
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
  const stars =
    entry.myScore === null ? null : t("home.ratedStars", { stars: scoreNumber(t, entry.myScore) });
  const rate = entry.myScore === null && !entry.rated ? t("home.rateIt") : null;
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
        <Text numberOfLines={2} serif variant="title">
          {entry.wineName}
        </Text>
        <Text numberOfLines={1} tone="ink2" variant="small">
          {wineLine(entry)}
        </Text>
      </View>
      <View style={styles.openedEnd}>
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
    </Pressable>
  );
}

/** The domain's tone of a phase (maturity.ts), as a colour of the palette. */
function phaseColour(phase: DrinkPhase): keyof Palette {
  const tone = PHASE_TONE[phase];
  return tone === "muted" ? "ink3" : tone;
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
  shelf: { paddingHorizontal: spacing.gutter, gap: space.sm, paddingTop: space.xs },
  cards: { paddingHorizontal: spacing.gutter, gap: 14, paddingBottom: space.sm },

  // Tonight
  tonight: { marginTop: 36 },
  hero: {
    borderRadius: radii.sheet,
    borderCurve: "continuous",
    overflow: "hidden",
    padding: spacing.card,
    gap: space.lg,
  },
  words: { paddingRight: 112, gap: space.xxs },
  heroEyebrow: { letterSpacing: 2.2, textTransform: "uppercase" },
  heroProducer: {
    color: hero.ink,
    opacity: 0.75,
    letterSpacing: 1.4,
    textTransform: "uppercase",
    marginTop: space.xs,
  },
  heroName: { fontSize: 32, lineHeight: 34 },
  why: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: space.sm },
  heroWhy: { color: hero.ink, opacity: 0.9 },
  heroDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "rgba(247, 238, 221, 0.4)",
  },
  heroActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.lg },
  gold: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingHorizontal: space.lg + space.xs,
    borderRadius: radii.pill,
    backgroundColor: hero.gold,
  },
  goldLabel: { color: GOLD_INK },
  pressedPill: { transform: [{ scale: 0.97 }] },
  other: { minHeight: MIN_TOUCH, justifyContent: "center" },
  otherLabel: {
    color: hero.ink,
    textDecorationLine: "underline",
    textDecorationColor: "rgba(247, 238, 221, 0.4)",
  },
  heroBottle: {
    position: "absolute",
    top: -36,
    right: space.sm,
    width: 112,
    height: 240,
    alignItems: "center",
    justifyContent: "flex-end",
  },
  heroHalo: { left: -28, right: -28, top: "10%", bottom: "2%" },
  heroFloor: {
    position: "absolute",
    left: space.sm,
    right: space.sm,
    bottom: 2,
    height: 10,
    borderRadius: 999,
    backgroundColor: "rgba(0, 0, 0, 0.35)",
  },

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
  standing: { width: 112, alignItems: "center", gap: 2, paddingTop: space.xs },
  lifted: { transform: [{ translateY: -6 }] },
  standingName: {
    marginTop: space.md,
    fontSize: 17,
    lineHeight: 20,
    textAlign: "center",
  },
  phase: { flexDirection: "row", alignItems: "center", gap: space.xs, maxWidth: "100%" },
  dot: { width: 8, height: 8, borderRadius: 4 },

  // a card on the shelf
  card: { width: 140, gap: 2 },
  pressedCard: { transform: [{ scale: 0.97 }] },
  cardShadow: {
    borderRadius: 18,
    shadowColor: "rgb(60, 30, 30)",
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
  },
  cardPicture: {
    width: 140,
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
}));
