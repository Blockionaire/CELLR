import type { PlacedBottle, RackUnit } from "@cellr/domain";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Animated, Pressable, View, type Insets } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { spotLabel, type Translate } from "./copy";
import {
  CELL_GAP,
  cellSize,
  FLAT,
  LEAN,
  litCount,
  litOf,
  PERSPECTIVE,
  pushed,
  retentionOf,
  TAP_CELL,
  type Highlight,
  type PhaseOf,
  type Tilt,
} from "./floor-model";
import { WINE_TINT } from "./kinds";
import { shelvesOf, type Cell } from "./model";

export interface FloorPlanProps {
  unit: RackUnit;
  t: Translate;
  /** How wide the plan may be, in points. */
  width: number;
  /** Leaning (the old app's look) or straight from the front. */
  leaning: boolean;
  highlight: Highlight;
  phaseOf: PhaseOf;
  /** Reduce Motion: nothing moves, and a finger does not push the plan. */
  reduced: boolean;
  /** VoiceOver: the plan is one button that opens the place, which reads every spot. */
  screenReader: boolean;
  /** A tapped bottle: its wine. */
  onBottle: (bottle: PlacedBottle) => void;
  /** A bottle held: choose another spot for it. */
  onHold: (bottle: PlacedBottle) => void;
  /** The place itself, spot by spot (and for spots too small to tap). */
  onOpen: () => void;
  /** A finger pushes the plan: the page holds still under it. */
  onTouching: (touching: boolean) => void;
}

const deg = (v: Animated.Value) =>
  v.interpolate({ inputRange: [-360, 360], outputRange: ["-360deg", "360deg"] });

/** The dim of a bottle a highlight leaves out: the old app's. */
const DIMMED = 0.22;

/**
 * A PLACE AS A FLOOR PLAN, the old app's one 3D touch done better: every spot of the rack, cabinet or fridge as a small
 * square in its wine's colour (an outline when free), the whole place leaning back a little in perspective. A finger
 * sideways pushes it further (up to 18° either way) and it springs back when let go; "Straight from the front" sets it
 * flat. A highlight ("Ready now", a kind of wine) dims the rest to 22% and gives what it lights a gold ring that
 * pulses once. A tapped bottle opens its wine, a held one is moved; spots too small to tap open the place instead.
 *
 * Light: plain views, no GL (so never a second 3D context beside the 3D view), the lean and the push on the native
 * driver, and nothing runs unless a finger or a change moves it. Under Reduce Motion the plan stands still: no push, no
 * spring, no pulse, and the lean or the flat comes at once. With VoiceOver the plan is one button with what it holds,
 * which opens the place, where each spot is read.
 */
export function FloorPlan({
  unit,
  t,
  width,
  leaning,
  highlight,
  phaseOf,
  reduced,
  screenReader,
  onBottle,
  onHold,
  onOpen,
  onTouching,
}: FloorPlanProps) {
  const styles = useStyles();
  const shelves = useMemo(() => shelvesOf(unit), [unit]);
  const size = cellSize(unit.cols, width);
  const whole = screenReader || size < TAP_CELL;
  const rest: Tilt = leaning ? LEAN : FLAT;
  // How far a finger may stray from a spot it holds: the press area turns with the plan but does not follow its
  // perspective, so the outer rows of a tall leaning place are drawn further out than their press area.
  const retain = useMemo<Insets>(() => {
    const r = retentionOf(unit.rows, unit.cols, size);
    return { top: r, bottom: r, left: r, right: r };
  }, [unit.rows, unit.cols, size]);

  // The newest handlers, behind callbacks that stay the same, so that a spot is drawn again only when it changes (a
  // finger on a plan renders the page, and with it every plan, at its start and its end).
  const latest = useRef({ onBottle, onHold, onTouching });
  useLayoutEffect(() => {
    latest.current = { onBottle, onHold, onTouching };
  });
  const tapBottle = useCallback((b: PlacedBottle) => latest.current.onBottle(b), []);
  const holdBottle = useCallback((b: PlacedBottle) => latest.current.onHold(b), []);

  const [x] = useState(() => new Animated.Value(rest.x));
  const [y] = useState(() => new Animated.Value(rest.y));
  const restRef = useRef(rest);
  useEffect(() => {
    restRef.current = rest;
  });
  // The lean or the flat: sprung to, or at once under Reduce Motion.
  useEffect(() => {
    const to = leaning ? LEAN : FLAT;
    if (reduced) {
      x.setValue(to.x);
      y.setValue(to.y);
      return;
    }
    const go = Animated.parallel([
      Animated.spring(x, { toValue: to.x, useNativeDriver: true, speed: 10, bounciness: 4 }),
      Animated.spring(y, { toValue: to.y, useNativeDriver: true, speed: 10, bounciness: 4 }),
    ]);
    go.start();
    return () => go.stop();
  }, [leaning, reduced, x, y]);

  // The gold ring of what a highlight lights pulses once, for each new highlight.
  const [pulse] = useState(() => new Animated.Value(0));
  const key = highlight ? (highlight.kind === "ready" ? "ready" : highlight.type) : null;
  useEffect(() => {
    if (key === null || reduced) {
      pulse.setValue(0);
      return;
    }
    pulse.setValue(0);
    const once = Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 260, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 420, useNativeDriver: true }),
    ]);
    once.start();
    return () => once.stop();
  }, [key, reduced, pulse]);

  const holding = useRef(false);
  /** Where the plan was when the finger took it: mid-spring, not at rest. */
  const pushFrom = useRef<Tilt>(rest);
  // Gone while a finger pushes it: the page scrolls again (as the 3D view does).
  useEffect(
    () => () => {
      if (!holding.current) return;
      holding.current = false;
      latest.current.onTouching(false);
    },
    [],
  );
  const springBack = () => {
    const to = restRef.current;
    if (reduced) {
      x.setValue(to.x);
      y.setValue(to.y);
      return;
    }
    Animated.parallel([
      Animated.spring(x, { toValue: to.x, useNativeDriver: true, speed: 14, bounciness: 8 }),
      Animated.spring(y, { toValue: to.y, useNativeDriver: true, speed: 14, bounciness: 8 }),
    ]).start();
  };
  const push = usePanGesture({
    runOnJS: true,
    enabled: !reduced && !screenReader,
    // sideways pushes the plan; up and down stay the page's scroll
    activeOffsetX: [-10, 10],
    failOffsetY: [-12, 12],
    onActivate: () => {
      holding.current = true;
      pushFrom.current = { ...restRef.current };
      // a push during the spring back goes on from where the plan is
      x.stopAnimation((at) => {
        pushFrom.current = { ...pushFrom.current, x: at };
      });
      y.stopAnimation((at) => {
        pushFrom.current = { ...pushFrom.current, y: at };
      });
      latest.current.onTouching(true);
    },
    onUpdate: (event) => {
      if (!holding.current) return;
      const next = pushed(pushFrom.current, event.translationX, event.translationY, width);
      x.setValue(next.x);
      y.setValue(next.y);
    },
    onFinalize: () => {
      if (!holding.current) return;
      holding.current = false;
      latest.current.onTouching(false);
      springBack();
    },
  });

  const lit = litCount(unit, highlight, phaseOf);
  const label = [
    t("mobile.places.floor.label", { unit: unit.label }),
    t("racks.unitMeta", { used: unit.used, capacity: unit.capacity, free: unit.free }),
    highlight ? t("mobile.places.floor.lit", { count: lit }) : null,
  ]
    .filter(Boolean)
    .join(". ");

  const grid = (
    <Animated.View
      style={[
        styles.grid,
        {
          transform: [{ perspective: PERSPECTIVE }, { rotateX: deg(x) }, { rotateY: deg(y) }],
        },
      ]}
    >
      {shelves.map((cells, i) => (
        <View key={i} style={styles.row}>
          {cells.map((cell) => (
            <Spot
              cell={cell}
              key={cell.col}
              lit={cell.bottle ? litOf(cell.bottle, highlight, phaseOf) : null}
              onBottle={whole ? undefined : tapBottle}
              onHold={whole ? undefined : holdBottle}
              pulse={pulse}
              retain={retain}
              size={size}
              t={t}
            />
          ))}
        </View>
      ))}
    </Animated.View>
  );

  return (
    <View style={styles.plan}>
      <GestureDetector gesture={push}>
        {whole ? (
          <Pressable
            accessibilityHint={t("mobile.places.openHint")}
            accessibilityLabel={label}
            accessibilityRole="button"
            onPress={onOpen}
            style={styles.frame}
          >
            {grid}
          </Pressable>
        ) : (
          <View collapsable={false} style={styles.frame}>
            {grid}
          </View>
        )}
      </GestureDetector>
      {/* what a tap here does: a spot's wine, or (spots too small to tap) the place; VoiceOver has the button's hint */}
      <Text
        accessibilityElementsHidden={screenReader}
        importantForAccessibility={screenReader ? "no-hide-descendants" : "auto"}
        tone="ink3"
        variant="caption"
      >
        {whole ? t("mobile.places.floor.openPlanHint") : t("mobile.places.floor.tapHint")}
      </Text>
    </View>
  );
}

interface SpotProps {
  cell: Cell;
  t: Translate;
  size: number;
  lit: boolean | null;
  pulse: Animated.Value;
  onBottle: ((bottle: PlacedBottle) => void) | undefined;
  onHold: ((bottle: PlacedBottle) => void) | undefined;
  /** How far a finger may stray from the spot it holds (retentionOf). */
  retain: Insets;
}

/** Drawn again only when what it shows changed: a highlight redraws the spots it lights or dims, nothing else. */
const sameSpot = (a: SpotProps, b: SpotProps) =>
  a.cell.bottle?.bottleId === b.cell.bottle?.bottleId &&
  // what a tap opens, and what its label says
  a.cell.bottle?.vintageId === b.cell.bottle?.vintageId &&
  a.cell.bottle?.wineName === b.cell.bottle?.wineName &&
  a.cell.bottle?.producer === b.cell.bottle?.producer &&
  a.cell.bottle?.year === b.cell.bottle?.year &&
  a.cell.bottle?.type === b.cell.bottle?.type &&
  a.cell.row === b.cell.row &&
  a.cell.col === b.cell.col &&
  a.size === b.size &&
  a.lit === b.lit &&
  a.t === b.t &&
  a.onBottle === b.onBottle &&
  a.onHold === b.onHold &&
  a.retain === b.retain;

const Spot = memo(function Spot({
  cell,
  t,
  size,
  lit,
  pulse,
  onBottle,
  onHold,
  retain,
}: SpotProps) {
  const styles = useStyles();
  const bottle = cell.bottle;
  const box = { width: size, height: size, borderRadius: Math.max(2, size * 0.28) };
  const look = [
    styles.spot,
    box,
    bottle ? [styles.taken, { backgroundColor: WINE_TINT[bottle.type] }] : styles.free,
    lit === false ? { opacity: DIMMED } : null,
  ];
  const ring =
    lit === true ? (
      <Animated.View
        pointerEvents="none"
        style={[
          styles.ring,
          {
            width: size + 6,
            height: size + 6,
            borderRadius: box.borderRadius + 3,
            transform: [
              { scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.3] }) },
            ],
          },
        ]}
      />
    ) : null;
  if (bottle && onBottle && onHold)
    return (
      <View style={[styles.cell, { width: size, height: size }]}>
        <Pressable
          accessibilityHint={t("mobile.places.floor.spotHint")}
          accessibilityLabel={spotLabel(t, cell)}
          accessibilityRole="button"
          hitSlop={CELL_GAP / 2}
          onLongPress={() => onHold(bottle)}
          onPress={() => onBottle(bottle)}
          pressRetentionOffset={retain}
          style={({ pressed }) => [...look, pressed ? styles.pressed : null]}
        />
        {ring}
      </View>
    );
  return (
    <View style={[styles.cell, { width: size, height: size }]}>
      <View style={look} />
      {ring}
    </View>
  );
}, sameSpot);

const useStyles = makeStyles(({ colors }) => ({
  plan: { gap: 4 },
  frame: { alignItems: "center", paddingVertical: 12 },
  grid: { gap: CELL_GAP },
  row: { flexDirection: "row", gap: CELL_GAP },
  cell: { alignItems: "center", justifyContent: "center" },
  spot: {},
  taken: { borderWidth: 1, borderColor: colors.hairline },
  free: { borderWidth: 1, borderColor: colors.ink3, opacity: 0.6 },
  ring: { position: "absolute", borderWidth: 2, borderColor: colors.bronze },
  pressed: { opacity: 0.7 },
}));
