import {
  formatOwnDay,
  formatVintage,
  pressingWindows,
  stageCounts,
  yearFraction,
  type CellarView,
  type Count,
  type DrinkPhase,
  type StatsView,
} from "@cellr/domain";
import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";
import { useLocale } from "use-intl";
import { fetchCellar } from "../../api/cellar";
import { cellarKey, statsKey } from "../../api/keys";
import { fetchStats } from "../../api/stats";
import { Button } from "../../ui/button";
import { EmptyState } from "../../ui/empty-state";
import { ListRow } from "../../ui/list-row";
import { RollingNumber } from "../../ui/rolling-number";
import { useScreenReader } from "../../ui/screen-reader";
import { Section } from "../../ui/section";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import { useAccountScope, useText, type AccountScope } from "../account/hooks";
import { Stars, usePhaseColours } from "../cellar/parts";
import { phaseDot, wineFill } from "../mine/colours";
import { useRead } from "../mine/hooks";
import { faded } from "../mine/mix";
import { ReadScreen } from "../mine/read-screen";
import type { Translate } from "../places/copy";
import {
  BarList,
  Columns,
  Donut,
  LegendItem,
  StackedBars,
  ValueLine,
  WindowTimeline,
} from "./charts";
import {
  basisOfTotal,
  basisWords,
  bottlesWord,
  countryLabel,
  decadeLabel,
  moneyWords,
  monthAndYear,
  percentOf,
  regionLabel,
  shortMonth,
  uncountedLine,
  wholeMoney,
  type MoneyWords,
} from "./copy";
import { starsNumber } from "../../i18n/stars";
import { Pace, Prices, Spending, StandOut } from "./figures";
import { vintageRows, volumeWords } from "./figures-copy";
import { MissingPrices } from "./missing-prices";
import { Part, Tile } from "./parts";
import { valueKnown } from "./value-scrub";

/**
 * INSIGHTS, the cellar in numbers, as the web's page (apps/web/src/features/stats/insights-screen.tsx): what is in
 * it, what it cost and is worth, when it is ready, what was drunk and what was loved. Everything comes worked out
 * from `GET /stats`; `GET /cellar` (the same answer the Cellar tab shows) only feeds the timeline of windows, and the
 * page is whole without it.
 */
export function InsightsScreen() {
  const scope = useAccountScope();
  if (!scope) return null;
  return <Insights key={scope.key} scope={scope} />;
}

function Insights({ scope }: { scope: AccountScope }) {
  const t = useText();
  const read = useRead<StatsView>(scope, statsKey, fetchStats);
  const cellar = useRead<CellarView>(scope, cellarKey, fetchCellar);
  return (
    <ReadScreen
      failed={t("mobile.mine.insights.failed")}
      loading={t("mobile.mine.insights.loading")}
      onRefresh={() => cellar.refetch()}
      read={read}
      scope={scope}
      t={t}
    >
      {(stats) => <Numbers cellar={cellar.data ?? null} scope={scope} stats={stats} t={t} />}
    </ReadScreen>
  );
}

function Numbers({
  scope,
  stats,
  cellar,
  t,
}: {
  scope: AccountScope;
  stats: StatsView;
  cellar: CellarView | null;
  t: Translate;
}) {
  const router = useRouter();
  const styles = useStyles();
  const locale = useLocale();
  const theme = useTheme();
  const { colors } = theme;
  const p = (key: string, values?: Record<string, string | number>) =>
    t(`insightsPage.${key}`, values);
  const toCellar = () => router.dismissTo("/cellar");
  if (stats.bottleCount === 0 && stats.openedCount === 0)
    return (
      <EmptyState
        action={<Button label={p("emptyAction")} onPress={() => router.push("/add")} />}
        body={p("emptyBody")}
        title={p("emptyTitle")}
      />
    );

  const money = moneyWords(t, stats, locale);
  const has = stats.bottleCount > 0;
  const types = stats.byType.filter((x) => x.count > 0);
  const { figures, currency } = stats;
  const volume = figures ? volumeWords(t, figures.volume, locale) : null;
  const windows = pressingWindows(cellar?.items ?? []);
  const madeOf = basisOfTotal(stats.money, cellar?.items ?? null);
  const basis = basisWords(t, madeOf);
  const ownValue = (vintageId: string) => {
    if (!madeOf) return undefined; // the amount is the total's answer, whose it is the other's
    const worth = cellar?.items.find((item) => item.vintageId === vintageId)?.worth;
    return worth && worth.own === true;
  };
  const openWine = (vintageId: string) =>
    router.push({ pathname: "/wine/[vintageId]", params: { vintageId } });

  return (
    <>
      <Text tone="ink2">{p("subtitle")}</Text>
      <View style={styles.tiles}>
        <Tile big label={p("bottles")} value={String(stats.bottleCount)} />
        <Tile big label={p("wines")} value={String(stats.wineCount)} />
        <Tile
          label={p("spent")}
          note={
            money.spent === null
              ? p("noPrices")
              : p("pricedNote", { count: stats.money.pricedCount })
          }
          value={money.spent ?? "–"}
        />
        <Tile
          label={p("worth")}
          note={money.note}
          noteTone={money.tone}
          value={money.worth ?? "–"}
        />
        {volume && has ? (
          <Tile
            label={t("mobile.mine.insights.figures.volume")}
            note={volume.note}
            value={volume.value}
          />
        ) : null}
        {figures && figures.prices.averageCents !== null ? (
          <Tile
            label={t("mobile.mine.insights.figures.average")}
            note={t("mobile.mine.insights.figures.averageNote", { count: figures.prices.counted })}
            value={wholeMoney(figures.prices.averageCents, currency, locale)}
          />
        ) : null}
      </View>
      {/* Prices in another currency are left out of every figure here, never added in (money.ts). */}
      {uncountedLine(t, stats.money.uncounted) ? (
        <Text tone="ink2" variant="small">
          {uncountedLine(t, stats.money.uncounted)}
        </Text>
      ) : null}

      {has ? <MissingPrices scope={scope} /> : null}

      {has ? (
        <Section title={p("drinkTitle")} variant="card">
          <Stages stages={stageCounts(stats.byPhase)} t={t} />
        </Section>
      ) : null}

      {windows.length > 0 ? (
        <Section
          description={p("windowsNote", { count: windows.length })}
          title={p("windowsTitle")}
          variant="card"
        >
          <View style={styles.content}>
            <WindowTimeline
              hint={t("mobile.mine.insights.wineHint")}
              label={p("windowsTitle")}
              now={yearFraction(stats.generatedAt)}
              onOpen={openWine}
              rows={windows.map(({ item, from, until }) => ({
                key: item.vintageId,
                name: item.wineName,
                vintage: formatVintage(item.year),
                type: item.type,
                producer: item.producer,
                from,
                until,
                phase: t(`drink.phase.${item.drink.phase}`),
                colour: phaseDot(item.drink.phase, colors),
                range: t("drink.window", { from, until }),
              }))}
              todayLabel={t("drink.today")}
            />
          </View>
        </Section>
      ) : null}

      {has && stats.readyByYear.some((y) => y.ready > 0) ? (
        <Section title={p("readyByYear")} variant="card">
          <View style={styles.content}>
            <Columns
              columns={stats.readyByYear.map((y) => ({
                key: String(y.year),
                label: String(y.year).slice(2),
                value: y.ready,
                part: y.peak,
                text: p("yearText", { year: y.year, ready: y.ready, peak: y.peak }),
              }))}
              highlight={0}
              label={p("readyByYear")}
              partColour={colors.peak}
            />
            <View style={styles.keys}>
              <LegendItem colour={faded(colors.accent, 0.4)}>{p("inWindow")}</LegendItem>
              <LegendItem colour={colors.peak}>{t("drink.phase.peak")}</LegendItem>
            </View>
            <Text tone="ink2" variant="caption">
              {p("readyByYearNote")}
            </Text>
          </View>
        </Section>
      ) : null}

      {types.length > 0 ? (
        <Section title={p("typesTitle")} variant="card">
          <View style={styles.content}>
            <Donut
              rows={types.map((x) => ({
                key: x.key,
                label: t(`wineTypes.${x.key}`),
                count: x.count,
                share: percentOf(x.count, stats.bottleCount),
                colour: wineFill(x.key, theme),
              }))}
              summary={`${p("typesTitle")}: ${types.map((x) => `${t(`wineTypes.${x.key}`)} ${x.count}`).join(", ")}`}
              unit={bottlesWord(
                t,
                types.reduce((sum, x) => sum + x.count, 0),
              )}
            />
          </View>
        </Section>
      ) : null}

      {money.worth !== null ? <Value basis={basis} money={money} stats={stats} t={t} /> : null}

      {figures ? (
        <>
          <Prices currency={currency} figures={figures} locale={locale} t={t} />
          <StandOut
            currency={currency}
            figures={figures}
            locale={locale}
            onOpen={openWine}
            ownValue={ownValue}
            t={t}
          />
          <Spending currency={currency} figures={figures} locale={locale} t={t} />
        </>
      ) : null}

      {has ? <Where stats={stats} t={t} /> : null}

      <Section title={p("drankTitle")} variant="card">
        <View style={styles.content}>
          {stats.openedByMonth.some((x) => x.count > 0) ? (
            <Columns
              columns={stats.openedByMonth.map((x) => ({
                key: x.month,
                label: shortMonth(x.month, locale),
                value: x.count,
                text: p("monthText", { month: shortMonth(x.month, locale), count: x.count }),
              }))}
              highlight={stats.openedByMonth.length - 1}
              label={p("openedByMonth")}
            />
          ) : (
            <Text tone="ink2">{p("noneOpened")}</Text>
          )}
          <Text tone="ink2" variant="small">
            {p("openedTotal", { count: stats.openedCount })}
          </Text>
          {figures ? <Pace figures={figures} locale={locale} t={t} /> : null}
        </View>
      </Section>

      {stats.topRated.length > 0 ? (
        <Section title={p("lovedTitle")} variant="card">
          <View accessibilityLabel={p("topRated")}>
            {stats.topRated.map((r, i) => (
              <Pressable
                accessibilityHint={t("mobile.mine.insights.wineHint")}
                accessibilityLabel={`${i + 1}. ${r.producer} ${r.wineName} ${formatVintage(r.year)}, ${p("starsOf", { stars: starsNumber(t, r.stars) })}`}
                accessibilityRole="button"
                key={r.vintageId}
                onPress={() => openWine(r.vintageId)}
                style={({ pressed }) => [
                  styles.loved,
                  i > 0 ? styles.divided : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                <View style={styles.rank}>
                  <Text maxFontSizeMultiplier={1.4} serif tone="ink2" variant="title">
                    {i + 1}
                  </Text>
                </View>
                <View style={styles.fill}>
                  <Text serif variant="title">
                    {r.wineName}
                  </Text>
                  <Text tone="ink2" variant="small">
                    {r.producer} · {formatVintage(r.year)}
                  </Text>
                </View>
                <View style={styles.stars}>
                  <Text variant="small" weight="semibold">
                    {starsNumber(t, r.stars)}
                  </Text>
                  <Stars score={r.stars * 2} size={14} />
                </View>
              </Pressable>
            ))}
          </View>
          {stats.ratingByType.length > 1 ? (
            <Part title={p("ratingByType")}>
              <BarList
                max={5}
                rows={stats.ratingByType.map((x) => ({
                  key: x.type,
                  label: t(`wineTypes.${x.type}`),
                  count: x.stars,
                  colour: wineFill(x.type, theme),
                }))}
              />
            </Part>
          ) : null}
        </Section>
      ) : null}

      <ListRow icon="wineglass" onPress={toCellar} title={p("toCellar")} />
    </>
  );
}

// ---- When to drink ---------------------------------------------------------------------------------

function Stages({ stages, t }: { stages: Count<DrinkPhase>[]; t: Translate }) {
  const styles = useStyles();
  return (
    <View style={styles.content}>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.stageBar}
      >
        {stages.map((s) => (
          <StagePart count={s.count} key={s.key} phase={s.key} />
        ))}
      </View>
      <View accessibilityLabel={t("insightsPage.drinkNow")} style={styles.stages}>
        {stages.map((s) => (
          <StageTile count={s.count} key={s.key} phase={s.key} t={t} />
        ))}
      </View>
      <Text tone="ink2" variant="caption">
        {t("drink.estimate")}
      </Text>
    </View>
  );
}

function StagePart({ phase, count }: { phase: DrinkPhase; count: number }) {
  const styles = useStyles();
  const { dot } = usePhaseColours(phase);
  return <View style={[styles.stagePart, { flexGrow: count, backgroundColor: dot }]} />;
}

function StageTile({ phase, count, t }: { phase: DrinkPhase; count: number; t: Translate }) {
  const styles = useStyles();
  const { dot, bg, ink } = usePhaseColours(phase);
  const word = t(`drink.phase.${phase}`);
  return (
    <View
      accessibilityLabel={`${word}: ${count}`}
      accessible
      style={[styles.stage, { backgroundColor: bg }]}
    >
      <View style={styles.stageHead}>
        <View style={[styles.dot, { backgroundColor: dot }]} />
        <Text style={{ color: ink }} variant="caption" weight="medium">
          {word}
        </Text>
      </View>
      <View style={styles.stageCount}>
        <Text variant="headline">{count}</Text>
        <Text tone="ink2" variant="caption">
          {bottlesWord(t, count)}
        </Text>
      </View>
    </View>
  );
}

// ---- What it is worth ------------------------------------------------------------------------------

function Value({
  stats,
  money,
  basis,
  t,
}: {
  stats: StatsView;
  money: MoneyWords;
  /** What the total is made of; null while the cellar is not at hand, or is of another moment. */
  basis: string | null;
  t: Translate;
}) {
  const screenReader = useScreenReader();
  const styles = useStyles();
  const { colors } = useTheme();
  const locale = useLocale();
  const amount = (cents: number) => wholeMoney(cents, stats.currency, locale);
  const months = stats.valueByMonth;
  // the lowest and the highest that is known: a month without a known value is not a month worth nothing
  const values = months.filter(valueKnown).map((m) => m.cents);
  const { spentCents, worthCents } = stats.money;
  const from = [
    basis,
    t("mobile.mine.insights.workedOut", { day: formatOwnDay(stats.generatedAt, locale) }),
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Section title={t("insightsPage.valueTitle")} variant="card">
      <View
        accessibilityLabel={[money.worth, money.gain, money.note, from, ...money.leftOut]
          .filter(Boolean)
          .join(", ")}
        accessible
        style={styles.worthBlock}
      >
        <View style={styles.worth}>
          {money.worth ? <RollingNumber text={money.worth} /> : null}
          {money.gain ? (
            <View style={[styles.gain, { borderColor: colors[money.tone] }]}>
              <Text tone={money.tone} variant="caption" weight="semibold">
                {money.gain}
              </Text>
            </View>
          ) : null}
        </View>
        <Text tone={money.tone} variant="small">
          {money.note}
        </Text>
        <Text tone="ink2" variant="caption">
          {from}
        </Text>
        {money.leftOut.length > 0 ? (
          <Text tone="ink3" variant="caption">
            {money.leftOut.join(" ")}
          </Text>
        ) : null}
      </View>
      {months.length > 1 ? (
        <Part title={t("insightsPage.valueOverTime")}>
          <ValueLine
            high={amount(Math.max(...values))}
            hint={t("mobile.mine.insights.valueHint")}
            label={t("insightsPage.valueOverTime")}
            low={amount(Math.min(...values))}
            points={months.map((m) => ({
              key: m.month,
              month: monthAndYear(m.month, locale),
              cents: m.cents,
              known: valueKnown(m),
              text: valueKnown(m) ? amount(m.cents) : t("mobile.mine.insights.valueUnknown"),
            }))}
          />
          {months.every(valueKnown) ? null : (
            <Text tone="ink3" variant="caption">
              {t("mobile.mine.insights.valueGap")}
            </Text>
          )}
          {/* with VoiceOver the chart says itself how it is read */}
          {screenReader ? null : (
            <Text tone="ink3" variant="caption">
              {t("mobile.mine.insights.valueSlide")}
            </Text>
          )}
          <Text tone="ink2" variant="caption">
            {t("insightsPage.valueOverTimeNote")}
          </Text>
        </Part>
      ) : null}
      {money.comparable && spentCents !== null && worthCents !== null ? (
        <View style={styles.part}>
          <StackedBars
            rows={[
              {
                key: "spent",
                label: t("insightsPage.spent"),
                value: spentCents,
                text: amount(spentCents),
                colour: faded(colors.ink3, 0.7),
              },
              {
                key: "worth",
                label: t("insightsPage.worth"),
                value: worthCents,
                text: amount(worthCents),
              },
            ]}
          />
        </View>
      ) : null}
    </Section>
  );
}

// ---- Where it comes from ---------------------------------------------------------------------------

function Where({ stats, t }: { stats: StatsView; t: Translate }) {
  const styles = useStyles();
  const locale = useLocale();
  const list = (title: string, counts: Count[], label: (key: string) => string) =>
    counts.length > 0 ? (
      <Part title={t(`insightsPage.${title}`)}>
        <BarList rows={counts.map((x) => ({ key: x.key, label: label(x.key), count: x.count }))} />
      </Part>
    ) : null;
  return (
    <Section title={t("insightsPage.whereTitle")} variant="card">
      <View style={styles.where}>
        {list("countries", stats.byCountry, (key) => countryLabel(t, key, locale))}
        {list("regions", stats.byRegion, (key) => regionLabel(key, locale))}
        {/* Per year, or per five years when there are many; an older server only knows the decades. */}
        {stats.figures ? (
          <Part title={t("insightsPage.decades")}>
            <BarList rows={vintageRows(t, stats.figures.vintages)} />
          </Part>
        ) : (
          list("decades", stats.byDecade, (key) => decadeLabel(t, key))
        )}
        {list("producers", stats.byProducer, (key) => key)}
      </View>
    </Section>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  fill: { flex: 1 },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  content: { gap: space.lg, paddingTop: space.md },
  keys: { flexDirection: "row", flexWrap: "wrap", columnGap: space.xl, rowGap: space.xs },
  part: { gap: space.md, paddingTop: space.xl },
  where: { marginTop: -space.md },
  stageBar: { height: 14, flexDirection: "row", gap: 3 },
  stagePart: { flexBasis: 0, minWidth: 6, borderRadius: radii.pill },
  stages: { flexDirection: "row", flexWrap: "wrap", gap: space.sm + 2 },
  stage: {
    flexGrow: 1,
    flexBasis: 130,
    gap: space.xs,
    padding: 14,
    borderRadius: radii.tile,
    borderCurve: "continuous",
  },
  stageHead: { flexDirection: "row", alignItems: "center", gap: space.sm },
  stageCount: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  worthBlock: { gap: space.xs, paddingTop: space.sm },
  worth: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.md },
  gain: {
    paddingHorizontal: space.md - 2,
    paddingVertical: space.xxs,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  loved: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.md,
  },
  divided: { borderTopWidth: 1, borderTopColor: colors.hairline },
  stars: { alignItems: "flex-end", gap: space.xxs },
  rank: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.raised,
  },
  pressed: { opacity: 0.7 },
}));
