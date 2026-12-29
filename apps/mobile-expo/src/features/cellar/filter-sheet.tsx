import {
  activeFilterCount,
  countryName,
  DRINK_FILTERS,
  facetsOf,
  NO_FILTERS,
  sortsFor,
  VINTAGE_BANDS,
  WINE_TYPES,
  type CellarItem,
} from "@cellr/domain";
import { useMemo } from "react";
import { View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { Button } from "../../ui/button";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { askQuestion, isQuestion, toggle, type ListChoice } from "./list";
import { tintOf } from "../../ui/bottle";
import { Chip, ChipGroup } from "../../ui/chip";
import { useLargeText } from "../../ui/large-text";
import { Sheet } from "../../ui/sheet";

/**
 * Filter and sort, as the web's sheet (apps/web/src/features/cellar/cellar-filters.tsx): the order, only my
 * favourites, ready to drink (shortcuts to the ripeness chips above the list), and the types, countries, vintages and places that are actually in the cellar, each
 * with how many wines carry it. Every choice applies at once; the button says how many wines that leaves.
 */
export function FilterSheet({
  open,
  onClose,
  items,
  choice,
  onChange,
  matches,
}: {
  open: boolean;
  onClose: () => void;
  items: readonly CellarItem[];
  choice: ListChoice;
  onChange: (next: ListChoice) => void;
  matches: number;
}) {
  const styles = useStyles();
  const large = useLargeText();
  const t = useTranslations("cellarFilters");
  const tTypes = useTranslations("wineTypes");
  const locale = useLocale();
  const facets = useMemo(() => facetsOf(items), [items]);
  const { filters, sort } = choice;
  const set = (next: Partial<ListChoice["filters"]>) =>
    onChange({ ...choice, filters: { ...filters, ...next } });

  return (
    <Sheet
      footer={
        <View style={large ? styles.footerUnder : styles.footer}>
          <Button
            disabled={activeFilterCount(filters) === 0 && sort === "recent"}
            kind="secondary"
            label={t("reset")}
            onPress={() => onChange({ ...choice, filters: NO_FILTERS, sort: "recent" })}
          />
          <View style={large ? null : styles.fill}>
            <Button label={t("show", { count: matches })} onPress={onClose} />
          </View>
        </View>
      }
      onClose={onClose}
      open={open}
      title={t("title")}
    >
      <ChipGroup title={t("sortBy")}>
        {sortsFor(items).map((s) => (
          <Chip
            key={s}
            label={t(`sort.${s}`)}
            onPress={() => onChange({ ...choice, sort: s })}
            selected={sort === s}
          />
        ))}
      </ChipGroup>

      <ChipGroup>
        <Chip
          label={t("favorites")}
          onPress={() => set({ favoritesOnly: !filters.favoritesOnly })}
          selected={filters.favoritesOnly}
        />
      </ChipGroup>

      <ChipGroup title={t("drinkTitle")}>
        {DRINK_FILTERS.map((d) => (
          <Chip
            key={d}
            label={t(`drinkOptions.${d}`)}
            onPress={() => set({ phases: askQuestion(filters.phases, d) })}
            selected={isQuestion(filters.phases, d)}
          />
        ))}
      </ChipGroup>

      {facets.types.length > 1 ? (
        <ChipGroup title={t("type")}>
          {WINE_TYPES.filter((v) => facets.types.some((f) => f.value === v)).map((v) => (
            <Chip
              count={facets.types.find((f) => f.value === v)?.count ?? 0}
              dot={tintOf(v)}
              key={v}
              label={tTypes(v)}
              onPress={() => set({ types: toggle(filters.types, v) })}
              selected={filters.types.includes(v)}
            />
          ))}
        </ChipGroup>
      ) : null}

      {facets.countries.length > 1 ? (
        <ChipGroup title={t("country")}>
          {facets.countries.map((f) => (
            <Chip
              count={f.count}
              key={f.value}
              label={countryName(f.value, locale) ?? f.value}
              onPress={() => set({ countries: toggle(filters.countries, f.value) })}
              selected={filters.countries.includes(f.value)}
            />
          ))}
        </ChipGroup>
      ) : null}

      {facets.bands.length > 1 ? (
        <ChipGroup title={t("vintage")}>
          {VINTAGE_BANDS.filter((v) => facets.bands.some((f) => f.value === v)).map((v) => (
            <Chip
              count={facets.bands.find((f) => f.value === v)?.count ?? 0}
              key={v}
              label={t(`bands.${v}`)}
              onPress={() => set({ bands: toggle(filters.bands, v) })}
              selected={filters.bands.includes(v)}
            />
          ))}
        </ChipGroup>
      ) : null}

      {facets.places.length > 1 ? (
        <ChipGroup title={t("place")}>
          {facets.places.map((f) => (
            <Chip
              count={f.count}
              key={f.value}
              label={f.value}
              onPress={() => set({ places: toggle(filters.places, f.value) })}
              selected={filters.places.includes(f.value)}
            />
          ))}
        </ChipGroup>
      ) : null}
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  footer: { flexDirection: "row", gap: space.sm, alignItems: "center" },
  footerUnder: { gap: space.sm },
  fill: { flex: 1 },
}));
