import { useWindowDimensions, View } from "react-native";
import { useTranslations } from "use-intl";
import { Icon } from "../../ui/icon";
import { Press } from "../../ui/press";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, shadows, space } from "../../ui/tokens";
import { ONE_COLUMN_SCALE } from "./grid";

/**
 * The collection in one line and the way into Insights, the web's `InsightsEntry` card at the top of its Cellar. At
 * the largest text sizes "View insights" goes under the numbers instead of squeezing them.
 */
export function InsightsStrip({ summary, onOpen }: { summary: string; onOpen: () => void }) {
  const styles = useStyles();
  const t = useTranslations("insightsEntry");
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale >= ONE_COLUMN_SCALE;
  const go = (
    <View style={styles.go}>
      <Text tone="accent" variant="small" weight="medium">
        {t("cta")}
      </Text>
      <Icon color="accentFg" name="chevron.right" size={12} weight="semibold" />
    </View>
  );
  return (
    <Press
      accessibilityLabel={[t("title"), summary, t("cta")].join(", ")}
      accessibilityRole="button"
      onPress={onOpen}
      scale={0.99}
      style={styles.strip}
    >
      <View style={styles.round}>
        <Icon color="accentFg" name="chart.bar" size={18} />
      </View>
      <View style={styles.words}>
        <Eyebrow numberOfLines={stacked ? 0 : 1}>{t("title")}</Eyebrow>
        <Text numberOfLines={stacked ? undefined : 1} tone="ink2" variant="small">
          {summary}
        </Text>
        {stacked ? go : null}
      </View>
      {stacked ? null : go}
    </Press>
  );
}

const useStyles = makeStyles(({ colors, scheme }) => ({
  strip: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radii.card,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
    boxShadow: scheme === "dark" ? undefined : shadows.raised,
  },
  round: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.raised,
  },
  words: { flex: 1, gap: space.xxs },
  go: { flexDirection: "row", alignItems: "center", gap: space.xxs },
}));
