import { countryName, NO_FILTERS, sortFor, type CellarItem, type DrinkPhase } from "@cellr/domain";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useCallback, useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from "react";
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
import { narrowSegmentMin } from "../../ui/segment-width";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { fonts, MIN_TOUCH, radii, space, spacing, typeScale } from "../../ui/tokens";
import { Cellar3DPage } from "./cellar-3d";
import { FilterSheet } from "./filter-sheet";
import { useAccessToken, useCellarContext, type CellarContext } from "./hooks";
import {
  activeChoices,
  filterChips,
  isNarrowed,
  searchIndex,
  shownOf,
  START,
  stripsOf,
  toggle,
  visibleItems,
  withoutChip,
  type FilterChip,
  type ListChoice,
} from "./list";
import { tintOf } from "../../ui/bottle";
import { Chip } from "../../ui/chip";
import { EmptyState } from "../../ui/empty-state";
import { useAnnounceSettled } from "../../ui/announce";
import { useReducedMotion } from "../../ui/motion";
import { LoadFailed, Notice, StaleNote, useOffline } from "../../ui/states";
import { heartOf, heartTaps, type HeartWish } from "./favorite";
import { gridLayout, linesOf, renderCounts, staleNoteAt, startView, type CellarView } from "./grid";
import { useWrite } from "./hooks";
import { useText } from "../places/hooks";
import { useErrorText } from "./parts";
import { shownWords, worthWords } from "./shown";
import { RipenessStrip, ShownLine } from "./shown-line";
import { WineCard, WineRow } from "./wine-card";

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
  const tAny = useText();
  const t = useTranslations("cellar");
  const tFilters = useTranslations("cellarFilters");
  const tDrink = useTranslations("drink");
  const tTypes = useTranslations("wineTypes");
  const tCellar = useTranslations("mobile.cellar");
  const tProfile = useTranslations("profile");
  const tFavorite = useTranslations("favorite");
  const tCommon = useTranslations("common");
  const t3d = useTranslations("mobile.places.rack3d");
  const errorMessage = useErrorText();
  // Read once for every card and row (each heart and press uses it).
  const reduced = useReducedMotion();
  const accessToken = useAccessToken(runtime.session, userId);
  const offline = useOffline();

  const cellar = useQuery({
    queryKey: cellarKey(userId, householdId ?? "none"),
    queryFn: ({ signal }) => fetchCellar(runtime.api, signal),
    enabled: householdId !== null,
  });

  const [chosen, setChoice] = useState<ListChoice>(START);
  const [sheet, setSheet] = useState(false);
  const { width: screenWidth, fontScale } = useWindowDimensions();
  // The web's first view, the grid (the list from the largest text sizes on); the list for those who like to see more
  // at once. Kept while the tab lives.
  // Or the cellar in 3D (cellar-3d.tsx): never the first view, and the list again when its graphics will not start.
  const [chosenView, setChosenView] = useState<CellarView | "3d">(() => startView(fontScale));
  const [failed3d, setFailed3d] = useState(false);
  const view: CellarView = chosenView === "3d" ? "grid" : chosenView;
  const choose = (next: CellarView | "3d") => {
    setFailed3d(false);
    setChosenView(next);
  };
  const { columns, cardWidth, pictureHeight } = gridLayout(screenWidth, fontScale);
  const counts = renderCounts(view, columns);
  const staleAt = staleNoteAt(Boolean(cellar.error), offline, fontScale);
  const staleNote = cellar.error ? (
    <StaleNote message={errorMessage(cellar.error)} stale={tCellar("stale")} />
  ) : null;
  const [pulling, setPulling] = useState(false);
  // Typing stays quick with hundreds of wines: the list follows the field a moment later when it must.
  const query = useDeferredValue(chosen.query);

  const country = useCallback((code: string | null) => countryName(code, locale), [locale]);
  const all = cellar.data?.items;
  // An answer that says no worth cannot be ordered by it: the list, its chip and the count then say "recent".
  const sort = sortFor(all ?? [], chosen.sort);
  const choice = useMemo<ListChoice>(() => ({ ...chosen, sort }), [chosen, sort]);
  const grapeNames = cellar.data?.grapeNames;
  const index = useMemo(
    () => searchIndex(all ?? [], country, grapeNames),
    [all, country, grapeNames],
  );
  const items = useMemo(
    () => visibleItems(all ?? [], index, { ...choice, query }),
    [all, index, choice, query],
  );
  const lines = useMemo(() => linesOf(items, view, columns), [items, view, columns]);
  const strips = useMemo(
    () => stripsOf(all ?? [], index, { query, filters: choice.filters }),
    [all, index, query, choice.filters],
  );
  const chips = filterChips(choice.filters);
  const narrowed = isNarrowed(choice);
  const currency = cellar.data?.currency ?? null;
  const shown = useMemo(
    () => shownWords(tAny, shownOf(items), { narrowed, currency, locale }),
    [tAny, items, narrowed, currency, locale],
  );
  const byWorth = choice.sort === "value";
  // What a search or a filter left, said once the person stops: iOS reads nothing by itself when a list changes.
  useAnnounceSettled(
    cellar.data && narrowed ? (items.length > 0 ? shown.count : t("noMatchTitle")) : null,
    `${query} ${JSON.stringify(choice.filters)}`,
  );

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

  // The heart on a card or row, through the wine page's own write (useWrite): shown as asked at once, the cellar
  // read again before it answers; a failure puts the heart back and says why above the list, with a way to try
  // again; a write a sign-out or a household switch dropped shows nothing (write.ts). One toggle for every card,
  // the same across renders (it reads the newest state), so a card is drawn again only when its own heart changes.
  const favorite = useWrite<{ wineId: string; favorite: boolean }>();
  const [wish, setWish] = useState<HeartWish | null>(null);
  const latest = useRef({ favorite, writes, offline, tFavorite });
  useLayoutEffect(() => {
    latest.current = { favorite, writes, offline, tFavorite };
  });
  const toggleFavorite = useCallback((wineId: string, next: boolean) => {
    const now = latest.current;
    if (!heartTaps(now.offline, now.favorite.state.status)) return;
    setWish({ wineId, on: next });
    void now.favorite
      .run(() => now.writes.setFavorite(wineId, next))
      .then((outcome) => {
        if (outcome.status === "done")
          AccessibilityInfo.announceForAccessibility(
            next ? now.tFavorite("add") : now.tFavorite("removed"),
          );
      });
  }, []);
  const onToggleFavorite = offline ? undefined : toggleFavorite;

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
                <Button
                  accessibilityHint={tProfile("importBody")}
                  kind="quiet"
                  label={tCellar("importOld")}
                  onPress={() => router.push("/import")}
                />
              </>
            }
            body={t("emptyBody")}
            title={t("emptyTitle")}
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  const views = [
    { value: "grid", label: t("viewGrid") },
    { value: "list", label: t("viewList") },
    { value: "3d", label: t("view3d") },
  ] as const;
  // Short words on one line on a phone, up to four (ui/segment-width.ts); two to a line at large type.
  const viewSwitch = (
    <Segmented
      label={t("viewLabel")}
      minOptionWidth={narrowSegmentMin(views.length, screenWidth - 2 * spacing.gutter, fontScale)}
      onChange={choose}
      options={views}
      value={chosenView}
    />
  );

  if (chosenView === "3d")
    return (
      <SafeAreaView edges={["top"]} style={styles.screen}>
        <Cellar3DPage
          header={header}
          pictures={{ base: runtime.config.apiBaseUrl, token: accessToken, files: runtime.files }}
          onFailed={() => {
            setChosenView("list");
            setFailed3d(true);
          }}
          refreshControl={refreshControl}
          viewSwitch={viewSwitch}
        />
      </SafeAreaView>
    );

  const active = activeChoices(choice);
  const chipName = (chip: FilterChip): string => {
    if (chip.group === "favorites") return tFilters("favorites");
    if (chip.group === "types") return tTypes(chip.value as CellarItem["type"]);
    if (chip.group === "countries") return country(chip.value) ?? chip.value;
    if (chip.group === "phases")
      return chip.value === "unknown"
        ? tCellar("ripeness.unknown")
        : tDrink(`phase.${chip.value as Exclude<DrinkPhase, "unknown">}`);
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

      {/* Above the list, not in its header: an old list and a failed heart are seen however far it scrolled. */}
      {staleAt === "above" ? <View style={styles.above}>{staleNote}</View> : null}
      {favorite.state.status === "failed" && wish ? (
        <View style={styles.above}>
          <Notice
            action={{
              label: tCommon("retry"),
              onPress: () => toggleFavorite(wish.wineId, wish.on),
            }}
            message={errorMessage(favorite.state.error)}
            note={favorite.state.uncertain ? tCellar("save.uncertain") : null}
          />
        </View>
      ) : null}

      <FlatList
        contentContainerStyle={styles.list}
        data={lines}
        initialNumToRender={counts.initial}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        // One list for both views (grid.ts, linesOf): the header and its switch stay as they are when it changes.
        keyExtractor={(line) => line.key}
        // The switch and the chips scroll away with the wines, so that a small phone shows more than one row of
        // cards; the search field, a stale note and a failed heart stay above the list.
        ListHeaderComponent={
          <View style={styles.listHeader}>
            {staleAt === "header" ? staleNote : null}
            <View style={styles.viewRow}>{viewSwitch}</View>
            {failed3d ? (
              <View style={styles.viewRow}>
                <Notice
                  action={{ label: tCommon("close"), onPress: () => setFailed3d(false) }}
                  message={t3d("failed")}
                  tone="info"
                />
              </View>
            ) : null}

            {strips.types.length > 1 ? (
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
                {strips.types.map((facet) => (
                  <Chip
                    count={facet.count}
                    disabled={facet.count === 0 && !choice.filters.types.includes(facet.value)}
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

            {strips.phases.length > 1 || strips.favorites !== null ? (
              <RipenessStrip
                chosen={choice.filters.phases}
                favorites={
                  strips.favorites === null
                    ? null
                    : {
                        count: strips.favorites,
                        on: choice.filters.favoritesOnly,
                        onToggle: () =>
                          setChoice((c) => ({
                            ...c,
                            filters: { ...c.filters, favoritesOnly: !c.filters.favoritesOnly },
                          })),
                      }
                }
                onClear={() => setChoice((c) => ({ ...c, filters: { ...c.filters, phases: [] } }))}
                onToggle={(phase) =>
                  setChoice((c) => ({
                    ...c,
                    filters: { ...c.filters, phases: toggle(c.filters.phases, phase) },
                  }))
                }
                phases={strips.phases}
              />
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

            {/* Only when so much was written that it is so, and only to who searches. */}
            {cellar.data.notesCut && query.trim() !== "" ? (
              <Text tone="ink2" variant="small">
                {t("notesCut")}
              </Text>
            ) : null}

            {/* Without a known value the whole cellar's count is under the title already. */}
            {items.length > 0 && (shown.amount || narrowed) ? <ShownLine words={shown} /> : null}
          </View>
        }
        ListEmptyComponent={
          narrowed ? (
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
        renderItem={({ item: line }) =>
          view === "grid" ? (
            <View style={styles.columns}>
              {line.items.map((item) => {
                const heart = heartOf(item, wish, favorite.state.status);
                return (
                  <WineCard
                    accessToken={accessToken}
                    base={runtime.config.apiBaseUrl}
                    favoriteBusy={heart.busy}
                    favoriteOn={heart.on}
                    item={item}
                    key={item.vintageId}
                    locale={locale}
                    onOpen={openWine}
                    onToggleFavorite={onToggleFavorite}
                    pictureHeight={pictureHeight}
                    reduced={reduced}
                    width={cardWidth}
                    worth={byWorth ? worthWords(tAny, item.worth, { currency, locale }) : null}
                  />
                );
              })}
            </View>
          ) : (
            <WineRow
              accessToken={accessToken}
              base={runtime.config.apiBaseUrl}
              favoriteBusy={heartOf(line.items[0]!, wish, favorite.state.status).busy}
              favoriteOn={heartOf(line.items[0]!, wish, favorite.state.status).on}
              item={line.items[0]!}
              locale={locale}
              onOpen={openWine}
              onToggleFavorite={onToggleFavorite}
              reduced={reduced}
              worth={byWorth ? worthWords(tAny, line.items[0]!.worth, { currency, locale }) : null}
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
  viewRow: { paddingHorizontal: spacing.gutter, paddingBottom: space.sm },
  columns: { flexDirection: "row", gap: space.lg },
  above: { paddingHorizontal: spacing.gutter, paddingBottom: space.sm },
  list: {
    flexGrow: 1,
    paddingHorizontal: spacing.gutter,
    paddingTop: space.sm,
    paddingBottom: space.xl,
  },
}));
