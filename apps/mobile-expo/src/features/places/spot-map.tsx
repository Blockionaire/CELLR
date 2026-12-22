import type { RackUnit } from "@cellr/domain";
import { useMemo } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { spotLabel, type Translate } from "./copy";
import { WINE_TINT } from "./kinds";
import { shelvesOf, type Cell } from "./model";

/** 36 points a spot and 4 more on each side to touch: 44, Apple's minimum. */
const SPOT = 36;
const REACH = 4;
const PITCH = SPOT + REACH * 2;
/** The shelf and position numbers stay inside their 36 points at the largest Dynamic Type sizes. */
const NUMBER_SCALE = 1.3;
const SHELF_NUMBER = 24;
const COL_NUMBER = 20;

export interface SpotMapProps {
  unit: RackUnit;
  t: Translate;
  /** Which spots can be tapped. Every other spot is read by VoiceOver, never pressed. */
  canTap: (cell: Cell) => boolean;
  onTap?: (cell: Cell) => void;
  /** The bottle being moved: its spot is marked "this bottle, now". */
  currentBottleId?: string | null;
  /** What tapping does, for VoiceOver ("Puts the bottle here"). */
  hint?: string;
  disabled?: boolean;
}

/**
 * ONE PLACE AS A FLAT MAP (docs/mobile/NATIVE-APP-PLAN.md §2, "3D cellar": the flat grid in v1). Shelves top to
 * bottom, positions left to right, numbered on both edges, so a spot can be found in a 30 by 30 rack too; a wide
 * place scrolls sideways. A free spot is an outline, a taken one is filled in its wine's colour, the bottle being
 * moved has the accent ring. Every spot is a VoiceOver element of its own ("Shelf 2, spot 5: Producer · Wine 2019"),
 * and the list (spot-list.tsx) reads the same place shelf by shelf. Nothing moves: no animation to reduce.
 */
export function SpotMap({
  unit,
  t,
  canTap,
  onTap,
  currentBottleId = null,
  hint,
  disabled = false,
}: SpotMapProps) {
  const styles = useStyles();
  const shelves = useMemo(() => shelvesOf(unit), [unit]);
  return (
    <ScrollView
      accessibilityLabel={t("placement.pickerLabel", { unit: unit.label })}
      contentContainerStyle={styles.scroller}
      horizontal
      showsHorizontalScrollIndicator
    >
      <View>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.row}
        >
          <View style={styles.corner} />
          {shelves[0]?.map((cell) => (
            <View key={cell.col} style={styles.colNumber}>
              <Text maxFontSizeMultiplier={NUMBER_SCALE} tone="ink3" variant="micro">
                {cell.col}
              </Text>
            </View>
          ))}
        </View>
        {shelves.map((cells, i) => (
          <View key={i} style={styles.row}>
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={styles.shelfNumber}
            >
              <Text maxFontSizeMultiplier={NUMBER_SCALE} tone="ink3" variant="micro">
                {i + 1}
              </Text>
            </View>
            {cells.map((cell) => (
              <Spot
                cell={cell}
                current={cell.bottle !== null && cell.bottle.bottleId === currentBottleId}
                disabled={disabled}
                hint={hint}
                key={cell.col}
                label={spotLabel(t, cell, currentBottleId)}
                onTap={onTap && canTap(cell) ? () => onTap(cell) : undefined}
              />
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function Spot({
  cell,
  label,
  current,
  hint,
  disabled,
  onTap,
}: {
  cell: Cell;
  label: string;
  current: boolean;
  hint: string | undefined;
  disabled: boolean;
  onTap: (() => void) | undefined;
}) {
  const styles = useStyles();
  const look = [
    styles.spot,
    cell.bottle
      ? { backgroundColor: WINE_TINT[cell.bottle.type], borderColor: "transparent" }
      : null,
    current ? styles.current : null,
    !onTap && !current && cell.bottle === null ? styles.idle : null,
  ];
  if (!onTap)
    return (
      <View style={styles.cell}>
        <View accessibilityLabel={label} accessible style={look} />
      </View>
    );
  return (
    <View style={styles.cell}>
      <Pressable
        accessibilityHint={hint}
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        hitSlop={REACH}
        onPress={onTap}
        style={({ pressed }) => [...look, pressed ? styles.pressed : null]}
      />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  scroller: { paddingVertical: space.xs, paddingRight: space.lg },
  row: { flexDirection: "row" },
  corner: { width: SHELF_NUMBER, height: COL_NUMBER },
  colNumber: { width: PITCH, height: COL_NUMBER, alignItems: "center", justifyContent: "flex-end" },
  shelfNumber: {
    width: SHELF_NUMBER,
    height: PITCH,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  cell: { width: PITCH, height: PITCH, alignItems: "center", justifyContent: "center" },
  spot: {
    width: SPOT,
    height: SPOT,
    borderRadius: SPOT / 2,
    borderWidth: 1.5,
    borderColor: colors.accentFg,
  },
  // A free spot that cannot be tapped here (the place's own map): a quieter outline.
  idle: { borderColor: colors.ink3 },
  current: { borderWidth: 3, borderColor: colors.accentFg },
  pressed: { backgroundColor: colors.accent, opacity: 0.85 },
}));
