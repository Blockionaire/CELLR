import type { PlacedBottle, RackUnit } from "@cellr/domain";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Alert, RefreshControl, View } from "react-native";
import { moveBottleTo, swapBottles } from "../../api/places";
import { SavedBanner } from "../../ui/banner";
import { useStage } from "../../ui/bottle";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Loading } from "../../ui/loading";
import { useReducedMotion } from "../../ui/motion";
import { saved, type Said } from "../../ui/said";
import { UnderOfflineLine } from "../../ui/offline-banner";
import { Screen } from "../../ui/screen";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { radii, space, spacing } from "../../ui/tokens";
import { errorText, whereLabel, type Translate } from "./copy";
import { RackDrag, type NotDragged } from "./drag";
import {
  arrived,
  heldBack,
  notReadYet,
  shownWith,
  type At,
  type Drop,
  type SentDrop,
} from "./drag-model";
import { DragPage } from "./drag-page";
import { useFillSpot } from "./fill-spot-sheet";
import {
  usePlacesScope,
  usePlaceWrite,
  useRacks,
  useScreenReader,
  useText,
  type PlacesScope,
} from "./hooks";
import { wineLine, type Cell } from "./model";
import { SpotList } from "./spot-list";
import { FlatBottle, SpotMap, useSpotLook } from "./spot-map";
import { LoadFailed, StaleNote, useOffline } from "./states";
import { UnplacedStrip } from "./unplaced-strip";
import { usePlaceView, ViewToggle } from "./view-toggle";
import { moveFailure, spotTakenMeanwhile } from "./writes";

/** What is said over the page about the last drag: why there was none, or why the bottle went back. */
type Reason =
  | { kind: NotDragged }
  /** `open`: the drop may have gone through; the words go once the places show that it did. */
  | { kind: "failed"; message: string; note: string | null; open: Drop | null };

/**
 * ONE PLACE: its shelves and spots as a flat map (or a list), which wine sits where. A taken spot is tapped for what
 * to do with that bottle: move it, or see the wine. On the map a bottle is also held and dragged (drag.tsx): to a free
 * spot, or onto another bottle to trade places with it; it is shown there at once and put back when the server says
 * no. A free spot is tapped to put a bottle in it (fill-spot-sheet.tsx), on the map and in the list. Renaming and
 * deleting the place are one screen further.
 */
export function PlaceScreen() {
  const scope = usePlacesScope();
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!scope || typeof id !== "string") return null;
  return (
    <UnderOfflineLine>
      <Place id={id} key={scope.key} scope={scope} />
    </UnderOfflineLine>
  );
}

function Place({ scope, id }: { scope: PlacesScope; id: string }) {
  const t = useText();
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useStyles();
  const racks = useRacks(scope);
  const [view, setView] = usePlaceView();
  const write = usePlaceWrite(scope);
  // on the map a bottle that comes in is felt already as it settles (spot-map.tsx)
  const { fill, sheet, asking } = useFillSpot(scope, { quiet: view === "map" });
  const offline = useOffline();
  const reduced = useReducedMotion();
  const screenReader = useScreenReader();
  const [drag] = useState(() => new RackDrag());
  const [sent, setSent] = useState<readonly SentDrop[]>([]);
  const [said, setSaid] = useState<Reason | null>(null);
  const [swapped, setSwapped] = useState<Said | null>(null);
  // Only a pull shows the refresh wheel: the reading after every drop would push the rack down under the finger.
  const [pulled, setPulled] = useState(false);

  const shown = racks.data ? shownWith(racks.data, sent, racks.dataUpdatedAt) : undefined;
  const unit = shown?.units.find((u) => u.id === id) ?? null;
  const blocked = heldBack({ offline, saving: write.busy });

  async function save(drop: Drop) {
    setSaid(null);
    setSwapped(null);
    setSent((all) => [...notReadYet(all, racks.dataUpdatedAt), { drop, doneAt: null }]);
    const result = await write.run(async () => {
      const spot = (at: Drop["to"]) => ({ locationId: drop.unitId, row: at.row, col: at.col });
      const answer =
        drop.kind === "move"
          ? await moveBottleTo(scope.api, drop.bottle.bottleId, spot(drop.to))
          : await swapBottles(
              scope.api,
              { bottleId: drop.bottle.bottleId, spot: spot(drop.from) },
              { bottleId: drop.other.bottleId, spot: spot(drop.to) },
            );
      // From here on an answer of the places that was asked for later knows it.
      setSent((all) => all.map((s) => (s.drop === drop ? { drop, doneAt: Date.now() } : s)));
      return answer;
    });
    if (result.status === "dropped") return;
    if (result.status === "done") {
      if (drop.kind === "swap")
        setSwapped(
          saved(t("moveBottle.swapped", { a: drop.bottle.wineName, b: drop.other.wineName })),
        );
      else
        AccessibilityInfo.announceForAccessibility(
          t("moveBottle.moved", {
            where: whereLabel(t, { unit: unit?.label ?? "", row: drop.to.row, col: drop.to.col }),
          }),
        );
      return;
    }
    // Put back: what the server said last is shown again.
    setSent((all) => all.filter((s) => s.drop !== drop));
    if (result.status === "refused") return setSaid({ kind: "saving" });
    const message = errorText(t, result.error);
    if (message === null) return;
    const kind = moveFailure(result.error);
    if (kind === "uncertain") {
      // Said at once: without a connection the reading waits for one.
      setSaid({ kind: "failed", message, note: t("mobile.places.drag.uncertain"), open: drop });
      void racks.refetch();
      return;
    }
    if (kind === "reload") await racks.refetch();
    if (!write.current()) return;
    const note =
      kind === "refused"
        ? null
        : spotTakenMeanwhile(result.error)
          ? t("mobile.places.move.reloadedTaken")
          : t("mobile.places.move.reloaded");
    setSaid({ kind: "failed", message, note, open: null });
  }

  const chooseSpot = (bottle: PlacedBottle) => {
    if (offline) {
      setSwapped(null);
      return setSaid({ kind: "offline" });
    }
    router.push({ pathname: "/places/move", params: { bottle: bottle.bottleId } });
  };

  // What a tap on a bottle in the rack does, and a hold that never became a drag.
  const bottleActions = (bottle: PlacedBottle, at: At) => {
    if (!unit) return;
    const where = t("placement.where.spot", { unit: unit.label, row: at.row, col: at.col });
    Alert.alert(
      wineLine(bottle),
      // without a connection it can only be looked at, and why is said
      offline ? `${where}\n\n${t("mobile.places.drag.offline")}` : where,
      [
        ...(offline ? [] : [{ text: t("racks.peekMove"), onPress: () => chooseSpot(bottle) }]),
        {
          text: t("racks.peekDetails"),
          onPress: () =>
            router.push({ pathname: "/wine/[vintageId]", params: { vintageId: bottle.vintageId } }),
        },
        { text: t("common.cancel"), style: "cancel" },
      ],
    );
  };
  const tapFree = (cell: Cell) => {
    if (drag.dragging()) return;
    // the last drag may still be on its way to this very spot
    if (write.busy) {
      setSwapped(null);
      return setSaid({ kind: "saving" });
    }
    fill?.(id, cell);
  };
  const tapCell = (cell: Cell) => {
    if (cell.bottle === null) tapFree(cell);
    if (cell.bottle && !drag.dragging()) bottleActions(cell.bottle, cell);
  };

  // The drag is made once; it gets the newest places and handlers after every render.
  useEffect(() => {
    if (shown)
      drag.update({
        view: shown,
        unitId: id,
        blocked,
        reduced,
        onDrop: (drop) => void save(drop),
        onBack: (kind) => {
          // one message at the foot of the page at a time
          setSwapped(null);
          setSaid({ kind });
        },
        onPress: (bottle, from) => (from ? bottleActions(bottle, from) : chooseSpot(bottle)),
      });
  });
  useEffect(() => drag.stop, [drag]);

  if (racks.data === undefined || shown === undefined)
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
          <Loading label={t("mobile.places.loading")} />
        )}
      </Screen>
    );

  if (!unit)
    return (
      <Screen edges={[]}>
        <Card>
          <Text variant="title">{t("mobile.places.place.goneTitle")}</Text>
          <Text tone="ink2">{t("mobile.places.place.goneBody")}</Text>
          <Button kind="secondary" label={t("mobile.places.backToPlaces")} onPress={router.back} />
        </Card>
      </Screen>
    );

  const refresh = () => {
    setPulled(true);
    void racks.refetch().finally(() => setPulled(false));
  };
  // What was said goes by itself once it is no longer so.
  const over =
    said === null ||
    (said.kind === "offline" && !offline) ||
    (said.kind === "saving" && !write.busy) ||
    (said.kind === "failed" && said.open !== null && arrived(racks.data, said.open));
  // Dragging is on the map only, and not with VoiceOver, which has the taps.
  const hints = [
    t("mobile.places.place.tapHint"),
    fill && unit.free > 0 ? t("mobile.places.fill.tapHint") : null,
    view === "map" && !screenReader ? t("racks.dragHint") : null,
  ];

  return (
    <DragPage
      drag={drag}
      floating={
        <>
          <SavedBanner onGone={() => setSwapped(null)} said={swapped} />
          {sheet}
          {over ? null : (
            <View pointerEvents="box-none" style={styles.said}>
              <View style={styles.saidCard}>
                <Notice
                  action={{ label: t("common.close"), onPress: () => setSaid(null) }}
                  message={said.kind === "failed" ? said.message : t(NOT_DRAGGED[said.kind])}
                  note={said.kind === "failed" ? said.note : null}
                  tone={said.kind === "failed" ? "danger" : "info"}
                />
              </View>
            </View>
          )}
        </>
      }
      refreshControl={
        <RefreshControl onRefresh={refresh} refreshing={pulled} tintColor={colors.accentFg} />
      }
    >
      <Stack.Screen options={{ title: unit.label }} />
      {/* without a connection the line above the page says it */}
      {racks.error && !offline ? <StaleNote error={racks.error} t={t} /> : null}
      <Summary t={t} unit={unit} />
      <ViewToggle onChange={setView} t={t} value={view} />
      {unit.used === 0 ? (
        <Text tone="ink2" variant="small">
          {t(fill ? "mobile.places.fill.tapHint" : "mobile.places.place.empty")}
        </Text>
      ) : (
        <Text tone="ink2" variant="small">
          {hints.filter(Boolean).join(" ")}
        </Text>
      )}
      {view === "map" ? (
        <UnplacedStrip
          bottles={shown.unplaced}
          drag={drag}
          onTap={(bottle) => {
            if (!drag.dragging()) chooseSpot(bottle);
          }}
          room={unit.free > 0}
          t={t}
        />
      ) : null}
      {view === "map" ? (
        <View style={styles.map}>
          <SpotMap
            canTap={(cell) => cell.bottle !== null || fill !== undefined}
            // the spot whose sheet is open is lit, as in 3D; which wine comes there is what the sheet asks
            chosen={
              asking?.unitId === unit.id
                ? { locationId: unit.id, type: null, slots: [asking], asked: true }
                : undefined
            }
            drag={drag}
            freeHint={t("mobile.places.fill.hint")}
            hint={t("mobile.places.list.takenHint")}
            onTap={tapCell}
            t={t}
            unit={unit}
          />
          <Legend fill={fill !== undefined} t={t} />
        </View>
      ) : (
        <SpotList
          byRun
          freeHint={t("mobile.places.fill.hint")}
          onFree={fill ? tapFree : undefined}
          onTaken={tapCell}
          t={t}
          unit={unit}
        />
      )}
      <Button
        needsConnection
        kind="secondary"
        label={t("racks.manageTitle")}
        onPress={() => router.push({ pathname: "/places/edit", params: { id: unit.id } })}
      />
    </DragPage>
  );
}

/** Why a held bottle did not lift, or went back without anything being sent. */
const NOT_DRAGGED: Record<NotDragged, string> = {
  offline: "mobile.places.drag.offline",
  saving: "mobile.places.drag.saving",
  noSwap: "racks.unplacedNoSwap",
};

function Summary({ unit, t }: { unit: RackUnit; t: Translate }) {
  const kind = t(`storageKinds.${unit.kind}`);
  return (
    <View accessible>
      <Text tone="ink2">
        {unit.label === kind ? "" : `${kind} · `}
        {t("racks.unitMeta", { used: unit.used, capacity: unit.capacity, free: unit.free })}
      </Text>
      <Text tone="ink3" variant="small">
        {t("mobile.places.place.size", { rows: unit.rows, cols: unit.cols })}
      </Text>
    </View>
  );
}

/**
 * What the spots mean, for the eye (VoiceOver reads each spot's own label): drawn small with the map's own look, a
 * free spot's dashed outline and a taken one's stage with its bottle, so that the legend says what the map shows.
 */
function Legend({ fill, t }: { fill: boolean; t: Translate }) {
  const styles = useStyles();
  const look = useSpotLook();
  const stage = useStage("red");
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.legend}
    >
      <View style={styles.legendItem}>
        <View style={[look.swatch, fill ? look.free : look.idle]} />
        <Text tone="ink2" variant="caption">
          {t("placement.legend.free")}
        </Text>
      </View>
      <View style={styles.legendItem}>
        <View style={[look.swatch, look.taken, { backgroundColor: stage }]}>
          <FlatBottle height={16} type="red" />
        </View>
        <Text tone="ink2" variant="caption">
          {t("placement.legend.taken")}
        </Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  said: {
    position: "absolute",
    left: spacing.gutter,
    right: spacing.gutter,
    bottom: space.lg,
  },
  saidCard: {
    borderRadius: radii.tile,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
    boxShadow: "0 6px 18px rgba(0, 0, 0, 0.18)",
  },
  map: { gap: space.md },
  legend: { flexDirection: "row", gap: space.lg },
  legendItem: { flexDirection: "row", alignItems: "center", gap: space.xs },
}));
