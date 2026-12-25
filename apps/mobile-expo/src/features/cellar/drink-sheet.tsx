import { stretchYears, type DrinkSummary } from "@cellr/domain";
import * as Haptics from "expo-haptics";
import { useState } from "react";
import { View } from "react-native";
import { useTranslations } from "use-intl";
import { Icon } from "../../ui/icon";
import { Press } from "../../ui/press";
import { Sheet } from "../../ui/sheet";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, fonts, radii, space } from "../../ui/tokens";
import { DrinkChart } from "./drink-chart";
import { chartYearRange, keepYear, phaseForYear } from "./drink-chart-model";
import { PhasePill } from "./parts";

/**
 * "When to drink it", on a sheet of its own, opened from the drinking window's tile at a glance: the web's
 * DrinkSheet (apps/web/src/features/cellar/drink-sheet.tsx). The window and today's phase, the wine's life as a large
 * chart to move through year by year (a tap, a sideways drag or a finger resting on it, with a tick for each year),
 * the chosen year with buttons for the year before and after, its phase and what it means for this wine; then what
 * a window is and, with an AI profile, what it said about ageing. Only what the page already has: no new estimate
 * and nothing asked of the AI.
 */
export function DrinkSheet({
  title,
  drink,
  year,
  opened,
  aging,
  onClose,
}: {
  /** The wine and vintage, under the sheet's title. */
  title: string;
  drink: DrinkSummary;
  year: number | null;
  opened: readonly { openedAt: string | null }[];
  /** What the wine's AI profile said about its ageing, or "". */
  aging: string;
  onClose: () => void;
}) {
  const t = useTranslations("drinkDetail");
  return (
    <Sheet onClose={onClose} open subtitle={title} title={t("title")}>
      <DrinkBody aging={aging} drink={drink} opened={opened} year={year} />
    </Sheet>
  );
}

function DrinkBody({
  drink,
  year,
  opened,
  aging,
}: {
  drink: DrinkSummary;
  year: number | null;
  opened: readonly { openedAt: string | null }[];
  aging: string;
}) {
  const styles = useStyles();
  const t = useTranslations("drinkDetail");
  const tDrink = useTranslations("drink");
  const range = chartYearRange(drink, year);
  // from this year each time the sheet opens
  const [selected, setSelected] = useState<number | null>(() =>
    range ? keepYear(range.thisYear, range) : null,
  );
  const estimateNote = (
    <Text tone="ink2" variant="caption">
      {drink.source === "own"
        ? t("ownNote")
        : tDrink(drink.source === "ai" ? "estimateAi" : "estimate")}
    </Text>
  );

  // No window to explore (non-vintage), or only a rough one that put it late: say so, draw nothing.
  if (!range || selected === null || drink.from === null || drink.until === null || drink.uncertain)
    return (
      <View style={styles.group}>
        <Text>{drink.uncertain ? tDrink("explainUncertain") : tDrink("explain.unknown")}</Text>
        {drink.uncertain ? estimateNote : null}
      </View>
    );

  const { from, until } = drink;
  // A refresh can change the window under a year already chosen: the chart, the buttons and the words all use the
  // same year, kept to the window as it is now.
  const chosen = keepYear(selected, range);
  const [bestFrom, bestUntil] = stretchYears(from, until).best;
  const phase = phaseForYear(drink, chosen) ?? "unknown";
  const meaning =
    phase === "young"
      ? t("yearYoung", { year: chosen, from })
      : phase === "developing"
        ? t("yearDeveloping", { year: chosen, bestFrom, bestUntil })
        : phase === "peak"
          ? t("yearPeak", { year: chosen, bestFrom, bestUntil })
          : phase === "ready"
            ? t("yearReady", { year: chosen, until })
            : t("yearPast", { year: chosen, until });
  const step = (by: number) => {
    const next = keepYear(chosen + by, range);
    if (next === chosen) return;
    void Haptics.selectionAsync().catch(() => undefined);
    setSelected(next);
  };

  return (
    <View style={styles.body}>
      {/* The window and where it stands today */}
      <View style={styles.group}>
        <View>
          <Eyebrow>{t("windowLabel")}</Eyebrow>
          <Text variant="display">{tDrink("window", { from, until })}</Text>
        </View>
        <View style={styles.row}>
          <View style={styles.basis}>
            <Text tone="bronze" variant="caption" weight="medium">
              {tDrink(`basis.${drink.source}`)}
            </Text>
          </View>
          <Text tone="ink2" variant="small">
            {t("today")}
          </Text>
          <PhasePill phase={drink.phase} />
        </View>
      </View>

      <View>
        <DrinkChart
          drink={drink}
          explore={{ selected: chosen, onSelect: setSelected, label: t("chooseYear") }}
          opened={opened}
          size="large"
          year={year}
        />
        <Text style={styles.hint} tone="ink3" variant="caption">
          {t("hint")}
        </Text>
      </View>

      {/* The chosen year: another way to choose it (buttons), and what it means for this wine */}
      <View style={styles.group}>
        <View style={styles.between}>
          <YearButton
            disabled={chosen <= range.first}
            icon="chevron.left"
            label={t("prevYear")}
            onPress={() => step(-1)}
          />
          <View style={styles.year}>
            <Text style={styles.center} variant="headline">
              {String(chosen)}
              {chosen === range.thisYear ? (
                <Text tone="accent" variant="caption" weight="medium">
                  {`  ${t("thisYear")}`}
                </Text>
              ) : null}
            </Text>
            <PhasePill phase={phase} />
          </View>
          <YearButton
            disabled={chosen >= range.last}
            icon="chevron.right"
            label={t("nextYear")}
            onPress={() => step(1)}
          />
        </View>
        <Text accessibilityLiveRegion="polite" style={styles.meaning} variant="title">
          {meaning}
        </Text>
      </View>

      {/* What the window is, and what it cannot know */}
      <View style={[styles.group, styles.rule]}>
        <Eyebrow accessibilityRole="header">{t("aboutTitle")}</Eyebrow>
        <Text>{t("about")}</Text>
        <Text>{t("storage")}</Text>
        {estimateNote}
      </View>

      {aging ? (
        <View style={styles.group}>
          <Eyebrow accessibilityRole="header">{t("agingTitle")}</Eyebrow>
          <Text>{aging}</Text>
          <Text tone="ink2" variant="caption">
            {t("agingNote")}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** The web's round year button: raised, gives under the finger, faint at the end of the years. */
function YearButton({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: "chevron.left" | "chevron.right";
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Press
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      scale={0.95}
      style={[styles.round, disabled ? styles.faint : null]}
    >
      <Icon color="ink" name={icon} size={18} weight="semibold" />
    </Press>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  body: { gap: space.xl },
  group: { gap: space.sm },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  basis: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: radii.pill,
    paddingHorizontal: space.sm + 2,
    paddingVertical: 2,
  },
  hint: { marginTop: space.sm },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
  },
  year: { flexShrink: 1, alignItems: "center", gap: space.xs },
  center: { textAlign: "center" },
  meaning: { fontFamily: fonts.displayItalic, color: colors.ink },
  rule: { borderTopWidth: 1, borderTopColor: colors.hairline, paddingTop: space.lg },
  round: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: MIN_TOUCH / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.raised,
  },
  faint: { opacity: 0.35 },
}));
