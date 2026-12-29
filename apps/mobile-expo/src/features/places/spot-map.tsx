import type { RackUnit, WineType } from "@cellr/domain";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useIsFocused } from "expo-router";
import { Animated, Easing, Pressable, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { useStage } from "../../ui/bottle";
import { Icon } from "../../ui/icon";
import { PRESSED, PRESSED_STILL, useReducedMotion } from "../../ui/motion";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { durations, space } from "../../ui/tokens";
import { NO_CHANGE, RackMotion, spotKey } from "./arrivals";
import { onChosen, orderIn, type Chosen } from "./chosen";
import { chosenLabel, spotLabel, type Translate } from "./copy";
import { WINE_TINT } from "./kinds";
import { DragGrid, RackScroll, type RackDrag } from "./drag";
import { BOARD, COL_NUMBER, GAP, PITCH, sameCell, SHELF_NUMBER, SPOT } from "./drag-model";
import { feel } from "./feel";
import { shelvesOf, type Cell } from "./model";

/** How long the marks of a change stay: longer than a bottle takes to settle or to lift away. */
const MOVING_FOR = 1500;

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
  /** The same for a free spot, where bottles can be tapped as well. */
  freeHint?: string;
  disabled?: boolean;
  /**
   * The spots chosen for what is being placed (chosen.ts): the bottle lies there already, lit. Null: none chosen yet.
   * Absent where nothing is being chosen (a place that is only looked at).
   */
  chosen?: Chosen | null | undefined;
  /**
   * The empty spot whose sheet is open (place-screen.tsx): ringed as "this spot", and nothing more, for which bottle
   * comes there is what the sheet asks.
   */
  asking?: { row: number; col: number } | null;
  /** Bottles can be held and dragged to another spot (drag.tsx); without it a spot is only tapped. */
  drag?: RackDrag;
}

const NO_ORDER: ReadonlyMap<string, number> = new Map();

/**
 * ONE PLACE FROM THE FRONT, as the web's RackGrid (apps/web/src/features/cellar/rack-grid.tsx; the flat grid of v1,
 * docs/mobile/NATIVE-APP-PLAN.md §2). Shelves top to bottom, each with a board under its bottles, positions left to
 * right, numbered on both edges, so a spot can be found in a 30 by 30 rack too. A wide place scrolls sideways; a tall
 * one is as tall as it is and scrolls with the page (a scroll inside the page's scroll would catch the page's own).
 * A taken spot is a round slot on its wine's stage with the bottle standing in it; a free one is a dashed circle,
 * with a plus in the accent where a bottle can go; the bottle being moved has the accent ring. A chosen spot (`chosen`)
 * shows the bottle itself in its wine's colour, in a thick glowing ring with a check mark, or its number when several
 * go together: it fades and grows in softly, or is there at once under Reduce Motion. Every spot is a
 * VoiceOver element of its own ("Shelf 2, spot 5: Producer · Wine 2019"), and the list (spot-list.tsx) reads the same
 * place shelf by shelf. A pressed spot shrinks a little, or dims under Reduce Motion, as a card does. A place of
 * hundreds of spots stays light: each spot is drawn again only when it changes, and its bottle is one flat shape. With
 * `drag` a held bottle lifts and goes where it is let go; what that shows lies over the spots and redraws none. A
 * bottle that comes into the place settles into its spot with a soft tick, and one that leaves it (taken out, or to
 * another place) lifts up and away (arrivals.ts): only those spots are drawn again, at most MOST_MOVING at once (more
 * only tick), only while the map is on screen, never for a bottle a drag let go (it shows its own landing), and nothing
 * moves under Reduce Motion.
 */
export function SpotMap({
  unit,
  t,
  canTap,
  onTap,
  currentBottleId = null,
  hint,
  freeHint = hint,
  disabled = false,
  chosen,
  asking = null,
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
  // What came into the place and what left it since the last reading (arrivals.ts), before the first paint so a
  // bottle that comes in is never seen standing before it settles. Only on screen; a bottle a drag let go is the
  // drag's to show. Each reading replaces the last one's marks, and they are forgotten once the motion had its time.
  const focused = useIsFocused();
  const [motion] = useState(() => new RackMotion(unit));
  const moment = useSyncExternalStore(motion.subscribe, motion.current);
  const order = orderIn(chosen, unit.id);
  // The spots that showed the bottle before this reading: one that comes to lie there was seen and felt already.
  const seen = useRef(NO_ORDER);
  useLayoutEffect(() => {
    const next = motion.read(unit, {
      shown: focused,
      dropped: (bottleId) =>
        (drag?.landed(bottleId) ?? false) || onChosen(unit, bottleId, seen.current),
    });
    if (next.tick) feel("land");
  }, [motion, unit, focused, drag]);
  useLayoutEffect(() => {
    // after the reading above, so that it still knows what was shown before it
    seen.current = orderIn(chosen, unit.id);
  }, [chosen, unit]);
  useEffect(() => {
    if (moment.what === NO_CHANGE) return;
    const over = setTimeout(motion.forget, MOVING_FOR);
    return () => clearTimeout(over);
  }, [moment, motion]);
  const marks = moment.what === NO_CHANGE ? null : moment;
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
              {cells.map((cell) => {
                // only while something moves is a spot looked up in the marks
                const at = marks || order.size > 0 ? spotKey(cell.row, cell.col) : "";
                // a spot that was taken meanwhile shows what lies there
                const nth = cell.bottle ? 0 : (order.get(at) ?? 0);
                return (
                  <Spot
                    arrived={marks?.what.arrived.has(at) ? marks.turn : 0}
                    asked={!cell.bottle && asking?.row === cell.row && asking.col === cell.col}
                    cell={cell}
                    choosing={Boolean(chosen)}
                    chosenOf={nth > 0 ? (chosen?.of ?? 0) : 0}
                    chosenType={nth > 0 ? (chosen?.type ?? null) : null}
                    current={cell.bottle !== null && cell.bottle.bottleId === currentBottleId}
                    disabled={disabled}
                    hint={cell.bottle ? hint : freeHint}
                    key={cell.col}
                    left={marks?.what.left.get(at) ?? null}
                    leftTurn={marks?.what.left.has(at) ? marks.turn : 0}
                    nth={nth}
                    onTap={onTap && canTap(cell) ? tap : undefined}
                    reduced={reduced}
                    t={t}
                  />
                );
              })}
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

/** A bottle whose wine is not known yet: a grey that stands out on the light and the dark page alike. */
const UNKNOWN_TINT = "#8a7f78";

/**
 * The bottle in a taken spot: one flat shape in its wine's colour with a pale label (no shading, no shadow), light
 * enough for a place of hundreds of spots. Also the legend's (place-screen.tsx). Null: the wine is not known yet.
 */
export function FlatBottle({ type, height }: { type: WineType | null; height: number }) {
  return (
    <Svg height={height} viewBox="0 0 100 320" width={(height * 100) / 320}>
      <Path
        d="M40 4h20v92c0 24 26 36 26 66v140a14 14 0 0 1-14 14H28a14 14 0 0 1-14-14V162c0-30 26-42 26-66z"
        fill={type ? WINE_TINT[type] : UNKNOWN_TINT}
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
  /** Which change brought this spot its bottle, or 0: it settles in once for each. */
  arrived: number;
  /** The wine that just left this spot, and which change took it (0: none): it lifts away once. */
  left: WineType | null;
  leftTurn: number;
  /** A spot is chosen, here or in another place: from then on each one says whether it is. */
  choosing: boolean;
  /** Its sheet is open: ringed, still empty. */
  asked: boolean;
  /** Which of the bottles being placed goes here, from 1 (0: none), of how many, and the wine's colour. */
  nth: number;
  chosenOf: number;
  chosenType: WineType | null;
}

/** Drawn again only when what it shows or does changed: a place read again makes new cells of the same spots. */
const sameSpot = (a: SpotProps, b: SpotProps): boolean =>
  sameCell(a.cell, b.cell) &&
  a.t === b.t &&
  a.current === b.current &&
  a.hint === b.hint &&
  a.disabled === b.disabled &&
  a.onTap === b.onTap &&
  a.reduced === b.reduced &&
  a.arrived === b.arrived &&
  a.left === b.left &&
  a.leftTurn === b.leftTurn &&
  a.choosing === b.choosing &&
  a.asked === b.asked &&
  a.nth === b.nth &&
  a.chosenOf === b.chosenOf &&
  a.chosenType === b.chosenType;

const Spot = memo(function Spot({
  cell,
  t,
  current,
  hint,
  disabled,
  onTap,
  reduced,
  arrived,
  left,
  leftTurn,
  choosing,
  asked,
  nth,
  chosenOf,
  chosenType,
}: SpotProps) {
  const styles = useStyles();
  const bottle = cell.bottle;
  const chosen = nth > 0;
  const label = chosen
    ? chosenLabel(t, cell, nth, chosenOf)
    : spotLabel(t, cell, current ? bottle?.bottleId : null);
  const stage = useStage(bottle?.type ?? chosenType ?? "red");
  const look = [
    styles.spot,
    bottle || chosenType
      ? [styles.taken, { backgroundColor: stage }]
      : chosen
        ? styles.unknown
        : onTap
          ? styles.free
          : styles.idle,
  ];
  const flat = bottle ? <FlatBottle height={BOTTLE} type={bottle.type} /> : null;
  const inside = chosen ? (
    <Appear still={reduced}>
      <FlatBottle height={BOTTLE} type={chosenType} />
    </Appear>
  ) : bottle ? (
    arrived > 0 && !reduced ? (
      <Settle key={arrived}>{flat}</Settle>
    ) : (
      flat
    )
  ) : onTap ? (
    <Text maxFontSizeMultiplier={NUMBER_SCALE} tone="accent" variant="title">
      +
    </Text>
  ) : null;
  const lit = chosen || asked;
  const ring = lit ? (
    <Appear still={reduced} style={styles.over}>
      <View style={styles.chosenRing} />
      {chosen ? <ChosenBadge nth={nth} of={chosenOf} style={styles.badgeAt} /> : null}
    </Appear>
  ) : current ? (
    <View pointerEvents="none" style={styles.ring} />
  ) : null;
  const away = left && leftTurn > 0 && !reduced ? <LiftAway key={leftTurn} type={left} /> : null;
  if (!onTap)
    return (
      <View style={[styles.cell, lit ? styles.above : null]}>
        <View
          accessibilityLabel={label}
          accessibilityState={chosen ? { selected: true } : undefined}
          accessible
          style={look}
        >
          {inside}
        </View>
        {ring}
        {away}
      </View>
    );
  return (
    <View style={[styles.cell, lit ? styles.above : null]}>
      <Pressable
        accessibilityHint={chosen ? undefined : hint}
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={choosing ? { disabled, selected: chosen } : { disabled }}
        // iOS says "selected" by itself, and nothing for a spot that is not
        accessibilityValue={
          choosing && !chosen ? { text: t("mobile.places.picker.notSelected") } : undefined
        }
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
      {away}
    </View>
  );
}, sameSpot);

/** The chosen spot's mark, so that it is not told by its colour alone: a check, or the bottle's number of several. */
export function ChosenBadge({
  nth,
  of,
  style,
}: {
  nth: number;
  of: number;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.badge, style]}
    >
      {of > 1 ? (
        <Text
          maxFontSizeMultiplier={NUMBER_SCALE}
          tone="onAccent"
          variant="micro"
          weight="semibold"
        >
          {nth}
        </Text>
      ) : (
        <Icon color="accentInk" name="checkmark" size={11} weight="semibold" />
      )}
    </View>
  );
}

/** What shows that a spot was chosen: it fades and grows in, softly and once; at once under Reduce Motion. */
function Appear({
  children,
  still,
  style,
}: {
  children: ReactNode;
  still: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const [shown] = useState(() => new Animated.Value(still ? 1 : 0));
  useLayoutEffect(() => {
    if (still) return shown.setValue(1);
    const appear = Animated.timing(shown, {
      toValue: 1,
      duration: durations.base,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    appear.start();
    return () => appear.stop();
  }, [shown, still]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        style,
        {
          opacity: shown,
          transform: [{ scale: shown.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** A bottle that came into the place: it drops into its slot from above and settles with a small bounce. */
function Settle({ children }: { children: ReactNode }) {
  const [fall] = useState(() => new Animated.Value(0));
  useLayoutEffect(() => {
    const settle = Animated.spring(fall, {
      toValue: 1,
      useNativeDriver: true,
      speed: 12,
      bounciness: 8,
    });
    settle.start();
    return () => settle.stop();
  }, [fall]);
  return (
    <Animated.View
      style={{
        opacity: fall.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }),
        transform: [
          { translateY: fall.interpolate({ inputRange: [0, 1], outputRange: [-SPOT * 0.6, 0] }) },
          { scale: fall.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}

/** A bottle that left the place: it rises out of its spot and fades, above the spot's edge, then is gone. */
function LiftAway({ type }: { type: WineType }) {
  const styles = useStyles();
  const [rise] = useState(() => new Animated.Value(0));
  useLayoutEffect(() => {
    const away = Animated.timing(rise, {
      toValue: 1,
      duration: durations.slow,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    away.start();
    return () => away.stop();
  }, [rise]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.leaving,
        {
          opacity: rise.interpolate({ inputRange: [0, 0.4, 1], outputRange: [1, 0.9, 0] }),
          transform: [
            { translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [0, -SPOT * 0.8] }) },
          ],
        },
      ]}
    >
      <FlatBottle height={BOTTLE} type={type} />
    </Animated.View>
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
  // A free spot that cannot be tapped here (the place's own map without a connection): a quieter outline, still 3:1 or more against the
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
  // A chosen spot: over its neighbours, so that its glow and its mark are whole.
  above: { zIndex: 1 },
  over: {
    position: "absolute",
    width: PITCH,
    height: SPOT + 6,
    alignItems: "center",
    justifyContent: "center",
  },
  chosenRing: {
    width: SPOT + 6,
    height: SPOT + 6,
    borderRadius: (SPOT + 6) / 2,
    borderWidth: 3,
    borderColor: colors.accentFg,
    boxShadow: `0 0 10px 2px ${colors.accentFg}`,
  },
  unknown: { borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.raised },
  badge: {
    minWidth: 18,
    minHeight: 18,
    paddingHorizontal: 3,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: colors.surface,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeAt: { position: "absolute", top: -4, right: -3 },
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
  // a bottle lifting out of its spot: over the spot, not clipped by its round edge
  leaving: { position: "absolute" },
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
