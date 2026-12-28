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
