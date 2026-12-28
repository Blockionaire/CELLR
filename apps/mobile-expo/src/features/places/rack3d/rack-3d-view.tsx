import { placeLine, type PlacedBottle, type RackUnit } from "@cellr/domain";
import { GLView, type ExpoWebGLRenderingContext } from "expo-gl";
import { useIsFocused } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "use-intl";
import {
  AccessibilityInfo,
  AppState,
  PixelRatio,
  Pressable,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from "react-native";
import {
  GestureDetector,
  useExclusiveGestures,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from "react-native-gesture-handler";
import { landings, landingSpot } from "../../../api/landings";
import { Button } from "../../../ui/button";
import { Icon } from "../../../ui/icon";
import { useReducedMotion } from "../../../ui/motion";
import { Text } from "../../../ui/text";
import { makeStyles, useTheme } from "../../../ui/theme";
import { radii, space } from "../../../ui/tokens";
import { ONE_COLUMN_SCALE } from "../../cellar/grid";
import type { PictureToken } from "../../cellar/image-source";
import type { Translate } from "../copy";
import { feel } from "../feel";
import {
  arriving,
  slideProgress,
  stepSlides,
  stillWanted,
  withoutSlide,
  type Slide,
} from "../slide-model";
import {
  coast,
  frontOrbit,
  limitsFor,
  moveBy,
  orbitFor,
  spinOf,
  spinning,
  startOrbit,
  STILL,
  tapAt,
  turn,
  zoom,
  type Limits,
  type Orbit,
  type Spin,
} from "./camera";
import { createDrawLoop, giveUp, type DrawLoop } from "./draw-loop";
import { createLabelLoader, type LabelLoader, type LabelLoaderDeps } from "./label-cache";
import { fetchLabel, labelFileExists } from "./label-file";
import { labelKey, labelSource, wornLabels } from "./label-photo";
import { lastTaken } from "./last-taken";
import { BREATH_AFTER_TOUCH, BREATH_SECONDS, breathLevel } from "./ready";
import { rackScene, spotKey, type RackScene } from "./scene-model";
import {
  displayOf,
  flickSpin,
  onDisplay,
  poseOf,
  putBack,
  stepShowcase,
  takeOut,
  turnedBy,
  type Showcase,
} from "./showcase";
import { createRackRenderer, type RackRenderer } from "./three-scene";
import { createTouches } from "./touches";
import { advance, orbitAt, SWING_SECONDS, tween, type Tween } from "./tween";
import { glBox, msaaFor } from "./view-layout";
import { zoneWords, type Cooler } from "../templates";

/** Where the label photos come from (the API's address), and the token they are fetched with. */
export interface Pictures {
  base: string;
  token: PictureToken | null;
  /** The photo-file registry (scan/photo-files.ts): a label's files are its own while they exist, so a wipe deletes them. */
  files: LabelLoaderDeps["files"];
}

export interface Rack3DProps {
  unit: RackUnit;
  /** The wine cooler the place is built as on the website (templates.ts), or null: drawn as its kind. */
  cooler?: Cooler | null;
  pictures: Pictures;
  t: Translate;
  /** How many bottles of this vintage are in the cellar, for the card. */
  ofVintage: (vintageId: string) => number;
  /** The wine's page. */
  onDetails: (bottle: PlacedBottle) => void;
  /** Choose another spot for it. */
  onMove: (bottle: PlacedBottle) => void;
  /** The graphics could not start: the screen shows another view, with a sentence. */
  onFailed: () => void;
  /** A finger is on the view: the page holds still under it. */
  onTouching: (touching: boolean) => void;
  /** Where the card of a bottle just taken out is, from the top of this view: the page scrolls it into view. */
  onCard?: (card: { y: number; height: number }) => void;
  /**
   * Put a bottle in this place: shown on the empty place, under the sentence that it is empty (as the website's 3D
   * view says it at the foot of the picture). Left out when there is no free spot.
   */
  onPlace?: (() => void) | undefined;
  /**
   * The bottles that are looked for ("Where is it?"): gold rings round these, whatever is taken out meanwhile. When it is
   * one, in a place too big to see its spot at a glance, the view opens close to it.
   */
  lit?: ReadonlySet<string>;
  /**
   * An empty spot's ghost bottle was tapped: the sheet that puts a bottle there opens (fill-spot-sheet.tsx). Absent
   * where nothing can be added (no connection, the saved copy): then no ghosts are drawn at all.
   */
  onFill?: ((spot: { row: number; col: number }) => void) | undefined;
  /** The spot of this place whose sheet is open now: its ghost is lit in gold. Null: none. */
  asking?: { row: number; col: number } | null;
  /** The bottles that glow softly in gold: at their best (ready.ts, glowingBottles). */
  glow?: ReadonlySet<string>;
}

const NO_GLOW: ReadonlySet<string> = new Set();
/** A spot key ("row:col") as its row and column. */
const rowCol = (key: string): [number, number] => {
  const [row, col] = key.split(":").map(Number);
  return [row ?? 0, col ?? 0];
};

/** The view's height: tall enough to turn a rack in and stand a bottle up, short enough to see the page around it. */
const HEIGHT = 460;
/** The empty place's sentence grows with Dynamic Type, but never so far that it hides the furniture it speaks of. */
const EMPTY_MAX_SCALE = 1.4;
/** A tap moves less than this; more is a turn. */
const TAP_SLOP = 10;

/** Everything that moves, kept out of React so a frame costs no render. */
interface Motion {
  scene: RackScene;
  orbit: Orbit;
  limits: Limits & { fit: number };
  spin: Spin;
  swing: Tween<Orbit> | null;
  showcase: Showcase | null;
  /** The spot of the ghost last tapped ("row:col"): a bottle this phone puts there slides in from its gold. */
  wanted: string | null;
  /** The bottles this phone just put in a spot, sliding in (slide-model.ts). */
  slides: Slide[];
  /** The sheet of a spot is open: a bottle that already lies there waits, unseen under its gold ghost, until it closes. */
  held: boolean;
  /** The glow: whether a finger is on the view, how long it still breathes, and how far into its breath it is. */
  touched: boolean;
  breath: number;
  breathT: number;
  /** Where a one-finger turn of the place, of the bottle on display, and a two-finger zoom began. */
  turnFrom: Orbit | null;
  bottleFrom: number | null;
  zoomFrom: Orbit | null;
  moveFrom: Orbit | null;
  size: { width: number; height: number };
}

const NO_LIMITS = {
  fit: 1,
  azimuth: 0,
  elevationMin: 0,
  elevationMax: 0,
  near: 1,
  far: 1,
  reach: { x: 0, y: 0 },
};

/**
 * THE PLACE IN 3D, as the website's 3D cellar: the rack, cabinet or fridge as it stands in warm light, every bottle
 * lying neck forward in its own spot with its capsule in the wine's colour, and a gold ring round the last one taken
 * out (or round the ones that are looked for, `lit`). One finger turns it (up to looking from above), two fingers pinch to zoom and slide it. A tap on a bottle takes
 * it out: it slides out of its spot, stands up and comes forward while the place goes dark behind it, a finger turns
 * it, and the card under it ("Taken out of its place") says which wine it is, with Wine details, Move and Put back.
 * A tap beside it, or Put back, plays the same movement home.
 *
 * It draws only while something moves, and nothing at all while the screen is out of view or the app is in the
 * background (draw-loop.ts). Under Reduce Motion nothing moves by itself: no swing in, no spin after a flick, and the
 * bottle is on display, and home again, at once. Loaded only when 3D is chosen on the Cellar screen (lazy-3d.tsx), so
 * it adds nothing to starting the app. With VoiceOver the grid and the list stay the way in: this view says so.
 *
 * A tap on a spot too small on the screen to be sure which bottle was meant (a big rack seen whole) brings that part
 * of the place closer first (camera.ts, tapAt). Drawn with at most two pixels per point (view-layout.ts).
 */
export default function Rack3DView({
  unit,
  cooler = null,
  t,
  ofVintage,
  onMove,
  onDetails,
  onFailed,
  onTouching,
  pictures,
  onCard,
  onPlace,
  lit,
  onFill,
  asking = null,
  glow = NO_GLOW,
}: Rack3DProps) {
  const locale = useLocale();
  const styles = useStyles();
  const { scheme, colors } = useTheme();
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  // at the largest text sizes a fact's name stands above its value, not in a narrow column beside it
  const stacked = useWindowDimensions().fontScale >= ONE_COLUMN_SCALE;
  const scene = useMemo(() => rackScene(unit, cooler), [unit, cooler]);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [turned, setTurned] = useState(false);
  // A new reading of the place without the bottle on display (opened, moved): it is no longer on display, and stays
  // put back if it returns (an Undo), so its card does not show while it lies in its spot. Set while rendering, as
  // React's "adjusting state when a prop changes"; the scene effect below drops its showcase the same way.
  const [sceneSeen, setSceneSeen] = useState(scene);
  if (sceneSeen !== scene) {
    setSceneSeen(scene);
    if (pickedId && !scene.bottles.some((b) => b.bottleId === pickedId)) setPickedId(null);
  }
  // the newest reading of the bottle on display
  const picked = pickedId ? (unit.bottles.find((b) => b.bottleId === pickedId) ?? null) : null;

  const renderer = useRef<RackRenderer | null>(null);
  const loop = useRef<DrawLoop | null>(null);
  const motion = useRef<Motion>({
    scene,
    orbit: { azimuth: 0, elevation: 0, distance: 1, target: [0, 0, 0] },
    limits: NO_LIMITS,
    spin: STILL,
    swing: null,
    showcase: null,
    wanted: null,
    slides: [],
    held: false,
    touched: false,
    breath: 0,
    breathT: 0,
    turnFrom: null,
    bottleFrom: null,
    zoomFrom: null,
    moveFrom: null,
    size: { width: 1, height: 1 },
  });
  // What a frame or a gesture reads that React holds: the newest values, without new callbacks.
  const live = useRef({
    reduced,
    scheme,
    canvas: colors.canvas,
    onFailed,
    onTouching,
    pictures,
    unit,
    lit,
    onFill,
    asking,
    glow,
    focused,
  });
  useEffect(() => {
    live.current = {
      reduced,
      scheme,
      canvas: colors.canvas,
      onFailed,
      onTouching,
      pictures,
      unit,
      lit,
      onFill,
      asking,
      glow,
      focused,
    };
  });
  /** What has a gold ring: the bottles looked for, or the last one taken out of this place. */
  const ring = useCallback((unitId: string) => {
    const last = lastTaken.get(unitId);
    renderer.current?.setRings(live.current.lit ? [...live.current.lit] : last ? [last] : []);
  }, []);
  // others are looked for now (one was moved away or taken out)
  useEffect(() => {
    if (!lit) return;
    renderer.current?.setRings([...lit]);
    loop.current?.invalidate();
  }, [lit]);
  const ghosts = onFill !== undefined;
  const askingKey = asking ? spotKey(asking.row, asking.col) : null;
  const glowKey = [...glow].sort().join(" ");
  const active = useRef(true);
  /** The view is gone: a GL surface that is only ready now is left alone. */
  const gone = useRef(false);
  // the turn, the pinch and the two-finger move each hold the page; it moves again when all are over
  const [touches] = useState(createTouches);
  /** Tells the page when a finger came onto the view or the last one left (null: no change). */
  const say = (change: boolean | null) => {
    if (change === null) return;
    onTouching(change);
    // the glow breathes while a finger is on the view, and a little after
    const m = motion.current;
    m.touched = change;
    if (!change) m.breath = Math.max(m.breath, BREATH_AFTER_TOUCH);
    loop.current?.invalidate();
  };
  // the frame's size in points, for the GL view's own box (view-layout.ts)
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);

  /** The graphics gave out (at the start or in a frame): everything stops, and the screen shows another view. */
  const fail = () => {
    const r = renderer.current;
    renderer.current = null;
    giveUp({
      stop: () => loop.current?.stop(),
      dispose: () => r?.dispose(),
      report: () => {
        if (!gone.current) live.current.onFailed();
      },
    });
  };

  /**
   * The bottle on display puts on its real label once the photo is there (label-photo.ts); until then, and without a
   * photo, it wears the drawn one. Which label is fetched, and when it may go on the GPU: label-cache.ts.
   */
  const labels = useRef<LabelLoader | null>(null);
  useEffect(() => {
    const loader = createLabelLoader({
      fetch: fetchLabel,
      exists: labelFileExists,
      files: {
        add: (uri) => live.current.pictures.files.add(uri),
        forget: (uris) => live.current.pictures.files.forget(uris),
      },
      has: (key) => renderer.current?.hasLabel(key) ?? false,
      upload: (key, bottleId, photo) => renderer.current?.setLabel(key, bottleId, photo) ?? false,
      uploaded: () => loop.current?.invalidate(),
      setTimer: (run, ms) => setTimeout(run, ms),
      clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
    });
    loader.setActive(active.current);
    labels.current = loader;
    return () => {
      loader.dispose();
      labels.current = null;
    };
  }, []);

  // The label wanted now: the bottle on display's, as the place, its photo and the token are now. A photo replaced or
  // removed frees its texture; a token that arrives late fetches it then; put back, the request stops.
  useEffect(() => {
    renderer.current?.setLabels(wornLabels(unit.bottles));
    const bottle = pickedId ? unit.bottles.find((b) => b.bottleId === pickedId) : undefined;
    const key = bottle ? labelKey(bottle.bottleId, bottle.image) : null;
    const source = bottle ? labelSource(bottle.image, pictures.base, pictures.token) : null;
    labels.current?.want(
      bottle && key && source ? { key, bottleId: bottle.bottleId, source } : null,
    );
    loop.current?.invalidate();
  }, [pickedId, unit, pictures.base, pictures.token]);

  const step = (dt: number): boolean => {
    const m = motion.current;
    let moving = false;
    if (m.swing) {
      const next = advance(m.swing, dt);
      m.orbit = orbitAt(next.tween);
      m.swing = next.done ? null : next.tween;
      moving ||= !next.done;
    }
    if (spinning(m.spin)) {
      const next = coast(m.orbit, m.spin, dt, m.limits);
      m.orbit = next.orbit;
      m.spin = next.spin;
      moving ||= spinning(m.spin);
    }
    if (m.showcase) {
      const next = stepShowcase(m.showcase, dt);
      m.showcase = next.showcase;
      moving ||= next.moving;
    }
    if (m.slides.length > 0 && !m.held) {
      const next = stepSlides(m.slides, dt);
      m.slides = next.slides;
      if (next.clicks > 0) feel("land");
      moving ||= m.slides.length > 0;
    }
    // the glow breathes only for a while (never under Reduce Motion): the rest of the time it is still, and nothing is drawn
    if (live.current.glow.size > 0 && !live.current.reduced && (m.touched || m.breath > 0)) {
      m.breathT += dt;
      m.breath = Math.max(0, m.breath - dt);
      moving = true;
    } else {
      m.breath = 0;
      m.breathT = 0;
    }
    return moving;
  };

  const draw = () => {
    const r = renderer.current;
    if (!r) return;
    const m = motion.current;
    r.setOrbit(m.orbit);
    const s = m.showcase;
    const home = s ? m.scene.bottles.find((b) => b.bottleId === s.bottleId) : undefined;
    r.setShowcase(
      s && home ? s.bottleId : null,
      s && home
        ? poseOf(home.at, s, displayOf(m.orbit, m.size.width, m.size.height, m.size.height))
        : null,
    );
    r.setSlides(
      m.slides.map((slide) => ({
        bottleId: slide.bottleId,
        progress: slideProgress(slide),
        gold: slide.gold,
      })),
    );
    r.setGlowLevel(m.breath > 0 || m.touched ? breathLevel(m.breathT, m.breath, m.touched) : 1);
    r.render();
  };

  /**
   * The bottles this phone just put in this place (api/landings.ts) slide in, once: on screen when they come, or when
   * the place is next shown. A bottle somebody else put here is drawn as it is. Under Reduce Motion, or when a whole
   * import arrives, they are simply there, with one click.
   */
  const arrive = () => {
    const m = motion.current;
    if (!live.current.focused) return;
    const taken = landings.take(m.scene.bottles.map((b) => b.bottleId));
    if (taken.size === 0) return;
    const came = arriving(m.scene.bottles, taken, {
      wanted: m.wanted,
      onDisplay: m.showcase?.bottleId ?? null,
      reduced: live.current.reduced,
    });
    // the asked-for spot has its bottle: it is not waited for again
    if (came.wantedMet) m.wanted = null;
    if (came.clickNow) feel("land");
    if (came.slides.length === 0) return;
    m.slides = [...m.slides.filter((slide) => !taken.has(slide.bottleId)), ...came.slides];
    loop.current?.invalidate();
  };
  /** Whether the tapped spot is still waited for (slide-model.ts, stillWanted). */
  const recheckWanted = (sheetOpen: boolean) => {
    const m = motion.current;
    m.wanted = stillWanted(m.wanted, {
      bottles: m.scene.bottles,
      slides: m.slides,
      sheetOpen,
      cameTo: (spot) => landings.cameTo(landingSpot(m.scene.unitId, ...rowCol(spot))),
    });
  };

  const onContextCreate = (gl: ExpoWebGLRenderingContext) => {
    if (gone.current) return;
    try {
      const m = motion.current;
      const { scheme: look, canvas } = live.current;
      m.limits = limitsFor(m.scene, gl.drawingBufferWidth / Math.max(1, gl.drawingBufferHeight));
      const whole = startOrbit(m.limits.fit);
      const [only, ...more] = m.scene.bottles.filter((b) => live.current.lit?.has(b.bottleId));
      const rest =
        only && more.length === 0 ? orbitFor(only, whole, m.size.height, m.limits) : whole;
      if (rest !== whole) setTurned(true); // the way back to the whole place
      if (live.current.reduced) m.orbit = rest;
      else {
        m.orbit = frontOrbit(m.limits.fit);
        m.swing = tween(m.orbit, rest, SWING_SECONDS);
      }
      renderer.current = createRackRenderer(gl, m.scene, look, canvas);
      renderer.current.setLabels(wornLabels(live.current.unit.bottles));
      ring(m.scene.unitId);
      renderer.current.setGhosts(live.current.onFill !== undefined);
      const open = live.current.asking;
      renderer.current.setGhostLit(open ? spotKey(open.row, open.col) : null);
      m.held = open !== null;
      renderer.current.setGlow(live.current.glow);
      if (live.current.glow.size > 0) m.breath = BREATH_SECONDS;
      loop.current = createDrawLoop({
        requestFrame: (cb) => requestAnimationFrame(cb),
        cancelFrame: (h) => cancelAnimationFrame(h),
        step,
        draw,
        onError: fail,
      });
      if (active.current) loop.current.invalidate();
      else loop.current.pause();
    } catch {
      fail();
    }
  };

  // A new reading of the place: the same camera, the bottles as they are now. A bottle on display that has gone
  // (opened, moved to another place) is no longer drawn (three-scene.ts), and no longer on display (pickedId above).
  useEffect(() => {
    const m = motion.current;
    m.scene = scene;
    if (m.showcase && !scene.bottles.some((b) => b.bottleId === m.showcase?.bottleId))
      m.showcase = null;
    m.slides = m.slides.filter((slide) => scene.bottles.some((b) => b.bottleId === slide.bottleId));
    arrive();
    // the tapped spot taken by a bottle that is not this phone's (somebody else's, meanwhile): drawn as it is
    recheckWanted(live.current.asking !== null);
    const r = renderer.current;
    if (!r) return;
    m.limits = limitsFor(scene, m.size.width / Math.max(1, m.size.height));
    r.setScene(scene);
    ring(scene.unitId);
    loop.current?.invalidate();
  }, [scene, ring]);

  // The bottles that glow: a new set breathes again for a moment.
  useEffect(() => {
    const m = motion.current;
    renderer.current?.setGlow(live.current.glow);
    m.breath = glowKey ? BREATH_SECONDS : 0;
    loop.current?.invalidate();
  }, [glowKey]);

  // The ghosts: drawn only where a bottle can be added; the one whose sheet is open, lit.
  useEffect(() => {
    renderer.current?.setGhosts(ghosts);
    loop.current?.invalidate();
  }, [ghosts]);
  useEffect(() => {
    motion.current.held = askingKey !== null;
    // the sheet closed without this phone putting a bottle there: the spot is forgotten, so a bottle that comes to it
    // later some other way is not taken for the one that was asked for
    recheckWanted(askingKey !== null);
    renderer.current?.setGhostLit(askingKey);
    loop.current?.invalidate();
  }, [askingKey]);

  // Light or dark.
  useEffect(() => {
    renderer.current?.setScheme(scheme, colors.canvas);
    loop.current?.invalidate();
  }, [scheme, colors.canvas]);

  // Out of view or in the background: nothing is drawn at all.
  useEffect(() => {
    // a label photo that arrives meanwhile waits: nothing goes on the GPU in the background (label-cache.ts)
    const set = (on: boolean) => {
      active.current = on;
      labels.current?.setActive(on);
      if (on) loop.current?.resume();
      else loop.current?.pause();
    };
    set(focused && AppState.currentState === "active");
    // back on screen: the bottles this phone put here meanwhile slide in now
    if (focused) arrive();
    const subscription = AppState.addEventListener("change", (state) =>
      set(focused && state === "active"),
    );
    return () => subscription.remove();
  }, [focused]);

  // Reduce Motion turned on: whatever was moving is where it was going, at once.
  useEffect(() => {
    if (!reduced) return;
    const m = motion.current;
    if (m.swing) m.orbit = m.swing.to;
    m.swing = null;
    m.spin = STILL;
    if (m.showcase)
      m.showcase = m.showcase.heading === "out" ? { ...m.showcase, progress: 1, spin: 0 } : null;
    m.slides = [];
    m.breath = 0;
    loop.current?.invalidate();
  }, [reduced]);

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      if (touches.clear() === false) live.current.onTouching(false);
      loop.current?.stop();
      renderer.current?.dispose();
      renderer.current = null;
    };
  }, [touches]);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    motion.current.size = { width, height };
    setBox((was) =>
      was && was.width === width && was.height === height ? was : { width, height },
    );
    renderer.current?.resize();
    loop.current?.invalidate();
  };

  const settle = () => {
    const m = motion.current;
    m.swing = null;
    m.spin = STILL;
  };

  const goHome = () => {
    const m = motion.current;
    if (m.showcase) m.showcase = putBack(m.showcase, live.current.reduced);
    setPickedId(null);
    loop.current?.invalidate();
  };

  const pan = usePanGesture({
    runOnJS: true,
    maxPointers: 1,
    minDistance: TAP_SLOP,
    onBegin: () => say(touches.begin("turn")),
    onActivate: () => {
      const m = motion.current;
      settle();
      // a bottle on display turns under the finger; otherwise the place does
      if (m.showcase && onDisplay(m.showcase)) {
        m.bottleFrom = m.showcase.turn;
        m.showcase = { ...m.showcase, spin: 0 };
      } else if (!m.showcase) {
        m.turnFrom = m.orbit;
        setTurned(true);
      }
    },
    onUpdate: (event) => {
      const m = motion.current;
      if (m.bottleFrom !== null && m.showcase)
        m.showcase = {
          ...m.showcase,
          turn: turnedBy(m.bottleFrom, event.translationX, m.size.width),
        };
      else if (m.turnFrom)
        m.orbit = turn(
          m.turnFrom,
          event.translationX,
          event.translationY,
          m.size.width,
          m.size.height,
          m.limits,
        );
      loop.current?.invalidate();
    },
    onDeactivate: (event) => {
      const m = motion.current;
      const flung = !event.canceled && !live.current.reduced;
      if (m.bottleFrom !== null && m.showcase)
        m.showcase = { ...m.showcase, spin: flickSpin(event.velocityX, m.size.width, !flung) };
      else if (m.turnFrom && flung)
        m.spin = spinOf(event.velocityX, event.velocityY, m.size.width, m.size.height);
      m.turnFrom = null;
      m.bottleFrom = null;
      loop.current?.invalidate();
    },
    onFinalize: () => say(touches.end("turn")),
  });

  const pinch = usePinchGesture({
    runOnJS: true,
    onBegin: () => say(touches.begin("pinch")),
    onActivate: () => {
      const m = motion.current;
      if (m.showcase) return; // the bottle on display keeps its size
      settle();
      m.zoomFrom = m.orbit;
      setTurned(true);
    },
    onUpdate: (event) => {
      const m = motion.current;
      if (!m.zoomFrom) return;
      // a pinch that also turns keeps the turn: only the distance comes from the fingers' spread
      m.orbit = { ...m.orbit, distance: zoom(m.zoomFrom, event.scale, m.limits).distance };
      loop.current?.invalidate();
    },
    onDeactivate: () => {
      motion.current.zoomFrom = null;
    },
    onFinalize: () => say(touches.end("pinch")),
  });

  const slide = usePanGesture({
    runOnJS: true,
    minPointers: 2,
    maxPointers: 2,
    onBegin: () => say(touches.begin("move")),
    onActivate: () => {
      const m = motion.current;
      if (m.showcase) return;
      settle();
      m.moveFrom = m.orbit;
      setTurned(true);
    },
    onUpdate: (event) => {
      const m = motion.current;
      if (!m.moveFrom) return;
      // moving keeps what the pinch does to the distance
      const moved = moveBy(
        m.moveFrom,
        event.translationX,
        event.translationY,
        m.size.height,
        m.limits,
      );
      m.orbit = { ...m.orbit, target: moved.target };
      loop.current?.invalidate();
    },
    onDeactivate: () => {
      motion.current.moveFrom = null;
    },
    onFinalize: () => say(touches.end("move")),
  });

  const tap = useTapGesture({
    runOnJS: true,
    maxDistance: TAP_SLOP,
    onActivate: (event) => {
      const m = motion.current;
      settle();
      if (m.showcase) {
        // a tap on the bottle on display leaves it there; a tap beside it puts it back
        const shown = displayOf(m.orbit, m.size.width, m.size.height, m.size.height).screen;
        const onIt =
          Math.abs(event.x - shown.x) <= shown.width / 2 + TAP_SLOP &&
          Math.abs(event.y - shown.y) <= shown.height / 2 + TAP_SLOP;
        if (!onIt && m.showcase.heading === "out") goHome();
        return;
      }
      const tapped = tapAt(
        m.scene,
        m.orbit,
        event.x,
        event.y,
        m.size.width,
        m.size.height,
        m.limits,
        live.current.onFill !== undefined,
      );
      if (!tapped) return;
      if ("closer" in tapped) {
        // too small to be sure which bottle: closer first, to that one
        if (live.current.reduced) m.orbit = tapped.closer;
        else m.swing = tween(m.orbit, tapped.closer, SWING_SECONDS);
        setTurned(true);
        loop.current?.invalidate();
        return;
      }
      if ("fill" in tapped) {
        // an empty spot: its sheet opens (the same one the Racks view opens), and its ghost lights up meanwhile
        const { row, col } = tapped.fill;
        m.wanted = spotKey(row, col);
        live.current.onFill?.({ row, col });
        loop.current?.invalidate();
        return;
      }
      m.wanted = null;
      const hit = tapped.take;
      // a bottle still on its way in is taken out from where it is: its movement ends
      m.slides = withoutSlide(m.slides, hit.bottleId);
      m.showcase = takeOut(hit.bottleId, live.current.reduced);
      lastTaken.set(m.scene.unitId, hit.bottleId);
      ring(m.scene.unitId);
      setPickedId(hit.bottleId);
      // VoiceOver says what came out, however it was taken out; the card follows under it. (VoiceOver itself is sent
      // to the Grid, List and Places views, which read every wine and spot: the view's hint.)
      const taken = live.current.unit.bottles.find((b) => b.bottleId === hit.bottleId);
      if (taken)
        AccessibilityInfo.announceForAccessibility(
          `${t("smart3d.how.clear_path")}: ${taken.wineName}`,
        );
      loop.current?.invalidate();
    },
  });

  const gesture = useExclusiveGestures(useSimultaneousGestures(pan, pinch, slide), tap);

  const frontAgain = () => {
    const m = motion.current;
    settle();
    const rest = startOrbit(m.limits.fit);
    if (live.current.reduced) m.orbit = rest;
    else m.swing = tween(m.orbit, rest, SWING_SECONDS);
    setTurned(false);
    loop.current?.invalidate();
  };

  // no bottle in the place yet: its own furniture stands empty, and the foot of the picture says so
  const empty = unit.bottles.length === 0;

  const year = (b: PlacedBottle) =>
    b.year === null ? t("mobile.places.rack3d.nonVintage") : String(b.year);

  return (
    <View style={styles.group}>
      <View style={styles.frame}>
        <GestureDetector gesture={gesture}>
          <View
            accessibilityHint={t("mobile.places.rack3d.voiceOver")}
            accessibilityLabel={[
              t("cellar3d.canvasLabel", { unit: unit.label }),
              ...zoneWords(t, cooler, locale),
            ].join(". ")}
            accessibilityRole="image"
            accessible
            collapsable={false}
            onLayout={onLayout}
            style={styles.fill}
          >
            {box ? (
              <Surface box={box} detail={scene.detail} onContextCreate={onContextCreate} />
            ) : null}
          </View>
        </GestureDetector>
        {turned && !picked ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={frontAgain}
            style={({ pressed }) => [styles.chip, pressed ? styles.pressed : null]}
          >
            <Text variant="caption">{t("mobile.places.rack3d.front")}</Text>
          </Pressable>
        ) : null}
        {picked ? (
          <Pressable
            accessibilityLabel={t("showcase.putBack")}
            accessibilityRole="button"
            hitSlop={8}
            onPress={goHome}
            style={({ pressed }) => [styles.close, pressed ? styles.pressed : null]}
          >
            <Icon color="ink" name="xmark" size={14} />
          </Pressable>
        ) : null}
        {empty ? (
          <View pointerEvents="box-none" style={styles.empty}>
            {/* the sentence takes no touches, as on the website: a turn or pinch on it turns the place */}
            <View pointerEvents="none" style={styles.emptyPill}>
              <Text maxFontSizeMultiplier={EMPTY_MAX_SCALE} tone="ink2" variant="caption">
                {t("smart3d.empty")}
              </Text>
            </View>
            {onPlace ? (
              <Button
                needsConnection
                kind="secondary"
                label={t("placement.placeHere")}
                onPress={onPlace}
              />
            ) : null}
          </View>
        ) : null}
      </View>
      {picked ? (
        <View
          onLayout={(e) =>
            onCard?.({ y: e.nativeEvent.layout.y, height: e.nativeEvent.layout.height })
          }
          style={styles.card}
        >
          <View accessible style={styles.cardText}>
            <Text tone="bronze" variant="micro" weight="semibold">
              {t("smart3d.how.clear_path").toUpperCase()}
            </Text>
            <Text variant="title">{picked.wineName}</Text>
            <Text tone="ink2" variant="small">
              {t("smart3d.subtitle", { producer: picked.producer, year: year(picked) })}
            </Text>
          </View>
          <View style={styles.facts}>
            <Fact
              label={t("smart3d.facts.kind")}
              stacked={stacked}
              value={t(`wineTypes.${picked.type}`)}
            />
            <Fact
              label={t("smart3d.facts.origin")}
              stacked={stacked}
              value={placeLine(picked.region, picked.countryCode, locale)}
            />
            <Fact label={t("smart3d.facts.vintage")} stacked={stacked} value={year(picked)} />
            <Fact
              label={t("smart3d.facts.inCellar")}
              stacked={stacked}
              value={t("smart3d.facts.inCellarCount", { count: ofVintage(picked.vintageId) })}
            />
          </View>
          <Text tone="ink2" variant="small">
            {t("smart3d.where.spot", {
              unit: unit.label,
              row: picked.row ?? 0,
              col: picked.col ?? 0,
            })}
          </Text>
          <Text tone="ink3" variant="caption">
            {t("showcase.spin")}
          </Text>
          <Button label={t("smart3d.wineDetails")} onPress={() => onDetails(picked)} />
          <Button
            needsConnection
            kind="secondary"
            label={t("showcase.move")}
            onPress={() => onMove(picked)}
          />
          <Button kind="quiet" label={t("showcase.putBack")} onPress={goHome} />
        </View>
      ) : (
        <>
          {empty ? null : (
            <Text tone="ink3" variant="caption">
              {t("cellar3d.hint")}
            </Text>
          )}
          {/* only while the ghosts are drawn: with a connection and a free spot in the picture */}
          {ghosts && scene.ghosts.length > 0 ? (
            <Text tone="ink3" variant="caption">
              {t("mobile.places.rack3d.ghostHint")}
            </Text>
          ) : null}
          {glow.size > 0 ? (
            <Text tone="ink3" variant="caption">
              {t("mobile.places.rack3d.glowHint")}
            </Text>
          ) : null}
        </>
      )}
    </View>
  );
}

/**
 * The GL view: its multisampling chosen when it is made and kept for its life (expo-gl reads it only then; a place
 * that grows past the light-detail size keeps it), and drawn with at most two pixels per point (view-layout.ts, glBox).
 */
function Surface({
  box,
  detail,
  onContextCreate,
}: {
  box: { width: number; height: number };
  detail: "full" | "light";
  onContextCreate: (gl: ExpoWebGLRenderingContext) => void;
}) {
  const [msaa] = useState(() => msaaFor(detail));
  const fit = glBox(box.width, box.height, PixelRatio.get());
  return (
    <GLView
      msaaSamples={msaa}
      onContextCreate={onContextCreate}
      pointerEvents="none"
      style={{
        position: "absolute",
        left: fit.left,
        top: fit.top,
        width: fit.width,
        height: fit.height,
        transform: [{ scale: fit.scale }],
      }}
    />
  );
}

/** One line of the card: what, and its value. Nothing when the value is not known. */
function Fact({ label, value, stacked }: { label: string; value: string; stacked: boolean }) {
  const styles = useStyles();
  if (!value) return null;
  return (
    <View style={stacked ? styles.factStacked : styles.fact}>
      <Text style={stacked ? null : styles.factLabel} tone="ink3" variant="small">
        {label}
      </Text>
      <Text style={stacked ? null : styles.factValue} variant="small">
        {value}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  group: { gap: space.sm },
  frame: {
    height: HEIGHT,
    borderRadius: radii.tile,
    borderCurve: "continuous",
    overflow: "hidden",
    backgroundColor: colors.canvas,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  fill: { flex: 1 },
  chip: {
    position: "absolute",
    top: space.sm,
    right: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    boxShadow: "0 2px 8px rgba(0, 0, 0, 0.16)",
  },
  pressed: { opacity: 0.7 },
  empty: {
    position: "absolute",
    left: space.md,
    right: space.md,
    bottom: space.md,
    alignItems: "center",
    gap: space.sm,
  },
  emptyPill: {
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    // not a full pill: at large text the sentence may take two lines
    borderRadius: radii.control,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  close: {
    position: "absolute",
    top: space.sm,
    left: space.sm,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
    boxShadow: "0 2px 8px rgba(0, 0, 0, 0.16)",
  },
  card: {
    padding: space.lg,
    gap: space.sm,
    borderRadius: radii.card,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  cardText: { gap: space.xxs },
  facts: { gap: space.xs, paddingVertical: space.xs },
  fact: { flexDirection: "row", gap: space.md },
  factStacked: { gap: space.xxs },
  factLabel: { width: 112 },
  factValue: { flex: 1 },
}));
