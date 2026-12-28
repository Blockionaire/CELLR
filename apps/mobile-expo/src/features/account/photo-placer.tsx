import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { Animated, useWindowDimensions, View } from "react-native";
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
} from "react-native-gesture-handler";
import { useTranslations } from "use-intl";
import type { SquareCrop } from "../../device/camera";
import { useAnnounce } from "../../ui/announce";
import { Button } from "../../ui/button";
import { Icon, type IconProps } from "../../ui/icon";
import { useReducedMotion } from "../../ui/motion";
import { Press } from "../../ui/press";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, radii, shadows, space, spacing, springs } from "../../ui/tokens";
import { useText } from "./hooks";
import {
  MAX_ZOOM,
  MOVE_STEP,
  Placing,
  Stillness,
  ZOOM_STEP,
  type Placed,
  type ToPlace,
} from "./placing";

const FRAME = 260;
/** Nearer than this it has arrived: less than a pixel, and the photo can be used that much sooner. */
const NEAR = { restDisplacementThreshold: 0.2, restSpeedThreshold: 4 };
const NEAR_ZOOM = { restDisplacementThreshold: 0.001, restSpeedThreshold: 0.02 };

/** The photo's place on the screen, and the fingers on it. */
class Hand {
  readonly x = new Animated.Value(0);
  readonly y = new Animated.Value(0);
  readonly zoom = new Animated.Value(1);
  private reduced = false;
  private onRest: (zoom: number) => void = () => undefined;
  private pan = { x: 0, y: 0 };
  private pinch = 1;

  private readonly stillness: Stillness;

  constructor(
    readonly placing: Placing,
    onStill: (still: boolean) => void,
  ) {
    this.stillness = new Stillness(onStill);
  }

  /** The square in the circle, once it is the one that is seen. */
  chosen(): SquareCrop | null {
    return this.stillness.still ? this.placing.crop() : null;
  }

  update(reduced: boolean, onRest: (zoom: number) => void) {
    this.reduced = reduced;
    this.onRest = onRest;
  }

  private take() {
    if (!this.stillness.touch()) return;
    // a photo that is still going back is taken up where it is
    const at: Placed = { ...this.placing.settle() };
    this.x.stopAnimation((x) => (at.x = x));
    this.y.stopAnimation((y) => (at.y = y));
    this.zoom.stopAnimation((zoom) => (at.zoom = zoom));
    this.placing.hold(at);
  }

  private draw() {
    const { x, y, zoom } = this.placing.shown();
    this.x.setValue(x);
    this.y.setValue(y);
    this.zoom.setValue(zoom);
  }

  letGo() {
    if (this.stillness.lift()) this.rest();
  }

  /** To where it may stay, on a spring; at once under Reduce Motion. */
  rest() {
    const { x, y, zoom } = this.placing.settle();
    const arrived = this.stillness.glide();
    const to = [
      [this.x, x, NEAR],
      [this.y, y, NEAR],
      [this.zoom, zoom, NEAR_ZOOM],
    ] as const;
    if (this.reduced) {
      for (const [value, toValue] of to) value.setValue(toValue);
      arrived();
    } else
      Animated.parallel(
        to.map(([value, toValue, near]) =>
          Animated.spring(value, { toValue, useNativeDriver: true, ...springs.snap, ...near }),
        ),
      ).start(({ finished }) => {
        if (finished) arrived();
      });
    this.onRest(zoom);
  }

  panStart(x: number, y: number) {
    this.take();
    this.pan = { x, y };
  }

  panMove(x: number, y: number) {
    this.placing.drag(x - this.pan.x, y - this.pan.y);
    this.pan = { x, y };
    this.draw();
  }

  pinchStart(scale: number) {
    this.take();
    this.pinch = scale;
  }

  pinchMove(scale: number, focalX: number, focalY: number) {
    const middle = this.placing.frame / 2;
    this.placing.zoomBy(scale / this.pinch, focalX - middle, focalY - middle);
    this.pinch = scale;
    this.draw();
  }

  /** − and +, and VoiceOver's actions. */
  step(change: () => void) {
    change();
    this.rest();
  }
}

/**
 * PLACE THE PHOTO IN THE CIRCLE, the web's step (apps/web/src/features/account/avatar.tsx): one finger moves it, two
 * zoom it, and − and + do the same for one finger. It gives a little past its edge and springs back. It lies in the
 * page rather than in a sheet, because iOS is still closing the camera when it comes. VoiceOver: one adjustable thing
 * that zooms with a swipe up or down and moves with its actions. Nothing is sent before "Use photo", and that waits
 * until the photo is drawn and lies still: what is kept is what was seen. A photo that cannot be drawn says so, with
 * "Try again".
 */
export function PhotoPlacer({
  photo,
  onDone,
}: {
  photo: ToPlace;
  /** The square that was chosen, or null: back, without a photo. */
  onDone: (crop: SquareCrop | null) => void;
}) {
  const styles = useStyles();
  const t = useText();
  const tCommon = useTranslations("common");
  useAnnounce(t("avatar.placeHint")); // it came by itself, after the camera
  const reduced = useReducedMotion();
  const { width } = useWindowDimensions();
  const [frame] = useState(() => Math.min(FRAME, width - spacing.gutter * 4));
  const [still, setStill] = useState(true);
  const [hand] = useState(() => new Hand(new Placing(photo, frame), setStill));
  const [drawn, setDrawn] = useState<"no" | "yes" | "failed">("no");
  const [attempt, setAttempt] = useState(0);
  const [zoom, setZoom] = useState(1);
  useEffect(() => hand.update(reduced, setZoom), [hand, reduced]);

  const { placing } = hand;
  const pan = usePanGesture({
    runOnJS: true,
    // at once, before the page takes the finger for scrolling
    minDistance: 1,
    maxPointers: 2,
    onActivate: (event) => hand.panStart(event.translationX, event.translationY),
    onUpdate: (event) => hand.panMove(event.translationX, event.translationY),
    onDeactivate: () => hand.letGo(),
  });
  const pinch = usePinchGesture({
    runOnJS: true,
    onActivate: (event) => hand.pinchStart(event.scale),
    onUpdate: (event) => hand.pinchMove(event.scale, event.focalX, event.focalY),
    onDeactivate: () => hand.letGo(),
  });
  const both = useSimultaneousGestures(pan, pinch);

  const move = frame * MOVE_STEP;
  const steps: Record<string, () => void> = {
    increment: () => placing.zoomBy(ZOOM_STEP),
    decrement: () => placing.zoomBy(1 / ZOOM_STEP),
    left: () => placing.drag(-move, 0),
    right: () => placing.drag(move, 0),
    up: () => placing.drag(0, -move),
    down: () => placing.drag(0, move),
  };

  const use = () => {
    const crop = drawn === "yes" ? hand.chosen() : null;
    if (crop) onDone(crop);
  };

  if (drawn === "failed")
    return (
      <View style={styles.actions}>
        <Notice
          action={{
            label: tCommon("retry"),
            onPress: () => {
              setDrawn("no");
              setAttempt((n) => n + 1);
            },
          }}
          message={t("avatar.unreadable")}
        />
        <Button kind="quiet" label={t("avatar.back")} onPress={() => onDone(null)} />
      </View>
    );

  return (
    <View style={styles.placer}>
      <GestureHandlerRootView style={{ width: frame, height: frame }}>
        <GestureDetector gesture={both}>
          <View
            accessibilityActions={[
              { name: "increment" },
              { name: "decrement" },
              { name: "left", label: t("mobile.profile.photo.left") },
              { name: "right", label: t("mobile.profile.photo.right") },
              { name: "up", label: t("mobile.profile.photo.up") },
              { name: "down", label: t("mobile.profile.photo.down") },
            ]}
            accessibilityLabel={t("avatar.title")}
            accessibilityRole="adjustable"
            accessibilityValue={{ text: `${t("avatar.zoom")} ${Math.round(zoom * 100)}%` }}
            accessible
            collapsable={false}
            onAccessibilityAction={({ nativeEvent }) => {
              const step = steps[nativeEvent.actionName];
              if (step) hand.step(step);
            }}
            style={[styles.frame, { width: frame, height: frame }]}
          >
            <Animated.View
              style={{
                width: placing.width,
                height: placing.height,
                transform: [{ translateX: hand.x }, { translateY: hand.y }, { scale: hand.zoom }],
              }}
            >
              <Image
                cachePolicy="none"
                contentFit="fill"
                key={attempt}
                onError={() => setDrawn("failed")}
                onLoad={() => setDrawn("yes")}
                source={{ uri: photo.uri }}
                style={styles.photo}
              />
            </Animated.View>
            <View pointerEvents="none" style={styles.edge} />
          </View>
        </GestureDetector>
      </GestureHandlerRootView>
      <Text style={styles.hint} tone="ink2" variant="small">
        {t("avatar.placeHint")}
      </Text>
      <View style={styles.zoom}>
        <Zoom
          disabled={zoom <= 1}
          icon="minus"
          label={t("mobile.profile.photo.zoomOut")}
          onPress={() => hand.step(steps.decrement!)}
        />
        <Text tone="ink2" variant="small">
          {t("avatar.zoom")}
        </Text>
        <Zoom
          disabled={zoom >= MAX_ZOOM}
          icon="plus"
          label={t("mobile.profile.photo.zoomIn")}
          onPress={() => hand.step(steps.increment!)}
        />
      </View>
      <View style={styles.actions}>
        <Button
          needsConnection
          disabled={drawn !== "yes" || !still}
          label={t("avatar.use")}
          onPress={use}
        />
        <Button kind="quiet" label={t("avatar.back")} onPress={() => onDone(null)} />
      </View>
    </View>
  );
}

function Zoom({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: IconProps["name"];
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Press
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.round, disabled ? styles.off : null]}
    >
      <Icon name={icon} size={18} weight="medium" />
    </Press>
  );
}

const useStyles = makeStyles(({ colors, scheme }) => ({
  placer: { alignItems: "center", gap: space.lg },
  frame: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderRadius: radii.pill,
    backgroundColor: colors.raised,
  },
  photo: { width: "100%", height: "100%" },
  // a fine ring over the photo's edge, so that a light photo does not run out into the page
  edge: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  hint: { textAlign: "center" },
  zoom: { flexDirection: "row", alignItems: "center", gap: space.lg },
  round: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
    boxShadow: scheme === "dark" ? undefined : shadows.raised,
  },
  off: { opacity: 0.4 },
  actions: { alignSelf: "stretch", gap: space.sm },
}));
