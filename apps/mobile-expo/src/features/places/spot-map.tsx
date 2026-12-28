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
import { Animated, Easing, Pressable, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { useStage } from "../../ui/bottle";
import { PRESSED, PRESSED_STILL, useReducedMotion } from "../../ui/motion";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { durations, space } from "../../ui/tokens";
import { landings } from "../../api/landings";
import { NO_CHANGE, RackMotion, spotKey } from "./arrivals";
import { spotLabel, type Translate } from "./copy";
import { WINE_TINT } from "./kinds";
import { DragGrid, RackScroll, type RackDrag } from "./drag";
import { BOARD, COL_NUMBER, GAP, PITCH, sameCell, SHELF_NUMBER, SPOT } from "./drag-model";
import { feel } from "./feel";
import { shelvesOf, type Cell } from "./model";
import { clicks, SLIDE_SECONDS, slideOrder, slideStarts, ALL_WITHIN } from "./slide-model";

/** How long the marks of a change stay: longer than every bottle of one add takes to settle, or one to lift away. */
const MOVING_FOR = ALL_WITHIN * 1000 + 300;
/** How far a bottle sliding in is turned at first (it settles straight). */
const SLIDE_TURN = "-12deg";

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
 * `drag` a held bottle lifts and goes where it is let go; what that shows lies over the spots and redraws none. A
 * bottle that comes into the place (or that this phone put there while the map was away, api/landings.ts) slides
 * into its spot, turned a little, and settles with a soft click, several one after another (slide-model.ts); one that
 * leaves it (taken out, or to another place) lifts up and away (arrivals.ts): only those spots are drawn again, at
 * most MOST_MOVING at once (more only tick), only while the map is on screen, never for a bottle a drag let go (it
 * shows its own landing), and nothing moves under Reduce Motion.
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
  useLayoutEffect(() => {
    const next = motion.read(unit, {
      shown: focused,
      dropped: (bottleId) => drag?.landed(bottleId) ?? false,
      landed: (bottleIds) => landings.take(bottleIds),
    });
    // what does not move (Reduce Motion, a whole import, a bottle only gone) clicks at once; the rest as it settles
    if (next.tick && (reduced || next.what === NO_CHANGE || next.what.arrived.size === 0))
      feel("land");
  }, [motion, unit, focused, drag, reduced]);
  // Several bottles that came at once settle one after another (slide-model.ts), each with its click, or only the
  // last one's when they come quickly.
  const order = useMemo(() => {
    const keys = slideOrder(
      [...moment.what.arrived].map((key) => {
        const [row, col] = key.split(":").map(Number);
        return { key, row: row ?? 0, col: col ?? 0 };
      }),
    );
    const starts = slideStarts(keys.length);
    return new Map(keys.map((k, i) => [k.key, Math.round((starts[i] ?? 0) * 1000)]));
  }, [moment]);
  useEffect(() => {
    if (moment.what === NO_CHANGE) return;
    const timers = reduced
      ? []
      : [...order.values()].flatMap((start, i) =>
          clicks(i, order.size)
            ? [setTimeout(() => feel("land"), start + SLIDE_SECONDS * 1000)]
            : [],
        );
    const over = setTimeout(motion.forget, MOVING_FOR);
    return () => {
      clearTimeout(over);
      for (const timer of timers) clearTimeout(timer);
    };
  }, [moment, motion, order, reduced]);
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
                const at = marks ? spotKey(cell.row, cell.col) : "";
                return (
                  <Spot
                    arrived={marks?.what.arrived.has(at) ? marks.turn : 0}
                    delay={marks ? (order.get(at) ?? 0) : 0}
                    cell={cell}
                    current={cell.bottle !== null && cell.bottle.bottleId === currentBottleId}
                    disabled={disabled}
                    hint={cell.bottle ? hint : freeHint}
                    key={cell.col}
                    left={marks?.what.left.get(at) ?? null}
                    leftTurn={marks?.what.left.has(at) ? marks.turn : 0}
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
  /** Which change brought this spot its bottle, or 0: it settles in once for each. */
  arrived: number;
  /** How long it waits for its turn, in milliseconds, when several came at once. */
  delay: number;
  /** The wine that just left this spot, and which change took it (0: none): it lifts away once. */
  left: WineType | null;
  leftTurn: number;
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
  a.delay === b.delay &&
  a.left === b.left &&
  a.leftTurn === b.leftTurn;

const Spot = memo(function Spot({
  cell,
  t,
  current,
  hint,
  disabled,
  onTap,
  reduced,
  arrived,
  delay,
  left,
  leftTurn,
}: SpotProps) {
  const styles = useStyles();
  const bottle = cell.bottle;
  const label = spotLabel(t, cell, current ? bottle?.bottleId : null);
  const stage = useStage(bottle?.type ?? "red");
  const look = [
    styles.spot,
    bottle ? [styles.taken, { backgroundColor: stage }] : onTap ? styles.free : styles.idle,
  ];
  const flat = bottle ? <FlatBottle height={BOTTLE} type={bottle.type} /> : null;
  const inside = bottle ? (
    arrived > 0 && !reduced ? (
      <Settle delay={delay} key={arrived}>
        {flat}
      </Settle>
    ) : (
      flat
    )
  ) : onTap ? (
    <Text maxFontSizeMultiplier={NUMBER_SCALE} tone="accent" variant="title">
      +
    </Text>
  ) : null;
  const ring = current ? <View pointerEvents="none" style={styles.ring} /> : null;
  const away = left && leftTurn > 0 && !reduced ? <LiftAway key={leftTurn} type={left} /> : null;
  if (!onTap)
    return (
      <View style={styles.cell}>
        <View accessibilityLabel={label} accessible style={look}>
          {inside}
        </View>
        {ring}
        {away}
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
      {away}
    </View>
  );
}, sameSpot);

/**
 * A bottle that came into the place (slide-model.ts, the racks' own way of it): after its turn's wait it glides into
 * its slot from above, turned a little, and settles straight with a small push past its rest. Unseen while it waits.
 */
function Settle({ children, delay }: { children: ReactNode; delay: number }) {
  const [fall] = useState(() => new Animated.Value(0));
  useLayoutEffect(() => {
    const settle = Animated.timing(fall, {
      toValue: 1,
      delay,
      duration: SLIDE_SECONDS * 1000,
      easing: Easing.out(Easing.back(0.8)),
      useNativeDriver: true,
    });
    settle.start();
    return () => settle.stop();
  }, [fall, delay]);
  return (
    <Animated.View
      style={{
        opacity: fall.interpolate({
          inputRange: [0, 0.25, 1],
          outputRange: [0, 1, 1],
          extrapolate: "clamp",
        }),
        transform: [
          { translateY: fall.interpolate({ inputRange: [0, 1], outputRange: [-SPOT * 0.6, 0] }) },
          { rotate: fall.interpolate({ inputRange: [0, 1], outputRange: [SLIDE_TURN, "0deg"] }) },
          {
            scale: fall.interpolate({
              inputRange: [0, 1],
              outputRange: [0.88, 1],
              extrapolate: "clamp",
            }),
          },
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
