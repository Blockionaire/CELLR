import type { RackUnit } from "@cellr/domain";
import { Pressable, ScrollView, View } from "react-native";
import { useTranslations } from "use-intl";
import { bottleAt, type Spot } from "../../api/bottles";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";

/**
 * THE PLACE PICKER: where a bottle goes. The interface WP5 (adding a bottle) builds on and WP6 (Places) makes
 * complete (docs/mobile/NATIVE-APP-PLAN.md §3). For now it is the proof's flat grid: every place of the household
 * with its rows and spots, a free spot tappable, a taken one not. The data is `GET /racks` (api/bottles.ts
 * `fetchRacks`, key `racksKey` in api/keys.ts), fetched by the screen that shows the picker, so that the screen can
 * reload it after a 409 and show its own loading and error states.
 */
export interface PlacePickerProps {
  /** The household's places and what sits in each spot. */
  units: readonly RackUnit[];
  /** While a placement is on its way, nothing can be picked. */
  disabled?: boolean;
  /** A free spot was tapped. `label` is the place's name, for the message that follows. */
  onPick: (spot: Spot, label: string) => void;
}

export function PlacePicker({ units, disabled = false, onPick }: PlacePickerProps) {
  return (
    <View style={{ gap: space.lg }}>
      {units.map((unit) => (
        <Unit
          disabled={disabled}
          key={unit.id}
          onPick={(spot) => onPick(spot, unit.label)}
          unit={unit}
        />
      ))}
    </View>
  );
}

/** 36 points a spot and 4 more on each side to touch: 44, Apple's minimum. */
const SPOT = 36;
const REACH = 4;

function Unit({
  unit,
  disabled,
  onPick,
}: {
  unit: RackUnit;
  disabled: boolean;
  onPick: (spot: Spot) => void;
}) {
  const styles = useStyles();
  const t = useTranslations("mobile.places.picker");
  const rows = Array.from({ length: unit.rows }, (_, i) => i + 1);
  const cols = Array.from({ length: unit.cols }, (_, i) => i + 1);
  return (
    <View style={styles.unit}>
      <Text weight="medium">
        {unit.label}{" "}
        <Text tone="ink2" variant="small">
          {t("free", { count: unit.free })}
        </Text>
      </Text>
      <ScrollView contentContainerStyle={styles.scroller} horizontal>
        <View style={styles.grid}>
          {rows.map((row) => (
            <View key={row} style={styles.gridRow}>
              {cols.map((col) => {
                const taken = bottleAt(unit, row, col) !== null;
                return (
                  <Pressable
                    accessibilityLabel={t(taken ? "spotTaken" : "spotFree", { row, col })}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: disabled || taken }}
                    disabled={disabled || taken}
                    hitSlop={REACH}
                    key={col}
                    onPress={() => onPick({ locationId: unit.id, row, col })}
                    style={({ pressed }) => [
                      styles.spot,
                      taken ? styles.spotTaken : null,
                      pressed ? styles.spotPressed : null,
                    ]}
                  />
                );
              })}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  unit: { gap: space.sm },
  scroller: { padding: REACH },
  grid: { gap: REACH * 2 },
  gridRow: { flexDirection: "row", gap: REACH * 2 },
  spot: {
    width: SPOT,
    height: SPOT,
    borderRadius: SPOT / 2,
    borderWidth: 1.5,
    borderColor: colors.accentFg,
  },
  spotTaken: { backgroundColor: colors.raised, borderColor: colors.hairline },
  spotPressed: { backgroundColor: colors.accent },
}));
