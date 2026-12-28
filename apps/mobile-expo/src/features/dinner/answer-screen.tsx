import { dishById, formatVintage, type DishId } from "@cellr/domain";
import {
  DINNER_DISHES,
  DINNER_LEVELS,
  pairDinner,
  type DinnerLevel,
  type DinnerPick,
  type DinnerSetAside,
} from "@cellr/domain/dinner";
import { useQuery } from "@tanstack/react-query";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, RefreshControl, useWindowDimensions, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { fetchCellar } from "../../api/cellar";
import { cellarKey } from "../../api/keys";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { EmptyState } from "../../ui/empty-state";
import { Icon, type IconProps } from "../../ui/icon";
import { Loading } from "../../ui/loading";
import { Press } from "../../ui/press";
import { Screen } from "../../ui/screen";
import { Section } from "../../ui/section";
import { OfflineBanner } from "../../ui/offline-banner";
import { LoadFailed, StaleNote } from "../../ui/states";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useAccessToken, useCellarContext, type CellarContext } from "../cellar/hooks";
import type { PictureToken } from "../cellar/image-source";
import { ONE_COLUMN_SCALE } from "../cellar/grid";
import { useErrorText } from "../cellar/parts";
import { WinePicture } from "../cellar/picture";
import { useWineFlight } from "../cellar/wine-flight";
import type { Translate } from "../places/copy";
import {
  asideText,
  dinnerLanguage,
  keptText,
  knowledgeText,
  pickLabel,
  placeText,
  ripenessText,
  whyLines,
} from "./copy";

/**
 * THE ANSWER FOR ONE DISH: the bottles of the household's own cellar that suit it best, why, how ripe they are and
 * where they lie; each leads to the wine's page, its picture flying there as from Home's cards. Worked out on the phone (`pairDinner`) from the same cellar list the
 * Cellar tab reads: no request of its own, no AI, no cost. What suits and is too young or kept for an occasion is
 * named apart, and when nothing suits the screen says so. That these are rules of thumb is said before the first wine.
 */
export function DinnerAnswerScreen() {
  const { dish } = useLocalSearchParams<{ dish: string }>();
  const context = useCellarContext();
  const known = dishById(dish);
  if (!known) return <Redirect href="/dinner" />;
  if (!context) return null; // the guard is about to take this screen away
  return <Answer context={context} dish={known.id} key={`${context.scope}:${known.id}`} />;
}

interface Pictures {
  base: string;
  accessToken: PictureToken | null;
}

function Answer({ context, dish }: { context: CellarContext; dish: DishId }) {
  const { runtime, userId, householdId, me } = context;
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations() as unknown as Translate;
  const errorMessage = useErrorText();
  const accessToken = useAccessToken(runtime.session, userId);
  const cellar = useQuery({
    queryKey: cellarKey(userId, householdId ?? "none"),
    queryFn: ({ signal }) => fetchCellar(runtime.api, signal),
    enabled: householdId !== null,
  });
  const items = cellar.data?.items;
  const answer = useMemo(() => (items ? pairDinner(items, dish) : null), [items, dish]);
  const [pulling, setPulling] = useState(false);
  const refresh = async () => {
    setPulling(true);
    try {
      await Promise.all([me.refetch(), cellar.refetch()]);
    } finally {
      setPulling(false);
    }
  };

  const words = DINNER_DISHES[dish][dinnerLanguage(locale)];
  const pictures: Pictures = { base: runtime.config.apiBaseUrl, accessToken };
  const open = (vintageId: string) =>
    router.push({ pathname: "/wine/[vintageId]", params: { vintageId } });
  // Back to the menu where that is where they came from, else to it in place of this answer.
  const another = () => router.dismissTo("/dinner");
  const failure = me.error ?? cellar.error;

  return (
    <View style={styles.fill}>
      {/* answered on the phone from the cellar's list: also from the saved copy, and then this says so */}
      <OfflineBanner />
      <Screen
        edges={[]}
        refreshControl={
          <RefreshControl
            onRefresh={() => void refresh()}
            refreshing={pulling}
            tintColor={colors.accentFg}
          />
        }
      >
        <View style={styles.head}>
          <Text variant="display">{words.name}</Text>
          <Text tone="ink2">{words.tip}</Text>
          {answer && answer.picks.length + answer.setAside.length > 0 ? (
            <Text tone="ink3" variant="caption">
              {t("mobile.dinner.about", { count: answer.considered })}
            </Text>
          ) : null}
        </View>
        {answer === null ? (
          failure ? (
            <LoadFailed
              error={failure}
              message={errorMessage(failure)}
              onRetry={() => void refresh()}
              retrying={pulling}
              title={t("mobile.dinner.failed")}
            />
          ) : (
            <Loading label={t("mobile.dinner.loading")} shape="list" />
          )
        ) : (
          <>
            {cellar.error ? (
              <StaleNote message={errorMessage(cellar.error)} stale={t("mobile.dinner.stale")} />
            ) : null}
            {answer.considered === 0 ? (
              <EmptyState
                action={
                  <>
                    <Button
                      icon="camera.viewfinder"
                      label={t("cellar.emptyScan")}
                      onPress={() => router.push("/scan")}
                    />
                    <Button
                      needsConnection
                      kind="quiet"
                      label={t("cellar.emptyAction")}
                      onPress={() => router.push("/add")}
                    />
                  </>
                }
                body={t("mobile.dinner.emptyBody")}
                title={t("mobile.dinner.emptyTitle")}
              />
            ) : answer.picks.length === 0 ? (
              <EmptyState
                action={<Button label={t("mobile.dinner.another")} onPress={another} />}
                body={
                  answer.setAside.length > 0
                    ? t("mobile.dinner.notTonightBody")
                    : t("mobile.dinner.noneBody", { count: answer.considered })
                }
                illustration={false}
                title={t(
                  answer.setAside.length > 0
                    ? "mobile.dinner.notTonightTitle"
                    : "mobile.dinner.noneTitle",
                )}
              />
            ) : (
              <Section title={t("mobile.dinner.best")} variant="page">
                {answer.picks.map((pick, i) => (
                  <PickCard
                    first={i === 0}
                    key={pick.item.vintageId}
                    onPress={() => open(pick.item.vintageId)}
                    pick={pick}
                    pictures={pictures}
                    t={t}
                  />
                ))}
              </Section>
            )}
            {answer.setAside.length > 0 ? (
              <Section title={t("mobile.dinner.asideTitle")} variant="page">
                <View>
                  {answer.setAside.map((aside) => (
                    <AsideRow
                      aside={aside}
                      key={aside.item.vintageId}
                      onPress={() => open(aside.item.vintageId)}
                      pictures={pictures}
                      t={t}
                    />
                  ))}
                </View>
              </Section>
            ) : null}
            {answer.picks.length > 0 ? (
              <View style={styles.foot}>
                <Button kind="secondary" label={t("mobile.dinner.another")} onPress={another} />
              </View>
            ) : null}
          </>
        )}
      </Screen>
    </View>
  );
}

/** How well it suits, in a word, with three marks beside it that only decorate. */
function Level({ level, t }: { level: DinnerLevel; t: Translate }) {
  const styles = useStyles();
  const filled = DINNER_LEVELS.length - DINNER_LEVELS.indexOf(level);
  return (
    <View style={styles.level}>
      <View style={styles.marks}>
        {DINNER_LEVELS.map((_, i) => (
          <View key={i} style={[styles.mark, i < filled ? styles.markOn : null]} />
        ))}
      </View>
      <Text tone="accent" variant="small" weight="semibold">
        {t(`mobile.dinner.level.${level}`)}
      </Text>
    </View>
  );
}

/**
 * From the text size at which the Cellar goes to one column, a name stands under its picture and is never cut: beside
 * it too little width is left.
 */
const useLargeText = () => useWindowDimensions().fontScale >= ONE_COLUMN_SCALE;

/** One line of a card, with what kind of line it is. */
function Line({ icon, children }: { icon: IconProps["name"]; children: string }) {
  const styles = useStyles();
  return (
    <View style={styles.line}>
      <View style={styles.lineIcon}>
        <Icon color="ink3" name={icon} size={14} />
      </View>
      <Text style={styles.fill} tone="ink2" variant="small">
        {children}
      </Text>
    </View>
  );
}

/** A bottle that suits: one button that leads to the wine's page. */
function PickCard({
  pick,
  first,
  onPress,
  pictures,
  t,
}: {
  pick: DinnerPick;
  first: boolean;
  onPress: () => void;
  pictures: Pictures;
  t: Translate;
}) {
  const styles = useStyles();
  const { item } = pick;
  const year = formatVintage(item.year);
  const ripeness = ripenessText(t, pick);
  const thin = knowledgeText(t, pick);
  const kept = keptText(t, item);
  const large = useLargeText();
  // its picture flies to the wine page's stage (features/cellar/wine-flight.tsx)
  const {
    ref: flightRef,
    style: inFlight,
    launch,
  } = useWineFlight(item, pictures.base, pictures.accessToken);
  const picture = (
    <WinePicture
      accessToken={pictures.accessToken}
      base={pictures.base}
      bottle={92}
      size="thumb"
      stage="wine"
      style={styles.picture}
      wine={item}
    />
  );
  return (
    <Press
      accessibilityHint={t("mobile.dinner.wineHint")}
      accessibilityLabel={pickLabel(t, pick, year, first)}
      accessibilityRole="button"
      onPress={() => {
        launch(picture);
        onPress();
      }}
    >
      <Card padding="sm">
        <View style={[styles.wine, large ? styles.stacked : null]}>
          <View collapsable={false} ref={flightRef} style={inFlight}>
            {picture}
          </View>
          <View style={large ? styles.under : styles.name}>
            {first ? <Eyebrow>{t("mobile.dinner.first")}</Eyebrow> : null}
            <Text numberOfLines={large ? 0 : 2} serif variant="title">
              {item.wineName}
            </Text>
            <Text numberOfLines={large ? 0 : 1} tone="ink2" variant="small">
              {`${item.producer} · ${year}`}
            </Text>
            <Level level={pick.level} t={t} />
          </View>
          {large ? null : <Icon color="ink3" name="chevron.right" size={14} weight="semibold" />}
        </View>
        <View style={styles.lines}>
          {whyLines(t, pick).map((why) => (
            <Line icon={why.against ? "minus.circle" : "fork.knife"} key={why.text}>
              {why.text}
            </Line>
          ))}
          {ripeness ? <Line icon="clock">{ripeness}</Line> : null}
          <Line icon="mappin.and.ellipse">{placeText(t, item)}</Line>
          {kept ? <Line icon="bookmark">{kept}</Line> : null}
          {thin ? <Line icon="info.circle">{thin}</Line> : null}
        </View>
      </Card>
    </Press>
  );
}

/** A wine that suits and is not for tonight, with why. */
function AsideRow({
  aside,
  onPress,
  pictures,
  t,
}: {
  aside: DinnerSetAside;
  onPress: () => void;
  pictures: Pictures;
  t: Translate;
}) {
  const styles = useStyles();
  const { item } = aside;
  const line = `${item.producer} · ${formatVintage(item.year)}`;
  const why = asideText(t, aside);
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
      bottle={56}
      size="thumb"
      style={styles.asidePicture}
      wine={item}
    />
  );
  return (
    <Pressable
      accessibilityHint={t("mobile.dinner.wineHint")}
      accessibilityLabel={[item.wineName, line, why].join(", ")}
      accessibilityRole="button"
      onPress={() => {
        launch(picture);
        onPress();
      }}
      style={({ pressed }) => [
        styles.aside,
        large ? styles.stacked : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <View collapsable={false} ref={flightRef} style={inFlight}>
        {picture}
      </View>
      <View style={large ? styles.under : styles.name}>
        <Text numberOfLines={large ? 0 : 2} serif variant="title">
          {item.wineName}
        </Text>
        <Text numberOfLines={large ? 0 : 1} tone="ink2" variant="small">
          {line}
        </Text>
        <Text tone="ink2" variant="small" weight="medium">
          {why}
        </Text>
      </View>
      {large ? null : <Icon color="ink3" name="chevron.right" size={14} weight="semibold" />}
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  head: { gap: space.sm },
  fill: { flex: 1 },
  pressed: { opacity: 0.7 },
  wine: { flexDirection: "row", alignItems: "center", gap: space.lg },
  picture: {
    width: 84,
    height: 112,
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  name: { flex: 1, gap: space.xxs },
  stacked: { flexDirection: "column", alignItems: "flex-start" },
  under: { alignSelf: "stretch", gap: space.xxs },
  level: { flexDirection: "row", alignItems: "center", gap: space.sm, marginTop: space.xs },
  marks: { flexDirection: "row", gap: 3 },
  mark: { width: 14, height: 4, borderRadius: 2, backgroundColor: colors.hairline },
  markOn: { backgroundColor: colors.accentFg },
  lines: {
    gap: space.xs + space.xxs,
    paddingTop: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
  },
  line: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  // in the middle of the first line of text, at any size of it
  lineIcon: { width: 18, height: 20, alignItems: "center", justifyContent: "center" },
  aside: { flexDirection: "row", alignItems: "center", gap: space.lg, paddingVertical: space.md },
  asidePicture: { width: 52, height: 68, borderRadius: 12 },
  foot: { gap: space.lg, paddingVertical: space.lg },
}));
