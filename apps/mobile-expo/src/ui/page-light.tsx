import { LinearGradient } from "expo-linear-gradient";
import { View } from "react-native";
import { Glow } from "./glow";
import { barColour, LIGHT_REACH, read, UNDER_BAR } from "./page-light-model";
import { makeStyles, useTheme } from "./theme";

/**
 * The wine-coloured light that falls from the top of every dark page, the web's `--page-glow` behind its body. Put it
 * first on a page: it lies behind everything, takes no touches and is never read. It stays where it is while the page
 * scrolls. Maison has none (paper is light enough), so there nothing is drawn.
 *
 * `under="bar"`: the page starts below a navigation bar, which wears the light's colour (ui/header.ts); the light goes on
 * from that same colour, the same across the page, so no edge shows between them.
 */
export function PageLight({ under = "top" }: { under?: "top" | "bar" }) {
  const styles = useStyles();
  const { colors, scheme } = useTheme();
  if (scheme !== "dark") return null;
  if (under === "bar")
    return (
      <View pointerEvents="none" style={[styles.light, { height: LIGHT_REACH * UNDER_BAR }]}>
        <LinearGradient colors={[barColour(colors), colors.canvas]} style={styles.fill} />
      </View>
    );
  const { rgb, alpha } = read(colors.pageGlow);
  const color = `rgb(${rgb.join(", ")})`;
  return (
    <View pointerEvents="none" style={[styles.light, { height: LIGHT_REACH }]}>
      <Glow
        cx={0.5}
        cy={0}
        rx={1.2}
        ry={1}
        stops={[
          { offset: 0, color, opacity: alpha },
          { offset: 1, color, opacity: 0 },
        ]}
      />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  light: { position: "absolute", top: 0, left: 0, right: 0 },
  fill: { flex: 1 },
}));
