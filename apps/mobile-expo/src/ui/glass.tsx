import { BlurView } from "expo-blur";
import { StyleSheet, View } from "react-native";
import { makeStyles, useTheme } from "./theme";
import { useReducedTransparency } from "./transparency";

/** How much of the page's own colour lies over the blur: enough for the ink on it to keep its contrast. */
const TINT = { light: "99", dark: "b3" } as const;

/**
 * Frosted glass behind a floating control, the web's `bg-surface/80 backdrop-blur`: iOS's own thin material in the
 * appearance, under a veil of the page's `tone`, so what scrolls behind it softens instead of showing through. It is
 * a background layer: put it first inside the control, which keeps its own shape, edge and shadow (`radius` rounds
 * the glass to it). Under Reduce Transparency it is the solid colour, as iOS's own glass is. Nothing moves in it.
 * Never under a parent whose opacity is animated or below 1: a blur there may not draw. Move such a control instead.
 */
export function GlassFill({
  radius,
  tone = "surface",
  veil,
}: {
  radius: number;
  /** `canvas` for a bar that is part of the page itself. */
  tone?: "surface" | "raised" | "canvas";
  /** How much of the tone lies over the blur (two hex digits), for a place that needs more of it: the tab bar. */
  veil?: string;
}) {
  const styles = useStyles();
  const { colors, scheme } = useTheme();
  const solid = useReducedTransparency();
  return (
    <View pointerEvents="none" style={[styles.fill, { borderRadius: radius }]}>
      {solid ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors[tone] }]} />
      ) : (
        <>
          <BlurView
            intensity={60}
            style={StyleSheet.absoluteFill}
            tint={scheme === "dark" ? "systemThinMaterialDark" : "systemThinMaterialLight"}
          />
          <View
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: `${colors[tone]}${veil ?? TINT[scheme]}` },
            ]}
          />
        </>
      )}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  fill: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, overflow: "hidden" },
}));
