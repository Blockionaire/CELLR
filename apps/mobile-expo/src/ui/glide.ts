import { useLayoutEffect, useRef, useState } from "react";
import { Animated } from "react-native";
import { useReducedMotion } from "./motion";
import { springs } from "./tokens";

/**
 * Where a pill that marks the chosen one of a few stands, the web's `layoutId` pill: it glides to the next one on the
 * snap spring when `chosen` changes, from wherever it is at that moment. When only the place itself changed (another
 * type size, another width) it is simply there, and under Reduce Motion always. On the native driver; at rest nothing
 * runs.
 */
export function useGlide(place: { x: number; y: number }, chosen: string | number) {
  const reduced = useReducedMotion();
  const { x, y } = place;
  const [at] = useState(() => new Animated.ValueXY({ x, y }));
  const was = useRef(chosen);
  useLayoutEffect(() => {
    const glides = was.current !== chosen && !reduced;
    was.current = chosen;
    if (glides)
      Animated.spring(at, { toValue: { x, y }, useNativeDriver: true, ...springs.snap }).start();
    else at.setValue({ x, y });
  }, [at, chosen, reduced, x, y]);
  return at;
}
