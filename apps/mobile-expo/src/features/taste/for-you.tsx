import {
  cellarForTaste,
  formatMoney,
  ratedLow,
  ratingInsights,
  type CellarItem,
  type JournalEntry,
  type TasteProfileView,
  type TasteSection,
  type WineRef,
  type WineType,
} from "@cellr/domain";
import { useRouter } from "expo-router";
import { useMemo } from "react";
import { Pressable, View } from "react-native";
import { useLocale } from "use-intl";
import { scoreNumber } from "../../i18n/stars";
import { Icon } from "../../ui/icon";
import { ListRow } from "../../ui/list-row";
import { Section } from "../../ui/section";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, space } from "../../ui/tokens";
import type { Translate } from "../places/copy";
import { StandsOut, standsOut } from "../ratings/insights-card";
import { exampleStars, exampleTitle, nearlyLine, reasonLine } from "./copy";

/**
 * WHAT THE TASTE PROFILE IS GOOD FOR, the app's own on top of the web's profile: the bottles in the cellar that suit it,
 * what stands out in my stars, what is almost a favourite, and the wines I liked that cost least. All worked out from
 * my own stars (packages/domain/src/taste-match.ts); no AI is asked. A part with nothing to say is not drawn.
 */

/** The bottles in the cellar that suit my taste, over everything or for one kind of wine, each with the reason. */
export function InYourCellar({
  data,
  items,
  entries,
  type,
  t,
}: {
  data: TasteProfileView;
  items: readonly CellarItem[];
  /** My own tastings: a wine I rated low is not offered, however much I like its region. */
  entries: readonly JournalEntry[];
  type: WineType | null;
  t: Translate;
}) {
  const router = useRouter();
  const suited = useMemo(() => {
    const low = ratedLow(entries);
    return cellarForTaste(
      data,
      items.filter((i) => (type === null || i.type === type) && !low.has(i.wineId)),
    );
  }, [data, items, entries, type]);
  if (suited.length === 0) return null;
  return (
    <Section
      description={t("mobile.mine.taste.inCellarNote")}
      title={t("mobile.mine.taste.inCellar")}
    >
      <View>
        {suited.map(({ item, reason }) => (
          <ListRow
            accessibilityHint={t("mobile.mine.taste.openHint")}
            key={item.vintageId}
            onPress={() =>
              router.push({ pathname: "/wine/[vintageId]", params: { vintageId: item.vintageId } })
            }
            subtitle={`${reasonLine(t, reason)} · ${t(`drink.phase.${item.drink.phase}`)}`}
            title={exampleTitle(item)}
          />
        ))}
      </View>
    </Section>
  );
}

/** What I drink most against what I rate best, a discovery, and my stars over the years: as on My ratings. */
export function WhatStandsOut({
  data,
  entries,
  t,
}: {
  data: TasteProfileView;
  entries: readonly JournalEntry[];
  t: Translate;
}) {
  const styles = useStyles();
  const insights = useMemo(() => ratingInsights(data, entries), [data, entries]);
  if (!standsOut(insights)) return null;
  return (
    <Section title={t("mobile.mine.taste.standsOut")} variant="card">
      <View style={styles.parts}>
        <StandsOut insights={insights} t={t} />
      </View>
    </Section>
  );
}

/** What one more wine I like would make a favourite. */
export function Nearly({
  nearly = [],
  t,
}: {
  nearly?: TasteSection["nearly"] | undefined;
  t: Translate;
}) {
  if (nearly.length === 0) return null;
  return (
    <Section title={t("mobile.mine.taste.nearly")}>
      {nearly.map((n) => (
        <Text key={`${n.kind}:${n.key}`} tone="ink2" variant="small">
          {nearlyLine(t, n)}
        </Text>
      ))}
    </Section>
  );
}

/** The wines I gave four stars or more that cost least, by what was paid. */
export function BestValue({ data, t }: { data: TasteProfileView; t: Translate }) {
  const locale = useLocale();
  const { bestValue = [], currency } = data;
  if (bestValue.length === 0 || !currency) return null;
  return (
    <Section
      description={t("mobile.mine.taste.bestValueNote")}
      title={t("mobile.mine.taste.bestValue")}
    >
      <View>
        {bestValue.map((wine) => (
          <WineLine
            key={wine.vintageId}
            price={formatMoney(wine.paidCents, currency, locale)}
            t={t}
            wine={wine}
          />
        ))}
      </View>
    </Section>
  );
}

/** One wine I rated, with my stars and perhaps what it cost; it opens while the household still has it. */
export function WineLine({ wine, price, t }: { wine: WineRef; price?: string; t: Translate }) {
  const styles = useStyles();
  const router = useRouter();
  return (
    <Pressable
      accessibilityLabel={[
        exampleTitle(wine),
        t("tasting.rated", { stars: scoreNumber(t, wine.score) }),
        price,
      ]
        .filter(Boolean)
        .join(", ")}
      accessibilityRole={wine.available ? "button" : "text"}
      disabled={!wine.available}
      onPress={() =>
        router.push({ pathname: "/wine/[vintageId]", params: { vintageId: wine.vintageId } })
      }
      style={({ pressed }) => [styles.line, pressed ? styles.pressed : null]}
    >
      <Text style={styles.name} variant="small">
        {exampleTitle(wine)}
      </Text>
      <Text tone="ink2" variant="small">
        {[exampleStars(t, wine), price].filter(Boolean).join(" · ")}
      </Text>
      {wine.available ? (
        <Icon color="ink3" name="chevron.right" size={12} weight="semibold" />
      ) : null}
    </Pressable>
  );
}

const useStyles = makeStyles(() => ({
  parts: { gap: space.xl, paddingTop: space.sm },
  line: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.xs,
  },
  name: { flexGrow: 1, flexShrink: 1 },
  pressed: { opacity: 0.7 },
}));
