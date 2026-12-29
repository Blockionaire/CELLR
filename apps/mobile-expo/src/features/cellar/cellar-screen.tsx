import { countryName, NO_FILTERS, sortFor, type CellarItem, type DrinkPhase } from "@cellr/domain";
import { useQuery } from "@tanstack/react-query";
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import {
  memo,
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";
import {
  AccessibilityInfo,
  Animated,
  Pressable,
  RefreshControl,
  ScrollView,
  useWindowDimensions,
  View,
  type HostInstance,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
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
import { MIN_TOUCH, radii, space, spacing } from "../../ui/tokens";
import { ADD_ROOM, ADD_TOP } from "./add-ways";
import { UnderPlus, WithAdd } from "./add-wines";
import { Cellar3DPage } from "./cellar-3d";
import { CellarRacksPage } from "./cellar-racks";
import { CellarTiles } from "./cellar-tiles";
import { FilterSheet } from "./filter-sheet";
import { looked } from "./last-look";
import { choiceOfLink } from "./link";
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
import { useAnnounce, useAnnounceSettled } from "../../ui/announce";
import { useReducedMotion } from "../../ui/motion";
import { useScreenReader } from "../../ui/screen-reader";
import { LoadFailed, Notice, StaleNote, useOffline } from "../../ui/states";
import { heartOf, heartTaps, type HeartWish } from "./favorite";
import { Arrive, Glide, Ground } from "./glide";
import {
  COLUMN_GAP,
  gridLayout,
  ONE_COLUMN_SCALE,
  noteAt,
  pageParts,
  renderCounts,
  RISE_UP_TO,
  staleNoteAt,
  startView,
  type CellarView,
  type PagePart,
} from "./grid";
import { SearchBar } from "./search-bar";
import { SwipeFavorite } from "./swipe-favorite";
import { hintFor, WORDS_AFTER } from "./swipe-hint";
import { useWrite } from "./hooks";
import { feel } from "../places/feel";
import { useText } from "../places/hooks";
import { useErrorText } from "./parts";
import { shownWords, worthWords } from "./shown";
import { RipenessStrip, ShownLine } from "./shown-line";
import { WineCard, WineRow } from "./wine-card";

/** The search bar sticks: the first part after the page's title, which counts as the list's own first. */
const STICKS = [1];
/** The first showing is over: a wine drawn after this (scrolled to, in a large cellar) is simply there. */
const ARRIVED_MS = 1000;

/**
 * THE CELLAR (WP4): `GET /api/v1/cellar` for the active household, searched, filtered and sorted on the phone with
 * the domain's rules (list.ts), as the web's cellar does. One list draws the whole page, as the web scrolls it: the
 * title, the tiles (wishlist, my taste, Insights) and the switch go up, the search sticks and frosts, and the wines go under it; they
 * rise in at first and glide to their new places after (grid.ts, glide.tsx). Pull down to refresh. The search, the
 * filters and the order live in this screen's state, under the person and the household (`scope`): a household switch
 * or a sign-out takes them away with everything else.
 */
export function CellarScreen() {
  const context = useCellarContext();
  if (!context) return null; // the guard is about to take this screen away
  return (
    <WithAdd key={context.scope}>
      {(openAdd) => <CellarList context={context} onAdd={openAdd} />}
    </WithAdd>
  );
}

function CellarList({ context, onAdd }: { context: CellarContext; onAdd: () => void }) {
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
  const { width: screenWidth, height: screenHeight, fontScale } = useWindowDimensions();
  // The web's first view, the grid (the list from the largest text sizes on); the list for those who like to see more
  // at once. Kept while the tab lives.
  // Or the cellar in 3D (cellar-3d.tsx): never the first view, and the list again when its graphics will not start.
  // Or the places as racks, each a leaning floor plan (cellar-racks.tsx).
  const [chosenView, setChosenView] = useState<CellarView | "3d" | "racks">(() =>
    startView(fontScale),
  );
  const [failed3d, setFailed3d] = useState(false);
  const [scrolled] = useState(() => new Animated.Value(0));
  const view: CellarView = chosenView === "3d" || chosenView === "racks" ? "grid" : chosenView;
  const choose = (next: CellarView | "3d" | "racks") => {
    setFailed3d(false);
    // "Where is it?" on a wine's page opens the way the places were last looked at (last-look.ts)
    if (next === "racks" || next === "3d") looked(next);
    setChosenView(next);
  };
  // A favourite of the taste profile opens its wines here (link.ts): taken once, then out of the address, so that the
  // search is the person's own again and the same favourite can ask another time.
  const { find, kind } = useLocalSearchParams<{ find?: string; kind?: string }>();
  const asked = find || kind ? `${kind ?? ""}:${find ?? ""}` : null;
  const [taken, setTaken] = useState<string | null>(null);
  if (asked !== taken) {
    setTaken(asked);
    const wanted = choiceOfLink({ find, kind });
    if (wanted) {
      setChoice(wanted);
      // the racks and 3D show places, not what was found
      setChosenView(view);
    }
  }
  useEffect(() => {
    if (asked !== null) router.setParams({ find: undefined, kind: undefined });
  }, [asked, router]);
  const { columns, cardWidth, pictureHeight } = gridLayout(screenWidth, fontScale);
  const counts = renderCounts(view, columns);
  const staleAt = staleNoteAt(Boolean(cellar.error), offline, fontScale);
  const staleNote = cellar.error ? (
    <StaleNote message={errorMessage(cellar.error)} stale={tCellar("stale")} />
  ) : null;
  const [pulling, setPulling] = useState(false);
  const onScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrolled } } }], {
        useNativeDriver: true,
      }),
    [scrolled],
  );
  /** The height of the page's title, in every view. */
  const [titleHeight, setTitleHeight] = useState<number | null>(null);
  /** The height of what scrolls away above the search: where that sticks. */
  const [rest, setRest] = useState<number | null>(null);
  const [tall, setTall] = useState(0);
  /** The page's first part: the wall's place is counted from it (glide.tsx). */
  const start = useRef<HostInstance>(null);
  // Typing stays quick with hundreds of wines: the list follows the field a moment later when it must.
  const query = useDeferredValue(chosen.query);

  const country = useCallback((code: string | null) => countryName(code, locale), [locale]);
  const all = cellar.data?.items;
  // The ripeness of each vintage, for the racks' "Ready now" (cellar-racks.tsx).
  const phases = useMemo(
    () => new Map((all ?? []).map((item) => [item.vintageId, item.drink.phase])),
    [all],
  );
  const phaseOf = useCallback((vintageId: string) => phases.get(vintageId), [phases]);
  // An answer that says no worth cannot be ordered by it: the list, its chip and the count then say "recent".
  const sort = sortFor(all ?? [], chosen.sort);
  const choice = useMemo<ListChoice>(() => ({ ...chosen, sort }), [chosen, sort]);
  const grapeNames = cellar.data?.grapeNames;
  const index = useMemo(
    () => searchIndex(all ?? [], country, grapeNames),
    [all, country, grapeNames],
  );
  // On what it reads and nothing else: a key typed changes `choice` at once, and must not search twice.
  const { filters } = chosen;
  const items = useMemo(
    () => visibleItems(all ?? [], index, { query, filters, sort }),
    [all, index, query, filters, sort],
  );
  const total = all?.length ?? 0;
  // The list and the grid are one page; the racks, 3D and an empty cellar each another, which begins at its top: neither
  // the strip under the plus nor the search may think it is scrolled still.
  const page =
    total === 0 ? "empty" : chosenView === "3d" || chosenView === "racks" ? chosenView : "list";
  useLayoutEffect(() => scrolled.setValue(0), [page, scrolled]);
  const parts = useMemo(
    () => pageParts(items, total, view, columns),
    [items, total, view, columns],
  );
  const here = total > 0;
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    if (!here) return;
    const over = setTimeout(() => setArrived(true), ARRIVED_MS);
    return () => clearTimeout(over);
  }, [here]);
  const strips = useMemo(
    () => stripsOf(all ?? [], index, { query, filters }),
    [all, index, query, filters],
  );
  const chips = filterChips(choice.filters);
  // Whether these wines are a selection: by the search they were found with, which may be a moment behind the field.
  const narrowed = isNarrowed({ query, filters, sort });
  const held = narrowed || isNarrowed(choice);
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
        // at the largest text the notice is at the top of the page, perhaps out of sight
        else if (outcome.status === "failed") feel("no");
      });
  }, []);
  const onToggleFavorite = offline ? undefined : toggleFavorite;
  const failedAt = noteAt(fontScale);
  const failedHeart =
    favorite.state.status === "failed" && wish
      ? {
          message: errorMessage(favorite.state.error),
          note: favorite.state.uncertain ? tCellar("save.uncertain") : null,
        }
      : null;
  // The notice says itself when it is drawn; at the top of a list scrolled far down it is not.
  useAnnounce(
    failedHeart && failedAt === "header"
      ? [failedHeart.message, failedHeart.note].filter(Boolean).join(" ")
      : null,
  );

  // The same while only the search field changes: typing draws no card again.
  const status = favorite.state.status;

  // How anyone knows that a row can be swiped, once for each person (swipe-hint.ts).
  const { swipeHint } = runtime;
  const inView = useIsFocused();
  const screenReader = useScreenReader();
  const [hinted, setHinted] = useState(false);
  const [hintWords, setHintWords] = useState(false);
  const how = hintFor({
    list: chosenView === "list" && inView && !hinted,
    stars: !offline && items.length > 0,
    reduced,
    screenReader,
  });
  const takeHint = useCallback(() => {
    setHinted(true);
    return swipeHint.take();
  }, [swipeHint]);
  useEffect(() => {
    if (how !== "words") return;
    const late = setTimeout(() => void takeHint().then(setHintWords), WORDS_AFTER);
    return () => clearTimeout(late);
  }, [how, takeHint]);
  const hintOn = how === "row" ? items[0]!.vintageId : null;
  const base = runtime.config.apiBaseUrl;
  const cardOf = useCallback(
    (item: CellarItem): ReactElement => {
      const heart = heartOf(item, wish, status);
      const shared = {
        accessToken,
        base,
        favoriteBusy: heart.busy,
        favoriteOn: heart.on,
        item,
        locale,
        onOpen: openWine,
        onToggleFavorite,
        reduced,
        worth: byWorth ? worthWords(tAny, item.worth, { currency, locale }) : null,
      };
      if (view === "grid")
        return <WineCard {...shared} pictureHeight={pictureHeight} width={cardWidth} />;
      const swipes = onToggleFavorite && heartTaps(offline, status);
      return (
        <SwipeFavorite
          favorite={heart.on}
          hint={item.vintageId === hintOn ? takeHint : null}
          onSwipe={
            swipes
              ? (on) => {
                  void takeHint(); // found without it
                  onToggleFavorite(item.wineId, on);
                }
              : null
          }
          reduced={reduced}
        >
          <WineRow {...shared} />
        </SwipeFavorite>
      );
    },
    [
      accessToken,
      base,
      byWorth,
      cardWidth,
      currency,
      hintOn,
      locale,
      offline,
      onToggleFavorite,
      openWine,
      pictureHeight,
      reduced,
      status,
      tAny,
      takeHint,
      view,
      wish,
    ],
  );

  // An empty cellar has its own three buttons to add with, and no plus: the header needs no room for one.
  const plus = cellar.data?.items.length !== 0;
  const header = (
    <View
      onLayout={(e) => setTitleHeight(e.nativeEvent.layout.height)}
      style={[styles.header, plus ? styles.besidePlus : null]}
    >
      <View style={styles.headerText}>
        {householdName ? (
          <Eyebrow numberOfLines={fontScale >= ONE_COLUMN_SCALE ? 0 : 1}>{householdName}</Eyebrow>
        ) : null}
        <Text variant="display">{t("title")}</Text>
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
          <View style={styles.top}>
            <CellarTiles />
          </View>
          <EmptyState
            action={
              <>
                <Button
                  needsConnection
                  icon="camera.viewfinder"
                  label={t("emptyScan")}
                  onPress={() => router.push("/scan")}
                />
                <Button
                  needsConnection
                  kind="quiet"
                  label={t("emptyAction")}
                  onPress={() => router.push("/add")}
                />
                <Button
                  needsConnection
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
    { value: "racks", label: t("viewRacks") },
    { value: "3d", label: t("view3d") },
  ] as const;
  // Four short words on one line on a phone (ui/segment-width.ts); two to a line at large type.
  const viewSwitch = (
    <Segmented
      label={t("viewLabel")}
      minOptionWidth={narrowSegmentMin(views.length, screenWidth - 2 * spacing.gutter, fontScale)}
      onChange={choose}
      options={views}
      value={chosenView}
    />
  );

  const under = { header: titleHeight, onAdd, scrolled, title: t("title") };

  if (chosenView === "racks")
    return (
      <SafeAreaView edges={["top"]} style={styles.screen}>
        <UnderPlus {...under}>
          <CellarRacksPage
            header={header}
            phaseOf={phaseOf}
            phasesKnown={all !== undefined}
            refreshControl={refreshControl}
            scrolled={scrolled}
            viewSwitch={viewSwitch}
          />
        </UnderPlus>
      </SafeAreaView>
    );

  if (chosenView === "3d")
    return (
      <SafeAreaView edges={["top"]} style={styles.screen}>
        <UnderPlus {...under}>
          <Cellar3DPage
            header={header}
            pictures={{ base: runtime.config.apiBaseUrl, token: accessToken, files: runtime.files }}
            onFailed={() => {
              looked("racks");
              setChosenView("list");
              setFailed3d(true);
            }}
            refreshControl={refreshControl}
            scrolled={scrolled}
            viewSwitch={viewSwitch}
          />
        </UnderPlus>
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

  /** What scrolls away above the search. */
  const top = (
    <View collapsable={false} onLayout={(e) => setRest(e.nativeEvent.layout.height)} ref={start}>
      {header}
      <View style={styles.top}>
        <Text tone="ink2" variant="small">
          {t("summary", {
            bottles: cellar.data.bottleCount,
            wines: cellar.data.items.length,
          })}
        </Text>
        <CellarTiles />
        {/* The full width: it has room for the web's four ways to see a cellar. */}
        {viewSwitch}
        {failed3d ? (
          <Notice
            action={{ label: tCommon("close"), onPress: () => setFailed3d(false) }}
            message={t3d("failed")}
            tone="info"
          />
        ) : null}
      </View>
    </View>
  );

  const failedNotice =
    failedHeart && wish ? (
      <Notice
        action={{
          label: tCommon("retry"),
          onPress: () => toggleFavorite(wish.wineId, wish.on),
          needsConnection: true,
        }}
        message={failedHeart.message}
        note={failedHeart.note}
      />
    ) : null;

  const bar = (
    <SearchBar
      active={active}
      onFilters={() => setSheet(true)}
      onQuery={(text) => setChoice((c) => ({ ...c, query: text }))}
      query={choice.query}
      rest={rest}
      scrolled={scrolled}
    >
      {staleAt === "above" ? staleNote : null}
      {failedAt === "above" ? failedNotice : null}
    </SearchBar>
  );

  const choices = (
    <View style={styles.choices}>
      {staleAt === "header" ? <View style={styles.gutter}>{staleNote}</View> : null}
      {failedAt === "header" && failedNotice ? (
        <View style={styles.gutter}>{failedNotice}</View>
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
                onPress={() => setChoice((c) => ({ ...c, filters: withoutChip(c.filters, chip) }))}
                role="remove"
                selected
              />
            );
          })}
        </View>
      ) : null}

      {/* Only when so much was written that it is so, and only to who searches. */}
      {cellar.data.notesCut && query.trim() !== "" ? (
        <Text style={styles.gutter} tone="ink2" variant="small">
          {t("notesCut")}
        </Text>
      ) : null}

      {hintWords && view === "list" ? (
        <View style={styles.gutter}>
          <Notice
            action={{ label: tCommon("close"), onPress: () => setHintWords(false) }}
            message={tCellar("swipeHint")}
            tone="info"
          />
        </View>
      ) : null}

      {/* Without a known value the whole cellar's count is in the strip above already. */}
      {items.length > 0 && (shown.amount || narrowed) ? <ShownLine words={shown} /> : null}
    </View>
  );

  const none = narrowed ? (
    <EmptyState
      action={
        <>
          <Button
            kind="secondary"
            label={t("clearSearch")}
            onPress={() => setChoice((c) => ({ ...c, query: "", filters: NO_FILTERS }))}
          />
          {query.trim() ? (
            // what was looked for goes along: it is searched in the catalogue, or is the new wine's name
            <Button
              needsConnection
              accessibilityHint={tAny("mobile.add.byHandHint")}
              kind="quiet"
              label={tCellar("addSearched", { query: query.trim() })}
              onPress={() => router.push({ pathname: "/add", params: { name: query.trim() } })}
            />
          ) : null}
        </>
      }
      body={t("noMatchBody")}
      illustration={false}
      title={t("noMatchTitle")}
    />
  ) : null;

  const partOf = (part: PagePart<CellarItem>): ReactElement | null => {
    if (part.kind === "bar") return bar;
    if (part.kind === "choices") return choices;
    if (part.kind === "none") return none;
    if (part.kind === "wall")
      return (
        <Ground
          frame={`${screenWidth}:${fontScale}`}
          key={part.key}
          reach={screenHeight}
          reduced={reduced}
          top={start}
        >
          <Wall
            cardOf={cardOf}
            first={counts.initial * (view === "grid" ? columns : 1)}
            grid={view === "grid"}
            items={part.items}
            reach={screenHeight}
            reduced={reduced}
          />
        </Ground>
      );
    return (
      <Arrive rise={arrived || part.at >= RISE_UP_TO ? null : part.at}>
        <View style={view === "grid" ? styles.columns : null}>
          {part.items.map((item) => (
            <View key={item.vintageId}>{cardOf(item)}</View>
          ))}
        </View>
      </Arrive>
    );
  };

  return (
    <GestureHandlerRootView style={styles.screen}>
      <SafeAreaView edges={["top"]} style={styles.screen}>
        <UnderPlus {...under} search={rest}>
          <Animated.FlatList
            contentContainerStyle={[
              styles.list,
              // a search that leaves two wines must not pull the bar down from under the finger that types in it, nor may
              // clearing it before all the wines are back
              held && rest !== null ? { minHeight: tall + rest } : null,
            ]}
            data={parts}
            initialNumToRender={counts.initial + 2}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            // One list for the whole page and both views (grid.ts, pageParts): the switch VoiceOver is on stays as it is
            // when the view changes, and the search keeps its keyboard while the wines under it change.
            keyExtractor={(part) => part.key}
            ListHeaderComponent={top}
            maxToRenderPerBatch={counts.batch}
            onLayout={(e) => setTall(e.nativeEvent.layout.height)}
            onScroll={onScroll}
            refreshControl={refreshControl}
            renderItem={({ item: part }) => partOf(part)}
            scrollEventThrottle={16}
            stickyHeaderIndices={STICKS}
            windowSize={7}
          />
        </UnderPlus>
      </SafeAreaView>

      <FilterSheet
        choice={choice}
        items={all ?? []}
        matches={items.length}
        onChange={setChoice}
        onClose={() => setSheet(false)}
        open={sheet}
      />
    </GestureHandlerRootView>
  );
}

/**
 * Every wine of a small cellar under one parent, so that each can glide to its new place. The first screen's wines
 * are drawn at once and rise in; the rest follow a moment later, without holding up a tap or the first picture.
 */
const Wall = memo(function Wall({
  items,
  cardOf,
  first,
  grid,
  reach,
  reduced,
}: {
  items: readonly CellarItem[];
  cardOf: (item: CellarItem) => ReactElement;
  first: number;
  grid: boolean;
  reach: number;
  reduced: boolean;
}) {
  const styles = useStyles();
  const [whole, setWhole] = useState(false);
  useEffect(() => startTransition(() => setWhole(true)), []);
  const arrangement = useMemo(() => items.map((item) => item.vintageId).join("|"), [items]);
  return (
    <View style={grid ? styles.wall : null}>
      {(whole ? items : items.slice(0, first)).map((item, i) => (
        <Glide
          arrangement={arrangement}
          key={item.vintageId}
          reach={reach}
          reduced={reduced}
          rise={i < RISE_UP_TO ? i : null}
        >
          {cardOf(item)}
        </Glide>
      ))}
    </View>
  );
});

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: space.lg,
    paddingHorizontal: spacing.gutter,
    paddingTop: space.lg,
    paddingBottom: space.md,
  },
  // the plus stands over the page's corner (add-wines.tsx)
  besidePlus: { paddingRight: spacing.gutter + ADD_ROOM },
  headerText: { flex: 1, gap: space.xxs },
  // in line with the plus, above the title's own first line
  round: {
    marginTop: ADD_TOP - space.lg,
    minWidth: MIN_TOUCH,
    minHeight: MIN_TOUCH,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
  },
  centered: { flex: 1, justifyContent: "center", padding: spacing.gutter },
  emptyPage: { flexGrow: 1 },
  top: { gap: space.md, paddingHorizontal: spacing.gutter, paddingBottom: space.xs },
  gutter: { paddingHorizontal: spacing.gutter, paddingBottom: space.sm },
  choices: { paddingBottom: space.md },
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
  // the cards keep the page's gutter; a row of the list goes edge to edge, for its swipe (wine-card.tsx)
  columns: { flexDirection: "row", gap: COLUMN_GAP, paddingHorizontal: spacing.gutter },
  wall: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: COLUMN_GAP,
    paddingHorizontal: spacing.gutter,
  },
  list: { flexGrow: 1, paddingBottom: space.xl },
}));
