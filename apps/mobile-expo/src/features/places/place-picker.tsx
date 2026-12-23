import type { RackUnit } from "@cellr/domain";
import { View } from "react-native";
import type { Spot } from "../../api/bottles";
import { Button } from "../../ui/button";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useText } from "./hooks";
import type { Cell } from "./model";
import { SpotList } from "./spot-list";
import { SpotMap } from "./spot-map";
import { usePlaceView, ViewToggle } from "./view-toggle";

/**
 * THE PLACE PICKER: where a bottle goes. Used by the scanner after a save (src/app/scan.tsx), by Places to move a
 * bottle (features/places/move-screen.tsx), and by WP5 (adding a bottle) and WP4 (a wine's bottles) next
 * (docs/mobile/NATIVE-APP-PLAN.md §3). Every place of the household with its shelves and spots, as a map or as a
 * list (the list first while VoiceOver is on); a free spot can be tapped, a taken one is read ("Shelf 2, spot 5:
 * Producer · Wine 2019"), never tapped.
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
}

export function PlacePicker({
  units,
  disabled = false,
  onPick,
  currentBottleId = null,
  notPlaced,
}: PlacePickerProps) {
  const styles = useStyles();
  const t = useText();
  const [view, setView] = usePlaceView();
  const hint = t("mobile.places.picker.hint");
  return (
    <View style={styles.picker}>
      {units.length > 0 ? <ViewToggle onChange={setView} t={t} value={view} /> : null}
      {units.map((unit) => {
        const pick = (cell: Cell) =>
          onPick({ locationId: unit.id, row: cell.row, col: cell.col }, unit.label);
        return (
          <View key={unit.id} style={styles.unit}>
            <Text accessibilityRole="header" weight="medium">
              {unit.label}{" "}
              <Text tone="ink2" variant="small">
                {unit.free === 0
                  ? t("mobile.places.picker.full")
                  : t("mobile.places.picker.free", { count: unit.free })}
              </Text>
            </Text>
            {view === "map" ? (
              <SpotMap
                canTap={(cell) => cell.bottle === null}
                currentBottleId={currentBottleId}
                disabled={disabled}
                hint={hint}
                onTap={pick}
                t={t}
                unit={unit}
              />
            ) : (
              <SpotList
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
