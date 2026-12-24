import type { ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { makeStyles } from "./theme";
import { radii, space, spacing } from "./tokens";

/**
 * The web's one card (Design System 2.0, `web/ui/card.tsx`), in the variants the app uses:
 *
 * - `plain`: white on Maison's paper, a hairline edge in both appearances, and raised by the web's own shadow
 *   (`--shadow-raised`: a 1 pt line under it and a soft lift; none on Noir, where the hairline carries it).
 * - `tile`: a quieter block inside a card or a sheet, on the raised fill, lying flat.
 *
 * Padding is the web's `--spacing-card*`: `sm` 16, `md` 20 (the default), `lg` 24.
 */
export function Card({
  children,
  style,
  variant = "plain",
  padding = "md",
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  variant?: "plain" | "tile";
  padding?: "sm" | "md" | "lg";
}) {
  const styles = useStyles();
  return <View style={[styles.base, styles[variant], styles[padding], style]}>{children}</View>;
}

const useStyles = makeStyles(({ colors, scheme }) => ({
  base: { borderCurve: "continuous", gap: space.md },
  plain: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    boxShadow:
      scheme === "dark"
        ? undefined
        : "0 1px 0 rgba(60, 36, 20, 0.08), 0 10px 22px -14px rgba(60, 30, 30, 0.3)",
  },
  tile: { backgroundColor: colors.raised, borderRadius: radii.tile },
  sm: { padding: spacing.cardSm },
  md: { padding: spacing.card },
  lg: { padding: spacing.cardLg },
}));
