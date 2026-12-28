import { useFocusEffect } from "expo-router";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type ReactElement,
  type ReactNode,
} from "react";
import { Animated, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import {
  cardWay,
  createFlights,
  FLIGHT_SPRING,
  pictureWay,
  type Flight,
  type Landing,
  type Range,
  type Rect,
} from "./flight-model";
import { useReducedMotion } from "./motion";
import { durations } from "./tokens";

/**
 * A picture's flight from a card to its page and back, as the web's shared element (flight-model.ts has the rules):
 * - a card wraps its picture in `useFlightFrom`'s view and calls `launch` as it opens the page;
 * - the page wraps its own picture in `FlightTo` (and, while it is still loading, keeps its place with
 *   `as="place"`), and calls `useFlightPage` once;
 * - `FlightLayer`, over the whole app, draws the picture in the air.
 *
 * On the native driver only. Under Reduce Motion nothing flies: the page opens as any other. A back swipe is the
 * finger's and never flies (it can stop halfway); the page's back button does.
 */

/** The two pictures of a flight: the card's own, and the page's. Drawn as they are, outside their pages. */
export interface Faces {
  card: ReactElement;
  picture: ReactElement;
}

export const flights = createFlights<Faces>();

/** Where each page's picture was laid out, by key: where the way back starts. */
const pictures = new Map<string, Rect>();

const HIDDEN = { opacity: 0 } as const;

type NativeView = ComponentRef<typeof View>;

function measure(view: NativeView | null, then: (rect: Rect) => void) {
  view?.measureInWindow((x, y, width, height) => then({ x, y, width, height }));
}

/** A card that opens the page of `key`: a view to wrap its picture in, and the flight to start as it opens it. */
export function useFlightFrom(key: string) {
  const source = useId();
  const reduced = useReducedMotion();
  const ref = useRef<NativeView>(null);
  useEffect(() => flights.mount(source), [source]);
  const hidden = useSyncExternalStore(flights.subscribe, () => flights.hidesCard(source));
  return {
    ref,
    style: hidden ? HIDDEN : null,
    /** As the page is opened: the card's picture as it is, and the page's. */
    launch(faces: Faces) {
      if (reduced) return;
      measure(ref.current, (rect) => flights.launch(key, source, rect, faces));
    },
  };
}

/**
 * Where the flying picture lands on the page of `key`: the page's own picture (`picture`, hidden until the flight is
 * there), or, while the page is still loading, the place it keeps for it (`place`).
 */
export function FlightTo({
  id,
  as = "picture",
  children,
  style,
  failed = false,
}: {
  id: string;
  as?: Landing;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** The page could not be loaded: a picture on its way, or waiting here, fades where it is at once. */
  failed?: boolean;
}) {
  const ref = useRef<NativeView>(null);
  useEffect(() => {
    if (failed) flights.giveUp(id);
  }, [failed, id]);
  const hidden = useSyncExternalStore(
    flights.subscribe,
    () => as === "picture" && flights.hidesPicture(id),
  );
  useEffect(
    () => () => {
      if (as === "picture") pictures.delete(id);
    },
    [as, id],
  );
  const laidOut = () =>
    measure(ref.current, (rect) => {
      if (as === "picture") pictures.set(id, rect);
      flights.arrive(id, rect, as);
    });
  return (
    <View collapsable={false} onLayout={laidOut} ref={ref} style={[style, hidden ? HIDDEN : null]}>
      {children}
    </View>
  );
}

/**
 * The page of `key`: a picture still on its way is gone once the page is no longer in front, and `back` (before its
 * back button goes back) flies the picture home to its card, when the card is still there and the picture is where
 * it was laid out (`still`: the page has not scrolled).
 */
export function useFlightPage(key: string) {
  const reduced = useReducedMotion();
  useFocusEffect(useCallback(() => () => flights.leave(key), [key]));
  return {
    back(still: boolean) {
      const rect = pictures.get(key);
      if (!reduced && still && rect) flights.back(key, rect);
    },
  };
}

/** Whether the picture of `key` is where it belongs: none is on its way there, or fading over it. */
export function useLanded(key: string): boolean {
  return useSyncExternalStore(flights.subscribe, () => flights.get()?.key !== key);
}

/** The picture in the air, over every page (app/_layout.tsx). Nothing when nothing flies. */
export function FlightLayer() {
  const flight = useSyncExternalStore(flights.subscribe, flights.get);
  if (!flight) return null;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
    >
      <Flyer flight={flight} key={flight.id} />
    </View>
  );
}

const at = (r: Rect) =>
  ({ position: "absolute", left: r.x, top: r.y, width: r.width, height: r.height }) as const;

function Flyer({ flight }: { flight: Flight<Faces> }) {
  const { id, phase, legs, stops, direction, faces } = flight;
  const out = direction === "out";
  // its way, from 0 (the card) to `legs`; back home it is flown from the page to 0
  const [p] = useState(() => new Animated.Value(out ? legs : 0));
  const [shown] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (phase !== "flying") return;
    const run = Animated.spring(p, {
      ...FLIGHT_SPRING,
      toValue: out ? 0 : legs,
      useNativeDriver: true,
    });
    run.start(({ finished }) => {
      if (finished) flights.done(id, legs);
    });
    return () => run.stop();
  }, [p, id, phase, legs, out]);

  useEffect(() => {
    if (phase !== "fading") return;
    const run = Animated.timing(shown, {
      toValue: 0,
      duration: durations.quick,
      useNativeDriver: true,
    });
    run.start(({ finished }) => {
      if (finished) flights.gone(id);
    });
    return () => run.stop();
  }, [shown, id, phase]);

  const move = (way: { x: Range; y: Range; scale: Range }) => [
    { translateX: p.interpolate(way.x) },
    { translateY: p.interpolate(way.y) },
    { scale: p.interpolate(way.scale) },
  ];
  const card = stops[0]!;
  const landed = stops.length > 1;
  const cardGoes = cardWay(card, landed ? stops[1]! : card);
  const pictureGoes = pictureWay(stops);
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity: shown }]}>
      <Animated.View
        style={[at(card), { opacity: p.interpolate(cardGoes.opacity), transform: move(cardGoes) }]}
      >
        {faces.card}
      </Animated.View>
      {landed ? (
        <Animated.View
          style={[
            at(stops[stops.length - 1]!),
            { opacity: p.interpolate(pictureGoes.opacity), transform: move(pictureGoes) },
          ]}
        >
          {faces.picture}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}
