import { gaugeArc, gaugePoint, type TasteScale } from "@cellr/domain";
import { View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { Card } from "../../ui/card";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { space } from "../../ui/tokens";
import type { Translate } from "../places/copy";
import { gaugeSpoken, levelWord } from "./copy";

const R = 46;

/**
 * One taste scale as a curved gauge, as the web's TasteGauge: my own setting (the filled arc and its marker) and,
 * with enough evidence, the trend from wines I rated highly (a ring). One VoiceOver element that says both; the
 * words under the picture say them too, so the picture is never the only source.
 */
export function TasteGauge({
  scale,
  mine,
  trend,
  t,
}: {
  scale: TasteScale;
  mine: number | null;
  trend: { value: number; wines: number } | null;
  t: Translate;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const at = trend ? gaugePoint(trend.value, R) : null;
  const marker = mine !== null ? gaugePoint(mine, R) : null;
  return (
    <Card style={styles.card}>
      <View accessibilityLabel={gaugeSpoken(t, scale, mine, trend)} accessible style={styles.body}>
        <Svg style={styles.dial} viewBox="0 0 120 70">
          <Path
            d={gaugeArc(1, 5, R)}
            fill="none"
            stroke={colors.raised}
            strokeLinecap="round"
            strokeWidth={9}
          />
          {mine !== null ? (
            <Path
              d={gaugeArc(1, mine, R)}
              fill="none"
              stroke={colors.accent}
              strokeLinecap="round"
              strokeWidth={9}
            />
          ) : null}
          {at ? (
            <Circle
              cx={at.x}
              cy={at.y}
              fill={colors.surface}
              r={6.5}
              stroke={colors.bronze}
              strokeWidth={2.5}
            />
          ) : null}
          {marker ? <Circle cx={marker.x} cy={marker.y} fill={colors.accentFg} r={4.5} /> : null}
        </Svg>
        <Text serif style={styles.centered} variant="title">
          {t(`taste.scales.${scale}.name`)}
        </Text>
        <View style={styles.ends}>
          <Text style={styles.end} tone="ink3" variant="caption">
            {t(`taste.scales.${scale}.low`)}
          </Text>
          <Text style={[styles.end, styles.last]} tone="ink3" variant="caption">
            {t(`taste.scales.${scale}.high`)}
          </Text>
        </View>
        <Text style={styles.centered} tone="ink2" variant="caption">
          {mine !== null
            ? t("taste.gauge.mine", { word: levelWord(t, scale, mine) })
            : t("taste.gauge.mineUnsetShort")}
        </Text>
        <Text style={styles.centered} tone="ink3" variant="caption">
          {trend
            ? t("taste.gauge.trend", { value: trend.value, count: trend.wines })
            : t("taste.gauge.trendNoneShort")}
        </Text>
      </View>
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  // two to a row; one a row when the type is large
  // The web's gauge card: raised, without the hairline edge.
  card: { flexGrow: 1, flexBasis: 150, padding: space.lg, borderWidth: 0 },
  body: { gap: space.xs },
  dial: { width: "100%", maxWidth: 180, aspectRatio: 120 / 70, alignSelf: "center" },
  ends: { flexDirection: "row", justifyContent: "space-between", gap: space.sm },
  end: { flexShrink: 1 },
  last: { textAlign: "right" },
  centered: { textAlign: "center" },
}));
