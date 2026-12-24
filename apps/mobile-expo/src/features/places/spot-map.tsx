import type { RackUnit, WineType } from "@cellr/domain";
import { memo, useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { Pressable, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { useStage } from "../../ui/bottle";
import { PRESSED, PRESSED_STILL, useReducedMotion } from "../../ui/motion";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { spotLabel, type Translate } from "./copy";
import { WINE_TINT } from "./kinds";
import { DragGrid, RackScroll, type RackDrag } from "./drag";
import {
  BOARD,
  COL_NUMBER,
  GAP,
  PITCH,
  sameCell,
  SHELF_NUMBER,
  SPOT,
} from "./drag-model";
import { shelvesOf, type Cell } from "./model";

/** The bottle standing in a taken slot (the web's h-9). */
const BOTTLE = 36;
/** The shelf and position numbers stay inside their narrow cells at the largest Dynamic Type sizes. */
const NUMBER_SCALE = 1.3;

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
  /** Bottles can be held and dragged to another spot (drag.tsx); without it a spot is only tapped. */
  drag?: RackDrag;
}

/**
 * ONE PLACE FROM THE FRONT, as the web's RackGrid (apps/web/src/features/cellar/rack-grid.tsx; the flat grid of v1,
 * docs/mobile/NATIVE-APP-PLAN.md §2). Shelves top to bottom, each with a board under its bottles, positions left to
 * right, numbered on both edges, so a spot can be found in a 30 by 30 rack too. A wide place scrolls sideways; a tall
 * one is as tall as it is and scrolls with the page (a scroll inside the page's scroll would catch the page's own).
 * A taken spot is a round slot on its wine's stage with the bottle standing in it; a free one is a dashed circle,
 * with a plus in the accent where a bottle can go; the bottle being moved has the accent ring. Every spot is a
 * VoiceOver element of its own ("Shelf 2, spot 5: Producer · Wine 2019"), and the list (spot-list.tsx) reads the same
 * place shelf by shelf. A pressed spot shrinks a little, or dims under Reduce Motion, as a card does. A place of
 * hundreds of spots stays light: each spot is drawn again only when it changes, and its bottle is one flat shape. With
 * `drag` a held bottle lifts and goes where it is let go; what that shows lies over the spots and redraws none.
 */
export function SpotMap({
  unit,
  t,
  canTap,
  onTap,
  currentBottleId = null,
  hint,
  disabled = false,
  drag,
}: SpotMapProps) {
  const styles = useStyles();
  // Read once for the whole map, not once per spot.
  const reduced = useReducedMotion();
  const shelves = useMemo(() => shelvesOf(unit), [unit]);
  // One tap for every spot, the same across renders, so that a spot is drawn again only when it changes; it calls
  // the newest `onTap`.
  const latest = useRef(onTap);
  useLayoutEffect(() => {
    latest.current = onTap;
  }, [onTap]);
  const tap = useCallback((cell: Cell) => latest.current?.(cell), []);
  return (
    <RackScroll
      contentStyle={styles.scroller}
      drag={drag}
      label={t("placement.pickerLabel", { unit: unit.label })}
    >
      <DragGrid drag={drag} unit={unit}>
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
                  onTap={onTap && canTap(cell) ? tap : undefined}
                  reduced={reduced}
                  t={t}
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
      </DragGrid>
    </RackScroll>
  );
}

/**
 * The bottle in a taken spot: one flat shape in its wine's colour with a pale label (no shading, no shadow), light
 * enough for a place of hundreds of spots. Also the legend's (place-screen.tsx).
 */
export function FlatBottle({ type, height }: { type: WineType; height: number }) {
  return (
    <Svg height={height} viewBox="0 0 100 320" width={(height * 100) / 320}>
      <Path
        d="M40 4h20v92c0 24 26 36 26 66v140a14 14 0 0 1-14 14H28a14 14 0 0 1-14-14V162c0-30 26-42 26-66z"
        fill={WINE_TINT[type]}
      />
      <Rect fill="#fbf4ea" height={64} opacity={0.9} rx={4} width={56} x={22} y={196} />
    </Svg>
  );
}

/** The look of a spot, shared with the legend (place-screen.tsx) so that both say the same. */
export function useSpotLook() {
  return useStyles();
}

interface SpotProps {
  cell: Cell;
  t: Translate;
  current: boolean;
  hint: string | undefined;
  disabled: boolean;
  onTap: ((cell: Cell) => void) | undefined;
  /** Reduce Motion, read once by the map. */
  reduced: boolean;
}

/** Drawn again only when what it shows or does changed: a place read again makes new cells of the same spots. */
const sameSpot = (a: SpotProps, b: SpotProps): boolean =>
  sameCell(a.cell, b.cell) &&
  a.t === b.t &&
  a.current === b.current &&
  a.hint === b.hint &&
  a.disabled === b.disabled &&
  a.onTap === b.onTap &&
  a.reduced === b.reduced;

const Spot = memo(function Spot({ cell, t, current, hint, disabled, onTap, reduced }: SpotProps) {
  const styles = useStyles();
  const bottle = cell.bottle;
  const label = spotLabel(t, cell, current ? bottle?.bottleId : null);
  const stage = useStage(bottle?.type ?? "red");
  const look = [
    styles.spot,
    bottle ? [styles.taken, { backgroundColor: stage }] : onTap ? styles.free : styles.idle,
  ];
  const inside = bottle ? (
    <FlatBottle height={BOTTLE} type={bottle.type} />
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
        onPress={() => onTap(cell)}
        style={({ pressed }) => [
          ...look,
          pressed ? (reduced ? styles.pressedStill : styles.pressed) : null,
        ]}
      >
        {inside}
      </Pressable>
      {ring}
    </View>
  );
}, sameSpot);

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
  // A free spot that cannot be tapped here (the place's own map): a quieter outline, still 3:1 or more against the
  // page in both themes (the third ink), where the web's fainter one is not.
  idle: { borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.ink3 },
  ring: {
    position: "absolute",
    width: SPOT + 6,
    height: SPOT + 6,
    borderRadius: (SPOT + 6) / 2,
    borderWidth: 2,
    borderColor: colors.accentFg,
  },
  board: {
    height: BOARD.height,
    borderRadius: 2,
    marginLeft: SHELF_NUMBER + GAP / 2,
    marginTop: BOARD.above,
    marginBottom: BOARD.below,
    backgroundColor: colors.hairline,
  },
  // the card's rule (wine-card.tsx): a little smaller, or dimmed under Reduce Motion
  pressed: PRESSED,
  pressedStill: PRESSED_STILL,
  // the legend's swatches: a spot drawn small
  swatch: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
}));
