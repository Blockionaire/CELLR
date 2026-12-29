import {
  MIN_FAVOURITE_WINES,
  MIN_TREND_WINES,
  offerTasteOnboarding,
  scalesOn,
  tasteTabs,
  type Favourite,
  type TasteProfileView,
  type WineType,
} from "@cellr/domain";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { tasteKey } from "../../api/keys";
import { fetchTasteProfile } from "../../api/taste";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Chip, ChipGroup } from "../../ui/chip";
import { EmptyState } from "../../ui/empty-state";
import { Icon } from "../../ui/icon";
import { useLargeText } from "../../ui/large-text";
import { ListRow } from "../../ui/list-row";
import { Section } from "../../ui/section";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import { useAccountScope, useText, type AccountScope } from "../account/hooks";
import { wineFill } from "../mine/colours";
import { useRead } from "../mine/hooks";
import { ReadScreen } from "../mine/read-screen";
import type { Translate } from "../places/copy";
import { exampleStars, exampleTitle, heroLine, tastedLine, typeSummary } from "./copy";
import { TasteGauge } from "./gauge";
import { PreferencesSheet } from "./preferences-sheet";
import { scoreNumber, starsNumber } from "../../i18n/stars";

type Tab = "overview" | WineType;

/**
 * MY TASTE PROFILE, as the web's (apps/web/src/features/taste/taste-screen.tsx): what I tasted, how I like a wine (my
 * own answers and the trend of my ratings, on four gauges), and the kinds, regions and grapes I rate highly, over
 * everything or for one kind of wine. "Edit" opens my answers; a newcomer is offered the short questions.
 */
export function TasteScreen() {
  const scope = useAccountScope();
  if (!scope) return null;
  return <Taste key={scope.key} scope={scope} />;
}

function Taste({ scope }: { scope: AccountScope }) {
  const t = useText();
  const read = useRead<TasteProfileView>(scope, tasteKey, fetchTasteProfile);
  const [sheet, setSheet] = useState<null | "onboarding" | "edit">(null);
  return (
    <>
      <ReadScreen
        failed={t("mobile.mine.taste.failed")}
        loading={t("mobile.mine.taste.loading")}
        read={read}
        scope={scope}
        t={t}
      >
        {(data) => <Profile data={data} onSheet={setSheet} t={t} />}
      </ReadScreen>
      {sheet && read.data ? (
        <PreferencesSheet
          current={read.data.preferences}
          key={sheet}
          onboarding={sheet === "onboarding"}
          onClose={() => setSheet(null)}
          scope={scope}
          t={t}
        />
      ) : null}
    </>
  );
}

function Profile({
  data,
  onSheet,
  t,
}: {
  data: TasteProfileView;
  onSheet: (sheet: "onboarding" | "edit") => void;
  t: Translate;
}) {
  const styles = useStyles();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("overview");
  if (!data.ready.tastings) return <EmptyState title={t("taste.notReady")} />;
  const section = tab === "overview" ? data.overview : data.byType[tab];
  const notEnough = t("taste.notEnough", { count: MIN_FAVOURITE_WINES });
  return (
    <>
      <Text tone="ink2">{t("taste.subtitle")}</Text>
      <Hero data={data} t={t} />
      {offerTasteOnboarding(data) && data.ready.preferences ? (
        <Card padding="sm" style={styles.offer} variant="tile">
          <Text accessibilityRole="header" serif variant="title">
            {t("taste.onboarding.offerTitle")}
          </Text>
          <Text tone="ink2" variant="small">
            {t("taste.onboarding.offerBody")}
          </Text>
          <Button
            needsConnection
            label={t("taste.onboarding.start")}
            onPress={() => onSheet("onboarding")}
          />
        </Card>
      ) : null}

      <ChipGroup radio title={t("taste.tabsLabel")}>
        {(["overview", ...tasteTabs(data)] as const).map((kind) => (
          <Chip
            key={kind}
            label={kind === "overview" ? t("taste.overview") : t(`wineTypes.${kind}`)}
            onPress={() => setTab(kind)}
            role="radio"
            selected={tab === kind}
          />
        ))}
      </ChipGroup>

      {!section ? (
        <Card>
          <Text accessibilityLiveRegion="polite" tone="ink2">
            {t("taste.typeEmpty", { type: t(`wineTypes.${tab}`) })}
          </Text>
        </Card>
      ) : (
        <>
          {tab === "overview" ? null : (
            <Card>
              <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
                {typeSummary(t, section)}
              </Text>
            </Card>
          )}
          <Section
            action={
              data.ready.preferences ? (
                <Button
                  needsConnection
                  accessibilityHint={t("taste.preferencesTitle")}
                  kind="quiet"
                  label={t("taste.edit.action")}
                  onPress={() => onSheet("edit")}
                />
              ) : null
            }
            description={t("taste.preferencesNote", { count: MIN_TREND_WINES })}
            title={t("taste.preferencesTitle")}
          >
            <View style={styles.gauges}>
              {scalesOn(tab).map((scale) => (
                <TasteGauge
                  key={scale}
                  mine={data.preferences[scale]}
                  scale={scale}
                  t={t}
                  trend={section.trends[scale]}
                />
              ))}
            </View>
          </Section>
          {tab === "overview" ? (
            <>
              <Distribution data={data} t={t} />
              <Favourites
                empty={notEnough}
                items={section.favouriteStyles}
                name={(key) => t(`wineTypes.${key}`)}
                t={t}
                title={t("taste.styles")}
              />
            </>
          ) : null}
          <Favourites
            empty={notEnough}
            items={section.favouriteRegions}
            t={t}
            title={t("taste.regions")}
          />
          <Favourites
            empty={section.grapesKnown < MIN_FAVOURITE_WINES ? t("taste.grapesUnknown") : notEnough}
            items={section.favouriteGrapes}
            t={t}
            title={t("taste.grapes")}
          />
          {section.mostTastedRegions.length > 0 ? (
            <Section description={t("taste.mostTastedNote")} title={t("taste.mostTasted")}>
              <View style={styles.tags}>
                {section.mostTastedRegions.map((region) => (
                  <View accessible key={region.key} style={styles.tag}>
                    <Text variant="small">
                      {region.key} · {t("taste.wines", { count: region.wines })}
                    </Text>
                  </View>
                ))}
              </View>
            </Section>
          ) : null}
        </>
      )}

      <Text tone="ink3" variant="caption">
        {t("taste.method", { count: MIN_FAVOURITE_WINES })}
      </Text>
      <ListRow icon="star" onPress={() => router.push("/ratings")} title={t("taste.toRatings")} />
    </>
  );
}

function Hero({ data, t }: { data: TasteProfileView; t: Translate }) {
  const styles = useStyles();
  const { overview: o } = data;
  const large = useLargeText();
  const figure = (label: string, value: string, spoken: string, star = false) => (
    <View accessibilityLabel={spoken} accessible style={styles.figure}>
      <View style={styles.value}>
        <Text variant="display">{value}</Text>
        {star ? <Icon name="star.fill" size={16} /> : null}
      </View>
      <Text style={styles.centered} tone="ink2" variant="caption">
        {label}
      </Text>
    </View>
  );
  const tasted = t("taste.winesTasted");
  const rated = t("taste.winesRated");
  const average = t("taste.average");
  return (
    <Card>
      <View
        accessibilityLabel={t("taste.heroLabel")}
        style={large ? styles.figuresUnder : styles.figures}
      >
        {figure(tasted, String(o.winesTasted), `${tasted}: ${o.winesTasted}`)}
        {figure(rated, String(o.winesRated), `${rated}: ${o.winesRated}`)}
        {o.average === null
          ? figure(average, "—", `${average}: ${t("ratings.noStarsYet")}`)
          : figure(
              average,
              starsNumber(t, o.average),
              t("taste.averageSpoken", { stars: starsNumber(t, o.average) }),
              true,
            )}
      </View>
      <Text style={styles.centered} tone="ink2" variant="caption">
        {heroLine(t, data)}
      </Text>
    </Card>
  );
}

/** What I have tasted, by kind: how often, shown apart from what I rate highly. */
function Distribution({ data, t }: { data: TasteProfileView; t: Translate }) {
  const styles = useStyles();
  const theme = useTheme();
  if (data.distribution.length === 0) return null;
  return (
    <Section description={t("taste.distributionNote")} title={t("taste.distribution")}>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.bar}
      >
        {data.distribution.map((d) => (
          <View
            key={d.type}
            style={{ flexGrow: d.wines, flexBasis: 0, backgroundColor: wineFill(d.type, theme) }}
          />
        ))}
      </View>
      <View style={styles.legend}>
        {data.distribution.map((d) => (
          <View accessible key={d.type} style={styles.kind}>
            <View style={[styles.dot, { backgroundColor: wineFill(d.type, theme) }]} />
            <Text style={styles.name} variant="small">
              {t(`wineTypes.${d.type}`)}
            </Text>
            <Text tone="ink2" variant="small">
              {tastedLine(t, d.wines, d.average)}
            </Text>
          </View>
        ))}
      </View>
    </Section>
  );
}

function Favourites({
  title,
  items,
  empty,
  name = (key) => key,
  t,
}: {
  title: string;
  items: Favourite[];
  empty: string;
  name?: (key: string) => string;
  t: Translate;
}) {
  const styles = useStyles();
  const router = useRouter();
  return (
    <Section title={title}>
      {items.length === 0 ? (
        <Text tone="ink2" variant="small">
          {empty}
        </Text>
      ) : (
        items.map((f) => (
          <Card key={f.key}>
            <View
              accessibilityLabel={`${name(f.key)}, ${t("taste.averageSpoken", { stars: starsNumber(t, f.average) })}. ${t("taste.favouriteBasis", { count: f.wines })}`}
              accessible
            >
              <View style={styles.favourite}>
                <Text serif style={styles.name} variant="title">
                  {name(f.key)}
                </Text>
                <Icon name="star.fill" size={13} />
                <Text variant="small" weight="medium">
                  {f.average}
                </Text>
              </View>
              <Text tone="ink2" variant="caption">
                {t("taste.favouriteBasis", { count: f.wines })}
              </Text>
            </View>
            <View>
              {f.examples.map((e) => (
                <Pressable
                  accessibilityLabel={`${exampleTitle(e)}, ${t("tasting.rated", { stars: scoreNumber(t, e.score) })}`}
                  accessibilityRole={e.available ? "button" : "text"}
                  disabled={!e.available}
                  key={e.vintageId}
                  onPress={() =>
                    router.push({
                      pathname: "/wine/[vintageId]",
                      params: { vintageId: e.vintageId },
                    })
                  }
                  style={({ pressed }) => [styles.example, pressed ? styles.pressed : null]}
                >
                  <Text style={styles.name} variant="small">
                    {exampleTitle(e)}
                  </Text>
                  <Text tone="ink2" variant="small">
                    {exampleStars(t, e)}
                  </Text>
                  {e.available ? (
                    <Icon color="ink3" name="chevron.right" size={12} weight="semibold" />
                  ) : null}
                </Pressable>
              ))}
            </View>
          </Card>
        ))
      )}
    </Section>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  // The web's offer: the raised fill at the card's radius, no edge and no shadow.
  offer: { borderRadius: radii.card },
  figures: { flexDirection: "row", gap: space.sm },
  figuresUnder: { gap: space.lg },
  figure: { flex: 1, alignItems: "center", gap: space.xs },
  value: { flexDirection: "row", alignItems: "center", gap: space.xs },
  centered: { textAlign: "center" },
  gauges: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  tag: {
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  bar: { height: 12, flexDirection: "row", overflow: "hidden", borderRadius: radii.pill },
  legend: { gap: 6 },
  kind: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  dot: { width: 12, height: 12, borderRadius: 6 },
  name: { flexGrow: 1, flexShrink: 1 },
  favourite: { flexDirection: "row", alignItems: "center", gap: space.xs },
  example: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.xs,
  },
  pressed: { opacity: 0.7 },
}));
