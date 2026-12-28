import type { RackUnit } from "@cellr/domain";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { View, type ScrollViewInstance } from "react-native";
import type { Spot } from "../../api/bottles";
import { fetchRacks } from "../../api/places";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Loading } from "../../ui/loading";
import { Screen } from "../../ui/screen";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { errorText, sizesLine, whereLabel } from "./copy";
import { usePlaceWrite, useRacks, useText, type PlacesScope } from "./hooks";
import { findBottle, wineLine } from "./model";
import {
  arrived,
  moveEach,
  withLate,
  planInto,
  planOut,
  sendStep,
  type MovedMany,
  type Step,
} from "./move-many";
import { movedNotes } from "./moved";
import { PlacePicker } from "./place-picker";
import { LoadFailed, useOffline } from "./states";

/** What the last tap came to, while some of the bottles are still where they were. */
interface Outcome extends MovedMany {
  /** So many there was no room for. */
  left: number;
  asked: number;
  place: string | null;
}

/** A move whose answer was lost, and could not be looked up at once. */
interface Late {
  step: Step;
  place: string | null;
  vintageId: string;
}

/**
 * SEVERAL BOTTLES OF ONE WINE TO ANOTHER PLACE, chosen on the wine's page: the move screen's own picker and requests
 * (move-screen.tsx). A tap on a free spot puts the first there and the others on the next free ones after it, one request
 * each (move-many.ts). When all moved it goes back, and the wine's page says it, with one Undo for all of them. When some
 * did not, it stays and says how far it came and why for each, and the next tap is for exactly the ones that are left.
 */
export function MoveMany({
  scope,
  bottleIds,
}: {
  scope: PlacesScope;
  bottleIds: readonly string[];
}) {
  const t = useText();
  const router = useRouter();
  const styles = useStyles();
  const racks = useRacks(scope);
  const write = usePlaceWrite(scope);
  const offline = useOffline();
  const [moved, setMoved] = useState<ReadonlySet<string>>(new Set());
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [at, setAt] = useState({ done: 0, count: 0 });
  const page = useRef<ScrollViewInstance>(null);
  // the move whose answer was lost, until the places say that it went through after all
  const [open, setOpen] = useState<Late | null>(null);
  const [late, setLate] = useState<Late | null>(null);

  const view = racks.data;
  if (open && view && arrived(view, open.step)) {
    // it is there: counted with the ones that moved, and not moved once more by the next tap
    const { step } = open;
    setOpen(null);
    setLate(open);
    setMoved((all) => new Set([...all, step.bottleId]));
    setOutcome((now) => now && withLate(now, step));
  }
  const { key: scopeKey } = scope;
  useEffect(() => {
    // part of what the wine's page says and Undo takes back, also when the person goes back now
    if (late) movedNotes.add(scopeKey, late.vintageId, { steps: [late.step], place: late.place });
  }, [late, scopeKey]);

  if (view === undefined)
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

  const rest = bottleIds.filter((id) => !moved.has(id) && findBottle(view, id).kind !== "gone");
  const first = rest[0] ? findBottle(view, rest[0]) : null;
  // in the order they go, so that a magnum among them is not placed unseen
  const sizes = sizesLine(
    t,
    rest.flatMap((id) => {
      const where = findBottle(view, id);
      if (where.kind === "gone") return [];
      const { formatMl } = where.bottle;
      return [formatMl === undefined ? { id } : { id, formatMl }];
    }),
  );
  const placed = rest.some((id) => findBottle(view, id).kind === "placed");
  const spotOf = (bottleId: string) => {
    const where = findBottle(view, bottleId);
    return where.kind === "placed"
      ? whereLabel(t, { unit: where.unit.label, row: where.bottle.row!, col: where.bottle.col! })
      : t("vintage.notPlaced");
  };

  async function send(steps: readonly Step[], left: number, place: string | null) {
    if (steps.length === 0 || !view || !first || first.kind === "gone") return;
    const { vintageId } = first.bottle;
    setOpen(null);
    setOutcome(null);
    setAt({ done: 0, count: steps.length });
    const result = await write.run(async () => {
      const run = await moveEach(steps, {
        send: (step) => sendStep(scope.api, step),
        reread: () => fetchRacks(scope.api).catch(() => undefined),
        onStep: (done) => write.current() && setAt({ done, count: steps.length }),
      });
      // told here, so that it is also when the person went back while they were on their way
      movedNotes.add(scope.key, vintageId, { steps: run.moved, place });
      return run;
    });
    if (result.status !== "done") return;
    const run = result.value;
    if (run.moved.length === steps.length && left === 0) return router.back();
    if (run.stopped?.open) setOpen({ step: run.stopped.step, place, vintageId });
    setMoved((all) => new Set([...all, ...run.moved.map((s) => s.bottleId)]));
    setOutcome({ ...run, left, asked: steps.length + left, place });
    // the spot was tapped further down: what became of it is said on top (and read out by itself)
    page.current?.scrollTo({ y: 0, animated: false });
  }

  const howFar = (count: number, of: number, place: string | null) =>
    place === null
      ? t("mobile.places.moveMany.offSome", { moved: count, count: of })
      : t("mobile.places.moveMany.some", { moved: count, count: of, place });

  const pick = (spot: Spot, label: string) => {
    const unit = view.units.find((u: RackUnit) => u.id === spot.locationId);
    const plan = unit ? planInto(view, rest, unit, spot) : null;
    if (plan) void send(plan.steps, plan.left, label);
  };

  const told = outcome ? (
    <HowFar howFar={howFar} outcome={outcome} spotOf={spotOf} still={rest.length} />
  ) : null;

  // all dealt with, or gone from the cellar: nothing is left to choose for
  if ((!first || first.kind === "gone") && !write.busy)
    return (
      <Screen edges={[]}>
        {told}
        <Card>
          {told ? null : <Text>{t("placement.goneMeanwhile")}</Text>}
          <Button kind="secondary" label={t("common.back")} onPress={router.back} />
        </Card>
      </Screen>
    );

  return (
    <Screen edges={[]} scroller={{ ref: page }}>
      <View accessible style={styles.bottles}>
        {first && first.kind !== "gone" ? (
          <Text variant="title">{wineLine(first.bottle)}</Text>
        ) : null}
        <Text tone="ink2">{t("bulk.moveTitle", { count: rest.length })}</Text>
        {sizes ? <Text>{sizes}</Text> : null}
      </View>
      {told}
      {view.units.length === 0 ? (
        <Card>
          <Text tone="ink2">{t("bulk.noPlaces")}</Text>
          <Button
            needsConnection
            label={t("moveBottle.createPlace")}
            onPress={() => router.push("/places/new")}
          />
        </Card>
      ) : (
        <>
          <Text tone="ink2" variant="small">
            {rest.length > 1
              ? t("mobile.places.moveMany.pickSpot", { count: rest.length - 1 })
              : t("moveBottle.pickSpot")}
          </Text>
          {offline ? <Notice message={t("mobile.shell.lookOnly")} tone="info" /> : null}
          {write.busy ? (
            <Loading
              label={t("mobile.places.moveMany.moving", {
                n: Math.min(at.done + 1, at.count),
                count: at.count,
              })}
              shape="working"
            />
          ) : null}
          <PlacePicker
            disabled={write.busy || offline}
            notPlaced={
              placed
                ? {
                    label: t("mobile.places.moveMany.takeOff"),
                    onPick: () => void send(planOut(view, rest), 0, null),
                  }
                : undefined
            }
            onPick={pick}
            units={view.units}
          />
        </>
      )}
    </Screen>
  );
}

/** How far it came, why each of the others stayed, and what the next tap does. */
function HowFar({
  outcome,
  howFar,
  spotOf,
  still,
}: {
  outcome: Outcome;
  howFar: (moved: number, of: number, place: string | null) => string;
  spotOf: (bottleId: string) => string;
  still: number;
}) {
  const t = useText();
  const { moved, stayed, stopped, left, asked, place } = outcome;
  const lines = [
    ...stayed.map((s) => `${spotOf(s.bottleId)}: ${errorText(t, s.error) ?? ""}`),
    left > 0 ? t("mobile.places.moveMany.noRoom", { count: left }) : null,
    stopped ? errorText(t, stopped.error) : null,
    stopped?.open ? t("mobile.places.moveMany.open") : null,
    still > 0 ? t("mobile.places.moveMany.goOn", { count: still }) : null,
  ].filter((line): line is string => Boolean(line));
  return (
    <Notice
      message={howFar(moved.length, asked, place)}
      note={lines.join("\n")}
      tone={stayed.length > 0 || stopped ? "danger" : "info"}
    />
  );
}

const useStyles = makeStyles(() => ({
  bottles: { gap: space.xs },
}));
