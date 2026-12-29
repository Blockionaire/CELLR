import { hasRatingInsights, type Favourite, type RatingInsights } from "@cellr/domain";
import { View } from "react-native";
import { starsAloud } from "../../i18n/stars";
import { MeterRow } from "../../ui/meter";
import { Section } from "../../ui/section";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, space } from "../../ui/tokens";
import type { Translate } from "../places/copy";
import { contrastText, discoveryText, meanSpoken, meanText } from "./copy";

/** A mean on the 1 to 5 scale, as a share, so bars of different rows compare honestly (the web's `Bar`). */
const share = (average: number) => (average - 1) / 4;

/**
 * What my ratings say beyond the numbers, as the web's RatingInsightsCard: which kinds of wine I rate highest,
 * favourite regions and grapes, what I drink most against what I rate best, a discovery, and how my ratings move over
 * the years. Each only when there is enough behind it (the domain decides).
 */
export function RatingInsightsCard({ insights: i, t }: { insights: RatingInsights; t: Translate }) {
  const styles = useStyles();
  return (
    <Section title={t("ratings.insights.title")} variant="card">
      {!hasRatingInsights(i) ? (
        <Text tone="ink2">{t("ratings.insights.thin", { count: i.winesRated })}</Text>
      ) : (
        <View style={styles.parts}>
          {i.byType.length > 0 ? (
            <View style={styles.part}>
              <Eyebrow accessibilityRole="header">{t("ratings.insights.byType")}</Eyebrow>
              {i.byType.map((r) => (
                <MeanRow key={r.type} label={t(`wineTypes.${r.type}`)} of={r} t={t} />
              ))}
            </View>
          ) : null}
          <Favourites list={i.favouriteRegions} t={t} title={t("ratings.insights.regions")} />
          <Favourites list={i.favouriteGrapes} t={t} title={t("ratings.insights.grapes")} />
          <StandsOut insights={i} t={t} />
          <Text tone="ink3" variant="caption">
            {t("ratings.insights.method")}
          </Text>
        </View>
      )}
    </Section>
  );
}

/** Whether `StandsOut` has anything to draw. */
export const standsOut = (i: RatingInsights): boolean =>
  i.oftenVsBest !== null || i.discovery !== null || i.overTime !== null;

/** What I drink most against what I rate best, a discovery, and how my stars move over the years. */
export function StandsOut({ insights: i, t }: { insights: RatingInsights; t: Translate }) {
  const styles = useStyles();
  const told = [contrastText(t, i), discoveryText(t, i)].filter((line) => line !== null);
  return (
    <>
      {told.map((line) => (
        <View key={line} style={styles.told}>
          <Text accessibilityLabel={starsAloud(t, line)}>{line}</Text>
        </View>
      ))}
      {i.overTime ? (
        <View style={styles.part}>
          <Eyebrow accessibilityRole="header">{t("ratings.insights.overTime")}</Eyebrow>
          {i.overTime.map((p) => (
            <MeanRow key={p.year} label={String(p.year)} of={p} t={t} />
          ))}
        </View>
      ) : null}
    </>
  );
}

function MeanRow({
  label,
  of: { average, wines },
  t,
}: {
  label: string;
  of: { average: number; wines: number };
  t: Translate;
}) {
  return (
    <MeterRow
      figure={meanText(t, average, wines)}
      label={label}
      share={share(average)}
      spoken={`${label}, ${meanSpoken(t, average, wines)}`}
    />
  );
}

function Favourites({ title, list, t }: { title: string; list: Favourite[]; t: Translate }) {
  const styles = useStyles();
  if (list.length === 0) return null;
  return (
    <View style={styles.part}>
      <Eyebrow accessibilityRole="header">{title}</Eyebrow>
      {list.map((f) => (
        <View
          accessibilityLabel={`${f.key}, ${meanSpoken(t, f.average, f.wines)}`}
          accessible
          key={f.key}
          style={styles.favourite}
        >
          <Text style={styles.name}>{f.key}</Text>
          <Text tone="ink2" variant="small">
            {meanText(t, f.average, f.wines)}
          </Text>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  parts: { gap: space.xl, paddingTop: space.sm },
  part: { gap: space.sm },
  told: {
    padding: space.md,
    borderRadius: radii.tile,
    borderCurve: "continuous",
    backgroundColor: colors.raised,
  },
  favourite: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", gap: space.md },
  name: { flexGrow: 1, flexShrink: 1 },
}));
