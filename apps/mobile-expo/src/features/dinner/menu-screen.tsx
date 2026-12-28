import { DINNER_GROUPS, dinnerMenu, findDishes } from "@cellr/domain/dinner";
import { useState } from "react";
import { View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { useAnnounceSettled } from "../../ui/announce";
import { ChipGroup } from "../../ui/chip";
import { EmptyState } from "../../ui/empty-state";
import { Field } from "../../ui/field";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { dinnerLanguage } from "./copy";
import { DishChip } from "./entry";

/**
 * WHAT ARE YOU EATING? The old Wijnkelder app's 46 dishes in their groups, and a search that knows them by many
 * names in English and Dutch. One tap leads to the answer. Nothing is read or sent here: the dishes are in the app.
 */
export function DinnerMenuScreen() {
  const styles = useStyles();
  const language = dinnerLanguage(useLocale());
  const t = useTranslations("mobile.dinner");
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  const found = findDishes(query, language);
  const count = t("found", { count: found.length });
  useAnnounceSettled(searching ? (found.length > 0 ? count : t("notFoundTitle")) : null, query);
  return (
    <Screen edges={[]}>
      <Text tone="ink2">{t("intro")}</Text>
      <Field
        autoCorrect={false}
        clearButtonMode="while-editing"
        label={t("searchLabel")}
        onChange={setQuery}
        placeholder={t("searchPlaceholder")}
        returnKeyType="search"
        value={query}
      />
      {searching && found.length > 0 ? (
        <ChipGroup title={count}>
          {found.map((dish) => (
            <DishChip dish={dish.id} key={dish.id} />
          ))}
        </ChipGroup>
      ) : null}
      {searching && found.length === 0 ? (
        <EmptyState body={t("notFoundBody")} illustration={false} title={t("notFoundTitle")} />
      ) : null}
      {/* The whole menu, also when nothing was found: the closest dish is in it. */}
      {searching && found.length > 0 ? null : (
        <View style={styles.menu}>
          {dinnerMenu().map(({ group, dishes }) => (
            <ChipGroup key={group} title={DINNER_GROUPS[group][language]}>
              {dishes.map((dish) => (
                <DishChip dish={dish.id} key={dish.id} />
              ))}
            </ChipGroup>
          ))}
        </View>
      )}
    </Screen>
  );
}

const useStyles = makeStyles(() => ({ menu: { gap: space.xl, paddingBottom: space.xl } }));
