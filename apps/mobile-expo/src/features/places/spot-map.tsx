import type { RackUnit } from "@cellr/domain";
import { useMemo } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { BottleGlyph, useStage } from "../../ui/bottle";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { spotLabel, type Translate } from "./copy";
import { shelvesOf, type Cell } from "./model";

/** The web's 44 px round slot (rack-grid.tsx), Apple's minimum target too, 6 points apart. */
const SPOT = 44;
const GAP = 6;
const PITCH = SPOT + GAP;
/** The bottle standing in a taken slot (the web's h-9). */
const BOTTLE = 36;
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
 * ONE PLACE FROM THE FRONT, as the web's RackGrid (apps/web/src/features/cellar/rack-grid.tsx; the flat grid of v1,
 * docs/mobile/NATIVE-APP-PLAN.md §2). Shelves top to bottom, each with a board under its bottles, positions left to
 * right, numbered on both edges, so a spot can be found in a 30 by 30 rack too; a wide place scrolls sideways. A taken
 * spot is a round slot on its wine's stage with the bottle standing in it; a free one is a dashed circle, with a plus
 * in the accent where a bottle can go; the bottle being moved has the accent ring. Every spot is a VoiceOver element of its own ("Shelf 2, spot 5: Producer · Wine 2019"),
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
          <View key={i}>
            <View style={styles.row}>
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
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={[styles.board, { width: cells.length * PITCH - GAP }]}
            />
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
  const bottle = cell.bottle;
  const stage = useStage(bottle?.type ?? "red");
  const look = [
    styles.spot,
    bottle ? [styles.taken, { backgroundColor: stage }] : onTap ? styles.free : styles.idle,
  ];
  const inside = bottle ? (
    <BottleGlyph height={BOTTLE} type={bottle.type} />
  ) : onTap ? (
    <Text maxFontSizeMultiplier={NUMBER_SCALE} tone="accent" variant="title">
      +
    </Text>
  ) : null;
  const ring = current ? <View pointerEvents="none" style={styles.ring} /> : null;
  if (!onTap)
    return (
      <View style={styles.cell}>
        <View accessibilityLabel={label} accessible style={look}>
          {inside}
        </View>
        {ring}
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
        onPress={onTap}
        style={({ pressed }) => [...look, pressed ? styles.pressed : null]}
      >
        {inside}
      </Pressable>
      {ring}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  scroller: { paddingVertical: space.xs, paddingHorizontal: space.xs, paddingRight: space.lg },
  row: { flexDirection: "row" },
  corner: { width: SHELF_NUMBER, height: COL_NUMBER },
  colNumber: { width: PITCH, height: COL_NUMBER, alignItems: "center", justifyContent: "flex-end" },
  shelfNumber: {
    width: SHELF_NUMBER,
    height: SPOT,
    alignItems: "flex-end",
    justifyContent: "center",
    paddingRight: space.xs,
  },
  cell: { width: PITCH, height: SPOT, alignItems: "center", justifyContent: "center" },
  spot: {
    width: SPOT,
    height: SPOT,
    borderRadius: SPOT / 2,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  taken: { borderWidth: 1, borderColor: colors.hairline },
  // A spot a bottle can go to: the web's "targeting" look.
  free: {
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: colors.accentFg,
    backgroundColor: colors.raised,
  },
  // A free spot that cannot be tapped here (the place's own map): a quieter outline.
  idle: { borderWidth: 1, borderStyle: "dashed", borderColor: colors.ink3, opacity: 0.6 },
  ring: {
    position: "absolute",
    width: SPOT + 6,
    height: SPOT + 6,
    borderRadius: (SPOT + 6) / 2,
    borderWidth: 2,
    borderColor: colors.accentFg,
  },
  board: {
    height: 3,
    borderRadius: 2,
    marginLeft: SHELF_NUMBER + GAP / 2,
    marginTop: 6,
    marginBottom: 8,
    backgroundColor: colors.hairline,
  },
  pressed: { transform: [{ scale: 0.95 }], opacity: 0.85 },
}));
