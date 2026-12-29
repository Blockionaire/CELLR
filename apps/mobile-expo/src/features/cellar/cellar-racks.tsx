import type { RackUnit, SmartStorageUnitView } from "@cellr/domain";
import { useRouter } from "expo-router";
import { cloneElement, useMemo, useState, type ReactElement, type ReactNode } from "react";
import {
  Animated,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
  type RefreshControlProps,
} from "react-native";
import { Button } from "../../ui/button";
import { Chip } from "../../ui/chip";
import { EmptyState } from "../../ui/empty-state";
import { Icon } from "../../ui/icon";
import { Loading } from "../../ui/loading";
import { useReducedMotion } from "../../ui/motion";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { radii, space, spacing } from "../../ui/tokens";
import { FillRing } from "../places/fill-ring";
import { useFillSpot } from "../places/fill-spot-sheet";
import {
  highlightsOf,
  openAtFirst,
  sameHighlight,
  stillThere,
  type Highlight,
  type PhaseOf,
} from "../places/floor-model";
import { FloorPlan } from "../places/floor-plan";
import { WINE_TINT } from "../places/kinds";
import {
  usePlacesScope,
  useRacks,
  useScreenReader,
  useSmartPlaces,
  useTemplatesWait,
  useText,
  type PlacesScope,
} from "../places/hooks";
import type { Cell } from "../places/model";
import { LoadFailed } from "../places/states";
import { byPlace, coolerOf } from "../places/templates";

/** The card's padding round a plan, on each side. */
const CARD_PAD = space.lg;

/**
 * THE CELLAR AS RACKS, the website's racks view with each place seen from the front: every place as a card (what it
 * is, how full, its fill ring), open to show the place with its bottles lying in it (places/floor-plan.tsx), with a
 * way to the place itself. Above them the highlight chips ("All", "Ready now", one per kind of wine in the places,
 * each with its capsule's colour beside the word); the bottles that have no place yet, each a tap from choosing one;
 * and a new place at the foot. Read from the same places as the Places tab; ripeness comes from the cellar's own list.
 */
export function CellarRacksPage(props: {
  viewSwitch: ReactNode;
  header: ReactNode;
  refreshControl: ReactElement<RefreshControlProps>;
  /** How far the page is scrolled, for the strip over it (add-wines.tsx). */
  scrolled: Animated.Value;
  /** The stage of ripeness of a vintage, from the cellar's list. */
  phaseOf: PhaseOf;
  /** Whether the cellar's list is there (without it, "Ready now" is not offered). */
  phasesKnown: boolean;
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
  phaseOf,
  phasesKnown,
}: {
  scope: PlacesScope;
  viewSwitch: ReactNode;
  header: ReactNode;
  refreshControl: ReactElement<RefreshControlProps>;
  /** How far the page is scrolled, for the strip over it (add-wines.tsx). */
  scrolled: Animated.Value;
  phaseOf: PhaseOf;
  phasesKnown: boolean;
}) {
  const t = useText();
  const styles = useStyles();
  const router = useRouter();
  const racks = useRacks(scope);
  const { fill, sheet, asking } = useFillSpot(scope);
  // what each place is built as on the website (a dual-zone cooler...); without it, each is drawn as its kind
  const smart = useSmartPlaces(scope);
  // the first time, a short wait for it, so that a cooler is not drawn first as a plain fridge (hooks.ts)
  const waiting = useTemplatesWait(smart);
  const templates = useMemo(() => byPlace(smart.data), [smart.data]);
  const reduced = useReducedMotion();
  const screenReader = useScreenReader();
  const { width } = useWindowDimensions();
  const [chosen, setHighlight] = useState<Highlight>(null);
  const [open, setOpen] = useState<Set<string> | null>(null);
  const [pulling, setPulling] = useState(false);
  const refresh = cloneElement(refreshControl, {
    onRefresh: () => {
      refreshControl.props.onRefresh?.();
      setPulling(true);
      void Promise.all([racks.refetch(), smart.refetch()]).finally(() => setPulling(false));
    },
    refreshing: refreshControl.props.refreshing || pulling,
  });

  const view = racks.data;
  const units = view?.units ?? [];
  const chips = highlightsOf(units, phaseOf, phasesKnown);
  const highlight = stillThere(chosen, chips);
  const opened = open ?? openAtFirst(units);
  const toggle = (id: string) => {
    const next = new Set(opened);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpen(next);
  };
  const onScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrolled } } }], {
        useNativeDriver: true,
      }),
    [scrolled],
  );
  const planWidth = width - 2 * spacing.gutter - 2 * CARD_PAD;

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
      <Loading label={t("mobile.places.loading")} shape="rack" />
    );
  else if (units.length === 0)
    body = (
      <EmptyState
        action={
          <Button
            needsConnection
            label={t("racks.newPlace")}
            onPress={() => router.push("/places/new")}
          />
        }
        body={t("racks.emptyBody")}
        illustration={false}
        title={t("racks.emptyTitle")}
      />
    );
  else {
    const pick = (next: Highlight) => setHighlight(sameHighlight(next, highlight) ? null : next);
    body = (
      <>
        {units.some((u) => u.bottles.length > 0) ? (
          <ScrollView
            accessibilityLabel={t("mobile.places.floor.highlight")}
            contentContainerStyle={styles.chips}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipStrip}
          >
            <Chip
              label={t("cellar.typeAll")}
              onPress={() => setHighlight(null)}
              role="radio"
              selected={highlight === null}
            />
            {chips.ready ? (
              <Chip
                count={chips.ready}
                label={t("cellarFilters.drinkOptions.ready")}
                onPress={() => pick({ kind: "ready" })}
                role="radio"
                selected={highlight?.kind === "ready"}
              />
            ) : null}
            {chips.types.map(({ type, count }) => (
              <Chip
                count={count}
                dot={WINE_TINT[type]}
                key={type}
                label={t(`wineTypes.${type}`)}
                onPress={() => pick({ kind: "type", type })}
                role="radio"
                selected={highlight?.kind === "type" && highlight.type === type}
              />
            ))}
          </ScrollView>
        ) : null}
        {view.unplaced.length > 0 ? (
          <View style={styles.card}>
            <Text variant="title">
              {t("racks.unplacedTitle")} · {view.unplaced.length}
            </Text>
            <Text tone="ink2" variant="small">
              {t("mobile.places.unplacedHint")}
            </Text>
            <View style={styles.wrap}>
              {view.unplaced.map((b) => (
                <Chip
                  key={b.bottleId}
                  label={b.year === null ? b.wineName : `${b.wineName} ${b.year}`}
                  onPress={() =>
                    router.push({ pathname: "/places/move", params: { bottle: b.bottleId } })
                  }
                  selected={false}
                />
              ))}
            </View>
          </View>
        ) : null}
        {units.map((unit) => (
          <Place
            asking={asking?.unitId === unit.id ? asking : null}
            expanded={opened.has(unit.id)}
            highlight={highlight}
            key={unit.id}
            onFree={fill ? (cell) => fill(unit.id, cell) : undefined}
            onOpen={() => router.push({ pathname: "/places/[id]", params: { id: unit.id } })}
            onToggle={() => toggle(unit.id)}
            phaseOf={phaseOf}
            planWidth={planWidth}
            reduced={reduced}
            screenReader={screenReader}
            templates={templates}
            unit={unit}
          />
        ))}
        <Button
          needsConnection
          icon="plus"
          kind="secondary"
          label={t("racks.newPlace")}
          onPress={() => router.push("/places/new")}
        />
      </>
    );
  }

  return (
    <>
      <Animated.ScrollView
        contentContainerStyle={styles.page}
        onScroll={onScroll}
        refreshControl={refresh}
        scrollEventThrottle={16}
      >
        {header}
        <View style={styles.body}>
          {viewSwitch}
          {body}
        </View>
      </Animated.ScrollView>
      {sheet}
    </>
  );
}

/** One place: its header (a button that opens and closes it) and, open, the place seen from the front and the way in. */
function Place({
  unit,
  expanded,
  onToggle,
  onFree,
  asking,
  onOpen,
  highlight,
  phaseOf,
  planWidth,
  reduced,
  screenReader,
  templates,
}: {
  unit: RackUnit;
  expanded: boolean;
  onToggle: () => void;
  /** An empty spot was tapped; absent without a connection. */
  onFree: ((cell: Cell) => void) | undefined;
  /** The empty spot whose sheet is open now, ringed. */
  asking: { row: number; col: number } | null;
  onOpen: () => void;
  highlight: Highlight;
  phaseOf: PhaseOf;
  planWidth: number;
  reduced: boolean;
  screenReader: boolean;
  templates: ReadonlyMap<string, SmartStorageUnitView> | null;
}) {
  const t = useText();
  const cooler = useMemo(() => coolerOf(unit, templates), [unit, templates]);
  const styles = useStyles();
  const router = useRouter();
  // a cooler built on the website is named as its template ("Dual-zone cooler"), any other place as its kind
  const kind = cooler
    ? t(`storageTemplates.${cooler.template}.name`)
    : t(`storageKinds.${unit.kind}`);
  const meta = `${unit.label === kind ? "" : `${kind} · `}${t("racks.unitMeta", {
    used: unit.used,
    capacity: unit.capacity,
    free: unit.free,
  })}`;
  return (
    <View style={styles.card}>
      <Pressable
        accessibilityLabel={`${unit.label}, ${meta}`}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={onToggle}
        style={({ pressed }) => [styles.head, pressed ? styles.pressed : null]}
      >
        <View style={styles.fill}>
          <Text variant="title">{unit.label}</Text>
          <Text tone="ink2" variant="small">
            {meta}
          </Text>
        </View>
        <FillRing unit={unit} />
        <View style={expanded ? styles.chevronOpen : null}>
          <Icon color="ink2" name="chevron.right" size={16} />
        </View>
      </Pressable>
      {expanded ? (
        <>
          <FloorPlan
            highlight={highlight}
            onBottle={(bottle) =>
              router.push({
                pathname: "/wine/[vintageId]",
                params: { vintageId: bottle.vintageId },
              })
            }
            onHold={(bottle) =>
              router.push({ pathname: "/places/move", params: { bottle: bottle.bottleId } })
            }
            asking={asking}
            onFree={onFree}
            cooler={cooler}
            onOpen={onOpen}
            phaseOf={phaseOf}
            reduced={reduced}
            screenReader={screenReader}
            t={t}
            unit={unit}
            width={planWidth}
          />
          <View style={styles.start}>
            <Button kind="secondary" label={t("mobile.places.floor.open")} onPress={onOpen} />
          </View>
        </>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  page: { paddingBottom: space.xl },
  // the header has the screen's gutter of its own
  body: { paddingHorizontal: spacing.gutter, paddingTop: space.sm, gap: space.md },
  chipStrip: { flexGrow: 0, marginHorizontal: -spacing.gutter },
  chips: { gap: space.sm, paddingHorizontal: spacing.gutter },
  fill: { flex: 1 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  card: {
    padding: CARD_PAD,
    gap: space.sm,
    borderRadius: radii.card,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  head: { flexDirection: "row", alignItems: "center", gap: space.md },
  chevronOpen: { transform: [{ rotate: "90deg" }] },
  pressed: { opacity: 0.7 },
  start: { alignItems: "flex-start" },
}));
