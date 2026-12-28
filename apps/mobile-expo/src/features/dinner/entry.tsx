import type { DishId } from "@cellr/domain";
import { DINNER_DISHES } from "@cellr/domain/dinner";
import { useRouter } from "expo-router";
import { Pressable, ScrollView } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { Chip } from "../../ui/chip";
import { Icon } from "../../ui/icon";
import { Section } from "../../ui/section";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, space, spacing } from "../../ui/tokens";
import { dinnerLanguage, QUICK_DISHES } from "./copy";

/** Opens the answer for a dish, over whatever is there. */
export function useOpenDish(): (dish: DishId) => void {
  const router = useRouter();
  return (dish) => router.push({ pathname: "/dinner/[dish]", params: { dish } });
}

/** A dish as a button that leads to its answer. */
export function DishChip({ dish }: { dish: DishId }) {
  const locale = useLocale();
  const t = useTranslations("mobile.dinner");
  const open = useOpenDish();
  return (
    <Chip
      accessibilityHint={t("dishHint")}
      label={DINNER_DISHES[dish][dinnerLanguage(locale)].name}
      onPress={() => open(dish)}
      role="button"
      selected={false}
    />
  );
}

/**
 * Home's way in, under Tonight: "What are you eating?" with a few everyday dishes, one tap from their answer, and
 * the way to all of them. Home shows it only when there is a bottle to name.
 */
export function DinnerOnHome() {
  const t = useTranslations("mobile.dinner");
  const router = useRouter();
  const styles = useStyles();
  return (
    <Section
      action={
        <Pressable
          accessibilityHint={t("allDishesHint")}
          accessibilityRole="link"
          hitSlop={8}
          onPress={() => router.push("/dinner")}
          style={styles.all}
        >
          <Text tone="accent" variant="small" weight="medium">
            {t("allDishes")}
          </Text>
          <Icon name="chevron.right" size={12} weight="semibold" />
        </Pressable>
      }
      title={t("title")}
      variant="page"
    >
      <ScrollView
        contentContainerStyle={styles.chips}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.bleed}
      >
        {QUICK_DISHES.map((dish) => (
          <DishChip dish={dish} key={dish} />
        ))}
      </ScrollView>
    </Section>
  );
}

const useStyles = makeStyles(() => ({
  all: { minHeight: MIN_TOUCH, flexDirection: "row", alignItems: "center", gap: space.xxs },
  // a row that runs to the screen's edges, its first chip in line with the page
  bleed: { marginHorizontal: -spacing.gutter },
  chips: { paddingHorizontal: spacing.gutter, gap: space.sm },
}));
