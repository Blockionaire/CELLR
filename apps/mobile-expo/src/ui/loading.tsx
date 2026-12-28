import { useIsFocused } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  useWindowDimensions,
  View,
  type HostInstance,
} from "react-native";
import { useAnnounceLongWait } from "./announce";
import { GLASS } from "./boot-model";
import { FillingGlass } from "./filling-glass";
import { GLASS_AFTER, GLASS_IN, GLASS_LOOKS, glassTop } from "./filling-glass-model";
import { useReducedMotion } from "./motion";
import { Skeleton, useComingShape, type SkeletonShape } from "./skeleton";
import { Text } from "./text";
import { makeStyles, useTheme } from "./theme";
import { space } from "./tokens";

/**
 * Waiting for something whose length is unknown, named for VoiceOver by `label`:
 * - a whole page: the glass that fills (ui/filling-glass.tsx), the app's one loading picture;
 * - a part of a page, by its `shape`: soft blocks in the shape of what is coming (ui/skeleton.tsx). In a sheet or on a
 *   wine's page (`LoadingAs`) that is so without naming one;
 * - `working`, something being done rather than fetched (a bottle being moved): there the words matter, so they are
 *   shown, with a spinner.
 *
 * One that lasts longer than about a second is said to VoiceOver, once. On a page that is not in view (another tab, a
 * page pushed over it) nothing moves and nothing is said.
 */
export function Loading({ label, shape }: { label: string; shape?: SkeletonShape | "working" }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const coming = useComingShape();
  const drawn = shape ?? coming;
  const inView = useIsFocused();
  useAnnounceLongWait(label, inView);
  return (
    <View
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
      accessible
      style={drawn === null ? styles.page : drawn === "working" ? styles.working : styles.coming}
    >
      {drawn === null ? (
        <PageGlass inView={inView} />
      ) : drawn === "working" ? (
        <>
          <ActivityIndicator color={colors.accentFg} />
          <Text tone="ink2" variant="small">
            {label}
          </Text>
        </>
      ) : (
        <Skeleton breathes={inView} shape={drawn} />
      )}
    </View>
  );
}

/**
 * The glass of a whole page, in the middle of the screen whatever stands above it, and whatever comes or goes there. A page that is there sooner than
 * `GLASS_AFTER` never shows it, and one that is there while it pours does not wait for it.
 */
function PageGlass({ inView }: { inView: boolean }) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  const { height } = useWindowDimensions();
  const room = useRef<HostInstance>(null);
  const [top, setTop] = useState<number | null>(null);
  const [due, setDue] = useState(false);
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const late = setTimeout(() => setDue(true), GLASS_AFTER);
    return () => clearTimeout(late);
  }, []);
  const measured = useCallback(
    (then: (y: number) => void) =>
      room.current?.measureInWindow((_x, y, width) => {
        if (width > 0) then(y);
      }),
    [],
  );
  const stand = useCallback((y: number) => setTop(glassTop(y, height, space.lg)), [height]);
  // a banner over a page further up moves this one down, and only its own layout is told to a view. Only once the page
  // is at rest: while it scrolls, or a banner glides in, the glass goes along with it
  useEffect(() => {
    if (!inView) return;
    let before: number | null = null;
    const looks = setInterval(
      () =>
        measured((y) => {
          if (y === before) stand(y);
          before = y;
        }),
      GLASS_LOOKS,
    );
    return () => clearInterval(looks);
  }, [inView, measured, stand]);
  const there = due && top !== null;
  useEffect(() => {
    if (!there) return;
    const appear = Animated.timing(shown, {
      toValue: 1,
      duration: reduced ? 0 : GLASS_IN,
      useNativeDriver: true,
    });
    appear.start();
    return () => appear.stop();
  }, [there, reduced, shown]);
  return (
    <View
      collapsable={false}
      onLayout={() => measured(stand)}
      ref={room}
      style={{ height: (top ?? 0) + GLASS }}
    >
      {there ? (
        <Animated.View style={[styles.glass, { top, opacity: shown }]}>
          <FillingGlass moving={inView} />
        </Animated.View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  page: { flexGrow: 1 },
  glass: { position: "absolute", alignSelf: "center" },
  working: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.md },
  // it may be longer than the screen; what does not fit is simply not seen
  coming: { flexGrow: 1, flexShrink: 1, overflow: "hidden" },
}));
