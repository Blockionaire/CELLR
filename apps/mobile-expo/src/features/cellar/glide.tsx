import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Animated, Easing, View, type HostInstance } from "react-native";
import { Reveal } from "../../ui/reveal";
import { GLIDE_MS, Glider, placeIn, type Spot } from "./glide-model";

/** The web's `--ease-cellr`. */
const EASE = Easing.bezier(0.2, 0.8, 0.2, 1);

/** Something that glides from where it was seen to where it is now. Only a transform moves, on the native driver. */
class Gliding {
  readonly by = new Animated.ValueXY({ x: 0, y: 0 }, { useNativeDriver: true });
  private readonly glider = new Glider(EASE);

  settle(now: Spot) {
    this.glider.settle(now);
  }

  /** Reduce Motion: simply there. */
  jump(now: Spot) {
    this.glider.settle(now);
    this.glider.stop();
    this.by.setValue({ x: 0, y: 0 });
  }

  to(now: Spot, reach: number) {
    const from = this.glider.to(now, Date.now(), reach);
    if (!from) return;
    this.by.setValue(from);
    Animated.timing(this.by, {
      toValue: { x: 0, y: 0 },
      duration: GLIDE_MS,
      easing: EASE,
      useNativeDriver: true,
    }).start();
  }
}

/**
 * One wine on the wall: when the search, a filter or the order gives it another place, it glides there from the one
 * it was seen in, the web's `card-move`. The new place is read before the new frame is painted, so nothing jumps
 * first. A wine that was not there rises in instead, the first few one after another. Under Reduce Motion everything
 * is simply where it belongs. What the wall itself moves is `Ground`'s.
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
  const [card] = useState(() => new Gliding());

  useLayoutEffect(() => {
    if (!view.current) return;
    const now = { x: view.current.offsetLeft, y: view.current.offsetTop };
    if (reduced) card.jump(now);
    else card.to(now, reach);
  }, [arrangement, card, reach, reduced]);

  return (
    <View
      collapsable={false}
      onLayout={(e) => {
        // a larger text size or a turned phone moves the cards too: known for the next glide, not a glide itself
        card.settle({ x: e.nativeEvent.layout.x, y: e.nativeEvent.layout.y });
      }}
      ref={view}
    >
      <Animated.View style={{ transform: card.by.getTranslateTransform() }}>
        <Arrive rise={rise}>{children}</Arrive>
      </Animated.View>
    </View>
  );
}

/**
 * The ground the wall stands on. The chips, the count and a notice above it come and go with the same tap that moves
 * the cards, and a card only knows its place on the wall; so the wall glides for what it moves in the page itself, on
 * the same curve at the same time (glide-model.ts). It looks after every change of the page, as the wall is not drawn
 * again when only the chips change.
 */
export function Ground({
  top,
  frame,
  reach,
  reduced,
  children,
}: {
  /** The first part of the page: places are counted from it. */
  top: RefObject<HostInstance | null>;
  /** Changes with the screen's size and the text's: then nothing glides. */
  frame: string;
  reach: number;
  reduced: boolean;
  children: ReactNode;
}) {
  const view = useRef<HostInstance>(null);
  const framed = useRef(frame);
  const [wall] = useState(() => new Gliding());

  useLayoutEffect(() => {
    if (!view.current || !top.current) return;
    const now = placeIn(top.current, view.current);
    if (reduced || framed.current !== frame) wall.jump(now);
    else wall.to(now, reach);
    framed.current = frame;
  });

  return (
    <View collapsable={false} ref={view}>
      <Animated.View style={{ transform: wall.by.getTranslateTransform() }}>
        {children}
      </Animated.View>
    </View>
  );
}

/** Rises in when it first comes (`rise` is its turn), or is simply there; it never does so again when its turn changes. */
export function Arrive({ rise, children }: { rise: number | null; children: ReactNode }) {
  const [turn] = useState(rise);
  return turn === null ? children : <Reveal index={turn}>{children}</Reveal>;
}
