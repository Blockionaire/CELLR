import type { PlacedBottle, RackView, VintageDetail } from "@cellr/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  RefreshControl,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { racksKey, wineKey } from "../../api/keys";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Chip, ChipGroup } from "../../ui/chip";
import { Segmented } from "../../ui/choice";
import { Loading } from "../../ui/loading";
import { useReducedMotion } from "../../ui/motion";
import { useOpenOnce } from "../../ui/open-once";
import { Press } from "../../ui/press";
import { Screen } from "../../ui/screen";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, space, spacing } from "../../ui/tokens";
import { useReadOnly } from "../../ui/use-connection";
import type { TheseBottles } from "../places/floor-model";
import { FloorPlan } from "../places/floor-plan";
import { RING } from "../places/front-model";
import {
  usePlacesScope,
  useRacks,
  useScreenReader,
  useSmartPlaces,
  useTemplatesWait,
  useText,
  type PlacesScope,
} from "../places/hooks";
import { wineLine } from "../places/model";
import { Rack3D } from "../places/rack3d/lazy-3d";
import { cardScroll } from "../places/rack3d/view-layout";
import { LoadFailed, StaleNote } from "../places/states";
import { byPlace, coolerOf } from "../places/templates";
import { bottlesOfVintage } from "./cellar-3d";
import { useAccessToken, useCellarContext, type CellarContext } from "./hooks";
import { lastLook, looked, type PlaceLook } from "./last-look";
import { litBottles, pageIsBehind, winePlaces, type WinePlace } from "./wine-places";

/** Ripeness plays no part here: these very bottles are lit. */
const noPhase = () => undefined;

/**
 * WHERE IS IT? From a wine's page: each place that holds the wine, seen from the front as in the Cellar's racks view
 * (places/floor-plan.tsx), its bottles ringed in gold and the rest dimmed; or in 3D (places/rack3d), when that is how
 * the places were last looked at, with the same gold rings. Under each place its spots in words, so nothing is told by
 * light alone; a spot tapped there is lit by itself, and Move opens the one move screen. The bottle that was asked for
 * (`bottleId`) is lit alone at first, with its place on top. Read from the same places as the Places tab, so also from
 * the saved copy without a connection; then Move is off and says why. With VoiceOver a plan is one button to its place,
 * and 3D is not offered: the words say it all.
 */
export function WhereScreen({
  vintageId,
  bottleId,
}: {
  vintageId: string;
  bottleId: string | null;
}) {
  const scope = usePlacesScope();
  const context = useCellarContext();
  if (!scope || !context) return null;
  return (
    <Where
      asked={bottleId}
      context={context}
      key={`${scope.key}:${vintageId}`}
      scope={scope}
      vintageId={vintageId}
    />
  );
}

function Where({
  scope,
  context,
  vintageId,
  asked,
}: {
  scope: PlacesScope;
  context: CellarContext;
  vintageId: string;
  asked: string | null;
}) {
  const t = useText();
  const { colors } = useTheme();
  const racks = useRacks(scope);
  const [pulling, setPulling] = useState(false);
  usePageCaughtUp(scope, vintageId, racks.data, racks.isFetching);
  const refresh = () => {
    setPulling(true);
    void racks.refetch().finally(() => setPulling(false));
  };
  const smart = useSmartPlaces(scope);
  // the first time, a short wait for it, so that a cooler is not drawn first as a plain fridge (hooks.ts)
  const waiting = useTemplatesWait(smart);
  const templates = useMemo(() => byPlace(smart.data), [smart.data]);

  if (!racks.data || (waiting && !racks.error))
    return (
      <Screen edges={[]}>
        {racks.error ? (
          <LoadFailed
            error={racks.error}
            onRetry={() => void racks.refetch()}
            retrying={racks.isFetching}
            t={t}
          />
        ) : (
          <Loading label={t("vintage.whereLoading")} shape="rack" />
        )}
      </Screen>
    );
  return (
    <Shown
      asked={asked}
      context={context}
      refreshControl={
        <RefreshControl onRefresh={refresh} refreshing={pulling} tintColor={colors.accentFg} />
      }
      stale={racks.error}
      templates={templates}
      view={racks.data}
      vintageId={vintageId}
    />
  );
}

/** The wine's page under this one is fetched again when these places, read later, know its bottles somewhere else. */
function usePageCaughtUp(
  { userId, householdId }: PlacesScope,
  vintageId: string,
  view: RackView | undefined,
  fetching: boolean,
) {
  const client = useQueryClient();
  const readOnly = useReadOnly();
  useEffect(() => {
    if (!view || fetching || readOnly || householdId === null) return;
    const queryKey = wineKey(userId, householdId, vintageId);
    const page = client.getQueryState<VintageDetail>(queryKey);
    const read = client.getQueryState(racksKey(userId, householdId))?.dataUpdatedAt ?? 0;
    if (!page?.data || page.dataUpdatedAt >= read) return;
    if (pageIsBehind(page.data, winePlaces(view, vintageId)))
      void client.invalidateQueries({ queryKey, exact: true });
  }, [client, userId, householdId, vintageId, view, fetching, readOnly]);
}

function Shown({
  view,
  context,
  vintageId,
  asked,
  templates,
  stale,
  refreshControl,
}: {
  view: RackView;
  context: CellarContext;
  vintageId: string;
  asked: string | null;
  templates: ReturnType<typeof byPlace>;
  stale: unknown;
  refreshControl: React.ReactElement<React.ComponentProps<typeof RefreshControl>>;
}) {
  const t = useText();
  const styles = useStyles();
  const router = useRouter();
  // one for the whole screen: a second tap, also on another bottle, opens nothing over the first
  const openOnce = useOpenOnce();
  const to: Ways = {
    move: (bottleId) =>
      openOnce(() => router.push({ pathname: "/places/move", params: { bottle: bottleId } })),
    place: (id) => openOnce(() => router.push({ pathname: "/places/[id]", params: { id } })),
    wine: (other) =>
      openOnce(() =>
        // its own page is the one under this
        other === vintageId
          ? router.back()
          : router.push({ pathname: "/wine/[vintageId]", params: { vintageId: other } }),
      ),
  };
  const screenReader = useScreenReader();
  // the one bottle that is lit, chosen on the wine's page or here; null: every bottle of this wine
  const [only, setOnly] = useState(asked);
  const [chosen, setChosen] = useState<PlaceLook>(lastLook);
  const [failed3d, setFailed3d] = useState(false);
  const look = screenReader ? "racks" : chosen;
  const choose = (next: PlaceLook) => {
    setFailed3d(false);
    looked(next);
    setChosen(next);
  };
  // a finger on the 3D view holds the page still
  const [touching, setTouching] = useState(false);
  const page = useRef<ScrollViewInstance>(null);
  const at = useRef({ offset: 0, viewport: 0 });

  // the place asked for stays on top, whichever bottle is lit after it
  const found = useMemo(() => winePlaces(view, vintageId, asked), [view, vintageId, asked]);
  const lit = useMemo(() => litBottles(found, only), [found, only]);
  const { places, unplaced } = found;
  const first = places[0]?.bottles[0] ?? unplaced[0];
  const light = (bottleId: string) => setOnly((now) => (now === bottleId ? null : bottleId));

  return (
    <GestureHandlerRootView style={styles.fill}>
      <Screen
        edges={[]}
        refreshControl={refreshControl}
        scroller={{
          ref: page,
          scrollEnabled: !touching,
          scrollEventThrottle: 16,
          onLayout: (e: LayoutChangeEvent) => {
            at.current.viewport = e.nativeEvent.layout.height;
          },
          onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
            at.current.offset = e.nativeEvent.contentOffset.y;
          },
        }}
      >
        {first ? (
          <Text accessibilityRole="header" serif variant="title">
            {wineLine(first)}
          </Text>
        ) : null}
        {stale ? <StaleNote error={stale} t={t} /> : null}
        {places.length === 0 ? <Text tone="ink2">{t("vintage.whereNone")}</Text> : null}
        {places.length > 0 && !screenReader ? (
          <Segmented
            label={t("cellar.viewLabel")}
            onChange={choose}
            options={[
              { value: "racks", label: t("cellar.viewRacks") },
              { value: "3d", label: t("cellar.view3d") },
            ]}
            value={look}
          />
        ) : null}
        {failed3d ? <Notice message={t("mobile.cellar.where.failed3d")} tone="info" /> : null}
        {look === "3d" ? (
          <In3D
            context={context}
            light={light}
            lit={lit}
            onCard={(top, height) => {
              const { offset, viewport } = at.current;
              const y = cardScroll(top, height, offset, viewport);
              if (y !== null) page.current?.scrollTo({ y, animated: true });
            }}
            onFailed={() => {
              choose("racks");
              setFailed3d(true);
            }}
            onTouching={setTouching}
            places={places}
            templates={templates}
            to={to}
            view={view}
          />
        ) : (
          places.map((place) => (
            <FromTheFront
              key={place.unit.id}
              light={light}
              lit={lit}
              place={place}
              screenReader={screenReader}
              templates={templates}
              to={to}
            />
          ))
        )}
        {unplaced.length > 0 ? (
          <Card>
            <Text weight="medium">{t("vintage.whereUnplaced", { count: unplaced.length })}</Text>
            {unplaced.map((bottle) => (
              <SpotRow bottle={bottle} key={bottle.bottleId} onMove={to.move} />
            ))}
          </Card>
        ) : null}
      </Screen>
    </GestureHandlerRootView>
  );
}

/** Where this screen leads: each opens once per visit, however fast it is tapped (ui/open-once.ts). */
interface Ways {
  move: (bottleId: string) => void;
  place: (unitId: string) => void;
  wine: (vintageId: string) => void;
}

interface PlaceProps {
  to: Ways;
  lit: ReadonlySet<string>;
  light: (bottleId: string) => void;
  templates: ReturnType<typeof byPlace>;
}

/** A place as the racks view draws it, with the wine's bottles lit, and its spots in words. */
function FromTheFront({
  place,
  lit,
  light,
  templates,
  to,
  screenReader,
}: PlaceProps & { place: WinePlace; screenReader: boolean }) {
  const t = useText();
  const reduced = useReducedMotion();
  const { width } = useWindowDimensions();
  const { unit } = place;
  const cooler = useMemo(() => coolerOf(unit, templates), [unit, templates]);
  const highlight = useMemo<TheseBottles>(() => ({ kind: "bottles", ids: lit }), [lit]);
  return (
    <Card padding="sm">
      <PlaceTitle place={place} />
      <FloorPlan
        cooler={cooler}
        highlight={highlight}
        onBottle={(bottle) => to.wine(bottle.vintageId)}
        onHold={(bottle) => to.move(bottle.bottleId)}
        onOpen={() => to.place(unit.id)}
        phaseOf={noPhase}
        reduced={reduced}
        screenReader={screenReader}
        t={t}
        unit={unit}
        width={width - 2 * spacing.gutter - 2 * spacing.cardSm}
      />
      <Spots light={light} lit={lit} place={place} to={to} />
    </Card>
  );
}

/** One place at a time in 3D, the wine's others as chips, with the same words under it. */
function In3D({
  places,
  view,
  context,
  lit,
  light,
  templates,
  to,
  onCard,
  onFailed,
  onTouching,
}: PlaceProps & {
  places: readonly WinePlace[];
  view: RackView;
  context: CellarContext;
  /** The card of a bottle taken out: how far down the page it is, and how tall. */
  onCard: (top: number, height: number) => void;
  onFailed: () => void;
  onTouching: (touching: boolean) => void;
}) {
  const t = useText();
  const { runtime, userId } = context;
  const token = useAccessToken(runtime.session, userId);
  const [chosen, setChosen] = useState<string | null>(null);
  const top = useRef({ part: 0, view: 0 });
  const place = places.find((p) => p.unit.id === chosen) ?? places[0];
  const unit = place?.unit;
  const cooler = useMemo(() => (unit ? coolerOf(unit, templates) : null), [unit, templates]);
  const styles = useStyles();
  if (!place || !unit) return null;
  return (
    <View
      onLayout={(e) => {
        top.current.part = e.nativeEvent.layout.y;
      }}
      style={styles.part}
    >
      {places.length > 1 ? (
        <ChipGroup radio title={t("mobile.places.rack3d.places")}>
          {places.map((p) => (
            <Chip
              key={p.unit.id}
              label={p.unit.label}
              onPress={() => setChosen(p.unit.id)}
              role="radio"
              selected={p.unit.id === unit.id}
            />
          ))}
        </ChipGroup>
      ) : null}
      <PlaceTitle place={place} />
      <View
        onLayout={(e) => {
          top.current.view = e.nativeEvent.layout.y;
        }}
      >
        <Rack3D
          cooler={cooler}
          key={unit.id}
          lit={lit}
          loading={t("cellar3d.loading")}
          ofVintage={(vintageId) => bottlesOfVintage(view, vintageId)}
          onCard={(card) => onCard(top.current.part + top.current.view + card.y, card.height)}
          onDetails={(bottle) => to.wine(bottle.vintageId)}
          onFailed={onFailed}
          onMove={(bottle) => to.move(bottle.bottleId)}
          onTouching={onTouching}
          pictures={{ base: runtime.config.apiBaseUrl, token, files: runtime.files }}
          t={t}
          unit={unit}
        />
      </View>
      <Card>
        <Spots light={light} lit={lit} place={place} to={to} />
      </Card>
    </View>
  );
}

function PlaceTitle({ place: { unit, bottles } }: { place: WinePlace }) {
  const t = useText();
  return (
    <View accessibilityRole="header" accessible>
      <Text variant="title">{unit.label}</Text>
      <Text tone="ink2" variant="small">
        {t("vintage.whereThisWine", { count: bottles.length })}
      </Text>
    </View>
  );
}

/** The spots in words, each with its own Move, and the way into the place. */
function Spots({
  place: { unit, bottles },
  lit,
  light,
  to,
}: Pick<PlaceProps, "lit" | "light" | "to"> & { place: WinePlace }) {
  const t = useText();
  const styles = useStyles();
  return (
    <>
      {bottles.map((bottle) => (
        <SpotRow
          bottle={bottle}
          key={bottle.bottleId}
          lit={lit.has(bottle.bottleId)}
          // with one bottle in all there is nothing to choose between
          onLight={bottles.length > 1 || lit.size > 1 || !lit.has(bottle.bottleId) ? light : null}
          onMove={to.move}
        />
      ))}
      <View style={styles.start}>
        <Button
          kind="secondary"
          label={t("mobile.places.floor.open")}
          onPress={() => to.place(unit.id)}
        />
      </View>
    </>
  );
}

function SpotRow({
  bottle,
  lit = false,
  onLight = null,
  onMove,
}: {
  bottle: PlacedBottle;
  onMove: (bottleId: string) => void;
  lit?: boolean;
  onLight?: ((bottleId: string) => void) | null;
}) {
  const t = useText();
  const styles = useStyles();
  const placed = bottle.row !== null && bottle.col !== null;
  const text = placed
    ? t("vintage.spot", { row: bottle.row!, col: bottle.col! })
    : t("vintage.notPlaced");
  const words = (
    <>
      {placed ? <View style={[styles.dot, lit ? styles.dotLit : null]} /> : null}
      <Text style={styles.fill}>{text}</Text>
    </>
  );
  return (
    <View style={styles.row}>
      {onLight ? (
        <Press
          accessibilityHint={t("mobile.cellar.where.lightHint")}
          accessibilityLabel={text}
          accessibilityRole="button"
          accessibilityState={{ selected: lit }}
          onPress={() => onLight(bottle.bottleId)}
          style={styles.spot}
        >
          {words}
        </Press>
      ) : (
        <View accessibilityLabel={text} accessible style={styles.spot}>
          {words}
        </View>
      )}
      <Button
        needsConnection
        accessibilityHint={text}
        kind="quiet"
        label={t("vintage.move")}
        onPress={() => onMove(bottle.bottleId)}
      />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  fill: { flex: 1 },
  part: { gap: space.md },
  start: { alignItems: "flex-start" },
  // at the largest text sizes Move goes under the spot
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.md },
  spot: {
    flexGrow: 1,
    flexBasis: 150,
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: colors.hairline },
  dotLit: { borderColor: RING },
}));
