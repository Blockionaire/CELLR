import { PHASE_TONE, formatVintage, type CellarItem, type DrinkPhase } from "@cellr/domain";
import { useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { Pressable, RefreshControl, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { ApiError } from "../../api/client";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Icon } from "../../ui/icon";
import { ListRow } from "../../ui/list-row";
import { Loading } from "../../ui/loading";
import { Screen } from "../../ui/screen";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, radii, space, type Palette } from "../../ui/tokens";
import { errorText } from "../places/copy";
import { useOffline } from "../places/states";
import {
  figures,
  greeting,
  openedValue,
  openedWhen,
  phaseWord,
  pickWhy,
  reminderText,
  spaceLine,
  todayLine,
  unplacedLine,
  wineLine,
  type Translate,
} from "./copy";
import { useHome, useHomeScope, useNow, useReminders, type HomeScope } from "./hooks";
import { homeModel, needsAttention, type HomeModel } from "./model";

/**
 * HOME (WP7): the day and the greeting, the cellar in one line, tonight's bottle, what needs the person now, the
 * bottles to open, what just arrived and what was opened lately; each leads to its tab or screen. From `GET /home`
 * and `GET /reminders`, pulled down to refresh. The rules of what shows are in model.ts, the words in copy.ts.
 */
export function HomeScreen() {
  const scope = useHomeScope();
  if (!scope) return null;
  return <Home key={scope.key} scope={scope} />;
}

function useText(): Translate {
  return useTranslations() as unknown as Translate;
}

function Home({ scope }: { scope: HomeScope }) {
  const t = useText();
  const locale = useLocale();
  const now = useNow();
  const { colors } = useTheme();
  const styles = useStyles();
  const home = useHome(scope);
  const reminders = useReminders(scope);
  const refresh = () => {
    void scope.me.refetch();
    void home.refetch();
    void reminders.refetch();
  };

  const header = (
    <View style={styles.header}>
      <Eyebrow>{todayLine(locale, now)}</Eyebrow>
      <Text variant="display">{greeting(t, scope.displayName, now.getHours())}</Text>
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
            onRetry={refresh}
            retrying={home.isFetching || scope.me.isFetching}
            t={t}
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
      {home.error ? <StaleNote error={home.error} t={t} /> : null}
      <HomeBody model={model} now={Date.parse(home.data.generatedAt)} t={t} />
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
    places: () => router.navigate("/places"),
    scan: () => router.push("/scan"),
    add: () => router.push("/add"),
  };
}

function HomeBody({ model, now, t }: { model: HomeModel; now: number; t: Translate }) {
  const locale = useLocale();
  const go = useLinks();
  const styles = useStyles();
  const { toRate, reminders, unplaced } = model.attention;
  return (
    <>
      {model.tonight.length > 0 ? <Tonight picks={model.tonight} t={t} /> : null}

      {needsAttention(model) ? (
        <Section title={t("mobile.home.attention")}>
          {toRate ? (
            <ListRow
              accessibilityHint={t("mobile.home.rateHint")}
              icon="star"
              onPress={() => go.wine(toRate.vintageId)}
              subtitle={t("home.nudgeWhen", { when: openedWhen(t, toRate.openedAt, now, locale) })}
              title={t("home.nudge", { wine: toRate.wineName })}
              value={t("home.rateIt")}
            />
          ) : null}
          {reminders.map((reminder) => (
            <ListRow
              accessibilityHint={t("mobile.home.reminderHint")}
              icon="calendar"
              key={reminder.bottleId}
              onPress={() => go.wine(reminder.vintageId)}
              subtitle={`${reminder.wineName} · ${formatVintage(reminder.year)}`}
              title={reminder.title}
              value={reminderText(t, reminder)}
            />
          ))}
          {unplaced > 0 ? (
            <ListRow
              accessibilityHint={t("mobile.home.unplacedHint")}
              icon="square.grid.3x3"
              onPress={go.places}
              title={unplacedLine(t, unplaced)}
            />
          ) : null}
        </Section>
      ) : null}

      {model.toOpen.length > 0 ? (
        <Section title={t("home.toOpen")}>
          {model.toOpen.map((item) => (
            <WineRow
              item={item}
              key={item.vintageId}
              onPress={() => go.wine(item.vintageId)}
              t={t}
            />
          ))}
          {model.pastNote ? (
            <Text tone="ink2" variant="small">
              {t("home.pastNote")}
            </Text>
          ) : null}
        </Section>
      ) : null}

      {model.empty ? (
        <Card>
          <Text variant="headline">{t("home.emptyTitle")}</Text>
          <Text tone="ink2">{t("home.emptyBody")}</Text>
          <Button icon="camera.viewfinder" label={t("home.emptyAction")} onPress={go.scan} />
          <Button kind="secondary" label={t("home.addBottle")} onPress={go.add} />
        </Card>
      ) : (
        <Section
          more={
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
        >
          {model.recentlyAdded.map((item) => (
            <ListRow
              accessibilityHint={t("mobile.home.wineHint")}
              key={item.vintageId}
              onPress={() => go.wine(item.vintageId)}
              subtitle={wineLine(item)}
              title={item.wineName}
            />
          ))}
        </Section>
      )}

      {model.recentlyOpened.length > 0 ? (
        <Section title={t("home.openedLately")}>
          {model.recentlyOpened.map((entry) => (
            <ListRow
              accessibilityHint={t("mobile.home.wineHint")}
              key={entry.bottleId}
              onPress={() => go.wine(entry.vintageId)}
              subtitle={`${wineLine(entry)} · ${openedWhen(t, entry.openedAt, now, locale)}`}
              title={entry.wineName}
              {...withValue(openedValue(t, entry))}
            />
          ))}
        </Section>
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

/** The cellar in one line of type under the greeting: the way into Cellar, and it says so. */
function Figures({ label, hint }: { label: string; hint: string }) {
  const go = useLinks();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityHint={hint}
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={go.cellar}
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
 * Tonight: one bottle of the household's own cellar, with why it is put forward (where it is in its window, that
 * window, how many are left): the server's suggestions, best first. "Something else" walks through them. The web's
 * "Help me choose" (the Sommelier) is not in v1.
 */
function Tonight({ picks, t }: { picks: CellarItem[]; t: Translate }) {
  const go = useLinks();
  const styles = useStyles();
  const [turn, setTurn] = useState(0);
  const pick = picks[turn % picks.length]!;
  return (
    <Card>
      <View accessibilityLiveRegion="polite" accessible style={styles.pick}>
        <Eyebrow>{t("home.heroEyebrow")}</Eyebrow>
        <Text tone="ink2" variant="small">
          {pick.producer}
        </Text>
        <Text variant="headline">{pick.wineName}</Text>
        <Text tone="bronze" variant="title">
          {formatVintage(pick.year)}
        </Text>
        <Text tone="ink2" variant="small">
          {pickWhy(t, pick)}
        </Text>
      </View>
      <Button
        accessibilityHint={t("mobile.home.tonightHint")}
        label={t("home.pickView")}
        onPress={() => go.wine(pick.vintageId)}
      />
      {picks.length > 1 ? (
        <Button
          accessibilityHint={t("home.pickOtherLabel")}
          kind="quiet"
          label={t("home.pickOther")}
          onPress={() => setTurn((n) => n + 1)}
        />
      ) : null}
    </Card>
  );
}

/** A wine to open: its name, maker and year, and where it is in its window in words (the dot only decorates). */
function WineRow({ item, onPress, t }: { item: CellarItem; onPress: () => void; t: Translate }) {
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
      style={({ pressed }) => [styles.row, pressed ? styles.pressedRow : null]}
    >
      <View style={styles.flex}>
        <Text>{item.wineName}</Text>
        <Text tone="ink2" variant="small">
          {wineLine(item)}
        </Text>
      </View>
      {phase ? (
        <View style={styles.phase}>
          <View style={[styles.dot, { backgroundColor: colors[phaseColour(item.drink.phase)] }]} />
          <Text tone="ink2" variant="small">
            {phase}
          </Text>
        </View>
      ) : null}
      <Icon color="ink3" name="chevron.right" size={14} weight="semibold" />
    </Pressable>
  );
}

/** A row's value only when there is one (ListRow's props are exact). */
const withValue = (value: string | undefined) => (value === undefined ? {} : { value });

/** The domain's tone of a phase (maturity.ts), as a colour of the palette. */
function phaseColour(phase: DrinkPhase): keyof Palette {
  const tone = PHASE_TONE[phase];
  return tone === "muted" ? "ink3" : tone;
}

function Section({
  title,
  more,
  children,
}: {
  title: string;
  more?: ReactNode;
  children: ReactNode;
}) {
  const styles = useStyles();
  return (
    <Card>
      <View style={styles.sectionHead}>
        <Text style={styles.flex} variant="headline">
          {title}
        </Text>
        {more}
      </View>
      <View>{children}</View>
    </Card>
  );
}

/** Home could not be read and there is nothing to show: "You're offline", or what went wrong; and "Try again". */
function LoadFailed({
  error,
  onRetry,
  retrying,
  t,
}: {
  error: unknown;
  onRetry: () => void;
  retrying: boolean;
  t: Translate;
}) {
  const styles = useStyles();
  const offline = useOffline();
  const text = errorText(t, error);
  if (text === null) return null; // the session ended: this screen is going away
  const notReached = offline && error instanceof ApiError && error.code === "NETWORK";
  return (
    <Card>
      <View accessibilityLiveRegion="polite" accessible style={styles.pick}>
        <Text variant="title">{notReached ? t("offline.title") : t("mobile.home.failed")}</Text>
        <Text tone={notReached ? "ink2" : "danger"}>{notReached ? t("offline.body") : text}</Text>
      </View>
      <Button busy={retrying} kind="secondary" label={t("offline.retry")} onPress={onRetry} />
    </Card>
  );
}

/** A refresh that failed while an older Home is on screen: it stays, with a line that it may be old. */
function StaleNote({ error, t }: { error: unknown; t: Translate }) {
  const offline = useOffline();
  const text = errorText(t, error);
  if (text === null) return null;
  return (
    <Text accessibilityLiveRegion="polite" tone="danger" variant="small">
      {offline ? t("offline.notice") : `${text} ${t("mobile.home.stale")}`}
    </Text>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  header: { gap: space.xs },
  flex: { flex: 1 },
  figures: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    marginTop: -space.sm,
  },
  pressed: { opacity: 0.7 },
  pick: { gap: space.xs },
  sectionHead: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: MIN_TOUCH },
  more: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.xxs,
  },
  row: {
    minHeight: MIN_TOUCH + 8,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.md,
  },
  pressedRow: { backgroundColor: colors.raised, borderRadius: radii.control },
  phase: { flexDirection: "row", alignItems: "center", gap: space.xs, flexShrink: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
}));
