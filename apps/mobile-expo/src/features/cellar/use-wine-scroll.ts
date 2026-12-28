import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FLOATING_BAR } from "../../ui/floating";
import { useReducedMotion } from "../../ui/motion";
import { TITLE_SLOT } from "./wine-title";
import { STAGE_HEIGHT, stageScroll, titleRise } from "./wine-scroll";

/** Where the name's line ends, before it has been laid out: far down, so the bar's copy waits out of sight. */
const NOT_YET = 1_000_000;

/**
 * A wine page's scroll, on the native driver (wine-scroll.ts): `onScroll` for its scroll view, the stage's style (it
 * shrinks and slips under the top; under Reduce Motion it stays as it is and simply scrolls away), and how far the
 * name in the bar stands below its place. `line`: how far an offline line reaches below the bar. `hero` and `name` are the layouts that say where the name's line ends.
 */
export function useWineScroll(line: number) {
  const reduced = useReducedMotion();
  const top = useSafeAreaInsets().top;
  const [y] = useState(() => new Animated.Value(0));
  const [hero, setHero] = useState(0);
  const [name, setName] = useState<number | null>(null);
  // where the page is, also on the JS side: a picture flies home only from where it was laid out (ui/flight.tsx)
  const offset = useRef(0);
  useEffect(() => {
    const id = y.addListener(({ value }) => {
      offset.current = value;
    });
    return () => y.removeListener(id);
  }, [y]);
  const onScroll = useMemo(
    () => Animated.event([{ nativeEvent: { contentOffset: { y } } }], { useNativeDriver: true }),
    [y],
  );
  const stage = useMemo(() => {
    if (reduced) return null;
    const range = stageScroll(STAGE_HEIGHT);
    return {
      transformOrigin: "bottom",
      opacity: y.interpolate(range.shows),
      transform: [{ scale: y.interpolate(range.scale) }],
    } as const;
  }, [reduced, y]);
  const nameBottom = name === null ? NOT_YET : hero + name;
  const rise = useMemo(
    () => y.interpolate(titleRise(nameBottom, top + FLOATING_BAR + line, TITLE_SLOT, reduced)),
    [y, nameBottom, top, line, reduced],
  );
  return {
    onScroll,
    stage,
    rise,
    /** Whether the page is at rest at its top: the stage's bottle is where it was laid out. */
    atTop: () => Math.abs(offset.current) < 1,
    /** On the hero's own view: where it starts in the page's content. */
    hero: (e: LayoutChangeEvent) => setHero(e.nativeEvent.layout.y),
    /** On the name's text: where its line ends inside the hero. */
    name: (e: LayoutChangeEvent) => setName(e.nativeEvent.layout.y + e.nativeEvent.layout.height),
  };
}
