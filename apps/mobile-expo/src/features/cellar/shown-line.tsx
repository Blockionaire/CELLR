import type { DrinkPhase, Facet } from "@cellr/domain";
import { ScrollView, View } from "react-native";
import { useTranslations } from "use-intl";
import { Chip } from "../../ui/chip";
import { RollingNumber } from "../../ui/rolling-number";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space, spacing } from "../../ui/tokens";
import { usePhaseColours } from "./parts";
import type { ShownWords } from "./shown";

/**
 * The stages of ripeness on the list itself, most pressing first, and after them the favourites: one tap each, any
 * number together. A cellar with one stage has nothing to choose between.
 */
export function RipenessStrip({
  phases,
  chosen,
  onToggle,
  onClear,
  favorites,
}: {
  phases: readonly Facet<DrinkPhase>[];
  chosen: readonly DrinkPhase[];
  onToggle: (phase: DrinkPhase) => void;
  onClear: () => void;
  /** Null while nothing in the cellar is a favourite. */
  favorites: { count: number; on: boolean; onToggle: () => void } | null;
}) {
  const styles = useStyles();
  const t = useTranslations("mobile.cellar");
  return (
    <ScrollView
      accessibilityLabel={t("ripeness.label")}
      contentContainerStyle={styles.chips}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.strip}
    >
      {phases.length > 1 ? (
        <Chip label={t("ripeness.all")} onPress={onClear} selected={chosen.length === 0} />
      ) : null}
      {(phases.length > 1 ? phases : []).map((facet) => (
        <PhaseChip
          count={facet.count}
          key={facet.value}
          onPress={() => onToggle(facet.value)}
          phase={facet.value}
          selected={chosen.includes(facet.value)}
        />
      ))}
      {favorites ? (
        <Chip
          count={favorites.count}
          disabled={favorites.count === 0 && !favorites.on}
          label={t("ripeness.favorites")}
          onPress={favorites.onToggle}
          selected={favorites.on}
        />
      ) : null}
    </ScrollView>
  );
}

function PhaseChip({
  phase,
  count,
  selected,
  onPress,
}: {
  phase: DrinkPhase;
  count: number;
  selected: boolean;
  onPress: () => void;
}) {
  const tDrink = useTranslations("drink");
  const tCellar = useTranslations("mobile.cellar");
  const colour = usePhaseColours(phase);
  return (
    <Chip
      count={count}
      // Nothing to show with the other filters as they are: it stays in its place, but does not empty the list.
      disabled={count === 0 && !selected}
      dot={colour.dot}
      label={phase === "unknown" ? tCellar("ripeness.unknown") : tDrink(`phase.${phase}`)}
      onPress={onPress}
      selected={selected}
    />
  );
}

/** What is shown and what it is worth, with what the amount leaves out (shown.ts): one sentence for VoiceOver. */
export function ShownLine({ words }: { words: ShownWords }) {
  const styles = useStyles();
  return (
    <View
      accessibilityLabel={[
        words.amount ? `${words.title}: ${words.amount}` : null,
        words.count,
        ...words.notes,
      ]
        .filter(Boolean)
        .join(". ")}
      accessibilityRole="text"
      accessible
      style={styles.shown}
    >
      {words.amount ? (
        <>
          <Text tone="ink2" variant="small">
            {words.title}
          </Text>
          <RollingNumber text={words.amount} variant="headline" />
        </>
      ) : null}
      <Text tone="ink2" variant="small">
        {words.count}
      </Text>
      {words.notes.length > 0 ? (
        <Text tone="ink3" variant="caption">
          {words.notes.join(" ")}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  strip: { flexGrow: 0 },
  chips: { gap: space.sm, paddingHorizontal: spacing.gutter },
  shown: { paddingHorizontal: spacing.gutter, paddingTop: space.md, gap: space.xxs },
}));
