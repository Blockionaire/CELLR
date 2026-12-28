import { barColour } from "./page-light-model";
import { useTheme } from "./theme";
import { fonts } from "./tokens";

/**
 * Navigation headers in CELLR's type, for a Stack's `screenOptions` or a screen's `options`. Native headers: the
 * back gesture, VoiceOver and Dynamic Type behave as everywhere on iOS. On dark the bar stands in the page's light
 * (ui/page-light.tsx).
 */
export function useStackHeader() {
  const { colors } = useTheme();
  return {
    headerShown: true,
    headerBackButtonDisplayMode: "minimal",
    headerShadowVisible: false,
    headerStyle: { backgroundColor: barColour(colors) },
    headerTintColor: colors.accentFg,
    headerTitleStyle: { fontFamily: fonts.sansSemiBold, color: colors.ink },
    headerLargeTitle: false,
  } as const;
}

/** A tab's first screen: the iOS large title, set in the serif, collapsing into the bar as the screen scrolls. */
export function useLargeTitle() {
  const { colors } = useTheme();
  return {
    ...useStackHeader(),
    headerLargeTitle: true,
    headerLargeTitleShadowVisible: false,
    headerLargeStyle: { backgroundColor: barColour(colors) },
    headerLargeTitleStyle: { fontFamily: fonts.display, color: colors.ink },
  } as const;
}
