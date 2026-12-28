import type { RackUnit } from "@cellr/domain";
import { useRouter } from "expo-router";
import { cloneElement, useState, type ReactElement, type ReactNode } from "react";
import {
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
  type RefreshControlProps,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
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
import {
  highlightsOf,
  openAtFirst,
  sameHighlight,
  stillThere,
  type Highlight,
  type PhaseOf,
} from "../places/floor-model";
import { FloorPlan } from "../places/floor-plan";
import {
  usePlacesScope,
  useRacks,
  useScreenReader,
  useText,
  type PlacesScope,
} from "../places/hooks";
import { LoadFailed } from "../places/states";

/** The card's padding round a plan, on each side. */
const CARD_PAD = space.lg;

/**
 * THE CELLAR AS RACKS, the website's racks view with the old app's floor plan in it: every place as a card (what it
 * is, how full, its fill ring), open to show the place as a leaning floor plan (places/floor-plan.tsx), with a way to
 * the place itself. Above them the highlight chips ("All", "Ready now", one per kind of wine in the places) and
 * "Straight from the front" / "Tilt"; the bottles that have no place yet, each a tap from choosing one; and a new
 * place at the foot. Read from the same places as the Places tab; ripeness comes from the cellar's own list.
 *
 * A root of its own for the gesture handler, as the 3D page: a finger pushes a plan with a gesture-handler pan, and
 * the page holds still under it.
 */
export function CellarRacksPage(props: {
  viewSwitch: ReactNode;
  header: ReactNode;
  refreshControl: ReactElement<RefreshControlProps>;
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
  phaseOf,
  phasesKnown,
}: {
  scope: PlacesScope;
  viewSwitch: ReactNode;
  header: ReactNode;
  refreshControl: ReactElement<RefreshControlProps>;
  phaseOf: PhaseOf;
  phasesKnown: boolean;
}) {
  const t = useText();
  const styles = useStyles();
  const router = useRouter();
  const racks = useRacks(scope);
  const reduced = useReducedMotion();
  const screenReader = useScreenReader();
  const { width } = useWindowDimensions();
  const [chosen, setHighlight] = useState<Highlight>(null);
  // Leaning unless the person chose otherwise; flat at first under Reduce Motion.
  const [lean, setLean] = useState<boolean | null>(null);
  const leaning = lean ?? !reduced;
  const [open, setOpen] = useState<Set<string> | null>(null);
  const [touching, setTouching] = useState(false);
  const [pulling, setPulling] = useState(false);
  const refresh = cloneElement(refreshControl, {
    onRefresh: () => {
      refreshControl.props.onRefresh?.();
      setPulling(true);
      void racks.refetch().finally(() => setPulling(false));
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
  const planWidth = width - 2 * spacing.gutter - 2 * CARD_PAD;

  let body: ReactNode;
  if (!view)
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
                key={type}
                label={t(`wineTypes.${type}`)}
                onPress={() => pick({ kind: "type", type })}
                role="radio"
                selected={highlight?.kind === "type" && highlight.type === type}
              />
            ))}
          </ScrollView>
        ) : null}
        <View style={styles.line}>
          {/* what a tap does is said under each plan (floor-plan.tsx): a spot's wine, or the place */}
          <Text style={styles.fill} tone="ink3" variant="caption">
            {reduced || screenReader ? "" : t("mobile.places.floor.pushHint")}
          </Text>
          <Button
            kind="quiet"
            label={leaning ? t("mobile.places.floor.straight") : t("mobile.places.floor.tilt")}
            onPress={() => setLean(!leaning)}
          />
        </View>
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
            expanded={opened.has(unit.id)}
            highlight={highlight}
            key={unit.id}
            leaning={leaning}
            onOpen={() => router.push({ pathname: "/places/[id]", params: { id: unit.id } })}
            onToggle={() => toggle(unit.id)}
            onTouching={setTouching}
            phaseOf={phaseOf}
            planWidth={planWidth}
            reduced={reduced}
            screenReader={screenReader}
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
    <GestureHandlerRootView style={styles.fill}>
      <ScrollView
        contentContainerStyle={styles.page}
        refreshControl={refresh}
        scrollEnabled={!touching}
      >
        {header}
        <View style={styles.body}>
          {viewSwitch}
          {body}
        </View>
      </ScrollView>
    </GestureHandlerRootView>
  );
}

/** One place: its header (a button that opens and closes it) and, open, its floor plan and the way to the place. */
function Place({
  unit,
  expanded,
  onToggle,
  onOpen,
  highlight,
  leaning,
  phaseOf,
  planWidth,
  reduced,
  screenReader,
  onTouching,
}: {
  unit: RackUnit;
  expanded: boolean;
  onToggle: () => void;
  onOpen: () => void;
  highlight: Highlight;
  leaning: boolean;
  phaseOf: PhaseOf;
  planWidth: number;
  reduced: boolean;
  screenReader: boolean;
  onTouching: (touching: boolean) => void;
}) {
  const t = useText();
  const styles = useStyles();
  const router = useRouter();
  const kind = t(`storageKinds.${unit.kind}`);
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
            leaning={leaning}
            onBottle={(bottle) =>
              router.push({
                pathname: "/wine/[vintageId]",
                params: { vintageId: bottle.vintageId },
              })
            }
            onHold={(bottle) =>
              router.push({ pathname: "/places/move", params: { bottle: bottle.bottleId } })
            }
            onOpen={onOpen}
            onTouching={onTouching}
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
  line: { flexDirection: "row", alignItems: "center", gap: space.md },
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
