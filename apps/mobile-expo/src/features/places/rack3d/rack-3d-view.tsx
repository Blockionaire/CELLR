import type { PlacedBottle, RackUnit } from "@cellr/domain";
import { GLView, type ExpoWebGLRenderingContext } from "expo-gl";
import { useIsFocused } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppState, Pressable, View, type LayoutChangeEvent } from "react-native";
import {
  GestureDetector,
  useExclusiveGestures,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from "react-native-gesture-handler";
import { Button } from "../../../ui/button";
import { useReducedMotion } from "../../../ui/motion";
import { Text } from "../../../ui/text";
import { makeStyles, useTheme } from "../../../ui/theme";
import { radii, space } from "../../../ui/tokens";
import type { Translate } from "../copy";
import { wineLine } from "../model";
import {
  coast,
  frontOrbit,
  limitsFor,
  pickBottle,
  spinOf,
  spinning,
  startOrbit,
  STILL,
  turn,
  zoom,
  type Limits,
  type Orbit,
  type Spin,
} from "./camera";
import { createDrawLoop, type DrawLoop } from "./draw-loop";
import { rackScene, type RackScene } from "./scene-model";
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
import { advance, orbitAt, SWING_SECONDS, tween, type Tween } from "./tween";

export interface Rack3DProps {
  unit: RackUnit;
  t: Translate;
  /** Open this bottle: the wine's page, with its Open sheet up for it. */
  onOpen: (bottle: PlacedBottle) => void;
  /** Choose another spot for it. */
  onMove: (bottle: PlacedBottle) => void;
  /** The wine's page. */
  onDetails: (bottle: PlacedBottle) => void;
  /** The graphics could not start: the screen shows the map again, with a sentence. */
  onFailed: () => void;
  /** A finger is on the view: the page holds still under it. */
  onTouching: (touching: boolean) => void;
}

/** The view's height: tall enough to turn a rack in and stand a bottle up, short enough to see the page around it. */
const HEIGHT = 460;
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
  /** Where a one-finger turn of the place, of the bottle on display, and a two-finger zoom began. */
  turnFrom: Orbit | null;
  bottleFrom: number | null;
  zoomFrom: Orbit | null;
  size: { width: number; height: number };
  /** Where the card begins, from the top of the view: the bottle on display stands above it. */
  cardTop: number;
}

const NO_LIMITS = { fit: 1, azimuth: 0, elevationMin: 0, elevationMax: 0, near: 1, far: 1 };

/**
 * THE PLACE IN 3D: the rack, cabinet or fridge as it stands, every bottle in its own spot, its glass and capsule in
 * the wine's colours. One finger turns the place, two bring it closer. A tap on a bottle takes it out, as on the
 * website: it slides out of its spot, stands up and comes forward, a finger turns it, and the card under it says which
 * wine it is with Open, Move and Details. A tap beside it, or Put back, plays the same movement home.
 *
 * It draws only while something moves, and nothing at all while the screen is out of view or the app is in the
 * background (draw-loop.ts). Under Reduce Motion nothing moves by itself: no swing in, no spin after a flick, and the
 * bottle is on display, and home again, at once. Loaded only when it is opened (place-screen.tsx), so it adds nothing
 * to starting the app. With VoiceOver the map and the list stay the way in: this view says so.
 */
export default function Rack3DView({
  unit,
  t,
  onOpen,
  onMove,
  onDetails,
  onFailed,
  onTouching,
}: Rack3DProps) {
  const styles = useStyles();
  const { scheme, colors } = useTheme();
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  const scene = useMemo(() => rackScene(unit), [unit]);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [turned, setTurned] = useState(false);
  // the newest reading of the bottle on display; gone from the place, it is gone from the card
  const picked = pickedId ? (unit.bottles.find((b) => b.bottleId === pickedId) ?? null) : null;

  const renderer = useRef<RackRenderer | null>(null);
  const loop = useRef<DrawLoop | null>(null);
  const motion = useRef<Motion>({
    scene,
    orbit: { azimuth: 0, elevation: 0, distance: 1 },
    limits: NO_LIMITS,
    spin: STILL,
    swing: null,
    showcase: null,
    turnFrom: null,
    bottleFrom: null,
    zoomFrom: null,
    size: { width: 1, height: 1 },
    cardTop: HEIGHT * 0.62,
  });
  // What a frame or a gesture reads that React holds: the newest values, without new callbacks.
  const live = useRef({ reduced, scheme, canvas: colors.canvas, onFailed });
  live.current = { reduced, scheme, canvas: colors.canvas, onFailed };
  const active = useRef(true);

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
        ? poseOf(home.at, s, displayOf(m.orbit, m.size.width, m.size.height, m.cardTop))
        : null,
    );
    r.render();
  };

  const onContextCreate = (gl: ExpoWebGLRenderingContext) => {
    try {
      const m = motion.current;
      const { scheme: look, canvas } = live.current;
      m.limits = limitsFor(m.scene, gl.drawingBufferWidth / Math.max(1, gl.drawingBufferHeight));
      const rest = startOrbit(m.limits.fit);
      if (live.current.reduced) m.orbit = rest;
      else {
        m.orbit = frontOrbit(m.limits.fit);
        m.swing = tween(m.orbit, rest, SWING_SECONDS);
      }
      renderer.current = createRackRenderer(gl, m.scene, look, canvas);
      loop.current = createDrawLoop({
        requestFrame: (cb) => requestAnimationFrame(cb),
        cancelFrame: (h) => cancelAnimationFrame(h),
        step,
        draw,
      });
      if (active.current) loop.current.invalidate();
      else loop.current.pause();
    } catch {
      renderer.current?.dispose();
      renderer.current = null;
      live.current.onFailed();
    }
  };

  // A new reading of the place: the same camera, the bottles as they are now. A bottle on display that has gone
  // (opened, moved to another place) is no longer drawn (three-scene.ts).
  useEffect(() => {
    const m = motion.current;
    m.scene = scene;
    if (m.showcase && !scene.bottles.some((b) => b.bottleId === m.showcase?.bottleId))
      m.showcase = null;
    const r = renderer.current;
    if (!r) return;
    m.limits = limitsFor(scene, m.size.width / Math.max(1, m.size.height));
    r.setScene(scene);
    loop.current?.invalidate();
  }, [scene]);

  // Light or dark.
  useEffect(() => {
    renderer.current?.setScheme(scheme, colors.canvas);
    loop.current?.invalidate();
  }, [scheme, colors.canvas]);

  // Out of view or in the background: nothing is drawn at all.
  useEffect(() => {
    const set = (on: boolean) => {
      active.current = on;
      if (on) loop.current?.resume();
      else loop.current?.pause();
    };
    set(focused && AppState.currentState === "active");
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
    loop.current?.invalidate();
  }, [reduced]);

  useEffect(
    () => () => {
      loop.current?.stop();
      renderer.current?.dispose();
      renderer.current = null;
    },
    [],
  );

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    motion.current.size = { width, height };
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
    onBegin: () => onTouching(true),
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
    onFinalize: () => onTouching(false),
  });

  const pinch = usePinchGesture({
    runOnJS: true,
    onBegin: () => onTouching(true),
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
    onFinalize: () => onTouching(false),
  });

  const tap = useTapGesture({
    runOnJS: true,
    maxDistance: TAP_SLOP,
    onActivate: (event) => {
      const m = motion.current;
      settle();
      if (m.showcase) {
        // a tap on the bottle on display leaves it there; a tap beside it puts it back
        const shown = displayOf(m.orbit, m.size.width, m.size.height, m.cardTop).screen;
        const onIt =
          Math.abs(event.x - shown.x) <= shown.width / 2 + TAP_SLOP &&
          Math.abs(event.y - shown.y) <= shown.height / 2 + TAP_SLOP;
        if (!onIt && m.showcase.heading === "out") goHome();
        return;
      }
      const hit = pickBottle(m.scene, m.orbit, event.x, event.y, m.size.width, m.size.height);
      if (!hit) return;
      m.showcase = takeOut(hit.bottleId, live.current.reduced);
      setPickedId(hit.bottleId);
      loop.current?.invalidate();
    },
  });

  const gesture = useExclusiveGestures(useSimultaneousGestures(pan, pinch), tap);

  const frontAgain = () => {
    const m = motion.current;
    settle();
    const rest = startOrbit(m.limits.fit);
    if (live.current.reduced) m.orbit = rest;
    else m.swing = tween(m.orbit, rest, SWING_SECONDS);
    setTurned(false);
    loop.current?.invalidate();
  };

  const spot = picked
    ? t("placement.where.spot", { unit: unit.label, row: picked.row ?? 0, col: picked.col ?? 0 })
    : "";

  return (
    <View style={styles.group}>
      <View style={styles.frame}>
        <GestureDetector gesture={gesture}>
          <View
            accessibilityHint={t("mobile.places.rack3d.voiceOver")}
            accessibilityLabel={t("mobile.places.rack3d.label", {
              kind: t(`storageKinds.${unit.kind}`),
              count: scene.bottles.length,
            })}
            accessibilityRole="image"
            accessible
            collapsable={false}
            onLayout={onLayout}
            style={styles.fill}
          >
            <GLView onContextCreate={onContextCreate} style={styles.fill} />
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
          <View
            onLayout={(e) => {
              motion.current.cardTop = e.nativeEvent.layout.y;
              loop.current?.invalidate();
            }}
            style={styles.card}
          >
            <View accessible style={styles.cardText}>
              <Text numberOfLines={2} variant="body">
                {wineLine(picked)}
              </Text>
              <Text tone="ink2" variant="small">
                {[picked.year ?? t("mobile.places.rack3d.nonVintage"), spot].join(" · ")}
              </Text>
            </View>
            <View style={styles.actions}>
              <View style={styles.action}>
                <Button label={t("racks.peekOpen")} onPress={() => onOpen(picked)} />
              </View>
              <View style={styles.action}>
                <Button
                  kind="secondary"
                  label={t("racks.peekMove")}
                  onPress={() => onMove(picked)}
                />
              </View>
              <View style={styles.action}>
                <Button
                  kind="secondary"
                  label={t("racks.peekDetails")}
                  onPress={() => onDetails(picked)}
                />
              </View>
            </View>
            <Button kind="quiet" label={t("mobile.places.rack3d.putBack")} onPress={goHome} />
          </View>
        ) : null}
      </View>
      <Text tone="ink3" variant="caption">
        {picked ? t("mobile.places.rack3d.turnHint") : t("mobile.places.rack3d.hint")}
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
  card: {
    position: "absolute",
    left: space.sm,
    right: space.sm,
    bottom: space.sm,
    padding: space.md,
    gap: space.sm,
    borderRadius: radii.tile,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
    boxShadow: "0 6px 18px rgba(0, 0, 0, 0.2)",
  },
  cardText: { gap: space.xxs },
  actions: { flexDirection: "row", gap: space.sm },
  action: { flex: 1 },
}));
