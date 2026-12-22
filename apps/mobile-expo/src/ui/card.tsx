import type { ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { makeStyles } from "./theme";
import { radii, space, spacing } from "./tokens";

/** A card: white on Maison's paper with a soft lift, a hairline-edged glass pane on Noir (the web's `raised`). */
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const styles = useStyles();
  return <View style={[styles.card, style]}>{children}</View>;
}

const useStyles = makeStyles(({ colors, scheme }) => ({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    borderCurve: "continuous",
    padding: spacing.card,
    gap: space.md,
    borderWidth: scheme === "dark" ? 1 : 0,
    borderColor: colors.hairline,
    shadowColor: "#3c1e1e",
    shadowOpacity: scheme === "dark" ? 0 : 0.12,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
  },
}));
