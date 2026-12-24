import type { FriendTaste, WineType } from "@cellr/domain";
import { View } from "react-native";
import { useLocale } from "use-intl";
import { tintOf } from "../../ui/bottle";
import { Section } from "../../ui/section";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, space } from "../../ui/tokens";
import { useText } from "../account/hooks";
import { Stars } from "../cellar/parts";
import { oneDecimal, tasteSentence } from "./copy";
import { regionBars, typeBars } from "./model";
import { Bars, Quiet, WineRow, Words } from "./parts";
import { starsNumber } from "../../i18n/stars";

const SCALES = ["body", "tannin", "sweetness", "acidity"] as const;

/** A friend's taste, as the web's TasteTab: in a sentence, on four scales, what they drink, and their favourites. */
export function Taste({ taste }: { taste: FriendTaste | null }) {
  const t = useText();
  const locale = useLocale();
  const styles = useStyles();
  if (!taste || taste.tastings === 0) return <Quiet text={t("friends.tasteEmpty")} />;
  const sentence = tasteSentence(t, taste);
  const { structure } = taste;
  return (
    <>
      <Section title={t("friends.tasteTitle")} variant="card">
        <View style={[styles.stack, styles.below]}>
          {sentence ? <Text variant="headline">{sentence}</Text> : null}
          {structure ? (
            <>
              {SCALES.map((key) => {
                const value = structure[key];
                if (value === null) return null;
                return (
                  <View
                    accessibilityLabel={t("insights.scaleValue", {
                      name: t(`insights.scales.${key}.name`),
                      value: oneDecimal(value, locale),
                    })}
                    accessible
                    key={key}
                    style={styles.scale}
                  >
                    <Text style={styles.end} tone="ink2" variant="small">
                      {t(`insights.scales.${key}.low`)}
                    </Text>
                    <View style={styles.track}>
                      <View style={[styles.mark, { left: `${((value - 1) / 4) * 75}%` }]} />
                    </View>
                    <Text style={[styles.end, styles.right]} tone="ink2" variant="small">
                      {t(`insights.scales.${key}.high`)}
                    </Text>
                  </View>
                );
              })}
              <Text tone="ink3" variant="caption">
                {t("friends.structureNote")}
              </Text>
            </>
          ) : null}
        </View>
      </Section>

      {taste.byType.length > 0 ? (
        <Section
          description={t("friends.typesChart", { count: taste.tastings })}
          title={t("friends.typesTitle")}
          variant="card"
        >
          <View style={styles.below}>
            <Bars
              colour={(type) => tintOf(type as WineType)}
              rows={typeBars(taste, (type) => t(`wineTypes.${type}`))}
            />
          </View>
        </Section>
      ) : null}

      {taste.regions.length > 0 ? (
        <Section
          description={t("friends.regionsNote")}
          title={t("friends.regionsTitle")}
          variant="card"
        >
          <View style={styles.below}>
            <Bars rows={regionBars(taste, (value) => oneDecimal(value, locale))} />
          </View>
        </Section>
      ) : null}

      {taste.words.length > 0 ? (
        <Section title={t("friends.wordsTitle")} variant="card">
          <View style={styles.below}>
            <Words words={taste.words} />
          </View>
        </Section>
      ) : null}

      {taste.favourites.length > 0 ? (
        <Section title={t("friends.favouritesTitle")} variant="card">
          <View style={[styles.stack, styles.below]}>
            {taste.favourites.map((wine) => (
              <WineRow
                key={`${wine.producer}-${wine.wine}-${wine.year}`}
                label={t("friends.starsLabel", { stars: starsNumber(t, wine.stars) })}
                wine={wine}
              >
                <Stars score={wine.stars * 2} size={14} />
              </WineRow>
            ))}
          </View>
        </Section>
      ) : null}
    </>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  stack: { gap: space.lg },
  below: { paddingTop: space.md },
  scale: { flexDirection: "row", alignItems: "center", gap: space.md },
  end: { width: 64 },
  right: { textAlign: "right" },
  track: { flex: 1, height: 10, borderRadius: radii.pill, backgroundColor: colors.raised },
  mark: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: "25%",
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
  },
}));
