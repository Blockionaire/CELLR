import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { AccessibilityInfo, View } from "react-native";
import type { Spot } from "../../api/bottles";
import { moveBottleTo, NO_PLACE, type NoPlace } from "../../api/places";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Loading } from "../../ui/loading";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { chosenFrom } from "./chosen";
import { sizeText, whereLabel } from "./copy";
import { usePlacesScope, usePlaceWrite, useRacks, useText, type PlacesScope } from "./hooks";
import { findBottle, wineLine } from "./model";
import { PlacePicker } from "./place-picker";
import { Notice } from "../../ui/states";
import { MoveMany } from "./move-many-screen";
import { movedNotes } from "./moved";
import { LoadFailed, useOffline, WriteFailed } from "./states";
import { moveFailure, spotTakenMeanwhile } from "./writes";

/**
 * MOVE A BOTTLE to a free spot of any place, or take it off its spot: the real PlacePicker over `GET /racks`, and
 * `PATCH /bottles/:id { action: "move" }`. A spot taken meanwhile (409) reloads the places and says so; an answer
 * that never came leaves the choice to the person: the same spot again is harmless.
 *
 * `bottles`: several at once, chosen on a wine's page (move-many-screen.tsx). `tell`: that page is waiting to say what
 * was moved, with Undo (moved.ts).
 */
export function MoveBottleScreen() {
  const scope = usePlacesScope();
  const { bottle, bottles, tell } = useLocalSearchParams<{
    bottle?: string;
    bottles?: string;
    tell?: string;
  }>();
  if (!scope) return null;
  const ids = typeof bottles === "string" ? bottles.split(",").filter(Boolean) : [];
  if (ids.length > 1) return <MoveMany bottleIds={ids} key={scope.key} scope={scope} />;
  const one = ids[0] ?? bottle;
  if (typeof one !== "string") return null;
  return <Move bottleId={one} key={scope.key} scope={scope} tell={tell === "1"} />;
}

function Move({ scope, bottleId, tell }: { scope: PlacesScope; bottleId: string; tell: boolean }) {
  const t = useText();
  const router = useRouter();
  const styles = useStyles();
  const racks = useRacks(scope);
  const write = usePlaceWrite(scope);
  const offline = useOffline();
  const [note, setNote] = useState<string | null>(null);
  /** The spot that was tapped, shown with the bottle in it while the move is on its way; let go when it failed. */
  const [going, setGoing] = useState<Spot | null>(null);

  if (racks.data === undefined)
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

  const where = findBottle(racks.data, bottleId);
  if (where.kind === "gone")
    return (
      <Screen edges={[]}>
        <Card>
          <Text>{t("placement.goneMeanwhile")}</Text>
          <Button kind="secondary" label={t("mobile.places.backToPlaces")} onPress={router.back} />
        </Card>
      </Screen>
    );

  const { bottle } = where;
  const from =
    where.kind === "placed"
      ? { locationId: where.unit.id, row: bottle.row!, col: bottle.col! }
      : NO_PLACE;
  const now =
    where.kind === "placed"
      ? whereLabel(t, { unit: where.unit.label, row: bottle.row!, col: bottle.col! })
      : t("vintage.notPlaced");
  const units = racks.data.units;
  const size = sizeText(t, bottle.formatMl ?? null);

  async function move(to: Spot | NoPlace, unitLabel: string | null) {
    setNote(null);
    const result = await write.run(async () => {
      // only for the move that is sent: a second tap in the same moment sends nothing and lights nothing
      setGoing(to.locationId === null ? null : to);
      await moveBottleTo(scope.api, bottleId, to);
      // an older move of it that was not heard of is overtaken by this one, wherever it was asked for
      movedNotes.movedAgain(scope.key, bottle.vintageId, [bottleId]);
      if (tell)
        movedNotes.add(scope.key, bottle.vintageId, {
          steps: [{ bottleId, from, to }],
          place: unitLabel,
        });
    });
    if (result.status === "done") {
      // the page that asked for it says it itself
      if (tell) return router.back();
      AccessibilityInfo.announceForAccessibility(
        to.locationId === null
          ? t("moveBottle.movedOut")
          : t("moveBottle.moved", {
              where: whereLabel(t, { unit: unitLabel ?? "", row: to.row, col: to.col }),
            }),
      );
      router.back();
      return;
    }
    if (result.status !== "failed") return;
    setGoing(null);
    const kind = moveFailure(result.error);
    if (kind === "uncertain") return setNote(t("mobile.places.move.uncertain"));
    if (kind === "reload") {
      // Certain: nothing moved, and the map was out of date. Show the places as they are now.
      await racks.refetch();
      if (!write.current()) return;
      setNote(
        spotTakenMeanwhile(result.error)
          ? t("mobile.places.move.reloadedTaken")
          : t("mobile.places.move.reloaded"),
      );
    }
  }

  return (
    <Screen edges={[]}>
      <View accessible style={styles.bottle}>
        <Text variant="title">{wineLine(bottle)}</Text>
        {size ? <Text>{size}</Text> : null}
        <Text tone="ink2">{t("placement.now", { where: now })}</Text>
      </View>
      {write.error ? <WriteFailed error={write.error} note={note} t={t} /> : null}
      {units.length === 0 ? (
        <Card>
          <Text tone="ink2">{t("moveBottle.noPlaces")}</Text>
          <Button
            needsConnection
            label={t("moveBottle.createPlace")}
            onPress={() => router.push("/places/new")}
          />
        </Card>
      ) : (
        <>
          <Text tone="ink2" variant="small">
            {t("moveBottle.pickSpot")}
          </Text>
          {offline ? <Notice message={t("mobile.shell.lookOnly")} tone="info" /> : null}
          <PlacePicker
            chosen={chosenFrom(units, going, 1, bottle.type)}
            currentBottleId={bottleId}
            disabled={write.busy || offline}
            notPlaced={
              where.kind === "placed"
                ? { label: t("moveBottle.takeOut"), onPick: () => void move(NO_PLACE, null) }
                : undefined
            }
            onPick={(spot, label) => void move(spot, label)}
            units={units}
          />
        </>
      )}
      {write.busy ? <Loading label={t("mobile.places.move.moving")} shape="working" /> : null}
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  bottle: { gap: space.xs },
}));
