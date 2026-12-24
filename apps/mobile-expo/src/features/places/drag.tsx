import type { PlacedBottle, RackUnit, RackView } from "@cellr/domain";
import { memo, useCallback, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import {
  Animated,
  ScrollView,
  View,
  type HostInstance,
  type ScrollViewInstance,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { GestureDetector, GestureStateManager, usePanGesture } from "react-native-gesture-handler";
import { makeStyles } from "../../ui/theme";
import {
  bottleOn,
  canLand,
  EDGE_ARMED,
  edgeSpeed,
  freeSpotsIn,
  hasShifted,
  letGo,
  mapSize,
  middleOf,
  minus,
  partShown,
  plus,
  samePart,
  scrolledTo,
  spotAt,
  SPOT,
  wasPress,
  type At,
  type Drop,
  type LetGo,
  type Part,
  type Point,
  type Stand,
} from "./drag-model";
import { feel } from "./feel";

/**
 * DRAGGING A BOTTLE, the finger's side: hold a bottle, it lifts, drag it to another spot, let go. What a drop does is
 * decided in drag-model.ts; the page around it (the lifted bottle, the scrolling) is drag-page.tsx; saving is the
 * place's screen.
 *
 * - One gesture for a whole rack, not one per spot. It starts only after HOLD ms on the same place: a finger that moves
 *   before that is the page's scroll, the rack's, the back swipe or the pull to refresh, and a shorter touch is a tap.
 *   A touch that starts on no bottle gives the gesture up at once, so an empty spot never holds the page.
 * - Nothing in the rack is drawn again while the finger moves: the lifted bottle and the mark under it are two views
 *   moved by the native side, and only the free spots on the screen light up.
 * - A bottle that was held and never dragged was only pressed: letting go does what a tap does.
 * - The bottle goes back when what is under the finger is no longer what the person was aiming at: the rack moved on
 *   its page (a line appeared above it), or it went away.
 */

/** How long a finger rests on a bottle before it lifts. */
export const HOLD = 300;
/** The lifted bottle: a little bigger, and above the finger, so that the finger does not cover it. */
const GROWN = 1.25;
const RAISED = -34;
/** How long a bottle glides to its spot, or back. */
const GLIDE = 180;
/** A tap this soon after a drag is the end of that drag, not a tap. */
const AFTER_DRAG = 250;

/** What the screen shows of a drag; null when nothing is lifted. */
export interface Lifted {
  bottle: PlacedBottle;
  /** The spot it was lifted from; null for a bottle that had no place. */
  from: At | null;
  /** The finger is still down: the free spots light up, and nothing scrolls but the edges. */
  held: boolean;
}

/** Why nothing was sent, for the screen to say: it could not lift, or it cannot trade places. */
export type NotDragged = "offline" | "saving" | "noSwap";

interface Now {
  /** The places as they are shown. */
  view: Pick<RackView, "units" | "unplaced">;
  unitId: string;
  /** Why no bottle lifts at the moment. */
  blocked: "offline" | "saving" | null;
  /** Reduce Motion: nothing grows or glides. */
  reduced: boolean;
  onDrop: (drop: Drop) => void;
  onBack: (why: NotDragged) => void;
  /** Held, and let go without dragging: what a tap on it does. */
  onPress: (bottle: PlacedBottle, from: At | null) => void;
}

/** What a gesture says of the finger: within its own view, and in the window. */
interface Touch {
  x: number;
  y: number;
  absoluteX: number;
  absoluteY: number;
}

interface Box extends Point {
  width: number;
  height: number;
}

/** Where everything stood when the bottle lifted, in the window's points. */
interface Ground {
  layer: Box;
  /** The rack's own frame (what shows of a wide place). */
  left: number;
  right: number;
  grid: Point;
  /** Where the rack stood on its page; null when that could not be measured. */
  stand: Stand | null;
  pageAt: number;
  rackAt: number;
}

interface Scroller {
  view: ScrollViewInstance | null;
  at: number;
  content: number;
}

const boxOf = (view: HostInstance | null): Promise<Box | null> =>
  new Promise((resolve) => {
    if (!view) return resolve(null);
    view.measureInWindow((x, y, width, height) => resolve({ x, y, width, height }));
  });

/** A value the native side moves by itself: setting it draws no React component again. */
const moved = (value: number) => new Animated.Value(value, { useNativeDriver: true });

/**
 * One place's drag. Made once per screen and given the newest places and handlers after each render (`update`), as the
 * stars' slider is (features/cellar/parts.tsx).
 */
export class RackDrag {
  /** The lifted bottle's middle, within the page. */
  readonly x = moved(0);
  readonly y = moved(0);
  readonly raise = moved(0);
  readonly grow = moved(1);
  /** The middle of the spot under the finger, within the rack; `marked` 0 hides the mark. */
  readonly markX = moved(0);
  readonly markY = moved(0);
  readonly marked = moved(0);

  private now: Now | null = null;
  private lifted: Lifted | null = null;
  /** The part of the rack whose free spots are lit. */
  private lit: Part | null = null;
  private readonly listeners = new Set<() => void>();
  private ground: Ground | null = null;
  private finger: Point = { x: 0, y: 0 };
  private start: Point = { x: 0, y: 0 };
  private down = false;
  /** The bottle under the finger from the moment it is held, lifted or about to be. */
  private holding: Pick<Lifted, "bottle" | "from"> | null = null;
  /** The finger is down on a bottle that may not lift: the reason was said, and it is no tap either. */
  private refused = false;
  /** How far the finger has been from where it held. */
  private farthest = 0;
  private armed = false;
  private over: At | null = null;
  /** Goes up with every lift, and when the screen goes: what an earlier one still had to do is dropped. */
  private turn = 0;
  private frame: number | null = null;
  private frameAt = 0;
  private endedAt = 0;

  private layer: HostInstance | null = null;
  private grid: HostInstance | null = null;
  private rackFrame: HostInstance | null = null;
  private readonly page: Scroller = { view: null, at: 0, content: 0 };
  private readonly rack: Scroller = { view: null, at: 0, content: 0 };

  readonly update = (now: Now) => {
    this.now = now;
    // The places were read again under a held bottle: the same spot may do something else now.
    if (!this.lifted?.held) return;
    this.follow();
    this.light();
    void this.checkStand();
  };

  // ---- What the screen reads ----

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly shown = (): Lifted | null => this.lifted;
  /**
   * Whether `bottleId` was just let go on a spot by this drag, asked once (the map's motion, arrivals.ts): its landing
   * is the drag's own glide, so the spot does not settle it again, whether the glide is still going or already over.
   */
  readonly landed = (bottleId: string): boolean => this.dropped.delete(bottleId);
  private readonly dropped = new Set<string>();
  private show(next: Lifted | null) {
    this.lifted = next;
    this.lit = this.partLit();
    this.tell();
  }
  private tell() {
    for (const listener of this.listeners) listener();
  }

  /** The part of the rack to light, null when no bottle is held. The same object as long as it is the same part. */
  readonly litPart = (): Part | null => this.lit;
  private partLit(): Part | null {
    const { ground, unit } = this;
    if (!ground || !unit || !this.lifted?.held) return null;
    const { layer, left, right } = ground;
    const grid = this.gridNow(ground);
    return partShown(
      unit,
      minus({ x: left, y: layer.y }, grid),
      minus({ x: right, y: layer.y + layer.height }, grid),
    );
  }
  /** After scrolling: the shelves that came into view light up too. */
  private light() {
    const next = this.partLit();
    if (samePart(this.lit, next)) return;
    this.lit = next;
    this.tell();
  }

  /** Whether a tap that comes in now belongs to a drag that is going on or only just ended. */
  readonly dragging = (): boolean =>
    this.refused || this.lifted !== null || Date.now() - this.endedAt < AFTER_DRAG;

  // ---- Where things are ----

  readonly setLayer = (view: HostInstance | null) => {
    this.layer = view;
  };
  readonly setGrid = (view: HostInstance | null) => {
    this.grid = view;
  };
  readonly setRackFrame = (view: HostInstance | null) => {
    this.rackFrame = view;
  };
  readonly setPage = (view: ScrollViewInstance | null) => {
    this.page.view = view;
  };
  readonly setRack = (view: ScrollViewInstance | null) => {
    this.rack.view = view;
    // a rack that is drawn afresh (the list was shown in between) starts at its left edge
    this.rack.at = 0;
  };
  readonly pageSized = (_width: number, height: number) => {
    this.page.content = height;
    if (this.lifted?.held) void this.checkStand();
  };
  readonly rackSized = (width: number) => {
    this.rack.content = width;
  };
  readonly pageScrolled = (y: number) => {
    this.page.at = y;
    this.scrolled();
  };
  readonly rackScrolled = (x: number) => {
    this.rack.at = x;
    this.scrolled();
  };
  private scrolled() {
    if (!this.lifted?.held) return;
    this.follow();
    this.light();
  }

  /** Where the rack stands on its page: the distance between the two, which scrolling leaves as it is. */
  private async stand(): Promise<Stand | null> {
    const [rack, page] = await Promise.all([
      boxOf(this.rackFrame),
      boxOf(this.page.view?.getInnerViewRef() ?? null),
    ]);
    return rack && page ? { ...minus(rack, page), width: rack.width } : null;
  }

  /**
   * After the page was drawn again under a held bottle. When a line above the rack appeared or went, the rack is no
   * longer where it was measured and another spot lies under the finger: the bottle goes back, rather than to a spot
   * the person did not aim at.
   */
  private async checkStand() {
    const { turn } = this;
    const now = await this.stand();
    const { ground } = this;
    if (turn !== this.turn || !this.lifted?.held || !ground?.stand || !now) return;
    if (!hasShifted(ground.stand, now)) return;
    // It glides back to where its spot is now.
    const grid = plus(ground.grid, minus(now, ground.stand));
    this.ground = { ...ground, grid, stand: now };
    feel("no");
    this.release(true);
  }

  // ---- The finger ----

  private get unit(): RackUnit | null {
    return this.now?.view.units.find((u) => u.id === this.now?.unitId) ?? null;
  }

  private bottleUnder(touch: Touch): { bottle: PlacedBottle; at: At } | null {
    const unit = this.unit;
    const at = unit ? spotAt(touch, unit) : null;
    const bottle = unit && at ? bottleOn(unit, at) : null;
    return bottle && at ? { bottle, at } : null;
  }

  /** A finger came down on the rack: on no bottle, this gesture is over, and scrolling is free to start. */
  readonly touched = (touch: Touch, handlerTag: number) => {
    this.refused = false;
    if (this.bottleUnder(touch)) return;
    try {
      GestureStateManager.fail(handlerTag);
    } catch {
      // Without it the hold simply lifts nothing (holdSpot).
    }
  };

  /** A finger rested on a spot of the rack. */
  readonly holdSpot = (touch: Touch) => {
    const under = this.bottleUnder(touch);
    if (under) void this.lift(under.bottle, under.at, touch, this.grid);
  };

  /** A finger rested on a bottle without a place (unplaced-strip.tsx), drawn by `source`. */
  readonly holdUnplaced = (bottle: PlacedBottle, touch: Touch, source: HostInstance | null) => {
    void this.lift(bottle, null, touch, source);
  };

  private async lift(
    bottle: PlacedBottle,
    from: At | null,
    touch: Touch,
    source: HostInstance | null,
  ) {
    if (!this.now) return;
    this.refused = this.now.blocked !== null;
    if (this.now.blocked) {
      feel("no");
      this.now.onBack(this.now.blocked);
      return;
    }
    const turn = ++this.turn;
    this.down = true;
    this.holding = { bottle, from };
    this.farthest = 0;
    this.armed = false;
    this.over = null;
    this.finger = { x: touch.absoluteX, y: touch.absoluteY };
    this.start = this.finger;
    const [held, grid, rackFrame, layer, stand] = await Promise.all([
      boxOf(source),
      boxOf(this.grid),
      boxOf(this.rackFrame),
      boxOf(this.layer),
      this.stand(),
    ]);
    if (turn !== this.turn || !this.down || !this.now) return;
    if (!held || !grid || !rackFrame || !layer) return;
    // The gesture knows exactly where its own view is in the window. The rest is measured only as a distance from
    // that view, so that a measure which is off by the navigation bar is off nowhere.
    const origin = minus(this.start, touch);
    const off = minus(origin, held);
    this.ground = {
      layer: { ...layer, ...plus(layer, off) },
      left: rackFrame.x + off.x,
      right: rackFrame.x + off.x + rackFrame.width,
      grid: plus(grid, off),
      stand,
      pageAt: this.page.at,
      rackAt: this.rack.at,
    };
    feel("lift");
    this.dropped.clear();
    this.grow.setValue(1);
    this.raise.setValue(0);
    this.follow();
    this.show({ bottle, from, held: true });
    if (this.now.reduced) this.raise.setValue(RAISED);
    else {
      const spring = { useNativeDriver: true, speed: 20, bounciness: 6 };
      Animated.spring(this.grow, { ...spring, toValue: GROWN }).start();
      Animated.spring(this.raise, { ...spring, toValue: RAISED }).start();
    }
    this.frameAt = 0;
    this.frame = requestAnimationFrame(this.scrollAtEdges);
  }

  readonly move = (touch: Touch) => {
    if (!this.down) return;
    this.finger = { x: touch.absoluteX, y: touch.absoluteY };
    const far = minus(this.finger, this.start);
    this.farthest = Math.max(this.farthest, Math.hypot(far.x, far.y));
    if (this.lifted?.held) this.follow();
  };

  /** The rack's top left corner now, in the window: it moves as the page and the rack scroll. */
  private gridNow(ground: Ground): Point {
    return {
      x: ground.grid.x - (this.rack.at - ground.rackAt),
      y: ground.grid.y - (this.page.at - ground.pageAt),
    };
  }

  /** The bottle to the finger, and the mark to the spot under it when the bottle can go there. */
  private follow() {
    const { ground, finger } = this;
    if (!ground) return;
    const { layer } = ground;
    this.x.setValue(finger.x - layer.x);
    this.y.setValue(finger.y - layer.y);
    const unit = this.unit;
    const onScreen =
      finger.x >= ground.left &&
      finger.x <= ground.right &&
      finger.y >= layer.y &&
      finger.y <= layer.y + layer.height;
    this.over = unit && onScreen ? spotAt(minus(finger, this.gridNow(ground)), unit) : null;
    const lands = this.over !== null && canLand(this.plan(this.over));
    if (lands && this.over) {
      const middle = middleOf(this.over);
      this.markX.setValue(middle.x);
      this.markY.setValue(middle.y);
    }
    this.marked.setValue(lands ? 1 : 0);
  }

  private plan(to: At | null): LetGo {
    const { now, lifted } = this;
    if (!now || !lifted) return { kind: "back", why: null };
    return letGo(now.view, now.unitId, lifted.bottle.bottleId, to);
  }

  /** Near an edge the page goes up or down, and a wide rack to the side, as long as the finger stays there. */
  private readonly scrollAtEdges = (time: number) => {
    const { ground, finger } = this;
    if (!ground || !this.lifted?.held) return;
    const seconds = this.frameAt === 0 ? 0 : Math.min(0.032, (time - this.frameAt) / 1000);
    this.frameAt = time;
    this.armed ||= this.farthest > EDGE_ARMED;
    if (this.armed && seconds > 0) {
      const { layer, left, right } = ground;
      const down = edgeSpeed(finger.y, layer.y, layer.y + layer.height) * seconds;
      const page = scrolledTo(this.page.at, down, this.page.content - layer.height);
      if (page !== this.page.at) this.page.view?.scrollTo({ y: page, animated: false });
      const unit = this.unit;
      const top = this.gridNow(ground).y;
      if (unit && finger.y >= top && finger.y <= top + mapSize(unit).height) {
        const aside = edgeSpeed(finger.x, left, right) * seconds;
        const rack = scrolledTo(this.rack.at, aside, this.rack.content - (right - left));
        if (rack !== this.rack.at) this.rack.view?.scrollTo({ x: rack, animated: false });
      }
    }
    this.frame = requestAnimationFrame(this.scrollAtEdges);
  };

  // ---- Letting go ----

  /** The finger let go, or (`canceled`) something else took the touch: then the bottle goes back. */
  readonly release = (canceled: boolean) => {
    if (this.refused) this.endedAt = Date.now();
    this.refused = false;
    if (!this.down) return;
    this.down = false;
    this.endedAt = Date.now();
    const { now, holding } = this;
    this.holding = null;
    const pressed = !canceled && wasPress(this.farthest);
    this.letDown(canceled || pressed ? null : this.over);
    if (pressed && holding) now?.onPress(holding.bottle, holding.from);
  };

  /** The lifted bottle to a spot, or back when it cannot go there. */
  private letDown(to: At | null) {
    const { now, lifted, ground } = this;
    if (!now || !lifted?.held || !ground) return;
    this.still();
    this.marked.setValue(0);
    const plan = this.plan(to);
    if (canLand(plan)) {
      feel("land");
      this.dropped.add(plan.bottle.bottleId);
      this.show({ ...lifted, held: false });
      now.onDrop(plan);
      this.glide(plus(this.gridNow(ground), middleOf(plan.to)), ground);
      return;
    }
    this.show({ ...lifted, held: false });
    this.glide(
      lifted.from ? plus(this.gridNow(ground), middleOf(lifted.from)) : this.start,
      ground,
    );
    if (plan.why) now.onBack(plan.why);
  }

  /**
   * What the finger was on is gone (the list instead of the map, the place itself, a bottle taken elsewhere). The
   * gesture handler says nothing more then, not even that the touch ended, so the page is let go here: without it, it
   * would stay still for good. `bottleId`: only when that bottle, held in the strip, was the one.
   */
  readonly gone = (bottleId?: string) => {
    this.refused = false;
    const mine = this.holding?.from === null && this.holding.bottle.bottleId === bottleId;
    if (!this.down || (bottleId !== undefined && !mine)) return;
    this.turn += 1;
    this.down = false;
    this.holding = null;
    this.endedAt = Date.now();
    this.still();
    this.marked.setValue(0);
    this.show(null);
  };

  /** To a point of the window, back to its own size, and then it is the rack's again. */
  private glide(to: Point, { layer }: Ground) {
    const { turn } = this;
    const landed = () => {
      if (turn !== this.turn) return;
      this.endedAt = Date.now();
      this.show(null);
    };
    if (!this.now || this.now.reduced) return landed();
    const timing = (value: Animated.Value, toValue: number) =>
      Animated.timing(value, { toValue, duration: GLIDE, useNativeDriver: true });
    Animated.parallel([
      timing(this.x, to.x - layer.x),
      timing(this.y, to.y - layer.y),
      timing(this.raise, 0),
      timing(this.grow, 1),
    ]).start(landed);
  }

  private still() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  /** The screen goes away: nothing is sent any more, and nothing keeps running. */
  readonly stop = () => {
    this.turn += 1;
    this.down = false;
    this.holding = null;
    this.refused = false;
    this.still();
    this.lifted = null;
    this.lit = null;
  };
}

// ---- What is drawn ------------------------------------------------------------------------------------------------

const noDrag = () => () => undefined;
const nothingLifted = () => null;

/** The lifted bottle, or null. Only what must change with it asks for it: never a spot. */
export const useLifted = (drag: RackDrag | undefined): Lifted | null =>
  useSyncExternalStore(drag?.subscribe ?? noDrag, drag?.shown ?? nothingLifted);

/**
 * A stable `ref` for one of the drag's views: attached once, not again with every render (a rack attached again counts
 * as drawn afresh, at its left edge).
 */
export const useDragView = <V,>(
  drag: RackDrag | undefined,
  set: (drag: RackDrag, view: V | null) => void,
): ((view: V | null) => void) =>
  useCallback(
    (view: V | null) => {
      if (drag) set(drag, view);
    },
    [drag, set],
  );
const setGrid = (drag: RackDrag, view: HostInstance | null) => drag.setGrid(view);
const setRackFrame = (drag: RackDrag, view: HostInstance | null) => drag.setRackFrame(view);
const setRack = (drag: RackDrag, view: ScrollViewInstance | null) => drag.setRack(view);

/** The sideways scroll of a wide place. Still while a bottle is held; the drag scrolls it at its edges. */
export function RackScroll({
  children,
  contentStyle,
  drag,
  label,
}: {
  children: ReactNode;
  contentStyle: StyleProp<ViewStyle>;
  drag: RackDrag | undefined;
  label: string;
}) {
  const held = useLifted(drag)?.held ?? false;
  const frame = useDragView(drag, setRackFrame);
  const rack = useDragView(drag, setRack);
  if (!drag)
    return (
      <ScrollView
        accessibilityLabel={label}
        contentContainerStyle={contentStyle}
        horizontal
        showsHorizontalScrollIndicator
      >
        {children}
      </ScrollView>
    );
  return (
    <View collapsable={false} ref={frame}>
      <ScrollView
        accessibilityLabel={label}
        contentContainerStyle={contentStyle}
        horizontal
        onContentSizeChange={(width) => drag.rackSized(width)}
        onScroll={(e) => drag.rackScrolled(e.nativeEvent.contentOffset.x)}
        ref={rack}
        scrollEnabled={!held}
        scrollEventThrottle={1}
        showsHorizontalScrollIndicator
      >
        {children}
      </ScrollView>
    </View>
  );
}

/** The spots, with the one gesture that lifts a bottle from any of them, and the marks over them. */
export function DragGrid({
  children,
  drag,
  unit,
}: {
  children: ReactNode;
  drag: RackDrag | undefined;
  unit: RackUnit;
}) {
  if (!drag) return <View>{children}</View>;
  return (
    <HeldGrid drag={drag} unit={unit}>
      {children}
    </HeldGrid>
  );
}

function HeldGrid({
  children,
  drag,
  unit,
}: {
  children: ReactNode;
  drag: RackDrag;
  unit: RackUnit;
}) {
  const grid = useDragView(drag, setGrid);
  const hold = usePanGesture({
    runOnJS: true,
    maxPointers: 1,
    activateAfterLongPress: HOLD,
    onBegin: (event) => drag.touched(event, event.handlerTag),
    onActivate: (event) => drag.holdSpot(event),
    onUpdate: (event) => drag.move(event),
    onDeactivate: (event) => drag.release(event.canceled),
    onFinalize: () => drag.release(true),
  });
  useEffect(() => () => drag.gone(), [drag]);
  return (
    <GestureDetector gesture={hold}>
      <View collapsable={false} ref={grid}>
        {children}
        <DragMarks drag={drag} unit={unit} />
      </View>
    </GestureDetector>
  );
}

/**
 * What a drag shows over the spots, without touching one of them: the free spots on the screen lit, an outline where
 * the bottle came from, and a ring on the spot it goes to. The lights are plain round views, which cost no picture in
 * memory, and only as many as the screen shows: scrolling at an edge adds a shelf and takes one away.
 */
function DragMarks({ drag, unit }: { drag: RackDrag; unit: RackUnit }) {
  const styles = useStyles();
  const lifted = useLifted(drag);
  const lit = useSyncExternalStore(drag.subscribe, drag.litPart);
  const free = useMemo(() => (lit ? freeSpotsIn(unit, lit) : []), [lit, unit]);
  // Until the bottle is drawn elsewhere: once it is let go on another spot, this one is empty or holds the other bottle.
  const stillThere =
    lifted?.from && bottleOn(unit, lifted.from)?.bottleId === lifted.bottle.bottleId;
  const from = stillThere && lifted.from ? middleOf(lifted.from) : null;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={styles.marks}
    >
      {free.map(({ row, col }) => (
        <Light col={col} key={`${row}:${col}`} row={row} />
      ))}
      {from ? (
        <View style={[styles.old, { left: from.x - SPOT / 2, top: from.y - SPOT / 2 }]} />
      ) : null}
      <Animated.View
        style={[
          styles.mark,
          {
            opacity: drag.marked,
            transform: [{ translateX: drag.markX }, { translateY: drag.markY }],
          },
        ]}
      />
    </View>
  );
}

/** One lit spot. Its row and position never change, so the lights that stay are not drawn again. */
const Light = memo(function Light({ row, col }: At) {
  const styles = useStyles();
  const { x, y } = middleOf({ row, col });
  return <View style={[styles.light, { left: x - SPOT / 2, top: y - SPOT / 2 }]} />;
});

const MARK = SPOT + 8;

const useStyles = makeStyles(({ colors }) => ({
  marks: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 },
  light: {
    position: "absolute",
    width: SPOT,
    height: SPOT,
    borderRadius: SPOT / 2,
    borderWidth: 1.5,
    borderColor: colors.accentFg,
    // the same colour at 14 %
    backgroundColor: `${colors.accentFg}24`,
  },
  // covers the bottle that is still drawn in its old spot
  old: {
    position: "absolute",
    width: SPOT,
    height: SPOT,
    borderRadius: SPOT / 2,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: colors.ink3,
    backgroundColor: colors.canvas,
  },
  // placed by its middle
  mark: {
    position: "absolute",
    left: -MARK / 2,
    top: -MARK / 2,
    width: MARK,
    height: MARK,
    borderRadius: MARK / 2,
    borderWidth: 3,
    borderColor: colors.accentFg,
  },
}));
