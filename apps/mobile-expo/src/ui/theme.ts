import { DarkTheme, DefaultTheme, type Theme as NavigationTheme } from "expo-router";
import { useMemo } from "react";
import { StyleSheet, useColorScheme } from "react-native";
import {
  fonts,
  maison,
  MIN_TOUCH,
  noir,
  radii,
  space,
  spacing,
  typeScale,
  type Palette,
} from "./tokens";

/**
 * The theme follows the system appearance: Maison when the iPhone is light, Noir when it is dark (app.config.ts
 * sets `userInterfaceStyle: "automatic"`). Screens take colours and shared styles from `useTheme()`, and build
 * their own styles with `makeStyles`, so both appearances come from the same code.
 */
export type Scheme = "light" | "dark";

export interface Theme {
  scheme: Scheme;
  colors: Palette;
  shared: SharedStyles;
}

function sharedStyles(colors: Palette) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.canvas },
    centered: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: spacing.gutter,
      gap: space.md,
    },
    title: { color: colors.ink, fontFamily: fonts.display, ...typeScale.headline },
    body: { color: colors.ink, fontFamily: fonts.sans, ...typeScale.body },
    muted: { color: colors.ink2, fontFamily: fonts.sans, ...typeScale.small },
    error: { color: colors.danger, fontFamily: fonts.sans, ...typeScale.small },
    input: {
      minHeight: MIN_TOUCH + 4,
      borderWidth: 1,
      borderColor: colors.hairline,
      borderRadius: radii.control,
      backgroundColor: colors.surface,
      color: colors.ink,
      fontFamily: fonts.sans,
      fontSize: 17,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    button: {
      minHeight: MIN_TOUCH + 6,
      backgroundColor: colors.accent,
      borderRadius: radii.pill,
      paddingHorizontal: space.xl,
      paddingVertical: 14,
      alignItems: "center",
      justifyContent: "center",
    },
    buttonDisabled: { opacity: 0.5 },
    buttonText: { color: colors.accentInk, fontFamily: fonts.sansSemiBold, fontSize: 16 },
    link: { color: colors.accentFg, fontFamily: fonts.sansMedium, fontSize: 16 },
  });
}
export type SharedStyles = ReturnType<typeof sharedStyles>;

const THEMES: Record<Scheme, Theme> = {
  light: { scheme: "light", colors: maison, shared: sharedStyles(maison) },
  dark: { scheme: "dark", colors: noir, shared: sharedStyles(noir) },
};

export function themeFor(scheme: string | null | undefined): Theme {
  return scheme === "dark" ? THEMES.dark : THEMES.light;
}

/** The theme of the current system appearance. */
export function useTheme(): Theme {
  return themeFor(useColorScheme());
}

/**
 * Styles that depend on the theme, made once per appearance:
 *   const useStyles = makeStyles(({ colors }) => ({ card: { backgroundColor: colors.surface } }));
 *   function Card() { const styles = useStyles(); … }
 */
type StyleInput = Parameters<typeof StyleSheet.create>[0];

export function makeStyles<const T extends StyleInput>(
  factory: (theme: Theme) => T,
): () => Readonly<T> {
  const made = new Map<Scheme, Readonly<T>>();
  return function useStyles() {
    const theme = useTheme();
    return useMemo(() => {
      const found = made.get(theme.scheme);
      if (found) return found;
      const styles = StyleSheet.create(factory(theme));
      made.set(theme.scheme, styles);
      return styles;
    }, [theme]);
  };
}

/** The navigation chrome (headers, tab bar, the space behind a screen) in the same colours and type. */
export function navigationTheme({ scheme, colors }: Theme): NavigationTheme {
  const base = scheme === "dark" ? DarkTheme : DefaultTheme;
  return {
    ...base,
    dark: scheme === "dark",
    colors: {
      ...base.colors,
      primary: colors.accentFg,
      background: colors.canvas,
      card: colors.canvas,
      text: colors.ink,
      border: colors.hairline,
      notification: colors.accent,
    },
    fonts: {
      regular: { fontFamily: fonts.sans, fontWeight: "400" },
      medium: { fontFamily: fonts.sansMedium, fontWeight: "500" },
      bold: { fontFamily: fonts.sansSemiBold, fontWeight: "600" },
      heavy: { fontFamily: fonts.sansSemiBold, fontWeight: "600" },
    },
  };
}
