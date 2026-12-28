import type { WineType } from "@cellr/domain";
import { useEffect, useState } from "react";
import { Animated, Easing, Image, View } from "react-native";
import dark from "../../../assets/splash-icon-dark.png";
import light from "../../../assets/splash-icon.png";
import poured from "../../../assets/splash-wine.png";
import type { Scheme } from "../../ui/theme";

/**
 * CELLR'S OWN GLASS WITH WINE IN IT, as large as asked: the logo's drawing (the splash screen's outline) and the wine
 * that is the inside of that same drawing (ui/filling-glass.tsx draws the loading glass the same way). Shared by the
 * moments (docs/mobile/OPEN-MOMENT.md).
 *
 * The wine is the picture of the inside seen through a window whose top edge is the surface: the window sinks (`drop`)
 * and turns (`tilt`, radians, slosh.ts) about the middle of the surface, and the picture in it moves back by as much, so
 * the wine stays in the bowl while its surface moves. A lighter band at the surface is the light on it; a sparkling
 * wine has foam above it (`foam`, 0 to 1) and fine bubbles going up. Transforms and opacity only, on the native driver.
 */

/** The wine in a glass, by kind: the body and the lighter light on its surface. Decoration only. */
export const IN_GLASS: Record<WineType, { body: string; surface: string }> = {
  red: { body: "#7a1426", surface: "#a8394c" },
  white: { body: "#e3c86c", surface: "#f2e2a2" },
  rose: { body: "#ee9b91", surface: "#f7c2ba" },
  sparkling: { body: "#e9d38a", surface: "#f6e9bb" },
  orange: { body: "#d8873a", surface: "#eaae6c" },
  dessert: { body: "#d6962a", surface: "#ebbd5f" },
  fortified: { body: "#5c1b12", surface: "#86392a" },
};

const FOAM = "#fbf4df";
const FILL = { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 } as const;

/** The drawing's numbers, as shares of the glass's box (the files are 600 pixels high, ui/filling-glass-model.ts). */
const SURFACE = 200 / 600;
/** How far under the full surface the wine of an empty glass is: below the lowest of the bowl. */
export const EMPTY_DROP = 220 / 600;
const OVAL = { width: 0.52, height: 0.08 };
/** Where the bubbles start: the bottom of the bowl, where the stem begins. */
const BOWL_FOOT = { x: 0.51, y: 0.6 };

export function WineGlass({
  size,
  type,
  scheme,
  drop,
  tilt,
  foam,
  still = false,
}: {
  /** The glass's box, in points (it is square; the drawing stands in its middle). */
  size: number;
  type: WineType;
  scheme: Scheme;
  /** How far the surface is under the full glass's, as a share of `size`: 0 full, EMPTY_DROP empty. */
  drop: Animated.Value;
  /** The surface's turn on the screen, radians. */
  tilt: Animated.Value;
  /** A sparkling wine's foam, 0 to 1. */
  foam?: Animated.Value | undefined;
  /** Reduce Motion: no bubbles. */
  still?: boolean;
}) {
  const wine = IN_GLASS[type];
  const square = 2 * (EMPTY_DROP + 0.5) * size;
  const down = Animated.multiply(drop, size);
  const up = Animated.multiply(drop, -size);
  const there = tilt.interpolate({
    inputRange: [-1, 1],
    outputRange: ["-57.2958deg", "57.2958deg"],
  });
  const back = tilt.interpolate({
    inputRange: [-1, 1],
    outputRange: ["57.2958deg", "-57.2958deg"],
  });
  const sizes = layout(size, square);

  const seen = (window: object, within: object, colour: string) => (
    <Animated.View
      style={[sizes.surface, { transform: [{ translateY: down }, { rotate: there }] }]}
    >
      <View style={window}>
        <Animated.View
          style={[sizes.square, within, { transform: [{ rotate: back }, { translateY: up }] }]}
        >
          <Image
            resizeMode="contain"
            source={poured}
            style={[sizes.poured, { tintColor: colour }]}
          />
        </Animated.View>
      </View>
    </Animated.View>
  );

  return (
    <View pointerEvents="none" style={{ width: size, height: size }}>
      {seen(sizes.body, sizes.inBody, wine.body)}
      {type === "sparkling" && !still ? (
        // only in a glass that is (nearly) full: never above the wine while it is poured
        <Animated.View
          style={{
            ...FILL,
            opacity: drop.interpolate({
              inputRange: [0, 0.06],
              outputRange: [1, 0],
              extrapolate: "clamp",
            }),
          }}
        >
          <Bubbles size={size} />
        </Animated.View>
      ) : null}
      {seen(sizes.oval, sizes.inOval, wine.surface)}
      {foam ? (
        <Animated.View style={{ ...FILL, opacity: foam }}>
          {seen(sizes.foam, sizes.inFoam, FOAM)}
        </Animated.View>
      ) : null}
      <Image
        resizeMode="contain"
        source={scheme === "dark" ? dark : light}
        style={{ width: size, height: size }}
      />
    </View>
  );
}

/** Fine bubbles going up from the foot of the bowl, each on its own slow loop; under the surface's light band. */
function Bubbles({ size }: { size: number }) {
  const [rising] = useState(() =>
    Array.from({ length: 7 }, (_, i) => ({
      value: new Animated.Value(0),
      x: (BOWL_FOOT.x + ((i * 37) % 11) / 110 - 0.05) * size,
      delay: i * 170,
      ms: 900 + ((i * 53) % 5) * 120,
      r: 1.2 + (i % 3) * 0.5,
    })),
  );
  useEffect(() => {
    const loops = rising.map((b) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(b.delay),
          Animated.timing(b.value, {
            toValue: 1,
            duration: b.ms,
            easing: Easing.in(Easing.quad),
            useNativeDriver: true,
          }),
        ]),
      ),
    );
    for (const l of loops) l.start();
    return () => {
      for (const l of loops) l.stop();
    };
  }, [rising]);
  const rise = (BOWL_FOOT.y - SURFACE - 0.02) * size;
  return (
    <>
      {rising.map((b, i) => (
        <Animated.View
          key={i}
          style={{
            position: "absolute",
            left: b.x - b.r,
            top: BOWL_FOOT.y * size - b.r,
            width: b.r * 2,
            height: b.r * 2,
            borderRadius: b.r,
            backgroundColor: "rgba(255, 251, 236, 0.85)",
            opacity: b.value.interpolate({
              inputRange: [0, 0.1, 0.85, 1],
              outputRange: [0, 1, 1, 0],
            }),
            transform: [{ translateY: Animated.multiply(b.value, -rise) }],
          }}
        />
      ))}
    </>
  );
}

/** The windows, in points for a glass of `size` (as ui/filling-glass.tsx lays them out, scaled). */
function layout(size: number, square: number) {
  const oval = { width: OVAL.width * size, height: OVAL.height * size };
  const foamHeight = 0.11 * size;
  return {
    // its middle is the middle of the full glass's surface
    surface: {
      position: "absolute" as const,
      left: (size - square) / 2,
      top: SURFACE * size - square / 2,
      width: square,
      height: square,
    },
    body: {
      position: "absolute" as const,
      left: 0,
      top: square / 2,
      width: square,
      height: square / 2,
      overflow: "hidden" as const,
    },
    oval: {
      position: "absolute" as const,
      left: (square - oval.width) / 2,
      top: (square - oval.height) / 2,
      ...oval,
      borderRadius: "50%" as const,
      overflow: "hidden" as const,
    },
    // the foam stands on the surface, as high as a finger's width of it
    foam: {
      position: "absolute" as const,
      left: 0,
      top: square / 2 - foamHeight,
      width: square,
      height: foamHeight + oval.height / 2,
      overflow: "hidden" as const,
    },
    square: { position: "absolute" as const, width: square, height: square },
    inBody: { left: 0, top: -square / 2 },
    inOval: { left: (oval.width - square) / 2, top: (oval.height - square) / 2 },
    inFoam: { left: 0, top: foamHeight - square / 2 },
    poured: {
      position: "absolute" as const,
      left: (square - size) / 2,
      top: square / 2 - SURFACE * size,
      width: size,
      height: size,
    },
  };
}
