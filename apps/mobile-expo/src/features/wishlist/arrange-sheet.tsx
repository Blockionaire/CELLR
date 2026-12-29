import { WISH_GROUPINGS, WISH_SORTS, type WishSort } from "@cellr/domain";
import { View } from "react-native";
import { Button } from "../../ui/button";
import { Chip, ChipGroup } from "../../ui/chip";
import { useLargeText } from "../../ui/large-text";
import { Sheet } from "../../ui/sheet";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import type { Translate } from "../places/copy";
import { WISH_START, wishChoices, type WishChoice } from "./card";

/** The orders the cellar has as well are said in its words; the price limit is the wishlist's own. */
const sortWord = (sort: WishSort) =>
  sort === "priceLow" || sort === "priceHigh"
    ? `mobile.mine.wishlist.sort.${sort}`
    : `cellarFilters.sort.${sort}`;

/**
 * How the wishlist is ordered and in which groups, as the cellar's filter sheet (features/cellar/filter-sheet.tsx): a
 * choice applies at once, and what was typed in the search stays as it is.
 */
export function ArrangeSheet({
  open,
  onClose,
  choice,
  onChange,
  found,
  t,
}: {
  open: boolean;
  onClose: () => void;
  choice: WishChoice;
  onChange: (next: WishChoice) => void;
  /** How many wines the list shows. */
  found: number;
  t: Translate;
}) {
  const styles = useStyles();
  const large = useLargeText();
  return (
    <Sheet
      footer={
        <View style={large ? styles.footerUnder : styles.footer}>
          <Button
            disabled={wishChoices(choice) === 0}
            kind="secondary"
            label={t("cellarFilters.reset")}
            onPress={() => onChange({ ...WISH_START, query: choice.query })}
          />
          <View style={large ? null : styles.fill}>
            <Button label={t("cellarFilters.show", { count: found })} onPress={onClose} />
          </View>
        </View>
      }
      onClose={onClose}
      open={open}
      title={t("mobile.mine.wishlist.arrange")}
    >
      <ChipGroup title={t("cellarFilters.sortBy")}>
        {WISH_SORTS.map((sort) => (
          <Chip
            key={sort}
            label={t(sortWord(sort))}
            onPress={() => onChange({ ...choice, sort })}
            selected={choice.sort === sort}
          />
        ))}
      </ChipGroup>
      <ChipGroup title={t("mobile.mine.wishlist.groupBy")}>
        {WISH_GROUPINGS.map((group) => (
          <Chip
            key={group}
            label={t(`mobile.mine.wishlist.group.${group}`)}
            onPress={() => onChange({ ...choice, group })}
            selected={choice.group === group}
          />
        ))}
      </ChipGroup>
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  footer: { flexDirection: "row", gap: space.sm, alignItems: "center" },
  footerUnder: { gap: space.sm },
  fill: { flex: 1 },
}));
