import { makeStyles } from "../../ui/theme";
import { space, spacing } from "../../ui/tokens";
import { STAGE_HEIGHT } from "./wine-scroll";

/**
 * THE FACE OF A WINE'S PAGE: the stage with the bottle, the year large and faint behind it, the maker, the name and the
 * line of small facts under it. A wine of the cellar (wine-screen.tsx) and a wine on the wishlist
 * (features/wishlist/wish-screen.tsx) wear the same one, so a wine always looks like itself.
 */

/**
 * A wine's name in the display face, sized by its length as the web's `nameSize(name, "page")`
 * (apps/web/src/features/cellar/bottle-portrait.tsx): a short name has presence, a long one still reads in two or three
 * lines. Never cut off.
 */
export function nameSize(name: string): { fontSize: number; lineHeight: number } {
  if (name.length <= 16) return { fontSize: 48, lineHeight: 49 };
  if (name.length <= 30) return { fontSize: 40, lineHeight: 42 };
  return { fontSize: 34, lineHeight: 36 };
}

export const useFaceStyles = makeStyles(({ colors }) => ({
  content: { padding: spacing.gutter, gap: space.lg, paddingBottom: space.xxl },
  // the web's stage: 21rem tall, the full width of the screen, the bottle on its floor
  stage: {
    height: STAGE_HEIGHT,
    marginHorizontal: -spacing.gutter,
    marginTop: -space.lg,
    alignItems: "center",
    justifyContent: "flex-end",
    overflow: "hidden",
  },
  bigYear: {
    position: "absolute",
    top: 32,
    left: 0,
    right: 0,
    textAlign: "center",
    fontSize: 136,
    lineHeight: 136,
    color: colors.ink,
    opacity: 0.06,
  },
  hero: { alignItems: "center", gap: space.sm },
  producer: { letterSpacing: 1.9 },
  vintage: { lineHeight: 34 },
  center: { textAlign: "center" },
  badges: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    gap: space.md,
    marginTop: space.xs,
  },
  inline: { flexDirection: "row", alignItems: "center", gap: space.xs + 2 },
  dot: { width: 10, height: 10, borderRadius: 5 },
}));
