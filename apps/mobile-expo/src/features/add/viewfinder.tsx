import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import type { SFSymbol } from "expo-symbols";
import { useIsFocused } from "expo-router";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { LiveCamera, type LiveCameraRef } from "../../device/live-camera";
import type { Viewfinder as PhotoFinder } from "../../scan/flow";
import { say, useAnnounce } from "../../ui/announce";
import { Icon } from "../../ui/icon";
import { useReducedMotion } from "../../ui/motion";
import { Press } from "../../ui/press";
import { Text } from "../../ui/text";
import { hero, MIN_TOUCH, radii, space } from "../../ui/tokens";
import { useAppActive } from "../../ui/use-app-active";
import type { Translate } from "./copy";
import { useMounted } from "./hooks";
import { ReadingLine } from "./reading";
import type { TrayDot } from "./tray";
import {
  framePlan,
  heightFor,
  inFront,
  previewFrame,
  showsCamera,
  type Finder,
} from "./viewfinder-model";

/**
 * THE SCANNER'S VIEWFINDER, the web's (apps/web/src/features/scan/capture.tsx) with the iPhone's own camera behind it:
 * the live picture on the deep wine, four gold corners where the label goes, the shutter in the thumb's reach with the
 * photo library on its left and, in Bulk Scan, "Review" on its right, and the photos taken so far in a tray above it.
 * What each state means is in viewfinder-model.ts; this draws it. The same in both appearances, as on the web.
 *
 * - The press is answered at once: a tick in the hand and a flash (no flash under Reduce Motion), then the photo.
 * - The camera runs only while this is in front: not under another screen or sheet, nor while the app is away, a call
 *   included; a photo being taken is let out first. It starts again by itself, and the shutter waits for it.
 * - Refused, it leads to Settings; when it cannot start, the shutter opens iOS's own camera instead (`onSystemCamera`).
 *   The library works in every state.
 * - VoiceOver: the shutter, the light, the library, Review and each photo are buttons with names; two fingers tapped
 *   twice (the magic tap) take a photo from anywhere on it.
 */
const FLASH_MS = 220;
const FRAME_MS = 300;
/** The web's --ease-out. */
const EASE = Easing.bezier(0.2, 0.8, 0.2, 1);
/** The web's `spring.snap`, for what drops into the tray. */
const SNAP = { stiffness: 420, damping: 34, mass: 1 } as const;
/** Words over the picture grow with Dynamic Type, but never over the frame and the shutter. */
const MAX_SCALE = 1.4;
const SHUTTER = 76;
const THUMB = 48;
const TRAY = THUMB + space.sm;
/** How far above its place in the tray a photo starts: in the picture it was taken from. */
const FLIGHT = 88;
/** The room above the row for that flight, as a scroll view cuts off what leaves it. Only touches of the frame. */
const ROOM = 128;
/** The lowest it gets; the page scrolls then. */
const LEAST = 380;
/**
 * What the frame keeps clear of, on the smallest iPhone too: the hint above it, the shutter's row below it, and that
 * row with the tray on it.
 */
const CLEAR = {
  top: MIN_TOUCH + space.xl + space.sm,
  foot: SHUTTER + space.xl + space.lg,
  lifted: SHUTTER + space.xl + space.lg + TRAY + space.md,
} as const;
/** A viewfinder lower than this has no room for the hint and the tray both: with photos in the tray the hint goes. */
const LOW = 430;

export interface BulkTray {
  photos: readonly { key: string; thumbUri: string | null; dot: TrayDot; label: string }[];
  /** Photos taken whose copies are still being made: shown as empty places at the end. */
  coming: number;
  limit: number;
  onReview: () => void;
  /** Review was tapped, and waits for the photo inside the camera. */
  reviewing: boolean;
  onOpen: (key: string) => void;
  /** How Bulk Scan works. */
  onAbout: () => void;
}

export function Viewfinder({
  finder,
  t,
  bulk = null,
  preparing = false,
  paused = false,
  disabled = false,
  onShoot,
  onSystemCamera,
  onLibrary,
  onSettings,
}: {
  finder: Finder;
  t: Translate;
  bulk?: BulkTray | null;
  /** A single photo was taken and is being made ready: no second one. */
  preparing?: boolean;
  /** Something lies over the viewfinder (a sheet, the photo library): the camera rests. */
  paused?: boolean;
  /** No more photos now: the batch is full, or being added. */
  disabled?: boolean;
  onShoot: (source: PhotoFinder) => void;
  onSystemCamera: () => void;
  onLibrary: () => void;
  onSettings: () => void;
}) {
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  // told in the event itself: away and back at once is never drawn, and leaves a camera that is not running
  const active = useAppActive(finder.interrupted);
  const mounted = useMounted();
  const state = useSyncExternalStore(finder.subscribe, finder.get);
  const camera = useRef<LiveCameraRef>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { height } = size;
  const [flash] = useState(() => new Animated.Value(0));
  const running = inFront({ focused, active, paused, shooting: state.shooting });
  const live = running && state.phase === "live";
  const count = bulk ? bulk.photos.length + bulk.coming : 0;
  const tray = count > 0;
  /** Photos there before the viewfinder opened: they do not drop in again. */
  const [before] = useState(count);
  const busy = state.shooting || preparing;
  const shut = disabled || busy || !(live || state.phase === "failed");

  // Asked for, and started, when the viewfinder comes on the screen; let go of when it leaves.
  useEffect(() => {
    void finder.open();
    return finder.close;
  }, [finder]);
  const showing = showsCamera(state, running) && height > 0;
  useEffect(() => {
    if (showing) finder.shown(state.attempt);
  }, [finder, showing, state.attempt]);
  useEffect(() => finder.here(running), [finder, running]);

  const press = () => {
    // asked of the finder too: the second tap of a double tap can come before this is drawn again
    if (shut || finder.get().shooting) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    if (!live) return onSystemCamera();
    if (!reduced) {
      flash.setValue(0.9);
      Animated.timing(flash, {
        toValue: 0,
        duration: FLASH_MS,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }).start();
    }
    onShoot({
      shoot: async () => {
        const file = await finder.shoot(
          () => camera.current?.shoot() ?? Promise.reject(new Error("No camera.")),
        );
        // said once there is one; in Bulk Scan the tray's counter says it
        if (file && !bulk && mounted()) say(t("mobile.add.camera.taken"));
        return file;
      },
    });
  };

  const words =
    state.phase === "asking" || state.phase === "starting"
      ? t("scan.camera.starting")
      : state.phase === "refused"
        ? t("mobile.add.camera.denied")
        : state.phase === "failed"
          ? t("scan.camera.error")
          : null;
  /** No picture to come: its words, and the button under them, stand inside the frame. */
  const stuck = state.phase === "refused" || state.phase === "failed";
  useAnnounce(stuck ? words : null);
  const { top, foot, lifted } = framePlan(height, CLEAR);
  /** How high those words and their button are: the viewfinder grows with them, so they never reach the tray. */
  const [said, setSaid] = useState(0);
  const least = stuck ? Math.max(LEAST, heightFor(said, CLEAR, tray)) : LEAST;

  return (
    <View
      onLayout={({ nativeEvent: { layout } }: LayoutChangeEvent) =>
        setSize({ width: layout.width, height: layout.height })
      }
      onMagicTap={press}
      style={[styles.finder, { minHeight: least }]}
    >
      <LinearGradient colors={[hero.from, hero.to]} style={StyleSheet.absoluteFill} />
      {showing ? (
        <Shown shown={live}>
          <LiveCamera
            frame={previewFrame(size)}
            key={state.attempt}
            onBroken={() => finder.broken(state.attempt)}
            onReady={() => finder.ready(state.attempt)}
            ref={camera}
            torch={state.light}
          />
        </Shown>
      ) : null}
      <LinearGradient
        colors={["rgba(0, 0, 0, 0.4)", "rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0.6)"]}
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
      />
      {/* Where the label goes: only a picture to look at, said in words above it. */}
      <View accessibilityLabel={t("scan.camera.preview")} accessible style={styles.preview} />
      {height > 0 ? (
        <Frame dim={!live} foot={foot} lift={tray ? lifted - foot : 0} top={top} />
      ) : null}

      <View pointerEvents="box-none" style={styles.top}>
        {bulk ? (
          <Round icon="info" label={t("mobile.batch.about")} onPress={bulk.onAbout} />
        ) : (
          <View style={styles.side} />
        )}
        <Text maxFontSizeMultiplier={MAX_SCALE} style={[styles.words, styles.hint]} variant="small">
          {stuck || (tray && height < LOW)
            ? null
            : bulk
              ? t("scan.bulk.captureHint")
              : t("scan.tips")}
        </Text>
        {live ? (
          <Round
            icon={state.light ? "flashlight.on.fill" : "flashlight.off.fill"}
            label={t("mobile.add.camera.light")}
            on={state.light}
            onPress={finder.toggleLight}
          />
        ) : (
          <View style={styles.side} />
        )}
      </View>

      {words ? (
        <View
          pointerEvents="box-none"
          style={[styles.status, { top, bottom: tray ? lifted : foot }]}
        >
          {stuck ? (
            <View
              onLayout={({ nativeEvent: { layout } }: LayoutChangeEvent) => setSaid(layout.height)}
              pointerEvents="box-none"
              style={styles.stuck}
            >
              <Text maxFontSizeMultiplier={MAX_SCALE} style={styles.words} variant="small">
                {words}
              </Text>
              <Gold
                label={
                  state.phase === "refused"
                    ? t("mobile.add.camera.settings")
                    : t("scan.camera.retry")
                }
                onPress={state.phase === "refused" ? onSettings : finder.retry}
              />
            </View>
          ) : (
            <Text maxFontSizeMultiplier={MAX_SCALE} style={styles.words}>
              {words}
            </Text>
          )}
        </View>
      ) : null}
      {preparing && live ? (
        <View pointerEvents="none" style={[styles.status, { top, bottom: foot }]}>
          <ReadingLine />
        </View>
      ) : null}
      <Animated.View pointerEvents="none" style={[styles.flash, { opacity: flash }]} />

      <View pointerEvents="box-none" style={styles.foot}>
        {bulk && tray ? <Tray before={before} bulk={bulk} count={count} live={live} t={t} /> : null}
        {/* Three columns of one width: whatever arrives beside it, the shutter never moves. */}
        <View style={styles.row}>
          <View style={styles.column}>
            <Round
              big
              disabled={disabled || preparing}
              icon="photo.on.rectangle"
              label={t("scan.choosePhoto")}
              onPress={onLibrary}
            />
          </View>
          <Press
            accessibilityLabel={t("scan.takePhoto")}
            accessibilityRole="button"
            accessibilityState={{ disabled: shut, busy }}
            disabled={shut}
            onPress={press}
            scale={0.95}
            style={[styles.shutter, shut && !busy ? styles.off : null]}
          >
            <View style={[styles.disc, busy ? styles.discBusy : null]} />
          </Press>
          <View style={styles.column}>{bulk && tray ? <Review bulk={bulk} t={t} /> : null}</View>
        </View>
      </View>
    </View>
  );
}

/** The live picture comes up out of the deep wine once it is there, and is gone at once when the camera stops. */
function Shown({ shown, children }: { shown: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  const [opacity] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!shown || reduced) return opacity.setValue(shown ? 1 : 0);
    const fade = Animated.timing(opacity, {
      toValue: 1,
      duration: FRAME_MS,
      easing: EASE,
      useNativeDriver: true,
    });
    fade.start();
    return () => fade.stop();
  }, [opacity, reduced, shown]);
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity }]}>
      {children}
    </Animated.View>
  );
}

/**
 * Four gold corners: the frame a label should fill. For the tray the lower two move up in one move, not a jump.
 * Without a live picture they step back. Decoration: nothing is read out.
 */
function Frame({
  top,
  foot,
  lift,
  dim,
}: {
  top: number;
  foot: number;
  lift: number;
  dim: boolean;
}) {
  const reduced = useReducedMotion();
  const [up] = useState(() => new Animated.Value(-lift));
  useEffect(() => {
    if (reduced) return up.setValue(-lift);
    const move = Animated.timing(up, {
      toValue: -lift,
      duration: FRAME_MS,
      easing: EASE,
      useNativeDriver: true,
    });
    move.start();
    return () => move.stop();
  }, [lift, reduced, up]);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, dim ? styles.dim : null]}
    >
      <View style={[styles.corners, { top }]}>
        <View style={[styles.corner, styles.topLeft]} />
        <View style={[styles.corner, styles.topRight]} />
      </View>
      <Animated.View style={[styles.corners, { bottom: foot, transform: [{ translateY: up }] }]}>
        <View style={[styles.corner, styles.bottomLeft]} />
        <View style={[styles.corner, styles.bottomRight]} />
      </Animated.View>
    </View>
  );
}

/** A round button on the picture: 44 points, or 48 beside the shutter. `on` makes it a switch, gold while it is on. */
function Round({
  icon,
  label,
  onPress,
  big = false,
  on,
  disabled = false,
}: {
  icon: SFSymbol;
  label: string;
  onPress: () => void;
  big?: boolean;
  on?: boolean;
  disabled?: boolean;
}) {
  return (
    <Press
      accessibilityLabel={label}
      accessibilityRole={on === undefined ? "button" : "switch"}
      accessibilityState={{ disabled, ...(on === undefined ? {} : { checked: on }) }}
      disabled={disabled}
      onPress={onPress}
      scale={0.95}
      style={[
        styles.round,
        big ? styles.big : null,
        on ? styles.on : null,
        disabled ? styles.off : null,
      ]}
    >
      <Icon name={icon} size={big ? 22 : 18} tint={on ? ON_GOLD : hero.ink} />
    </Press>
  );
}

/**
 * On to the photos taken. The word when all of it fits beside the shutter at the person's text size, else a symbol:
 * never a word cut short. VoiceOver hears the same name for both.
 */
function Review({ bulk, t }: { bulk: BulkTray; t: Translate }) {
  const landed = bulk.photos.length;
  const [room, setRoom] = useState(0);
  const [word, setWord] = useState(0);
  const fits = word > 0 && word + 2 * PILL <= room;
  const words = (onLayout?: (event: LayoutChangeEvent) => void) => (
    <Text
      maxFontSizeMultiplier={MAX_SCALE}
      numberOfLines={1}
      onLayout={onLayout}
      style={styles.reviewText}
      variant="small"
      weight="semibold"
    >
      {t("scan.bulk.review")}
    </Text>
  );
  return (
    <View
      onLayout={({ nativeEvent: { layout } }: LayoutChangeEvent) => setRoom(layout.width)}
      style={styles.reviewRoom}
    >
      {/* The word at its full width, unseen: what the button beside it goes by. */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={styles.measure}
      >
        {words(({ nativeEvent: { layout } }) => setWord(Math.ceil(layout.width)))}
      </View>
      <Press
        // counts the photos that are there; before the first one is, it has none to count
        accessibilityLabel={
          landed > 0 ? t("scan.bulk.reviewCount", { count: landed }) : t("scan.bulk.review")
        }
        accessibilityRole="button"
        accessibilityState={{ disabled: bulk.reviewing, busy: bulk.reviewing }}
        disabled={bulk.reviewing}
        onPress={bulk.onReview}
        scale={0.95}
        style={[styles.review, fits ? { width: word + 2 * PILL } : null]}
      >
        {bulk.reviewing ? (
          <ActivityIndicator color={hero.from} size="small" />
        ) : fits ? (
          words()
        ) : (
          <Icon name="checklist" size={22} tint={hero.from} />
        )}
      </Press>
    </View>
  );
}

/** The one thing to tap inside the frame when there is no picture: gold on the deep wine. */
function Gold({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Press
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      scale={0.98}
      style={styles.gold}
    >
      <Text maxFontSizeMultiplier={MAX_SCALE} style={styles.goldText} weight="medium">
        {label}
      </Text>
    </Press>
  );
}

/**
 * The photos of the batch so far over the viewfinder's foot, the newest at the end and always in view, each with how
 * far it is; a tap opens it, to look at it or take it out. Small copies only: the full photos stay files. Of a long batch
 * the last ones only (`IN_TRAY`): Review has them all.
 */
function Tray({
  bulk,
  count,
  before,
  live,
  t,
}: {
  bulk: BulkTray;
  count: number;
  before: number;
  /** Photos can come out of the picture now; else the row keeps to itself, off the button above it. */
  live: boolean;
  t: Translate;
}) {
  const row = useRef<ScrollViewInstance>(null);
  const room = live ? ROOM : 0;
  // told of photos that are in the batch only: the empty place of one still on its way is seen, not said
  const landed = bulk.photos.length;
  const counter = t("scan.bulk.counter", { count: landed, limit: bulk.limit });
  useAnnounce(landed > 0 ? counter : null);
  return (
    <View style={styles.tray}>
      <View accessibilityLabel={counter} accessible style={styles.count}>
        <Pop on={count} still={before}>
          <Text
            maxFontSizeMultiplier={1.2}
            style={[styles.words, styles.figures]}
            variant="caption"
            weight="semibold"
          >
            {`${count}/${bulk.limit}`}
          </Text>
        </Pop>
      </View>
      <ScrollView
        accessibilityLabel={t("scan.bulk.trayLabel")}
        contentContainerStyle={[styles.thumbs, { paddingTop: room + space.sm }]}
        horizontal
        onContentSizeChange={() => row.current?.scrollToEnd({ animated: false })}
        ref={row}
        showsHorizontalScrollIndicator={false}
        style={[styles.scroll, { marginTop: -room }]}
      >
        {/* By place, not by photo: the empty place that dropped in becomes the photo, without dropping in again. */}
        {Array.from({ length: Math.min(count, IN_TRAY) }, (_, i) => {
          const place = Math.max(0, count - IN_TRAY) + i;
          const photo = bulk.photos[place];
          return (
            <Drop key={place} still={place < before}>
              {photo ? (
                <Press
                  accessibilityLabel={photo.label}
                  accessibilityRole="button"
                  onPress={() => bulk.onOpen(photo.key)}
                  scale={0.95}
                  style={styles.thumb}
                >
                  {photo.thumbUri ? (
                    <Image
                      cachePolicy="none"
                      contentFit="cover"
                      source={{ uri: photo.thumbUri }}
                      style={styles.picture}
                    />
                  ) : null}
                  <Dot dot={photo.dot} />
                </Press>
              ) : (
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={styles.thumb}
                >
                  <Dot dot="reading" />
                </View>
              )}
            </Drop>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** So many photos at most in the tray: each is a picture in memory, over a live camera. */
const IN_TRAY = 30;

/** Flies in out of the picture above it, larger at first, and settles; simply there when it was there before, or under Reduce Motion. */
function Drop({ still, children }: { still: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  const [there] = useState(() => new Animated.Value(still ? 1 : 0));
  useEffect(() => {
    if (still || reduced) return there.setValue(1);
    const spring = Animated.spring(there, { toValue: 1, useNativeDriver: true, ...SNAP });
    spring.start();
    return () => spring.stop();
  }, [reduced, still, there]);
  return (
    <Animated.View
      style={{
        opacity: there.interpolate({
          inputRange: [0, 0.25],
          outputRange: [0, 1],
          extrapolate: "clamp",
        }),
        transform: [
          { translateX: there.interpolate({ inputRange: [0, 1], outputRange: [space.lg, 0] }) },
          { translateY: there.interpolate({ inputRange: [0, 1], outputRange: [-FLIGHT, 0] }) },
          { scale: there.interpolate({ inputRange: [0, 1], outputRange: [1.6, 1] }) },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}

/** Pops each time `on` changes: the counter as a photo lands. */
function Pop({ on, still, children }: { on: number; still: number; children: ReactNode }) {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduced || on === still) return;
    scale.setValue(0.6);
    const spring = Animated.spring(scale, { toValue: 1, useNativeDriver: true, ...SNAP });
    spring.start();
    return () => {
      spring.stop();
      scale.setValue(1);
    };
  }, [on, reduced, scale, still]);
  return <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>;
}

/** How far a photo is, as a small mark on its corner; its button says it in words. */
function Dot({ dot }: { dot: TrayDot }) {
  const done = dot === "ready" || dot === "added";
  return (
    <View
      style={[
        styles.dot,
        done ? styles.dotDone : dot === "failed" ? styles.dotFailed : styles.dotPlain,
      ]}
    >
      {dot === "reading" ? (
        <ActivityIndicator color="#1f1417" size="small" style={styles.spinner} />
      ) : (
        <Icon
          name={done ? "checkmark" : "exclamationmark"}
          size={10}
          tint={dot === "failed" ? "#ffffff" : done ? ON_GOLD : hero.from}
          weight="semibold"
        />
      )}
    </View>
  );
}

/** The ink on gold, the web's (capture.tsx, `cameraAction`). */
const ON_GOLD = "#1a1012";
const CORNER = 36;
/** Beside the word of the Review button. */
const PILL = space.md + space.xxs;
const LINE = 3;

const styles = StyleSheet.create({
  finder: {
    flex: 1,
    borderRadius: radii.sheet,
    borderCurve: "continuous",
    overflow: "hidden",
    backgroundColor: hero.from,
  },
  preview: { ...StyleSheet.absoluteFill },
  dim: { opacity: 0.4 },
  corners: { position: "absolute", left: "14%", right: "14%", height: CORNER },
  corner: { position: "absolute", width: CORNER, height: CORNER, borderColor: hero.gold },
  topLeft: {
    left: 0,
    borderLeftWidth: LINE,
    borderTopWidth: LINE,
    borderTopLeftRadius: radii.sheet,
  },
  topRight: {
    right: 0,
    borderRightWidth: LINE,
    borderTopWidth: LINE,
    borderTopRightRadius: radii.sheet,
  },
  bottomLeft: {
    left: 0,
    borderLeftWidth: LINE,
    borderBottomWidth: LINE,
    borderBottomLeftRadius: radii.sheet,
  },
  bottomRight: {
    right: 0,
    borderRightWidth: LINE,
    borderBottomWidth: LINE,
    borderBottomRightRadius: radii.sheet,
  },
  top: {
    position: "absolute",
    top: space.md,
    left: space.md,
    right: space.md,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  side: { width: MIN_TOUCH, height: MIN_TOUCH },
  words: { color: hero.ink, textAlign: "center" },
  hint: { flex: 1, opacity: 0.9 },
  figures: { fontVariant: ["tabular-nums"] },
  status: {
    position: "absolute",
    left: "12%",
    right: "12%",
    alignItems: "center",
    justifyContent: "center",
    gap: space.lg,
  },
  stuck: { alignItems: "center", gap: space.lg },
  flash: { ...StyleSheet.absoluteFill, backgroundColor: "#ffffff" },
  foot: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    gap: space.md,
    paddingBottom: space.lg + space.xs,
  },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: space.lg },
  column: { flex: 1, alignItems: "flex-start" },
  round: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: radii.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 0, 0, 0.35)",
  },
  big: { width: 48, height: 48, backgroundColor: "rgba(255, 255, 255, 0.18)" },
  on: { backgroundColor: hero.gold },
  off: { opacity: 0.4 },
  shutter: {
    width: SHUTTER,
    height: SHUTTER,
    borderRadius: SHUTTER / 2,
    borderWidth: LINE,
    borderColor: "rgba(255, 255, 255, 0.85)",
    alignItems: "center",
    justifyContent: "center",
  },
  disc: { width: 62, height: 62, borderRadius: 31, backgroundColor: hero.ink },
  discBusy: { opacity: 0.6 },
  reviewRoom: { alignSelf: "stretch", alignItems: "flex-end" },
  // wider than any word at any size, so that nothing holds it
  measure: { position: "absolute", right: 0, width: 600, alignItems: "flex-end", opacity: 0 },
  review: {
    width: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    backgroundColor: hero.ink,
  },
  reviewText: { color: hero.from },
  gold: {
    minHeight: 48,
    justifyContent: "center",
    paddingHorizontal: space.xl,
    paddingVertical: space.md,
    borderRadius: radii.pill,
    backgroundColor: hero.gold,
  },
  goldText: { color: ON_GOLD, textAlign: "center" },
  tray: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingLeft: space.lg },
  count: {
    paddingHorizontal: space.sm + space.xxs,
    paddingVertical: space.xs,
    borderRadius: radii.pill,
    backgroundColor: "rgba(0, 0, 0, 0.4)",
  },
  scroll: { flex: 1 },
  thumbs: { gap: space.sm, paddingLeft: space.xs, paddingRight: space.lg },
  thumb: {
    width: THUMB,
    height: THUMB,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.4)",
    backgroundColor: "rgba(255, 255, 255, 0.15)",
  },
  picture: { flex: 1, borderRadius: radii.control - 1 },
  dot: {
    position: "absolute",
    top: -5,
    right: -5,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  dotPlain: { backgroundColor: hero.ink },
  dotDone: { backgroundColor: hero.gold },
  dotFailed: { backgroundColor: "#a8362b" },
  spinner: { transform: [{ scale: 0.55 }] },
});
