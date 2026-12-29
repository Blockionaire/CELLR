import type { CellarFigures } from "@cellr/domain";
import { View } from "react-native";
import { ListRow } from "../../ui/list-row";
import { Section } from "../../ui/section";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import type { Translate } from "../places/copy";
import { BarList, StackedBars } from "./charts";
import { bandRows, paceWords, standOutRows, withoutWords, yearRows } from "./figures-copy";

/**
 * THE CELLAR'S OTHER FIGURES on Insights: what a bottle cost, the bottles that stand out, what was spent per year and
 * how long the cellar lasts. Worked out by the domain (cellar-figures.ts) and put in words by figures-copy.ts; each
 * part says under itself what it leaves out.
 */
interface FiguresProps {
  figures: CellarFigures;
  currency: string;
  locale: string;
  t: Translate;
}

const word = (t: Translate, name: string) => t(`mobile.mine.insights.figures.${name}`);

export function Prices({ figures: { prices }, currency, locale, t }: FiguresProps) {
  const styles = useStyles();
  if (prices.counted === 0) return null;
  return (
    <Section description={word(t, "pricesNote")} title={word(t, "pricesTitle")} variant="card">
      <View style={styles.content}>
        <BarList rows={bandRows(t, prices.bands, currency, locale)} />
        <Without lines={withoutWords(t, prices)} />
      </View>
    </Section>
  );
}

export function StandOut({
  figures,
  currency,
  locale,
  t,
  onOpen,
  ownValue,
}: FiguresProps & {
  onOpen: (vintageId: string) => void;
  ownValue: (vintageId: string) => boolean | undefined;
}) {
  const styles = useStyles();
  const rows = standOutRows(t, figures, currency, locale, ownValue);
  if (rows.length === 0) return null;
  return (
    <Section title={word(t, "standOutTitle")} variant="card">
      <View style={styles.rows}>
        {rows.map((row) => (
          <View key={row.key}>
            <ListRow
              accessibilityHint={t("mobile.mine.insights.wineHint")}
              onPress={() => onOpen(row.vintageId)}
              subtitle={row.source ? `${row.wine}\n${row.source}` : row.wine}
              title={row.title}
              value={row.amount}
            />
            <Without lines={row.without} />
          </View>
        ))}
      </View>
    </Section>
  );
}

export function Spending({ figures: { spending }, currency, locale, t }: FiguresProps) {
  const styles = useStyles();
  if (spending.counted === 0) return null;
  return (
    <Section description={word(t, "spendingNote")} title={word(t, "spendingTitle")} variant="card">
      <View style={styles.content}>
        <StackedBars rows={yearRows(t, spending, currency, locale)} />
        <Without lines={withoutWords(t, spending)} />
      </View>
    </Section>
  );
}

/** Under "What you drank": the pace, and how long the cellar lasts at it. */
export function Pace({ figures, locale, t }: Pick<FiguresProps, "figures" | "locale" | "t">) {
  const styles = useStyles();
  const { pace, lasts } = paceWords(t, figures.pace, locale);
  return (
    <View style={styles.pace}>
      {pace ? <Text>{pace}</Text> : null}
      {figures.volume.ml > 0 ? (
        <Text
          tone={figures.pace.lastsYears === null ? "ink2" : "ink"}
          variant={figures.pace.lastsYears === null ? "small" : "body"}
        >
          {lasts}
        </Text>
      ) : null}
    </View>
  );
}

/** What a figure leaves out, under it. */
function Without({ lines }: { lines: readonly string[] }) {
  return lines.length > 0 ? (
    <Text tone="ink3" variant="caption">
      {lines.join(" ")}
    </Text>
  ) : null;
}

const useStyles = makeStyles(() => ({
  content: { gap: space.lg, paddingTop: space.md },
  rows: { gap: space.sm },
  pace: { gap: space.xs },
}));
