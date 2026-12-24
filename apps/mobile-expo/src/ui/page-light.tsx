import { StyleSheet, View } from "react-native";
import { pageLight } from "./page-light-model";
import { useTheme } from "./theme";

/**
 * The wine-coloured light that falls from the top of every dark page, the web's `--page-glow` behind its body: the style
 * for the view that carries the page's colour. `Screen` has it; a page that is not made of `Screen` adds it to its own.
 * Maison has none (paper is light enough). `under="bar"`: the page starts below a navigation bar (ui/header.ts).
 *
 * It is a background and not a view of its own on purpose: iOS folds a large title only for a scroll view that is the
 * first view of its page.
 */
export function usePageLight(under: "top" | "bar" = "top") {
  const { colors } = useTheme();
  return pageLight(colors, under);
}

/**
 * The same light as a layer, for a page whose own views cover its background: put it first, where nothing depends on
 * being the first view. It takes no touches and has nothing to read. In a scrolling page it goes along, as on the web.
 */
export function PageLight() {
  const light = usePageLight();
  return light ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, light]} /> : null;
}
