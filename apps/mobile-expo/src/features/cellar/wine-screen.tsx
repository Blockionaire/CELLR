import {
  formatDay,
  formatMoney,
  formatStars,
  formatVintage,
  placeLine,
  type BottleActionResult,
  type BottleView,
  type TastingView,
  type VintageDetail,
} from "@cellr/domain";
import { useQuery } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, useWindowDimensions, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { fetchInsight, fetchVintage } from "../../api/cellar";
import { wineInsightKey, wineKey } from "../../api/keys";
import { Button } from "../../ui/button";
import { Icon } from "../../ui/icon";
import { Loading } from "../../ui/loading";
import { OfflineBanner } from "../../ui/offline-banner";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, radii, space, spacing } from "../../ui/tokens";
import { mineFor, spotOf, wineFacts, type WineFacts } from "./detail";
import { EditSheet } from "./edit-sheet";
import { useAccessToken, useCellarContext, useWrite, type CellarContext } from "./hooks";
import { OpenSheet, type Opened } from "./open-sheet";
import { Facts, PhasePill, Stars, useErrorText, usePhaseColours } from "./parts";
import { tintOf } from "../../ui/bottle";
import { Section } from "../../ui/section";
import { LoadFailed, Notice, StaleNote } from "../../ui/states";
import { WinePicture } from "./picture";
import { TastingSheet } from "./tasting-sheet";

/**
 * ONE WINE (WP4): `GET /api/v1/cellar/:vintageId`, as the web's page shows it
 * (apps/web/src/features/cellar/vintage-screen.tsx): the picture, the facts, when to drink it, the bottles and where
 * each one is, what was paid and (when stored) what it is worth, what was said about it, and its history. Open a
 * bottle, say how it was, star it, correct the wine. The stored value is read only (`GET …/insight`), never asked
 * of the AI.
 */
export function WineScreen({ vintageId }: { vintageId: string }) {
  const context = useCellarContext();
  if (!context) return null;
  return <Wine context={context} key={context.scope} vintageId={vintageId} />;
}

type SheetName = "open" | "edit" | null;

function Wine({ context, vintageId }: { context: CellarContext; vintageId: string }) {
  const { runtime, userId, householdId, writes } = context;
  const styles = useStyles();
  const { colors } = useTheme();
  const tCellar = useTranslations("mobile.cellar");
  const errorMessage = useErrorText();
  const accessToken = useAccessToken(runtime.session, userId);
  const household = householdId ?? "none";

  const wine = useQuery({
    queryKey: wineKey(userId, household, vintageId),
    queryFn: ({ signal }) => fetchVintage(runtime.api, vintageId, signal),
    enabled: householdId !== null,
  });
  // The stored value, for "worth now": nice to have, so a failure only leaves it out.
  const insight = useQuery({
    queryKey: wineInsightKey(userId, household, vintageId),
    queryFn: ({ signal }) => fetchInsight(runtime.api, vintageId, signal),
    enabled: householdId !== null && wine.data !== undefined,
  });

  const [pulling, setPulling] = useState(false);
  const refresh = async () => {
    setPulling(true);
    try {
      await Promise.all([wine.refetch(), insight.refetch()]);
    } finally {
      setPulling(false);
    }
  };

  if (!wine.data) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: "" }} />
        <OfflineBanner />
        {wine.error ? (
          <View style={styles.centered}>
            <LoadFailed
              error={wine.error}
              message={errorMessage(wine.error)}
              onRetry={() => void refresh()}
              retrying={pulling}
              title={tCellar("wineFailed")}
            />
          </View>
        ) : (
          <Loading label={tCellar("loadingWine")} />
        )}
      </View>
    );
  }

  return (
    <Loaded
      accessToken={accessToken}
      context={context}
      detail={wine.data}
      facts={wineFacts(wine.data, insight.data)}
      refreshControl={
        <RefreshControl
          onRefresh={() => void refresh()}
          refreshing={pulling}
          tintColor={colors.accentFg}
        />
      }
      stale={wine.error}
      writes={writes}
    />
  );
}

function Loaded({
  context,
  detail,
  facts,
  accessToken,
  refreshControl,
  stale,
  writes,
}: {
  context: CellarContext;
  detail: VintageDetail;
  facts: WineFacts;
  accessToken: string | null;
  refreshControl: React.ReactElement<React.ComponentProps<typeof RefreshControl>>;
  stale: unknown;
  writes: CellarContext["writes"];
}) {
  const styles = useStyles();
  const locale = useLocale();
  const t = useTranslations("vintage");
  const tTasting = useTranslations("tasting");
  const tDrink = useTranslations("drink");
  const tTypes = useTranslations("wineTypes");
  const tOpen = useTranslations("openBottle");
  const tFavorite = useTranslations("favorite");
  const tCellar = useTranslations("mobile.cellar");
  const tCommon = useTranslations("common");
  const errorMessage = useErrorText();
  const { wine } = detail;
  const vintage = formatVintage(detail.year);
  const where = placeLine(wine.region, wine.countryCode, locale);
  const money = (cents: number) => formatMoney(cents, detail.currency, locale);
  const day = (iso: string) => formatDay(iso, locale);

  const [sheet, setSheet] = useState<SheetName>(null);
  const [rating, setRating] = useState<BottleView | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const undo = useWrite<BottleActionResult>();
  const openWrite = useWrite<BottleActionResult | true>();
  const showOpen = () => {
    openWrite.reset();
    setSheet("open");
  };

  // A favourite is shown as asked at once; the server's answer (or a failure) settles it.
  const favorite = useWrite<{ wineId: string; favorite: boolean }>();
  const [wanted, setWanted] = useState<boolean | null>(null);
  const shownFavorite =
    favorite.state.status === "pending" && wanted !== null ? wanted : wine.favorite;
  const toggleFavorite = async (next: boolean) => {
    setWanted(next);
    const outcome = await favorite.run(() => writes.setFavorite(wine.id, next));
    if (outcome.status === "done")
      announce(next ? tFavorite("add") : tFavorite("removed"), setSaid);
  };

  const onOpened = (result: Opened) => {
    setSheet(null);
    undo.reset();
    // The notice it shows is announced (ui/states.tsx), with "already opened" when it was.
    setOpened(result);
  };
  const runUndo = async () => {
    if (!opened) return;
    const { bottleId, previous } = opened;
    // "Back in your cellar" is the notice's, announced when it shows.
    await undo.run(() => writes.restore(bottleId, previous));
  };

  const tastingFor = rating ? mineFor(detail, rating.id) : null;
  const cells: { key: string; value: string; label: string }[] = [];
  if (facts.count > 0) {
    cells.push({
      key: "bottles",
      value: String(facts.count),
      label: t("factBottles", { count: facts.count }),
    });
    if (facts.place) {
      const place = `${facts.place.label ?? t("notPlaced")}${facts.place.more > 0 ? ` +${facts.place.more}` : ""}`;
      const below =
        facts.placeDetail?.kind === "spot"
          ? t("spot", { row: facts.placeDetail.row, col: facts.placeDetail.col })
          : facts.placeDetail?.kind === "spots"
            ? facts.placeDetail.unplaced > 0
              ? t("whereSpotsUnplaced", {
                  count: facts.placeDetail.count,
                  unplaced: facts.placeDetail.unplaced,
                })
              : t("whereSpots", { count: facts.placeDetail.count })
            : null;
      cells.push({ key: "where", value: below ? `${place}\n${below}` : place, label: t("where") });
    }
  }
  if (facts.window)
    cells.push({ key: "drink", value: tDrink("window", facts.window), label: t("glanceDrink") });
  if (facts.averageCents !== null)
    cells.push({ key: "average", value: money(facts.averageCents), label: t("factAverage") });
  if (facts.worthCents !== null) {
    const delta =
      facts.delta !== null && Math.round(facts.delta * 100) !== 0
        ? new Intl.NumberFormat(locale, {
            style: "percent",
            signDisplay: "exceptZero",
            maximumFractionDigits: 0,
          }).format(facts.delta)
        : null;
    cells.push({
      key: "worth",
      value: money(facts.worthCents),
      label: delta ? `${tCellar("worth")} ${delta}` : tCellar("worth"),
    });
  }

  const name = `${wine.producer} ${wine.name}`;
  const stacked = useWindowDimensions().fontScale > 1.3;

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          title: vintage,
          headerRight: () => (
            <Pressable
              accessibilityLabel={tFavorite("label", { wine: name })}
              accessibilityRole="togglebutton"
              accessibilityState={{
                checked: shownFavorite,
                busy: favorite.state.status === "pending",
              }}
              hitSlop={8}
              onPress={() => void toggleFavorite(!shownFavorite)}
              style={styles.headerButton}
            >
              <Icon name={shownFavorite ? "heart.fill" : "heart"} size={22} />
            </Pressable>
          ),
        }}
      />
      <OfflineBanner />
      <ScrollView contentContainerStyle={styles.content} refreshControl={refreshControl}>
        <View style={styles.hero}>
          <WinePicture
            accessToken={accessToken}
            alt={detail.image || detail.art ? tCellar("photoAlt", { wine: name }) : undefined}
            base={context.runtime.config.apiBaseUrl}
            size="photo"
            style={styles.photo}
            wine={{
              type: wine.type,
              year: detail.year,
              image: detail.image,
              art: detail.art ?? null,
            }}
          />
          <Eyebrow style={styles.center}>{wine.producer}</Eyebrow>
          <Text style={styles.center} variant="headline">
            {wine.name}
          </Text>
          <Text style={styles.center} tone="ink2">
            {where ? `${vintage} · ${where}` : vintage}
          </Text>
          <View style={styles.badges}>
            <View style={styles.inline}>
              <View style={[styles.dot, { backgroundColor: tintOf(wine.type) }]} />
              <Text tone="ink2" variant="small">
                {tTypes(wine.type)}
              </Text>
            </View>
            {detail.drink.phase !== "unknown" && !detail.drink.uncertain ? (
              <PhasePill phase={detail.drink.phase} />
            ) : null}
            {facts.summary ? (
              <View
                accessibilityLabel={tTasting("rated", { stars: facts.summary.average })}
                accessible
                style={styles.inline}
              >
                <Icon name="star.fill" size={14} />
                <Text tone="ink2" variant="small">
                  {tTasting("ratingSummary", {
                    average: facts.summary.average,
                    count: facts.summary.count,
                  })}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {stale ? <StaleNote message={errorMessage(stale)} stale={tCellar("stale")} /> : null}
        {favorite.state.status === "failed" ? (
          <Notice
            action={{
              label: tCommon("retry"),
              onPress: () => void toggleFavorite(wanted ?? !wine.favorite),
            }}
            message={errorMessage(favorite.state.error)}
            note={favorite.state.uncertain ? tCellar("save.uncertain") : null}
          />
        ) : null}

        {cells.length > 0 ? (
          <View accessibilityLabel={t("glance")} style={styles.glance}>
            {cells.map((cell) => (
              <View
                accessibilityLabel={`${cell.label}: ${cell.value.replace("\n", ", ")}`}
                accessible
                key={cell.key}
                style={styles.cell}
              >
                <Text style={styles.center} variant="title" weight="medium">
                  {cell.value}
                </Text>
                <Text style={[styles.center, styles.caps]} tone="ink3" variant="caption">
                  {cell.label}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {opened ? (
          <Notice
            action={
              undo.state.status === "done"
                ? undefined
                : {
                    label: undo.state.status === "failed" ? tCommon("retry") : tOpen("undo"),
                    onPress: () => void runUndo(),
                    busy: undo.state.status === "pending",
                  }
            }
            message={
              undo.state.status === "done"
                ? tOpen("restored")
                : undo.state.status === "failed"
                  ? errorMessage(undo.state.error)
                  : tOpen("done", { count: opened.remaining })
            }
            note={
              undo.state.status === "failed" && undo.state.uncertain
                ? tCellar("open.undoUncertain")
                : opened.repeated && undo.state.status === "idle"
                  ? tCellar("open.already")
                  : null
            }
            tone={undo.state.status === "failed" ? "danger" : "ok"}
          />
        ) : null}
        {said ? <Notice message={said} tone="ok" /> : null}

        <View style={styles.actions}>
          {facts.count > 0 ? (
            <Button icon="wineglass" label={t("open")} onPress={showOpen} />
          ) : (
            <View style={styles.noneLeft}>
              <Text variant="title" serif>
                {t("noneLeft")}
              </Text>
              <Text tone="ink2">{t("noneLeftBody")}</Text>
            </View>
          )}
          {/* Side by side, until large type would squeeze them: then one under the other. */}
          <View style={[styles.row, stacked ? styles.stacked : null]}>
            {facts.rateTarget ? (
              <View style={stacked ? null : styles.fill}>
                <Button
                  icon="star"
                  kind="secondary"
                  label={tTasting("howWasIt")}
                  onPress={() => setRating(facts.rateTarget)}
                />
              </View>
            ) : null}
            {wine.catalog ? null : (
              <View style={stacked ? null : styles.fill}>
                <Button
                  icon="pencil"
                  kind="secondary"
                  label={t("edit")}
                  onPress={() => setSheet("edit")}
                />
              </View>
            )}
          </View>
        </View>

        <DrinkSection detail={detail} facts={facts} />

        <Section title={t("about")}>
          <Facts
            rows={[
              [t("style"), tTypes(wine.type)],
              ...(wine.region ? [[t("region"), wine.region] as const] : []),
              ...(wine.appellation ? [[t("appellation"), wine.appellation] as const] : []),
              ...(wine.countryCode
                ? [[t("country"), placeLine(null, wine.countryCode, locale)] as const]
                : []),
            ]}
          />
          {wine.catalog ? (
            <Text tone="ink2" variant="small">
              {tCellar("edit.catalogue")}
            </Text>
          ) : null}
        </Section>

        <Section title={t("bottlesTitle")}>
          {facts.count > 0 ? (
            <>
              {facts.groups.map((group) => (
                <View key={group.label ?? "none"} style={styles.group}>
                  <View accessibilityRole="header" style={styles.groupHead}>
                    <Eyebrow style={styles.fill}>{group.label ?? t("notPlaced")}</Eyebrow>
                    <Eyebrow>×{group.bottles.length}</Eyebrow>
                  </View>
                  {group.bottles.map((bottle) => {
                    const spot = spotOf(bottle);
                    const text = spot
                      ? t("spot", { row: spot.row, col: spot.col })
                      : t("notPlaced");
                    const price = bottle.priceCents === null ? null : money(bottle.priceCents);
                    return (
                      <View
                        accessibilityLabel={[text, price].filter(Boolean).join(", ")}
                        accessible
                        key={bottle.id}
                        style={styles.bottle}
                      >
                        <Text style={styles.fill}>{text}</Text>
                        {price ? (
                          <Text tone="ink2" variant="small">
                            {price}
                          </Text>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              ))}
              <Facts
                rows={[
                  [
                    t("averagePrice"),
                    facts.averageCents === null ? t("notRecorded") : money(facts.averageCents),
                  ],
                  [
                    t("latestPurchase"),
                    facts.latestPurchase ? day(facts.latestPurchase) : t("notRecorded"),
                  ],
                ]}
              />
            </>
          ) : (
            <Text tone="ink2">{t("noneLeftBody")}</Text>
          )}
        </Section>

        {detail.opened.length > 0 || detail.tastings.length > 0 ? (
          <Section title={tTasting("sectionTitle")}>
            {facts.summary ? (
              <View
                accessibilityLabel={tTasting("rated", { stars: facts.summary.average })}
                accessible
                style={styles.inline}
              >
                <Stars score={facts.summary.average * 2} />
                <Text>
                  {tTasting("ratingSummary", {
                    average: facts.summary.average,
                    count: facts.summary.count,
                  })}
                </Text>
              </View>
            ) : null}
            {detail.opened.map((bottle) => {
              const here = detail.tastings.filter((x) => x.bottleId === bottle.id);
              return (
                <View key={bottle.id} style={styles.group}>
                  <View style={styles.between}>
                    <Text style={styles.fill}>
                      {tTasting("openedOn", { day: bottle.openedAt ? day(bottle.openedAt) : "" })}
                    </Text>
                    {mineFor(detail, bottle.id) === null ? (
                      <Button
                        kind="quiet"
                        label={tTasting("howWasIt")}
                        onPress={() => setRating(bottle)}
                      />
                    ) : null}
                  </View>
                  {here.map((tasting) => (
                    <TastingItem
                      key={tasting.id}
                      onEdit={tasting.mine ? () => setRating(bottle) : undefined}
                      tasting={tasting}
                    />
                  ))}
                </View>
              );
            })}
            {facts.earlier.length > 0 ? (
              <View style={styles.group}>
                <Text tone="ink2" variant="small" weight="medium">
                  {tTasting("earlierNotes")}
                </Text>
                {facts.earlier.map((tasting) => (
                  <TastingItem key={tasting.id} tasting={tasting} />
                ))}
              </View>
            ) : null}
          </Section>
        ) : null}

        {facts.history.length > 0 ? (
          <Section title={t("history")}>
            {facts.history.map((event) => {
              const what =
                event.kind === "added"
                  ? t("historyAdded", { count: event.count })
                  : t("historyOpened", { count: event.count });
              return (
                <View
                  accessibilityLabel={`${what}, ${day(event.day)}`}
                  accessible
                  key={`${event.kind}-${event.day}`}
                  style={styles.bottle}
                >
                  <Text style={styles.fill}>{what}</Text>
                  <Text tone="ink3" variant="small">
                    {day(event.day)}
                  </Text>
                </View>
              );
            })}
          </Section>
        ) : null}
      </ScrollView>

      {sheet === "open" ? (
        <OpenSheet
          detail={detail}
          onClose={() => setSheet(null)}
          onOpened={onOpened}
          write={openWrite}
          writes={writes}
        />
      ) : null}
      {sheet === "edit" ? (
        <EditSheet
          detail={detail}
          onClose={() => setSheet(null)}
          onSaved={(message) => {
            setSheet(null);
            announce(message, setSaid);
          }}
          writes={writes}
        />
      ) : null}
      {rating ? (
        <TastingSheet
          bottleId={rating.id}
          existing={tastingFor}
          key={`${rating.id}-${tastingFor?.id ?? "new"}`}
          onClose={() => setRating(null)}
          onSaved={(message) => {
            setRating(null);
            announce(message, setSaid);
          }}
          title={`${wine.name} ${vintage}`}
          writes={writes}
        />
      ) : null}
    </View>
  );
}

/** Shows it on the page until the next one; the notice says it for VoiceOver (ui/states.tsx). */
function announce(message: string, show: (message: string) => void) {
  show(message);
}

/** When to drink it: the phase, the years left, the window as a bar with today on it, and what that means. */
function DrinkSection({ detail, facts }: { detail: VintageDetail; facts: WineFacts }) {
  const styles = useStyles();
  const tDrink = useTranslations("drink");
  const { drink } = detail;
  const phase = drink.phase;
  return (
    <Section
      action={
        <View style={styles.basis}>
          <Text tone="bronze" variant="caption" weight="medium">
            {tDrink(`basis.${drink.source}`)}
          </Text>
        </View>
      }
      title={tDrink("title")}
    >
      <View style={styles.between}>
        {drink.uncertain ? (
          <Text tone="ink2" variant="small" weight="semibold">
            {tDrink("uncertain")}
          </Text>
        ) : (
          <PhasePill phase={phase} />
        )}
        {facts.yearsLeft !== null ? (
          <Text tone="ink2" variant="small">
            {tDrink("yearsLeft", { years: facts.yearsLeft })}
          </Text>
        ) : null}
      </View>
      {facts.window && drink.position !== null ? (
        <WindowBar from={facts.window.from} position={drink.position} until={facts.window.until} />
      ) : null}
      <Text tone="ink" variant="title" serif style={styles.italic}>
        {drink.uncertain
          ? tDrink("explainUncertain")
          : tDrink(`explain.${phase}`, {
              years: Math.max(1, Math.ceil(drink.yearsUntilOpen ?? 1)),
            })}
      </Text>
      <Text tone="ink2" variant="caption">
        {tDrink(drink.source === "ai" ? "estimateAi" : "estimate")}
      </Text>
    </Section>
  );
}

/** The window as the web's bar: opening up, at its best, drink soon, and a marker for today. Decorative. */
function WindowBar({ from, until, position }: { from: number; until: number; position: number }) {
  const styles = useStyles();
  const tDrink = useTranslations("drink");
  const developing = usePhaseColours("developing").dot;
  const peak = usePhaseColours("peak").dot;
  const ready = usePhaseColours("ready").dot;
  const at = `${Math.min(1, Math.max(0, position)) * 100}%` as const;
  return (
    <View accessibilityLabel={tDrink("window", { from, until })} accessible style={styles.window}>
      <View style={styles.bar}>
        <View style={[styles.segment, { flex: 25, backgroundColor: developing }]} />
        <View style={[styles.segment, { flex: 45, backgroundColor: peak }]} />
        <View style={[styles.segment, { flex: 30, backgroundColor: ready }]} />
        <View style={[styles.marker, { left: at }]} />
      </View>
      <View style={styles.between}>
        <Text tone="ink2" variant="small">
          {from}
        </Text>
        <Text tone="ink2" variant="caption">
          {tDrink("today")}
        </Text>
        <Text tone="ink2" variant="small">
          {until}
        </Text>
      </View>
    </View>
  );
}

/** One person's verdict: who, the stars, the words, the note. */
function TastingItem({
  tasting,
  onEdit,
}: {
  tasting: TastingView;
  onEdit?: (() => void) | undefined;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const t = useTranslations("tasting");
  const who = tasting.mine ? t("you") : (tasting.userName ?? t("someone"));
  const words = tasting.descriptors.map((d) => t(`descriptors.${d}`));
  return (
    <View style={styles.tasting}>
      <View
        accessibilityLabel={[
          who,
          tasting.score === null ? null : t("rated", { stars: formatStars(tasting.score) }),
          formatDay(tasting.tastedAt, locale),
          words.join(", "),
          tasting.note,
        ]
          .filter(Boolean)
          .join(". ")}
        accessible
        style={styles.group}
      >
        <View style={styles.between}>
          <View style={styles.inline}>
            <Text variant="small" weight="medium">
              {who}
            </Text>
            {tasting.score !== null ? <Stars score={tasting.score} size={14} /> : null}
          </View>
          <Text tone="ink2" variant="caption">
            {formatDay(tasting.tastedAt, locale)}
          </Text>
        </View>
        {words.length > 0 ? (
          <Text tone="ink2" variant="small">
            {words.join(" · ")}
          </Text>
        ) : null}
        {tasting.note ? <Text>{tasting.note}</Text> : null}
      </View>
      {onEdit ? <Button kind="quiet" label={t("edit")} onPress={onEdit} /> : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  centered: { flex: 1, justifyContent: "center", padding: spacing.gutter },
  content: { padding: spacing.gutter, gap: space.lg, paddingBottom: space.xxl },
  headerButton: {
    minWidth: MIN_TOUCH,
    minHeight: MIN_TOUCH,
    alignItems: "center",
    justifyContent: "center",
  },
  hero: { alignItems: "center", gap: space.sm },
  photo: { width: 200, height: 260, marginBottom: space.md },
  center: { textAlign: "center" },
  caps: { textTransform: "uppercase", letterSpacing: 1.2 },
  badges: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    gap: space.md,
    marginTop: space.xs,
  },
  inline: { flexDirection: "row", alignItems: "center", gap: space.xs + 2 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  glance: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: space.lg,
    paddingVertical: space.lg,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.hairline,
  },
  cell: { flexBasis: "50%", flexGrow: 1, gap: space.xxs, paddingHorizontal: space.xs },
  actions: { gap: space.sm },
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  stacked: { flexDirection: "column" },
  fill: { flex: 1 },
  noneLeft: { gap: space.xxs },
  group: { gap: space.sm },
  groupHead: {
    flexDirection: "row",
    gap: space.md,
    paddingBottom: space.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  bottle: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: space.md,
  },
  basis: {
    paddingHorizontal: space.md,
    paddingVertical: space.xxs,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  italic: { fontStyle: "italic" },
  window: { gap: space.sm },
  bar: { height: 12, flexDirection: "row", borderRadius: 6, overflow: "visible" },
  segment: { height: 12, opacity: 0.6 },
  marker: {
    position: "absolute",
    top: -4,
    width: 20,
    height: 20,
    marginLeft: -10,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.surface,
    backgroundColor: colors.ink,
  },
  tasting: {
    gap: space.xs,
    padding: space.lg,
    borderRadius: radii.tile,
    backgroundColor: colors.raised,
  },
}));
