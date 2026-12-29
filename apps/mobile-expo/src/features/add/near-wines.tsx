import {
  haveIt,
  isAsked,
  placeLine,
  sameYearFirst,
  type NearWine,
  type ResolveReason,
  type WineSummary,
  type WineYears,
} from "@cellr/domain";
import { View } from "react-native";
import { useLocale } from "use-intl";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { haveText, type Translate } from "./copy";
import { WineOption } from "./fields";

export const wineLine = (wine: WineSummary) => `${wine.producer} · ${wine.name}`;

/** The years in the cellar, and the bottle in hand's: undefined while it is not known. */
export interface Beside {
  years: WineYears;
  year: number | null | undefined;
}

/** What a wine is; which years of it are in the cellar already; and why it is offered. */
export const wineDetail = (
  wine: WineSummary,
  {
    why,
    beside,
    locale,
    t,
  }: { why: readonly ResolveReason[]; beside: Beside; locale: string; t: Translate },
): string =>
  [
    [t(`wineTypes.${wine.type}`), placeLine(wine.region, wine.countryCode, locale)]
      .filter(Boolean)
      .join(" · "),
    // only asked about: all the years there are of it, and never "you have this wine"
    isAsked(why)
      ? haveText(t, haveIt(beside.years, wine.id, undefined), true)
      : haveText(t, haveIt(beside.years, wine.id, beside.year)),
    why.map((reason) => t(`scan.why.${reason}`)).join(" · "),
  ]
    .filter(Boolean)
    .join("\n");

/** The household's own wines a new one nearly is, by name: one tap takes that wine instead. */
export function NearWines({
  near,
  body,
  beside,
  onPick,
  t,
}: {
  near: readonly NearWine[];
  /** What they look like: the label that was photographed, or what was typed. */
  body: string;
  beside: Beside;
  onPick: (wine: WineSummary) => void;
  t: Translate;
}) {
  const styles = useStyles();
  const locale = useLocale();
  if (near.length === 0) return null;
  const order = sameYearFirst(
    near.map((n) => n.wine),
    beside.years,
    beside.year,
  );
  const sorted = [...near].sort((a, b) => order.indexOf(a.wine) - order.indexOf(b.wine));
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
      {sorted.map(({ wine, reasons }) => (
        <WineOption
          detail={wineDetail(wine, { why: reasons, beside, locale, t })}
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
