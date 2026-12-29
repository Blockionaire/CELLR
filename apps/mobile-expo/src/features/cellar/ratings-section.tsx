import {
  checkedRatingWeights,
  communityParity,
  ratingVintages,
  selectRatings,
  starRows,
  vintageFilterOf,
  type RatingWeights,
  type VintageFilter,
  type WineRatingsData,
} from "@cellr/domain";
import { useQuery } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { ApiError } from "../../api/client";
import { wineRatingsKey } from "../../api/keys";
import { fetchRatings } from "../../api/wines";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Chip, ChipGroup } from "../../ui/chip";
import { Section } from "../../ui/section";
import { Sheet } from "../../ui/sheet";
import { Notice } from "../../ui/states";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { radii, space } from "../../ui/tokens";
import type { CellarContext } from "./hooks";
import { Stars, useErrorText } from "./parts";

/** The paper the X-Wines authors ask to be cited, as the web's page links it. */
const CITATION_URL = "https://doi.org/10.3390/bdcc7010020";

/**
 * RATINGS of this wine (`GET /wines/:id/ratings`), as the web's ratings panel
 * (apps/web/src/features/wine-ratings/ratings-panel.tsx), with its honesty rules: the CELLR score is the domain's, from
 * real numbers; counts are the real ones; a wine without a catalogue identity has no block; with no ratings it says so
 * and shows no number. What people wrote is not shown here: community reviews need reporting and moderation, which the
 * app does not have. "How we score" carries the credit the source asks for, so it opens in the app itself.
 *
 * A server that does not show ratings answers 404: then there is no block.
 */
export function RatingsSection({
  context,
  queryKey,
  vintageId,
  wineId,
  year,
}: {
  context: CellarContext;
  /** Where the answer is kept, for a page that is not a vintage's: a wish's card (`wishRatingsKey`). */
  queryKey?: readonly unknown[];
  vintageId: string;
  wineId: string;
  year: number | null;
}) {
  const { runtime, userId, householdId } = context;
  const t = useTranslations("ratingsPanel");
  const tCommon = useTranslations("common");
  const tCellar = useTranslations("mobile.cellar");
  const errorMessage = useErrorText();
  const ratings = useQuery({
    queryKey: queryKey ?? wineRatingsKey(userId, householdId ?? "none", vintageId),
    queryFn: ({ signal }) => fetchRatings(runtime.api, wineId, signal),
    enabled: householdId !== null,
  });
  if (ratings.data) {
    if (!ratings.data.available) return null;
    return (
      <Ratings
        data={ratings.data}
        stale={ratings.error ? `${errorMessage(ratings.error)} ${tCellar("stale")}` : null}
        year={year}
      />
    );
  }
  if (!ratings.error || (ratings.error instanceof ApiError && ratings.error.code === "NOT_FOUND"))
    return null;
  return (
    <Section title={t("title")}>
      <Notice
        action={{
          label: tCommon("retry"),
          onPress: () => void ratings.refetch(),
          busy: ratings.isFetching,
        }}
        message={tCellar("ratings.failed")}
        note={errorMessage(ratings.error)}
        tone="info"
      />
    </Section>
  );
}

function Ratings({
  data,
  year,
  stale,
}: {
  data: WineRatingsData;
  year: number | null;
  stale: string | null;
}) {
  const styles = useStyles();
  const t = useTranslations("ratingsPanel");
  const locale = useLocale();
  const current = vintageFilterOf(year);
  const [vintage, setVintage] = useState<VintageFilter>(current);
  const [explaining, setExplaining] = useState(false);
  const one = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const whole = new Intl.NumberFormat(locale);

  const selection = selectRatings(data, vintage);
  const { score } = selection;
  const total = score.external.count + score.cellr.count;
  const rows = starRows(
    selection.externalDistribution.map((n, i) => n + (selection.cellrDistribution[i] ?? 0)),
  );
  const most = Math.max(1, ...rows);
  const years = ratingVintages(data, current);
  const name = (v: VintageFilter) =>
    v === "all" ? t("allVintages") : v === "nv" ? t("nv") : String(v);
  const tiles = [
    { key: "external", label: t("external"), ...score.external },
    { key: "cellr", label: t("community"), ...score.cellr },
  ];
  const basedOn = t("basedOn", { count: total, formatted: whole.format(total) });

  return (
    <Section
      action={<Button kind="quiet" label={t("howWeScore")} onPress={() => setExplaining(true)} />}
      title={t("title")}
    >
      {stale ? <Notice message={stale} tone="info" /> : null}
      {years.length > 2 ? (
        <ChipGroup radio title={t("vintageFilter")}>
          {years.map((v) => (
            <Chip
              key={String(v)}
              label={name(v)}
              onPress={() => setVintage(v)}
              role="radio"
              selected={v === vintage}
            />
          ))}
        </ChipGroup>
      ) : null}
      {score.combined === null ? (
        <Card>
          <View accessible style={styles.empty}>
            <Text serif style={styles.center} variant="title">
              {t("emptyTitle")}
            </Text>
            <Text style={styles.center} tone="ink2" variant="small">
              {vintage === "all"
                ? t("emptyBodyAll")
                : t("emptyBody", {
                    vintage:
                      vintage === "nv" ? t("thisNv") : t("theYear", { year: String(vintage) }),
                  })}
            </Text>
          </View>
        </Card>
      ) : (
        <>
          <Card>
            <View
              accessibilityLabel={`${t("cellrScore")}: ${t("starsLabel", { value: one.format(score.combined) })}. ${basedOn}`}
              accessible
              style={styles.score}
            >
              <View style={styles.number}>
                <Text tone="accent" variant="display">
                  {one.format(score.combined)}
                </Text>
                <Eyebrow>{t("cellrScore")}</Eyebrow>
              </View>
              <View style={styles.basis}>
                <Stars score={score.combined * 2} size={20} />
                <Text tone="ink2" variant="small">
                  {basedOn}
                </Text>
              </View>
            </View>
          </Card>
          <View style={styles.tiles}>
            {tiles.map((tile) => {
              const count = t("count", { count: tile.count, formatted: whole.format(tile.count) });
              return (
                <View
                  accessibilityLabel={[
                    tile.label,
                    tile.average === null
                      ? null
                      : t("starsLabel", { value: one.format(tile.average) }),
                    count,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                  accessible
                  key={tile.key}
                  style={styles.tile}
                >
                  <Text tone="ink2" variant="small">
                    {tile.label}
                  </Text>
                  <Text serif variant="headline">
                    {tile.average === null ? "–" : `${one.format(tile.average)} ★`}
                  </Text>
                  <Text tone="ink2" variant="caption">
                    {count}
                  </Text>
                </View>
              );
            })}
          </View>
          <View>
            {[5, 4, 3, 2, 1].map((star) => {
              const n = rows[star - 1] ?? 0;
              return (
                <View
                  accessibilityLabel={t("rowLabel", { star, count: n, formatted: whole.format(n) })}
                  accessible
                  key={star}
                  style={styles.bar}
                >
                  <Text style={styles.star} tone="ink2" variant="small">
                    {star}★
                  </Text>
                  <View style={styles.track}>
                    <View style={[styles.filled, { width: `${Math.round((n / most) * 100)}%` }]} />
                  </View>
                  <Text style={styles.count} tone="ink2" variant="small">
                    {whole.format(n)}
                  </Text>
                </View>
              );
            })}
          </View>
        </>
      )}
      {explaining ? (
        <HowWeScore
          onClose={() => setExplaining(false)}
          weights={checkedRatingWeights(data.weights)}
        />
      ) : null}
    </Section>
  );
}

/** The web's "Ratings and sources" page, for what the app shows: how the score is made, and whose ratings they are. */
function HowWeScore({ weights, onClose }: { weights: RatingWeights; onClose: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useTranslations("aboutRatings");
  const values = {
    cap: weights.externalCap,
    weight: weights.cellr,
    parity: communityParity(weights),
  };
  const openPaper = () =>
    void WebBrowser.openBrowserAsync(CITATION_URL, { controlsColor: colors.accentFg }).catch(
      () => undefined,
    );
  return (
    <Sheet onClose={onClose} open title={t("title")}>
      <Text tone="ink2">{t("intro")}</Text>
      <View style={styles.part}>
        <Text accessibilityRole="header" serif variant="title">
          {t("methodTitle")}
        </Text>
        {(["method1", "method2", "method3", "method4", "method5"] as const).map((key) => (
          <Text key={key} tone="ink2">
            {t(key, values)}
          </Text>
        ))}
      </View>
      <View style={styles.part}>
        <Text accessibilityRole="header" serif variant="title">
          {t("externalTitle")}
        </Text>
        <Text tone="ink2">{t("externalBody")}</Text>
        <Text tone="ink2" variant="small">
          {t("citation")}
        </Text>
        <Button kind="secondary" label={t("citationLink")} onPress={openPaper} />
      </View>
      <View style={styles.part}>
        <Text accessibilityRole="header" serif variant="title">
          {t("matchTitle")}
        </Text>
        <Text tone="ink2">{t("matchBody")}</Text>
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  center: { textAlign: "center" },
  empty: { alignItems: "center", gap: space.xs },
  score: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.lg },
  number: { alignItems: "center", gap: space.xxs },
  basis: { flexGrow: 1, flexBasis: 160, gap: space.xs },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  tile: {
    flexGrow: 1,
    flexBasis: "40%",
    gap: space.xxs,
    padding: space.lg,
    borderRadius: radii.tile,
    borderCurve: "continuous",
    backgroundColor: colors.raised,
  },
  bar: { minHeight: 32, flexDirection: "row", alignItems: "center", gap: space.md },
  star: { minWidth: 32 },
  track: {
    flex: 1,
    height: 8,
    borderRadius: radii.pill,
    overflow: "hidden",
    backgroundColor: colors.raised,
  },
  filled: { height: "100%", borderRadius: radii.pill, backgroundColor: colors.accent },
  count: { minWidth: 48, textAlign: "right" },
  part: { gap: space.md },
}));
