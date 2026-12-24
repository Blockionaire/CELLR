import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, View, type HostInstance } from "react-native";
import { Reveal } from "../../ui/reveal";
import { GLIDE_MS, glideFrom, leftOf, type Spot } from "./glide-model";

/** The web's `--ease-cellr`. */
const EASE = Easing.bezier(0.2, 0.8, 0.2, 1);

/**
 * One wine on the wall: when the search, a filter or the order gives it another place, it glides there from the one
 * it was seen in, the web's `card-move`. The new place is read before the new frame is painted, so nothing jumps
 * first; only a transform moves, on the native driver. A wine that was not there rises in instead, the first few one
 * after another. Under Reduce Motion everything is simply where it belongs.
 */
export function Glide({
  arrangement,
  reach,
  reduced,
  rise,
  children,
}: {
  /** Changes whenever the wines or their order do; nothing glides for any other reason. */
  arrangement: string;
  /** The screen's height: no card comes from further away. */
  reach: number;
  reduced: boolean;
  /** Its turn to rise in, or null to be there at once; what it was when the card came counts. */
  rise: number | null;
  children: ReactNode;
}) {
  const view = useRef<HostInstance>(null);
  const place = useRef<Spot | null>(null);
  const glide = useRef<{ from: Spot; since: number } | null>(null);
  const [move] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }, { useNativeDriver: true }));

  useLayoutEffect(() => {
    if (!view.current) return;
    const now = { x: view.current.offsetLeft, y: view.current.offsetTop };
    const before = place.current;
    place.current = now;
    if (reduced) {
      glide.current = null;
      move.setValue({ x: 0, y: 0 });
      return;
    }
    if (!before) return;
    const going = glide.current;
    const left = leftOf(going?.from ?? null, going ? Date.now() - going.since : 0, EASE);
    const from = glideFrom(before, now, left, reach);
    if (!from) return;
    glide.current = { from, since: Date.now() };
    move.setValue(from);
    Animated.timing(move, {
      toValue: { x: 0, y: 0 },
      duration: GLIDE_MS,
      easing: EASE,
      useNativeDriver: true,
    }).start();
  }, [arrangement, move, reach, reduced]);

  return (
    <View
      collapsable={false}
      onLayout={(e) => {
        // a larger text size or a turned phone moves the cards too: known for the next glide, not a glide itself
        place.current = { x: e.nativeEvent.layout.x, y: e.nativeEvent.layout.y };
      }}
      ref={view}
    >
      <Animated.View style={{ transform: move.getTranslateTransform() }}>
        <Arrive rise={rise}>{children}</Arrive>
      </Animated.View>
    </View>
  );
}

/** Rises in when it first comes (`rise` is its turn), or is simply there; it never does so again when its turn changes. */
export function Arrive({ rise, children }: { rise: number | null; children: ReactNode }) {
  const [turn] = useState(rise);
  return turn === null ? children : <Reveal index={turn}>{children}</Reveal>;
}
