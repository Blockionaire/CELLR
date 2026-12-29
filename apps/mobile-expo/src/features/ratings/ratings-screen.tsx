import {
  filterJournal,
  formatDay,
  formatVintage,
  journalTypes,
  keptJournalType,
  ratingInsights,
  topRated,
  type JournalEntry,
  type JournalSort,
  type JournalView,
  type TasteProfileView,
  type WineType,
} from "@cellr/domain";
import { useRouter } from "expo-router";
import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { useLocale } from "use-intl";
import { fetchJournal } from "../../api/journal";
import { journalKey, tasteKey } from "../../api/keys";
import { fetchTasteProfile } from "../../api/taste";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Chip, ChipGroup } from "../../ui/chip";
import { useLargeText } from "../../ui/large-text";
import { Segmented } from "../../ui/choice";
import { EmptyState } from "../../ui/empty-state";
import { Field } from "../../ui/field";
import { MeterRow } from "../../ui/meter";
import { Section } from "../../ui/section";
import { SavedBanner } from "../../ui/banner";
import { saved, type Said } from "../../ui/said";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import { useAccountScope, useText, type AccountScope } from "../account/hooks";
import { useAccessToken, useCellarContext } from "../cellar/hooks";
import type { PictureToken } from "../cellar/image-source";
import { Stars } from "../cellar/parts";
import { WinePicture } from "../cellar/picture";
import { TastingSheet } from "../cellar/tasting-sheet";
import { useRead } from "../mine/hooks";
import { ReadScreen } from "../mine/read-screen";
import { errorText, type Translate } from "../places/copy";
import { starsSpoken, tastingOf, wineTitle } from "./copy";
import { RatingInsightsCard } from "./insights-card";
import { bandNumber, scoreNumber, starsNumber } from "../../i18n/stars";

/** How many entries are drawn at first; more on request, as on the web (the journal itself is bounded too). */
const PAGE = 30;
const SORTS: readonly JournalSort[] = ["recent", "best", "worst"];

/**
 * MY RATINGS, as the web's journal (apps/web/src/features/ratings/ratings-screen.tsx): the numbers over everything I
 * tasted in this household, the best wines and how my stars fall, what my ratings say, and every tasting, newest
 * first, to search, order and narrow to a kind of wine. An entry opens its wine while the household still has it;
 * "Edit rating" opens the same sheet as the wine's page, here in place.
 */
export function RatingsScreen() {
  const scope = useAccountScope();
  if (!scope) return null;
  return <Ratings key={scope.key} scope={scope} />;
}

/** What a picture needs: the API origin and the token for its header (features/cellar/image-source.ts). */
interface Pictures {
  base: string;
  accessToken: PictureToken | null;
}

function Ratings({ scope }: { scope: AccountScope }) {
  const t = useText();
  const read = useRead<JournalView>(scope, journalKey, fetchJournal);
  // The one source for means per wine and favourites, so My ratings and the taste profile never disagree.
  const taste = useRead<TasteProfileView>(scope, tasteKey, fetchTasteProfile);
  const cellar = useCellarContext();
  const accessToken = useAccessToken(scope.runtime.session, scope.userId);
  const [rating, setRating] = useState<JournalEntry | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  return (
    <>
      <ReadScreen
        failed={t("mobile.mine.ratings.failed")}
        loading={t("mobile.mine.ratings.loading")}
        onRefresh={() => taste.refetch()}
        read={read}
        scope={scope}
        t={t}
      >
        {(data) => (
          <Journal
            data={data}
            onEdit={(entry) => {
              setSaid(null);
              setRating(entry);
            }}
            pictures={{ base: scope.runtime.config.apiBaseUrl, accessToken }}
            t={t}
            taste={taste}
          />
        )}
      </ReadScreen>
      <SavedBanner onGone={() => setSaid(null)} said={said} />
      {rating?.bottleId && cellar ? (
        <TastingSheet
          bottleId={rating.bottleId}
          existing={tastingOf(rating, scope.userId)}
          key={rating.tastingId}
          onClose={() => setRating(null)}
          onSaved={(message) => {
            setRating(null);
            setSaid(saved(message));
          }}
          title={`${rating.wineName} ${formatVintage(rating.year)}`}
          type={rating.type}
          writes={cellar.writes}
        />
      ) : null}
    </>
  );
}

function Journal({
  data,
  taste,
  pictures,
  onEdit,
  t,
}: {
  data: JournalView;
  taste: ReturnType<typeof useRead<TasteProfileView>>;
  pictures: Pictures;
  onEdit: (entry: JournalEntry) => void;
  t: Translate;
}) {
  const router = useRouter();
  const styles = useStyles();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<JournalSort>("recent");
  const types = useMemo(() => journalTypes(data.entries), [data.entries]);
  const [chosen, setType] = useState<WineType | null>(null);
  // The last tasting of the chosen kind can go (a bottle put back, a tasting removed): the choice goes with it.
  const type = keptJournalType(chosen, types);
  if (type !== chosen) setType(type);
  const [shown, setShown] = useState(PAGE);
  const deferred = useDeferredValue(query);
  const list = useMemo(
    () => filterJournal(data.entries, { query: deferred, type, sort }),
    [data.entries, deferred, type, sort],
  );
  const insights = useMemo(
    () => (taste.data ? ratingInsights(taste.data, data.entries) : null),
    [taste.data, data.entries],
  );
  const openWine = (vintageId: string) =>
    router.push({ pathname: "/wine/[vintageId]", params: { vintageId } });

  if (!data.ready) return <EmptyState title={t("ratings.notReady")} />;
  if (data.entries.length === 0)
    return (
      <EmptyState
        action={
          <Button label={t("ratings.emptyAction")} onPress={() => router.dismissTo("/cellar")} />
        }
        body={t("ratings.emptyBody")}
        title={t("ratings.emptyTitle")}
      />
    );
  return (
    <>
      <Text tone="ink2">{t("ratings.subtitle")}</Text>
      <Button
        kind="secondary"
        label={t("ratings.toTaste")}
        onPress={() => router.push("/taste-profile")}
      />
      <Summary data={data} onOpen={openWine} pictures={pictures} t={t} />
      {data.summary.scored === 0 ? null : insights ? (
        <RatingInsightsCard insights={insights} t={t} />
      ) : taste.error ? (
        <Notice
          action={{
            label: t("offline.retry"),
            onPress: () => void taste.refetch(),
            busy: taste.isFetching,
          }}
          message={t("mobile.mine.ratings.insightsFailed")}
          note={errorText(t, taste.error)}
          tone="info"
        />
      ) : null}

      <View style={styles.tools}>
        <Field
          autoComplete="off"
          autoCorrect={false}
          clearButtonMode="while-editing"
          label={t("ratings.searchLabel")}
          onChange={(text) => {
            setQuery(text);
            setShown(PAGE);
          }}
          placeholder={t("ratings.searchPlaceholder")}
          returnKeyType="search"
          value={query}
        />
        <Segmented
          label={t("ratings.sortLabel")}
          onChange={(next) => {
            setSort(next);
            setShown(PAGE);
          }}
          options={SORTS.map((value) => ({ value, label: t(`ratings.sort.${value}`) }))}
          value={sort}
        />
        {types.length > 1 ? (
          <ChipGroup radio title={t("ratings.typeLabel")}>
            {[null, ...types].map((kind) => (
              <Chip
                key={kind ?? "all"}
                label={kind ? t(`wineTypes.${kind}`) : t("ratings.allTypes")}
                onPress={() => {
                  setType(kind);
                  setShown(PAGE);
                }}
                role="radio"
                selected={type === kind}
              />
            ))}
          </ChipGroup>
        ) : null}
      </View>

      <Text accessibilityLiveRegion="polite" tone="ink2" variant="caption">
        {t("ratings.showing", { count: list.length })}
      </Text>
      {list.length === 0 ? <Text tone="ink2">{t("ratings.noMatch")}</Text> : null}
      <View accessibilityLabel={t("ratings.listLabel")} style={styles.list}>
        {list.slice(0, shown).map((entry) => (
          <JournalCard
            entry={entry}
            key={entry.tastingId}
            onEdit={() => onEdit(entry)}
            onOpen={() => openWine(entry.vintageId)}
            pictures={pictures}
            t={t}
          />
        ))}
      </View>
      {list.length > shown ? (
        <Button
          kind="secondary"
          label={t("ratings.more", { count: Math.min(PAGE, list.length - shown) })}
          onPress={() => setShown((n) => n + PAGE)}
        />
      ) : null}
      {data.truncated ? (
        <Text tone="ink3" variant="caption">
          {t("ratings.truncated")}
        </Text>
      ) : null}
    </>
  );
}

/** The numbers over every tasting, the best wines and how the stars fall: only what is really there. */
function Summary({
  data,
  pictures,
  onOpen,
  t,
}: {
  data: JournalView;
  pictures: Pictures;
  onOpen: (vintageId: string) => void;
  t: Translate;
}) {
  const styles = useStyles();
  const large = useLargeText();
  const { summary: s } = data;
  const best = topRated(data.entries, 3);
  const most = Math.max(1, ...s.distribution);
  const average = s.average === null ? "—" : starsNumber(t, s.average);
  const under =
    s.average === null ? t("ratings.noStarsYet") : t("ratings.averageOf", { count: s.scored });
  return (
    <>
      <Card>
        <View style={large ? styles.figuresUnder : styles.figures}>
          <Figure label={t("ratings.entries")} value={String(s.entries)} />
          <Figure label={t("ratings.winesTasted")} value={String(s.wines)} />
          <Figure
            label={under}
            spoken={
              s.average === null
                ? under
                : `${t("tasting.rated", { stars: starsNumber(t, s.average) })}, ${under}`
            }
            value={average}
          >
            {s.average === null ? null : <Stars score={s.average * 2} size={12} />}
          </Figure>
        </View>
      </Card>
      {best.length > 0 ? (
        <Section
          title={
            data.truncated
              ? t("ratings.bestRecent", { count: data.entries.length })
              : t("ratings.best")
          }
          variant="card"
        >
          {best.map((entry) => (
            <Pressable
              accessibilityLabel={`${wineTitle(entry)}, ${starsSpoken(t, entry.score)}`}
              accessibilityRole={entry.wineAvailable ? "button" : "text"}
              disabled={!entry.wineAvailable}
              key={entry.tastingId}
              onPress={() => onOpen(entry.vintageId)}
              style={({ pressed }) => [styles.best, pressed ? styles.pressed : null]}
            >
              <WinePicture
                {...pictures}
                bottle={40}
                size="thumb"
                style={styles.bestPicture}
                wine={entry}
              />
              <View style={styles.fill}>
                <Text variant="small" weight="medium">
                  {entry.producer}
                </Text>
                <Text tone="ink2" variant="caption">
                  {entry.wineName} {formatVintage(entry.year)}
                </Text>
              </View>
              <Text variant="small" weight="medium">
                {scoreNumber(t, entry.score!)} ★
              </Text>
            </Pressable>
          ))}
        </Section>
      ) : null}
      {s.scored > 0 ? (
        <Section title={t("ratings.distribution")} variant="card">
          <View style={styles.bands}>
            {[...s.distribution.keys()].reverse().map((i) => {
              const count = s.distribution[i]!;
              return (
                <MeterRow
                  figure={String(count)}
                  key={i}
                  label={bandNumber(t, i)}
                  share={count / most}
                  spoken={t("ratings.distributionRow", { stars: bandNumber(t, i), count })}
                />
              );
            })}
          </View>
        </Section>
      ) : null}
    </>
  );
}

function Figure({
  value,
  label,
  spoken,
  children,
}: {
  value: string;
  label: string;
  spoken?: string;
  children?: ReactNode;
}) {
  const styles = useStyles();
  return (
    <View accessibilityLabel={spoken ?? `${label}: ${value}`} accessible style={styles.figure}>
      <Text accessibilityRole="text" style={styles.centered} variant="display">
        {value}
      </Text>
      {children}
      <Text style={styles.centered} tone="ink2" variant="caption">
        {label}
      </Text>
    </View>
  );
}

/** One page of the journal: the wine, my stars, my words and my note, and the way back to the wine. */
function JournalCard({
  entry: e,
  pictures,
  onOpen,
  onEdit,
  t,
}: {
  entry: JournalEntry;
  pictures: Pictures;
  onOpen: () => void;
  onEdit: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const large = useLargeText();
  const title = wineTitle(e);
  const day = formatDay(e.tastedAt, locale);
  const words = e.descriptors.map((d) => t(`tasting.descriptors.${d}`));
  return (
    <Card>
      <Pressable
        accessibilityHint={e.wineAvailable ? t("mobile.mine.ratings.openHint") : undefined}
        accessibilityLabel={[title, starsSpoken(t, e.score), day, ...words, e.note]
          .filter(Boolean)
          .join(", ")}
        accessibilityRole={e.wineAvailable ? "button" : "text"}
        disabled={!e.wineAvailable}
        onPress={onOpen}
        style={({ pressed }) => [styles.entry, pressed ? styles.pressed : null]}
      >
        <WinePicture {...pictures} bottle={78} size="thumb" style={styles.picture} wine={e} />
        <View style={styles.words}>
          <Text weight="semibold">{e.producer}</Text>
          <Text tone="ink2" variant="small">
            {e.wineName} {formatVintage(e.year)}
          </Text>
          <View style={styles.line}>
            {e.score === null ? (
              <Text tone="ink2" variant="caption">
                {t("ratings.unrated")}
              </Text>
            ) : (
              <>
                <Stars score={e.score} size={14} />
                <Text variant="caption" weight="medium">
                  {scoreNumber(t, e.score)}
                </Text>
              </>
            )}
            <Text tone="ink2" variant="caption">
              · {day}
            </Text>
          </View>
          {words.length > 0 ? (
            <View style={styles.tags}>
              {words.map((word) => (
                <View key={word} style={styles.tag}>
                  <Text tone="ink2" variant="caption">
                    {word}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
          {e.note ? (
            <Text numberOfLines={large ? 0 : 4} variant="small">
              {e.note}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {e.editable && e.bottleId ? (
        <Button
          needsConnection
          accessibilityHint={title}
          kind="quiet"
          label={t("ratings.edit")}
          onPress={onEdit}
        />
      ) : e.wineAvailable ? null : (
        <Text tone="ink3" variant="caption">
          {t("ratings.archived")}
        </Text>
      )}
    </Card>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  fill: { flex: 1 },
  tools: { gap: space.md, paddingTop: space.lg },
  list: { gap: space.md },
  figures: { flexDirection: "row", gap: space.sm },
  figuresUnder: { gap: space.lg },
  figure: { flex: 1, alignItems: "center", gap: space.xs },
  centered: { textAlign: "center" },
  bands: { gap: space.xs, paddingTop: space.sm },
  best: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.sm,
  },
  bestPicture: { width: 36, height: 48, borderRadius: 8 },
  pressed: { opacity: 0.7 },
  entry: { flexDirection: "row", gap: space.lg },
  picture: { width: 64, height: 96, borderRadius: 12 },
  words: { flex: 1, gap: space.xs },
  line: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tag: {
    paddingHorizontal: space.md - 2,
    paddingVertical: space.xxs,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
}));
