import { useEffect, useState, type ReactNode } from "react";
import { Animated, Pressable, TextInput, View, type StyleProp, type ViewStyle } from "react-native";
import { useTranslations } from "use-intl";
import { GlassFill } from "../../ui/glass";
import { Icon } from "../../ui/icon";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { fonts, MIN_TOUCH, radii, space, spacing, typeScale } from "../../ui/tokens";

import { ADD_ROOM, AWAY, besideFrom } from "./add-ways";

/** Over how many points of scrolling the line under the bar comes in. */
const LINE_OVER = 24;

/**
 * The search with the filter button in it, as on the web: it sticks to the top while the wines go under it. Clear
 * where it rests; frosted glass from the point where it sticks, when the page still lies plain behind it, so the frost
 * is only seen as the wines come under it; then a hairline. The glass is put there by moving it, never by fading it:
 * a blur in a fading view may not draw (ui/glass.tsx). What must be seen
 * however far the list scrolled (an old list, a heart that did not go through) sits under the field (`children`), but
 * at the largest text sizes (grid.ts, `noteAt`). Up there the field makes room for the page's plus (add-wines.tsx).
 */
export function SearchBar({
  query,
  onQuery,
  active,
  onFilters,
  scrolled,
  rest,
  children,
}: {
  query: string;
  onQuery: (text: string) => void;
  /** How many filters and orders are on. */
  active: number;
  onFilters: () => void;
  scrolled: Animated.Value;
  /** How far the page scrolls before the bar sticks; null until that is measured. */
  rest: number | null;
  children?: ReactNode;
}) {
  const styles = useStyles();
  const t = useTranslations("cellar");
  const tFilters = useTranslations("cellarFilters");
  const tCellar = useTranslations("mobile.cellar");
  const beside = useBeside(scrolled, rest);
  return (
    <View style={styles.bar}>
      {rest === null ? null : (
        <>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.under,
              {
                transform: [
                  {
                    translateX: scrolled.interpolate({
                      inputRange: [rest, rest + 1],
                      outputRange: [-AWAY, 0],
                      extrapolate: "clamp",
                    }),
                  },
                ],
              },
            ]}
          >
            <GlassFill radius={0} tone="canvas" />
          </Animated.View>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.under,
              styles.line,
              {
                opacity: scrolled.interpolate({
                  inputRange: [rest, rest + LINE_OVER],
                  outputRange: [0, 1],
                  extrapolate: "clamp",
                }),
              },
            ]}
          />
        </>
      )}
      <SearchField
        active={active}
        filterLabel={active > 0 ? tFilters("buttonActive", { count: active }) : tCellar("filters")}
        label={t("searchLabel")}
        onFilters={onFilters}
        onQuery={onQuery}
        placeholder={t("searchPlaceholder")}
        query={query}
        style={beside ? styles.beside : null}
      />
      {children}
    </View>
  );
}

/** The search field itself, with the filter button in it: the cellar's above, and the wishlist's. */
export function SearchField({
  query,
  onQuery,
  label,
  placeholder,
  active,
  filterLabel,
  onFilters,
  style,
}: {
  query: string;
  onQuery: (text: string) => void;
  /** What is searched, for VoiceOver. */
  label: string;
  placeholder: string;
  /** How many filters and orders are on. */
  active: number;
  /** The button's name for VoiceOver, with how many are on. */
  filterLabel: string;
  onFilters: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[styles.field, style]}>
      <Icon color="ink3" name="magnifyingglass" size={16} />
      <TextInput
        accessibilityLabel={label}
        autoCorrect={false}
        clearButtonMode="while-editing"
        enterKeyHint="search"
        onChangeText={onQuery}
        placeholder={placeholder}
        placeholderTextColor={colors.ink3}
        returnKeyType="search"
        style={styles.input}
        value={query}
      />
      <Pressable
        accessibilityLabel={filterLabel}
        accessibilityRole="button"
        onPress={onFilters}
        style={({ pressed }) => [styles.filter, pressed ? styles.pressed : null]}
      >
        <Icon color={active > 0 ? "accentFg" : "ink"} name="slider.horizontal.3" size={20} />
        {active > 0 ? (
          <View style={styles.badge}>
            <Text tone="onAccent" variant="micro" weight="semibold">
              {active}
            </Text>
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

/** Whether the search has come up beside the plus at the top of the page. */
function useBeside(scrolled: Animated.Value, rest: number | null): boolean {
  const [beside, setBeside] = useState(false);
  useEffect(() => {
    if (rest === null) return;
    const from = besideFrom(rest);
    const id = scrolled.addListener(({ value }) => setBeside(value > from));
    return () => scrolled.removeListener(id);
  }, [scrolled, rest]);
  return beside;
}

const useStyles = makeStyles(({ colors }) => ({
  bar: { gap: space.sm, paddingHorizontal: spacing.gutter, paddingVertical: space.sm },
  under: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  line: { borderBottomWidth: 1, borderBottomColor: colors.hairline },
  field: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingLeft: space.lg,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
  },
  beside: { marginRight: ADD_ROOM },
  input: {
    flex: 1,
    minHeight: MIN_TOUCH,
    color: colors.ink,
    fontFamily: fonts.sans,
    fontSize: typeScale.body.fontSize,
  },
  filter: {
    minWidth: MIN_TOUCH,
    minHeight: MIN_TOUCH,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
  },
  pressed: { opacity: 0.75 },
  badge: {
    position: "absolute",
    top: 2,
    right: 2,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accent,
  },
}));
