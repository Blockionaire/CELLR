import type { PlacedBottle } from "@cellr/domain";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { fetchCellar, fetchVintage } from "../../api/cellar";
import { cellarKey, wineKey } from "../../api/keys";
import { placeUnplaced } from "../../api/places";
import { say } from "../../ui/announce";
import { useStage } from "../../ui/bottle";
import { Button } from "../../ui/button";
import { Field } from "../../ui/field";
import { Loading } from "../../ui/loading";
import { Sheet } from "../../ui/sheet";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import { useOffReason } from "../../ui/use-connection";
import { whereLabel, type Translate } from "./copy";
import { feel } from "./feel";
import {
  bottleToSend,
  findRows,
  listedSizes,
  rowsToPlace,
  SEARCH_FROM,
  sizeOf,
  sizesToAsk,
  spotNow,
  STANDARD_ML,
  type SizesKnown,
  type Target,
  type WineRow,
} from "./fill-spot";
import { placeBottle, sheetShows } from "./fill-spot-flow";
import { usePlaceWrite, useRacks, useText, type PlacesScope } from "./hooks";
import { wineLine, type Cell } from "./model";
import { FlatBottle } from "./spot-map";
import { WriteFailed } from "./states";
import { moveFailure } from "./writes";

/** Rows are drawn all at once: a household with hundreds of bottles without a place finds the rest by searching. */
const SHOWN = 50;

/**
 * An empty spot that is tapped, for the Cellar's racks and 3D and a place's own page: `fill` opens the sheet for it, and
 * is absent without a connection, so that a saved copy offers nothing to add or move. `asking`: the spot whose sheet is
 * open now (the 3D view lights its ghost). `quiet`: the page itself lets the
 * hand feel that a bottle came in (spot-map.tsx).
 */
export function useFillSpot(
  scope: PlacesScope,
  { quiet = false }: { quiet?: boolean } = {},
): {
  fill: ((unitId: string, cell: Cell) => void) | undefined;
  sheet: ReactNode;
  asking: Target | null;
} {
  const off = useOffReason(true) !== null;
  const [asked, setAsked] = useState<{ target: Target; turn: number; open: boolean } | null>(null);
  const fill = (unitId: string, { row, col }: Cell) =>
    // one sheet at a time: a second finger on another spot opens nothing
    setAsked((now) =>
      now?.open ? now : { target: { unitId, row, col }, turn: (now?.turn ?? 0) + 1, open: true },
    );
  return {
    fill: off ? undefined : fill,
    asking: asked?.open ? asked.target : null,
    sheet: asked ? (
      <FillSpotSheet
        key={asked.turn}
        onClose={() => setAsked((now) => (now ? { ...now, open: false } : now))}
        open={asked.open}
        quiet={quiet}
        scope={scope}
        target={asked.target}
      />
    ) : null,
  };
}

/**
 * "PLACE A BOTTLE HERE", the website's sheet (rack-sheets.tsx): the bottles that have no place yet, one tap each, and a
 * way to add a new one straight onto this spot. What it shows is worked out from the newest places every time
 * (fill-spot.ts, fill-spot-flow.ts), so a spot that is taken meanwhile, or a place that is gone, says so and offers
 * nothing. One request at a time, never sent again by the app; while it is on its way the sheet stays.
 */
function FillSpotSheet({
  scope,
  target,
  open,
  quiet,
  onClose,
}: {
  scope: PlacesScope;
  target: Target;
  open: boolean;
  quiet: boolean;
  onClose: () => void;
}) {
  const t = useText();
  const styles = useStyles();
  const router = useRouter();
  const off = useOffReason(true);
  const racks = useRacks(scope);
  const write = usePlaceWrite(scope);
  /** The bottle that was sent last: it may lie here though its answer was lost. */
  const [tried, setTried] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  /** Adding by hand opens once this sheet is gone (ui/sheet.tsx). */
  const [adding, setAdding] = useState(false);
  const closed = useRef(false);

  const view = racks.data;
  const now = view ? spotNow(view, target) : null;
  const unplaced = view?.unplaced ?? [];
  const sizes = useSizes(scope, unplaced, open && off === null);
  const rows = rowsToPlace(unplaced, (bottle) => sizeOf(bottle, sizes));
  const found = findRows(rows, query);
  const where =
    now && now.kind !== "gone"
      ? whereLabel(t, { unit: now.unit.label, row: target.row, col: target.col })
      : "";

  const close = () => {
    closed.current = true;
    onClose();
  };
  const placed = () => {
    if (closed.current) return;
    if (!quiet) feel("land");
    say(t("moveBottle.moved", { where }));
    close();
  };
  async function place(row: WineRow) {
    const there = await placeBottle(bottleToSend(row, tried).bottleId, target, {
      run: write.run,
      send: (bottleId, to) => placeUnplaced(scope.api, bottleId, to),
      onSend: setTried,
      reread: async () => (await racks.refetch()).data,
      current: write.current,
    });
    if (there) placed();
  }

  const shows = sheetShows(now, { offline: off !== null, tried });
  let body: ReactNode = null;
  if (shows.kind === "gone") body = <Notice message={t("mobile.places.fill.gone")} tone="info" />;
  else if (shows.kind === "placed") body = <Text>{t("moveBottle.moved", { where })}</Text>;
  else if (shows.kind === "taken")
    body = (
      <Notice
        message={t("mobile.places.fill.taken", { wine: wineLine(shows.bottle) })}
        tone="info"
      />
    );
  else if (shows.kind === "offline") body = <Notice message={off ?? ""} tone="info" />;
  else if (shows.kind === "choose") {
    const add = () => {
      setAdding(true);
      close();
    };
    const more = found.length - SHOWN;
    body = (
      <>
        {write.error && !write.busy ? (
          <WriteFailed
            error={write.error}
            note={
              moveFailure(write.error) === "uncertain" ? t("mobile.places.fill.uncertain") : null
            }
            t={t}
          />
        ) : null}
        {rows.length === 0 ? <Text tone="ink2">{t("racks.placeNone")}</Text> : null}
        {rows.length > SEARCH_FROM || query !== "" ? (
          <Field
            autoComplete="off"
            autoCorrect={false}
            clearButtonMode="while-editing"
            label={t("cellar.searchLabel")}
            onChange={setQuery}
            placeholder={t("addBottle.searchPlaceholder")}
            returnKeyType="search"
            value={query}
          />
        ) : null}
        {rows.length > 0 ? (
          <View style={styles.rows}>
            {found.slice(0, SHOWN).map((row) => (
              <Row
                disabled={write.busy}
                key={row.key}
                onPress={() => void place(row)}
                row={row}
                t={t}
              />
            ))}
            {found.length === 0 ? (
              <Text accessibilityLiveRegion="polite" tone="ink2">
                {t("cellar.noMatchTitle")}
              </Text>
            ) : null}
            {more > 0 ? (
              <Text tone="ink2" variant="small">
                {t("mobile.places.edit.wontFitMore", { count: more })}
              </Text>
            ) : null}
          </View>
        ) : null}
        <Button
          needsConnection
          disabled={write.busy}
          icon="plus"
          kind={rows.length === 0 ? "primary" : "secondary"}
          label={rows.length === 0 ? t("racks.addBottle") : t("racks.addNewHere")}
          onPress={add}
        />
      </>
    );
  }

  const asks = shows.kind === "choose" && rows.length > 0;
  return (
    <Sheet
      footer={
        write.busy ? (
          <View style={styles.working}>
            <Loading label={t("mobile.places.move.moving")} shape="working" />
          </View>
        ) : undefined
      }
      locked={write.busy}
      onClose={close}
      onGone={() => {
        if (!adding) return;
        setAdding(false);
        router.push({
          pathname: "/add",
          params: {
            place: target.unitId,
            row: String(target.row),
            col: String(target.col),
          },
        });
      }}
      open={open}
      subtitle={asks ? t("racks.placeBody", { spot: where }) : where}
      title={t("racks.placeTitle")}
    >
      {body}
    </Sheet>
  );
}

/**
 * What the phone knows of the sizes of these bottles (fill-spot.ts). The places say each bottle's own; only for bottles
 * without it is anything asked (`sizesToAsk`), and only while the sheet is open.
 */
function useSizes(
  { api, userId, householdId }: PlacesScope,
  unplaced: readonly PlacedBottle[],
  on: boolean,
): SizesKnown {
  const household = householdId ?? "none";
  const enabled = on && householdId !== null;
  const asksList = sizesToAsk(unplaced, undefined).list;
  const cellar = useQuery({
    queryKey: cellarKey(userId, household),
    queryFn: ({ signal }) => fetchCellar(api, signal),
    enabled: enabled && asksList,
  });
  const items = cellar.data?.items;
  const listed = useMemo(() => (items ? listedSizes(items) : undefined), [items]);
  const ids = sizesToAsk(unplaced, listed).pages;
  const pages = useQueries({
    queries: ids.map((id) => ({
      queryKey: wineKey(userId, household, id),
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchVintage(api, id, signal),
      enabled,
    })),
  });
  return {
    listed,
    bottlesOf: (id) => pages[ids.indexOf(id)]?.data?.bottles,
    reading: (id) => (id === null ? cellar : pages[ids.indexOf(id)])?.isFetching ?? false,
  };
}

/** A wine to put here: its colour, its name, its size when it is no ordinary bottle, and how many there are. */
function Row({
  row,
  disabled,
  onPress,
  t,
}: {
  row: WineRow;
  disabled: boolean;
  onPress: () => void;
  t: Translate;
}) {
  const styles = useStyles();
  const [bottle] = row.bottles;
  const stage = useStage(bottle.type);
  const reading = row.size === "reading";
  const off = disabled || reading;
  const about = [
    sizeText(t, row.size),
    row.bottles.length > 1 ? t("mobile.places.fill.count", { count: row.bottles.length }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Pressable
      accessibilityHint={t("mobile.places.fill.hint")}
      accessibilityLabel={[wineLine(bottle), about].filter(Boolean).join(", ")}
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy: reading }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        pressed ? styles.pressed : null,
        off ? styles.off : null,
      ]}
    >
      <View style={[styles.stage, { backgroundColor: stage }]}>
        <FlatBottle height={36} type={bottle.type} />
      </View>
      <View style={styles.fill}>
        <Text>{wineLine(bottle)}</Text>
        {about ? (
          <Text tone="ink2" variant="small">
            {about}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const sizeText = (t: Translate, size: WineRow["size"]): string | null =>
  size === STANDARD_ML
    ? null
    : size === "reading"
      ? t("mobile.places.fill.sizeReading")
      : size === null
        ? t("mobile.places.fill.sizeUnknown")
        : t("mobile.places.fill.size", { cl: size / 10 });

const useStyles = makeStyles(({ colors }) => ({
  rows: { gap: space.sm },
  row: {
    minHeight: MIN_TOUCH + space.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.sm,
    paddingRight: space.lg,
    borderRadius: radii.tile,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
  },
  pressed: { backgroundColor: colors.raised },
  off: { opacity: 0.5 },
  stage: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: MIN_TOUCH / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  fill: { flex: 1 },
  working: { minHeight: MIN_TOUCH },
}));
