import { countryName, facetsOf, NO_FILTERS, type CellarItem } from "@cellr/domain";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useCallback, useDeferredValue, useMemo, useState } from "react";
import {
  AccessibilityInfo,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocale, useTranslations } from "use-intl";
import { fetchCellar } from "../../api/cellar";
import { cellarKey } from "../../api/keys";
import { Button } from "../../ui/button";
import { Segmented } from "../../ui/choice";
import { Icon } from "../../ui/icon";
import { Loading } from "../../ui/loading";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { fonts, MIN_TOUCH, radii, space, spacing, typeScale } from "../../ui/tokens";
import { FilterSheet } from "./filter-sheet";
import { useAccessToken, useCellarContext, type CellarContext } from "./hooks";
import {
  activeChoices,
  filterChips,
  isNarrowed,
  searchIndex,
  START,
  toggle,
  visibleItems,
  withoutChip,
  type FilterChip,
  type ListChoice,
} from "./list";
import { tintOf } from "../../ui/bottle";
import { Chip } from "../../ui/chip";
import { EmptyState } from "../../ui/empty-state";
import { LoadFailed, StaleNote, useOffline } from "../../ui/states";
import { gridLayout, renderCounts, startView, type CellarView } from "./grid";
import { useErrorText } from "./parts";
import { WineCard, WineRow, type Favorite } from "./wine-card";

/**
 * THE CELLAR (WP4): `GET /api/v1/cellar` for the active household, searched, filtered and sorted on the phone with
 * the domain's rules (list.ts), as the web's cellar does. Pull down to refresh. The search, the filters and the order
 * live in this screen's state, under the person and the household (`scope`): a household switch or a sign-out takes
 * them away with everything else.
 */
export function CellarScreen() {
  const context = useCellarContext();
  if (!context) return null; // the guard is about to take this screen away
  return <CellarList context={context} key={context.scope} />;
}

function CellarList({ context }: { context: CellarContext }) {
  const { runtime, userId, householdId, householdName, me, writes } = context;
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations("cellar");
  const tFilters = useTranslations("cellarFilters");
  const tTypes = useTranslations("wineTypes");
  const tCellar = useTranslations("mobile.cellar");
  const tFavorite = useTranslations("favorite");
  const errorMessage = useErrorText();
  const accessToken = useAccessToken(runtime.session, userId);
  const offline = useOffline();

  const cellar = useQuery({
    queryKey: cellarKey(userId, householdId ?? "none"),
    queryFn: ({ signal }) => fetchCellar(runtime.api, signal),
    enabled: householdId !== null,
  });

  const [choice, setChoice] = useState<ListChoice>(START);
  const [sheet, setSheet] = useState(false);
  const { width: screenWidth, fontScale } = useWindowDimensions();
  // The web's first view, the grid (the list from the largest text sizes on); the list for those who like to see more
  // at once. Kept while the tab lives.
  const [view, setView] = useState<CellarView>(() => startView(fontScale));
  const { columns, cardWidth, pictureHeight } = gridLayout(screenWidth, fontScale);
  const counts = renderCounts(view, columns);
  const [pulling, setPulling] = useState(false);
  // Typing stays quick with hundreds of wines: the list follows the field a moment later when it must.
  const query = useDeferredValue(choice.query);

  const country = useCallback((code: string | null) => countryName(code, locale), [locale]);
  const all = cellar.data?.items;
  const index = useMemo(() => searchIndex(all ?? [], country), [all, country]);
  const items = useMemo(
    () => visibleItems(all ?? [], index, { ...choice, query }),
    [all, index, choice, query],
  );
  const typeFacets = useMemo(() => facetsOf(all ?? []).types, [all]);
  const chips = filterChips(choice.filters);

  const refresh = async () => {
    setPulling(true);
    try {
      await Promise.all([me.refetch(), cellar.refetch()]);
    } finally {
      setPulling(false);
    }
  };
  const openWine = useCallback(
    (vintageId: string) => router.push(`/wine/${encodeURIComponent(vintageId)}`),
    [router],
  );

  // The heart on a card or row: shown as asked at once (the wine's page does the same) with the wine page's own
  // write, which fetches the cellar again before it answers; then the cellar's own value shows. A failure puts the
  // heart back and says why.
  const [wanted, setWanted] = useState<Readonly<Record<string, boolean>>>({});
  const toggleFavorite = useCallback(
    (wineId: string, next: boolean) => {
      setWanted((w) => ({ ...w, [wineId]: next }));
      const settle = () =>
        setWanted((w) => Object.fromEntries(Object.entries(w).filter(([id]) => id !== wineId)));
      writes.setFavorite(wineId, next).then(
        () => {
          settle();
          AccessibilityInfo.announceForAccessibility(
            next ? tFavorite("add") : tFavorite("removed"),
          );
        },
        (error: unknown) => {
          settle();
          AccessibilityInfo.announceForAccessibility(errorMessage(error));
        },
      );
    },
    [writes, tFavorite, errorMessage],
  );
  const favoriteOf = (item: CellarItem): Favorite => {
    const wish = wanted[item.wineId];
    return {
      on: wish ?? item.favorite,
      busy: wish !== undefined,
      // Offline the heart only shows: the write could not be sent.
      onToggle: offline ? undefined : toggleFavorite,
    };
  };

  const header = (
    <View style={styles.header}>
      <View style={styles.headerText}>
        {householdName ? <Eyebrow numberOfLines={1}>{householdName}</Eyebrow> : null}
        <Text variant="display">{t("title")}</Text>
        {cellar.data ? (
          <Text tone="ink2" variant="small">
            {t("summary", { bottles: cellar.data.bottleCount, wines: cellar.data.items.length })}
          </Text>
        ) : null}
      </View>
      <Pressable
        accessibilityLabel={t("history")}
        accessibilityRole="button"
        hitSlop={8}
        onPress={() => router.push("/history")}
        style={styles.round}
      >
        <Icon name="clock.arrow.circlepath" size={22} />
      </Pressable>
    </View>
  );

  if (!cellar.data) {
    const failure = me.error ?? cellar.error;
    return (
      <SafeAreaView edges={["top"]} style={styles.screen}>
        {header}
        {failure ? (
          <View style={styles.centered}>
            <LoadFailed
              error={failure}
              message={errorMessage(failure)}
              onRetry={() => void refresh()}
              retrying={pulling}
              title={tCellar("failed")}
            />
          </View>
        ) : (
          <Loading label={tCellar("loading")} />
        )}
      </SafeAreaView>
    );
  }

  const refreshControl = (
    <RefreshControl
      onRefresh={() => void refresh()}
      refreshing={pulling}
      tintColor={colors.accentFg}
    />
  );

  if (cellar.data.items.length === 0) {
    return (
      <SafeAreaView edges={["top"]} style={styles.screen}>
        <ScrollView contentContainerStyle={styles.emptyPage} refreshControl={refreshControl}>
          {header}
          <EmptyState
            action={
              <>
                <Button
                  icon="camera.viewfinder"
                  label={t("emptyScan")}
                  onPress={() => router.push("/scan")}
                />
                <Button kind="quiet" label={t("emptyAction")} onPress={() => router.push("/add")} />
              </>
            }
            body={t("emptyBody")}
            title={t("emptyTitle")}
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  const active = activeChoices(choice);
  const chipName = (chip: FilterChip): string => {
    if (chip.group === "favorites") return tFilters("favorites");
    if (chip.group === "types") return tTypes(chip.value as CellarItem["type"]);
    if (chip.group === "countries") return country(chip.value) ?? chip.value;
    if (chip.group === "drink") return tFilters(`drinkOptions.${chip.value as "ready"}`);
    if (chip.group === "bands") return tFilters(`bands.${chip.value as "nv"}`);
    return chip.value;
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      {header}
      <View style={styles.searchRow}>
        <View style={styles.search}>
          <Icon color="ink3" name="magnifyingglass" size={16} />
          <TextInput
            accessibilityLabel={t("searchLabel")}
            autoCorrect={false}
            clearButtonMode="while-editing"
            enterKeyHint="search"
            onChangeText={(text) => setChoice((c) => ({ ...c, query: text }))}
            placeholder={t("searchPlaceholder")}
            placeholderTextColor={colors.ink3}
            returnKeyType="search"
            style={styles.searchInput}
            value={choice.query}
          />
        </View>
        <Pressable
          accessibilityLabel={
            active > 0 ? tFilters("buttonActive", { count: active }) : tCellar("filters")
          }
          accessibilityRole="button"
          onPress={() => setSheet(true)}
          style={({ pressed }) => [styles.round, styles.filter, pressed ? styles.pressed : null]}
        >
          <Icon name="line.3.horizontal.decrease" size={20} />
          {active > 0 ? (
            <View style={styles.badge}>
              <Text tone="onAccent" variant="micro" weight="semibold">
                {active}
              </Text>
            </View>
          ) : null}
        </Pressable>
      </View>

      <FlatList
        columnWrapperStyle={view === "grid" && columns > 1 ? styles.columns : undefined}
        contentContainerStyle={styles.list}
        data={items}
        initialNumToRender={counts.initial}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        keyExtractor={(item) => item.vintageId}
        // A FlatList cannot change its columns in place: a new layout is a new list.
        key={view === "grid" ? `grid-${columns}` : "list"}
        numColumns={view === "grid" ? columns : 1}
        // The switch and the chips scroll away with the wines, so that a small phone shows more than one row of
        // cards; the search field stays above the list and keeps the keyboard.
        ListHeaderComponent={
          <View style={styles.listHeader}>
            <View style={styles.viewRow}>
              <Segmented
                label={t("viewLabel")}
                onChange={setView}
                options={[
                  { value: "grid", label: t("viewGrid") },
                  { value: "list", label: t("viewList") },
                ]}
                value={view}
              />
            </View>

            {typeFacets.length > 1 ? (
              <ScrollView
                accessibilityLabel={tFilters("type")}
                contentContainerStyle={styles.chips}
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.chipStrip}
              >
                <Chip
                  label={t("typeAll")}
                  onPress={() => setChoice((c) => ({ ...c, filters: { ...c.filters, types: [] } }))}
                  selected={choice.filters.types.length === 0}
                />
                {typeFacets.map((facet) => (
                  <Chip
                    count={facet.count}
                    dot={tintOf(facet.value)}
                    key={facet.value}
                    label={tTypes(facet.value)}
                    onPress={() =>
                      setChoice((c) => ({
                        ...c,
                        filters: { ...c.filters, types: toggle(c.filters.types, facet.value) },
                      }))
                    }
                    selected={choice.filters.types.includes(facet.value)}
                  />
                ))}
              </ScrollView>
            ) : null}

            {chips.length > 0 ? (
              <View accessibilityLabel={tFilters("activeLabel")} style={styles.activeChips}>
                {chips.map((chip) => {
                  const name = chipName(chip);
                  return (
                    <Chip
                      accessibilityLabel={tFilters("remove", { name })}
                      key={`${chip.group}:${"value" in chip ? chip.value : ""}`}
                      label={name}
                      onPress={() =>
                        setChoice((c) => ({ ...c, filters: withoutChip(c.filters, chip) }))
                      }
                      role="remove"
                      selected
                    />
                  );
                })}
              </View>
            ) : null}

            {cellar.error ? (
              <View style={styles.stale}>
                <StaleNote message={errorMessage(cellar.error)} stale={tCellar("stale")} />
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          isNarrowed(choice) ? (
            <EmptyState
              action={
                <Button
                  kind="secondary"
                  label={t("clearSearch")}
                  onPress={() => setChoice((c) => ({ ...c, query: "", filters: NO_FILTERS }))}
                />
              }
              body={t("noMatchBody")}
              illustration={false}
              title={t("noMatchTitle")}
            />
          ) : undefined
        }
        maxToRenderPerBatch={counts.batch}
        refreshControl={refreshControl}
        removeClippedSubviews
        renderItem={({ item }) =>
          view === "grid" ? (
            <WineCard
              accessToken={accessToken}
              base={runtime.config.apiBaseUrl}
              favorite={favoriteOf(item)}
              item={item}
              locale={locale}
              onOpen={openWine}
              pictureHeight={pictureHeight}
              width={cardWidth}
            />
          ) : (
            <WineRow
              accessToken={accessToken}
              base={runtime.config.apiBaseUrl}
              favorite={favoriteOf(item)}
              item={item}
              locale={locale}
              onOpen={openWine}
            />
          )
        }
        windowSize={7}
      />

      <FilterSheet
        choice={choice}
        items={all ?? []}
        matches={items.length}
        onChange={setChoice}
        onClose={() => setSheet(false)}
        open={sheet}
      />
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: space.lg,
    paddingHorizontal: spacing.gutter,
    paddingTop: space.lg,
    paddingBottom: space.md,
  },
  headerText: { flex: 1, gap: space.xxs },
  round: {
    minWidth: MIN_TOUCH,
    minHeight: MIN_TOUCH,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
  },
  pressed: { opacity: 0.75 },
  centered: { flex: 1, justifyContent: "center", padding: spacing.gutter },
  emptyPage: { flexGrow: 1 },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: spacing.gutter,
    paddingBottom: space.sm,
  },
  search: {
    flex: 1,
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.lg,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
  },
  searchInput: {
    flex: 1,
    minHeight: MIN_TOUCH,
    color: colors.ink,
    fontFamily: fonts.sans,
    fontSize: typeScale.body.fontSize,
  },
  filter: { borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.surface },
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
  // inside the list's own gutter: the strip of chips reaches the screen's edges, as before
  listHeader: { marginHorizontal: -spacing.gutter, paddingBottom: space.sm },
  chipStrip: { flexGrow: 0 },
  // each chip's 44-point target holds 4 points above and below its pill
  chips: { gap: space.sm, paddingHorizontal: spacing.gutter },
  activeChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: space.sm,
    paddingHorizontal: spacing.gutter,
    paddingTop: space.xs,
  },
  stale: { paddingHorizontal: spacing.gutter, paddingTop: space.sm },
  viewRow: { paddingHorizontal: spacing.gutter, paddingBottom: space.sm },
  columns: { gap: space.lg },
  list: {
    flexGrow: 1,
    paddingHorizontal: spacing.gutter,
    paddingTop: space.sm,
    paddingBottom: space.xl,
  },
}));
