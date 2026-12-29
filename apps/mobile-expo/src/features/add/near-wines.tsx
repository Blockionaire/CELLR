import { placeLine, type NearWine, type ResolveReason, type WineSummary } from "@cellr/domain";
import { View } from "react-native";
import { useLocale } from "use-intl";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import type { Translate } from "./copy";
import { WineOption } from "./fields";

export const wineLine = (wine: WineSummary) => `${wine.producer} · ${wine.name}`;

/** What a wine is; whether it is in the cellar already; and why it is offered. */
export const wineDetail = (
  wine: WineSummary,
  {
    why,
    bottles,
    locale,
    t,
  }: { why: readonly ResolveReason[]; bottles: number; locale: string; t: Translate },
): string =>
  [
    [t(`wineTypes.${wine.type}`), placeLine(wine.region, wine.countryCode, locale)]
      .filter(Boolean)
      .join(" · "),
    bottles > 0 ? t("addBottle.inCellar", { count: bottles }) : "",
    why.map((reason) => t(`scan.why.${reason}`)).join(" · "),
  ]
    .filter(Boolean)
    .join("\n");

/** The household's own wines a new one nearly is, by name: one tap takes that wine instead. */
export function NearWines({
  near,
  body,
  bottles,
  onPick,
  t,
}: {
  near: readonly NearWine[];
  /** What they look like: the label that was photographed, or what was typed. */
  body: string;
  /** How many bottles there are of each wine. */
  bottles: ReadonlyMap<string, number>;
  onPick: (wine: WineSummary) => void;
  t: Translate;
}) {
  const styles = useStyles();
  const locale = useLocale();
  if (near.length === 0) return null;
  return (
    <View style={styles.list}>
      <View style={styles.title}>
        <Text accessibilityLiveRegion="polite" variant="title">
          {t("scan.chooseTitle")}
        </Text>
        <Text tone="ink2" variant="small">
          {body}
        </Text>
      </View>
      {near.map(({ wine, reasons }) => (
        <WineOption
          detail={wineDetail(wine, { why: reasons, bottles: bottles.get(wine.id) ?? 0, locale, t })}
          key={wine.id}
          onPress={() => onPick(wine)}
          selected={false}
          title={wineLine(wine)}
        />
      ))}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  list: { gap: space.md },
  title: { gap: space.xxs },
}));
