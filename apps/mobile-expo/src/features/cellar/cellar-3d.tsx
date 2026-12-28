import type { RackView } from "@cellr/domain";
import { useRouter } from "expo-router";
import {
  cloneElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  Animated,
  Pressable,
  ScrollView,
  View,
  type RefreshControlProps,
  type ScrollViewInstance,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { Button } from "../../ui/button";
import { Chip } from "../../ui/chip";
import { EmptyState } from "../../ui/empty-state";
import { Icon } from "../../ui/icon";
import { Loading } from "../../ui/loading";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, space, spacing } from "../../ui/tokens";
import type { PhaseOf } from "../places/floor-model";
import {
  usePlacesScope,
  useRacks,
  useSmartPlaces,
  useTemplatesWait,
  useText,
  type PlacesScope,
} from "../places/hooks";
import { useFillSpot } from "../places/fill-spot-sheet";
import { byPlace, coolerOf } from "../places/templates";
import { Rack3D } from "../places/rack3d/lazy-3d";
import type { Pictures } from "../places/rack3d/rack-3d-view";
import { becameReady, glowingBottles, greetingOf, notYetReady } from "../places/rack3d/ready";
import { createVisit, type Ripening } from "../places/rack3d/ripening";
import { cardScroll } from "../places/rack3d/view-layout";
import { LoadFailed } from "../places/states";
import { STRIP } from "./add-ways";

/** How many bottles of one vintage the places hold, placed or not: the card's "In your cellar". */
export function bottlesOfVintage(view: RackView, vintageId: string): number {
  let n = view.unplaced.filter((b) => b.vintageId === vintageId).length;
  for (const unit of view.units) n += unit.bottles.filter((b) => b.vintageId === vintageId).length;
  return n;
}

/**
 * THE CELLAR IN 3D, the fourth way to see the cellar, as on the website: the places as chips (the rack, the shelving,
 * the wall rack, the wine fridge), how full the chosen one is, the place itself in 3D
 * (places/rack3d), and a way to put a bottle in it. Read from the same places as the Places tab; pulling the page
 * down reads the cellar and the places again.
 *
 * The page is a root of its own for the gesture handler (as places/drag-page.tsx): the 3D view's turn, pinch and tap
 * are gesture-handler gestures, which do nothing (and throw in Expo Go) without one above them.
 */
export function Cellar3DPage(props: {
  viewSwitch: ReactNode;
  header: ReactNode;
  refreshControl: ReactElement<RefreshControlProps>;
  /** How far the page is scrolled, for the strip over it (add-wines.tsx). */
  scrolled: Animated.Value;
  onFailed: () => void;
  /** Where the label photos come from, and the token they are fetched with. */
  pictures: Pictures;
  /** Each wine's ripeness, as the cellar's list reads it, and whether that list is there yet. */
  phaseOf: PhaseOf;
  phasesKnown: boolean;
  /** Which wines were not yet ready at the last visit (ripening.ts). */
  ripening: Ripening;
}) {
  const scope = usePlacesScope();
  if (!scope) return null;
  return <Page {...props} key={scope.key} scope={scope} />;
}

function Page({
  scope,
  viewSwitch,
  header,
  refreshControl,
  scrolled,
  onFailed,
  pictures,
  phaseOf,
  phasesKnown,
  ripening,
}: {
  scope: PlacesScope;
  viewSwitch: ReactNode;
  header: ReactNode;
  refreshControl: ReactElement<RefreshControlProps>;
  /** How far the page is scrolled, for the strip over it (add-wines.tsx). */
  scrolled: Animated.Value;
  onFailed: () => void;
  pictures: Pictures;
  phaseOf: PhaseOf;
  phasesKnown: boolean;
  ripening: Ripening;
}) {
  const t = useText();
  const styles = useStyles();
  const router = useRouter();
  const racks = useRacks(scope);
  // an empty spot's ghost bottle, tapped: the same sheet as in the Racks view (fill-spot-sheet.tsx); none offline
  // quiet: the bottle that lands clicks as it settles in the 3D view (slide-model.ts), not the sheet as well
  const { fill, sheet, asking } = useFillSpot(scope, { quiet: true });
  // what each place is built as on the website (a dual-zone cooler...); without it, each is drawn as its kind
  const smart = useSmartPlaces(scope);
  // the first time, a short wait for it, so that a cooler is not drawn first as a plain fridge (hooks.ts)
  const waiting = useTemplatesWait(smart);
  const [chosen, setChosen] = useState<string | null>(null);
  // a finger on the 3D view holds the page still
  const [touching, setTouching] = useState(false);
  const [pulling, setPulling] = useState(false);
  const page = useRef<ScrollViewInstance>(null);
  /** Where the page is scrolled, how tall it is, and where the 3D view begins in it. */
  const where = useRef({ offset: 0, viewport: 0, body: 0, view: 0 });
  const refresh = cloneElement(refreshControl, {
    onRefresh: () => {
      refreshControl.props.onRefresh?.();
      setPulling(true);
      void Promise.all([racks.refetch(), smart.refetch()]).finally(() => setPulling(false));
    },
    refreshing: refreshControl.props.refreshing || pulling,
  });
  const onScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrolled } } }], {
        useNativeDriver: true,
      }),
    [scrolled],
  );
  useEffect(() => {
    const id = scrolled.addListener(({ value }) => {
      where.current.offset = value;
    });
    return () => scrolled.removeListener(id);
  }, [scrolled]);
  /** The card of the bottle just taken out comes into view (view-layout.ts, cardScroll), clear of the strip on top. */
  const showCard = (card: { y: number; height: number }) => {
    const w = where.current;
    const top = w.body + w.view + card.y;
    const y = cardScroll(top, card.height, w.offset + STRIP, w.viewport - STRIP);
    if (y !== null) page.current?.scrollTo({ y: Math.max(0, y - STRIP), animated: true });
  };
  const view = racks.data;
  const units = view?.units ?? [];
  const unit = units.find((u) => u.id === chosen) ?? units[0] ?? null;
  // One visit, once the places and every wine's ripeness are there (ready.ts): which wines became ready since the
  // last one, greeted once and glowing for this visit, and which are not ready yet, kept for the next.
  const [visit] = useState(createVisit);
  const came = useSyncExternalStore(visit.subscribe, visit.current);
  useEffect(() => {
    if (view && phasesKnown)
      visit.begin(() =>
        becameReady(
          view.units,
          phaseOf,
          ripening.visit(scope.key, notYetReady(view.units, phaseOf)),
        ),
      );
  }, [visit, view, phasesKnown, phaseOf, ripening, scope.key]);
  const [greeted, setGreeted] = useState(false);
  const newly = useMemo(() => new Set(came ?? []), [came]);
  const glow = useMemo(
    () => (unit ? glowingBottles(unit, phaseOf, newly) : new Set<string>()),
    [unit, phaseOf, newly],
  );
  const greeting = came && !greeted && view ? greetingOf(view.units, came) : null;
  const openGreeted = (vintageId: string) => {
    setGreeted(true);
    router.push({ pathname: "/wine/[vintageId]", params: { vintageId } });
  };
  // the same cooler for as long as the place and the website's answer stay the same: the 3D scene is built from it
  const templates = useMemo(() => byPlace(smart.data), [smart.data]);
  const cooler = useMemo(() => (unit ? coolerOf(unit, templates) : null), [unit, templates]);
  /** Put a bottle in this place: its own page, where a free spot is chosen. */
  const placeHere = () => {
    if (unit) router.push({ pathname: "/places/[id]", params: { id: unit.id } });
  };

  let body: ReactNode;
  if (!view || (waiting && !racks.error))
    body = racks.error ? (
      <LoadFailed
        error={racks.error}
        onRetry={() => void racks.refetch()}
        retrying={racks.isFetching}
        t={t}
      />
    ) : (
      <Loading label={t("cellar3d.loading")} shape="rack" />
    );
  else if (!unit)
    body = (
      <EmptyState
        action={
          <Button
            needsConnection
            label={t("mobile.places.new.title")}
            onPress={() => router.push("/places/new")}
          />
        }
        body={t("mobile.places.rack3d.noPlaces")}
        illustration={false}
        title={t("cellar3d.emptyTitle")}
      />
    );
  else
    body = (
      <>
        <ScrollView
          accessibilityLabel={t("mobile.places.rack3d.places")}
          contentContainerStyle={styles.chips}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipStrip}
        >
          {units.map((u) => (
            <Chip
              key={u.id}
              label={u.label}
              onPress={() => setChosen(u.id)}
              role="radio"
              selected={u.id === unit.id}
            />
          ))}
        </ScrollView>
        {greeting ? (
          <Pressable
            accessibilityHint={t("mobile.places.rack3d.readyHint")}
            accessibilityRole="button"
            onPress={() => openGreeted(greeting.vintageId)}
            style={({ pressed }) => [styles.greeting, pressed ? styles.pressed : null]}
          >
            <View style={styles.glowDot} />
            <Text style={styles.greetingText} variant="small">
              <Text variant="small" weight="semibold">
                {t("cellarFilters.drinkOptions.ready")}:{" "}
              </Text>
              {greeting.more > 0
                ? t("mobile.places.rack3d.readyMore", { wine: greeting.wine, count: greeting.more })
                : greeting.wine}
            </Text>
            <Icon color="ink2" name="chevron.right" size={16} />
          </Pressable>
        ) : null}
        {/* adding a bottle is the plus over the page (add-wines.tsx) */}
        <Text tone="ink2" variant="small">
          {t(`storageKinds.${unit.kind}`)} ·{" "}
          {t("racks.unitMeta", { used: unit.used, capacity: unit.capacity, free: unit.free })}
        </Text>
        <View
          onLayout={(e) => {
            where.current.view = e.nativeEvent.layout.y;
          }}
        >
          <Rack3D
            key={unit.id}
            loading={t("cellar3d.loading")}
            ofVintage={(vintageId) => bottlesOfVintage(view, vintageId)}
            onDetails={(bottle) =>
              router.push({
                pathname: "/wine/[vintageId]",
                params: { vintageId: bottle.vintageId },
              })
            }
            onFailed={onFailed}
            pictures={pictures}
            onMove={(bottle) =>
              router.push({ pathname: "/places/move", params: { bottle: bottle.bottleId } })
            }
            onCard={showCard}
            onPlace={unit.free > 0 ? placeHere : undefined}
            onFill={fill ? (spot) => fill(unit.id, { ...spot, bottle: null }) : undefined}
            asking={asking?.unitId === unit.id ? asking : null}
            glow={glow}
            onTouching={setTouching}
            t={t}
            cooler={cooler}
            unit={unit}
          />
        </View>
        {/* an empty place says it in the picture, with this button there (rack-3d-view.tsx) */}
        {unit.free > 0 && unit.bottles.length > 0 ? (
          <View style={styles.place}>
            <Button
              needsConnection
              kind="quiet"
              label={t("placement.placeHere")}
              onPress={placeHere}
            />
          </View>
        ) : null}
      </>
    );

  return (
    <GestureHandlerRootView style={styles.fill}>
      <Animated.ScrollView
        contentContainerStyle={styles.page}
        onLayout={(e) => {
          where.current.viewport = e.nativeEvent.layout.height;
        }}
        onScroll={onScroll}
        ref={page}
        refreshControl={refresh}
        scrollEnabled={!touching}
        scrollEventThrottle={16}
      >
        {header}
        <View
          onLayout={(e) => {
            where.current.body = e.nativeEvent.layout.y;
          }}
          style={styles.body}
        >
          {viewSwitch}
          {body}
        </View>
      </Animated.ScrollView>
      {sheet}
    </GestureHandlerRootView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  greeting: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radii.control,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  greetingText: { flex: 1 },
  // the glow's own gold (rack3d/three-scene.ts, GLOW)
  glowDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#e9b955" },
  pressed: { opacity: 0.7 },
  page: { paddingBottom: space.xl },
  // the header has the screen's gutter of its own
  body: { paddingHorizontal: spacing.gutter, paddingTop: space.sm, gap: space.md },
  chipStrip: { flexGrow: 0, marginHorizontal: -spacing.gutter },
  chips: { gap: space.sm, paddingHorizontal: spacing.gutter },
  fill: { flex: 1 },
  place: { alignItems: "flex-start" },
}));
