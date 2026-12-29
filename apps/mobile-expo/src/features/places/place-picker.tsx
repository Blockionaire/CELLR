import type { RackUnit } from "@cellr/domain";
import { useState } from "react";
import { View } from "react-native";
import type { Spot } from "../../api/bottles";
import { Button } from "../../ui/button";
import { Chip, ChipGroup } from "../../ui/chip";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import type { Chosen } from "./chosen";
import { feel } from "./feel";
import { useText } from "./hooks";
import { firstPlace, type Cell } from "./model";
import { SpotList } from "./spot-list";
import { SpotMap } from "./spot-map";
import { usePlaceView, ViewToggle } from "./view-toggle";

/**
 * THE PLACE PICKER: where a bottle goes. Used by the scanner after a save (src/app/scan.tsx), by Places to move a
 * bottle (features/places/move-screen.tsx), and by WP5 (adding a bottle) and WP4 (a wine's bottles) next
 * (docs/mobile/NATIVE-APP-PLAN.md §3). The household's places as a row of choices, and the chosen one with its shelves
 * and spots, as a map or as a list (the list first while VoiceOver is on): one place at a time, so that a household
 * of many large places does not draw them all at once. It opens on the place of the chosen spot, else the one the bottle
 * is in, else the first with a free spot. A free spot can be tapped, which is felt as a light tick, and shows the bottle
 * there once the screen says it is chosen; a taken one is read ("Shelf 2, spot 5: Producer · Wine 2019"), never tapped.
 *
 * The data is `GET /racks` (api/places.ts `fetchRacks`, key `racksKey`), fetched by the screen that shows the
 * picker, so that the screen reloads it after a 409 and shows its own loading, empty and error states. The picker
 * sends nothing itself: the screen does, one write at a time.
 */
export interface PlacePickerProps {
  /** The household's places and what sits in each spot. */
  units: readonly RackUnit[];
  /** While a placement is on its way, nothing can be picked. */
  disabled?: boolean;
  /** A free spot was tapped. `label` is the place's name, for the message that follows. */
  onPick: (spot: Spot, label: string) => void;
  /** The bottle being placed, when it has a spot already: that spot is marked "this bottle, now". */
  currentBottleId?: string | null;
  /**
   * "Not placed yet": a choice for no place at all (an add that leaves the bottle without one, a bottle taken off its
   * spot). Shown only when given. `label` replaces the words "Not placed yet".
   */
  notPlaced?: { onPick: () => void; label?: string; selected?: boolean } | undefined;
  /** A place that was just made for this bottle: the picker turns to it, once. */
  turnTo?: string | null;
  /**
   * The spots chosen for what is being placed (`chosenFrom` in chosen.ts), null while there are none: each shows the
   * bottle, lit, on the map and in the list. Required, so that no screen forgets that a tap must be seen.
   */
  chosen: Chosen | null;
}

export function PlacePicker({
  units,
  disabled = false,
  onPick,
  currentBottleId = null,
  notPlaced,
  turnTo = null,
  chosen: spots,
}: PlacePickerProps) {
  const styles = useStyles();
  const t = useText();
  const [view, setView] = usePlaceView();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [turned, setTurned] = useState<string | null>(null);
  if (turnTo !== turned) {
    // Adjusted while rendering (React's pattern for state that follows a change): another place can be chosen after.
    setTurned(turnTo);
    if (turnTo !== null) setChosenId(turnTo);
  }
  const hint = t("mobile.places.picker.hint");
  const freeOf = (unit: RackUnit) =>
    unit.free === 0
      ? t("mobile.places.picker.full")
      : t("mobile.places.picker.free", { count: unit.free });
  const chosen =
    units.find((unit) => unit.id === (chosenId ?? spots?.locationId)) ??
    firstPlace(units, currentBottleId);
  return (
    <View style={styles.picker}>
      {units.length > 0 ? <ViewToggle onChange={setView} t={t} value={view} /> : null}
      {units.length > 1 ? (
        <ChipGroup radio title={t("mobile.places.picker.choose")}>
          {units.map((unit) => (
            <Chip
              accessibilityLabel={`${unit.label} ${freeOf(unit)}`}
              key={unit.id}
              label={unit.label}
              onPress={() => setChosenId(unit.id)}
              role="radio"
              selected={unit.id === chosen?.id}
            />
          ))}
        </ChipGroup>
      ) : null}
      {(chosen ? [chosen] : []).map((unit) => {
        const pick = (cell: Cell) => {
          feel("land");
          // stays on this place: when the spot turns out to be taken, another one here is the next choice
          setChosenId(unit.id);
          onPick({ locationId: unit.id, row: cell.row, col: cell.col }, unit.label);
        };
        return (
          <View key={unit.id} style={styles.unit}>
            <Text accessibilityRole="header" weight="medium">
              {unit.label}{" "}
              <Text tone="ink2" variant="small">
                {freeOf(unit)}
              </Text>
            </Text>
            {view === "map" ? (
              <SpotMap
                canTap={(cell) => cell.bottle === null}
                chosen={spots}
                currentBottleId={currentBottleId}
                disabled={disabled}
                hint={hint}
                onTap={pick}
                t={t}
                unit={unit}
              />
            ) : (
              <SpotList
                chosen={spots}
                currentBottleId={currentBottleId}
                disabled={disabled}
                freeHint={hint}
                onFree={pick}
                t={t}
                unit={unit}
              />
            )}
          </View>
        );
      })}
      {notPlaced ? (
        <Button
          disabled={disabled || notPlaced.selected === true}
          kind="secondary"
          label={notPlaced.label ?? t("mobile.places.picker.notPlaced")}
          onPress={notPlaced.onPick}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  picker: { gap: space.lg },
  unit: { gap: space.sm },
}));
