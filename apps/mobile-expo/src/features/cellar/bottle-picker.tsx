import { formatMoney, type VintageDetail } from "@cellr/domain";
import { Pressable, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { Icon } from "../../ui/icon";
import { useLargeText } from "../../ui/large-text";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import { spotOf } from "./detail";

type Bottle = VintageDetail["bottles"][number];

/**
 * WHICH BOTTLE, for opening one and for taking one out: where each stands and what it cost, the easiest to reach
 * first. With one bottle there is nothing to choose, so it only says where it is
 * (unless none is chosen: after a refusal the last one left is not taken for granted). `locked`: an earlier try may have
 * gone through, so the choice is held to that bottle; `lockedHint` tells VoiceOver why the others are off. When the
 * fetched list no longer has the held bottle, only that one is shown: none of the others is what the button is for.
 */
export function BottlePicker({
  bottles,
  selected,
  locked,
  busy,
  lockedHint,
  onChoose,
}: {
  bottles: readonly Bottle[];
  selected: Bottle | null;
  locked: boolean;
  busy: boolean;
  lockedHint: string;
  onChoose: (bottleId: string) => void;
}) {
  const styles = useStyles();
  const large = useLargeText();
  const t = useTranslations("openBottle");
  const tVintage = useTranslations("vintage");
  const tCellar = useTranslations("mobile.cellar");
  const locale = useLocale();

  const where = (bottle: Bottle) => {
    const spot = spotOf(bottle);
    return spot
      ? `${spot.label} · ${tVintage("spot", { row: spot.row, col: spot.col })}`
      : tVintage("notPlaced");
  };

  const listed = bottles.some((b) => b.id === selected?.id);
  if (bottles.length === 0 || (selected && (bottles.length === 1 || !listed)))
    return selected ? (
      <View style={styles.single}>
        <Text>{where(selected)}</Text>
      </View>
    ) : null;

  return (
    <View accessibilityRole="radiogroup" style={styles.list}>
      <Text tone="ink2" variant="small" weight="medium">
        {t("which")}
      </Text>
      {bottles.map((bottle, i) => {
        const isSelected = bottle.id === selected?.id;
        const price =
          bottle.priceCents === null
            ? null
            : tCellar("paid", { price: formatMoney(bottle.priceCents, bottle.currency, locale) });
        const paid = price ? (
          <Text tone="ink2" variant="small">
            {price}
          </Text>
        ) : null;
        return (
          <Pressable
            accessibilityHint={locked && !isSelected ? lockedHint : undefined}
            accessibilityLabel={[where(bottle), i === 0 ? t("easiest") : null, price]
              .filter(Boolean)
              .join(", ")}
            accessibilityRole="radio"
            accessibilityState={{ checked: isSelected, disabled: locked && !isSelected }}
            disabled={locked || busy}
            key={bottle.id}
            onPress={() => onChoose(bottle.id)}
            style={[styles.option, isSelected ? styles.optionOn : null]}
          >
            <View style={styles.optionText}>
              <Text>{where(bottle)}</Text>
              {i === 0 ? (
                <Text tone="ink2" variant="caption">
                  {t("easiest")}
                </Text>
              ) : null}
              {large ? paid : null}
            </View>
            {large ? null : paid}
            {isSelected ? <Icon name="checkmark.circle.fill" size={20} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  list: { gap: space.sm },
  option: {
    minHeight: MIN_TOUCH + 12,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radii.tile,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
  },
  optionOn: { borderColor: colors.accentFg, backgroundColor: colors.raised },
  optionText: { flex: 1, gap: space.xxs },
  single: { padding: space.lg, borderRadius: radii.tile, backgroundColor: colors.raised },
}));
