import { useRouter } from "expo-router";
import { BottomTabBar, Tabs, type BottomTabBarProps } from "expo-router/js-tabs";
import type { SFSymbol } from "expo-symbols";
import { SymbolView } from "expo-symbols";
import type { ColorValue } from "react-native";
import { useTranslations } from "use-intl";
import { useBoldText } from "../../ui/bold-text";
import { AppErrorBoundary } from "../../ui/error-boundary";
import { iconWeight } from "../../ui/icon-weight";
import { OfflineBanner } from "../../ui/offline-banner";
import { useTheme } from "../../ui/theme";
import { fonts } from "../../ui/tokens";

export const ErrorBoundary = AppErrorBoundary;

/**
 * THE TABS: Home, Cellar, Scan, Places, Profile (docs/mobile/NATIVE-APP-PLAN.md §2). Each tab is a folder or file
 * of its own work package: `index.tsx` Home (WP7), `cellar/` (WP4), `places/` (WP6), `profile/` (WP8; its
 * `security.tsx` is WP1's). Scan is no screen of its own: its tab opens the scanner as a modal over the tabs
 * (`/scan`, WP5). The offline line sits on top of the tab bar, as on the web.
 */
export default function TabsLayout() {
  const { colors } = useTheme();
  const router = useRouter();
  const nav = useTranslations("nav");
  const shell = useTranslations("mobile.shell");
  /** A tab's icon: an SF Symbol, filled while its tab is selected. */
  const icon = (name: SFSymbol, selected: SFSymbol) => ({
    tabBarIcon: ({ color, focused }: { color: ColorValue; focused: boolean }) => (
      <TabIcon color={color} name={focused ? selected : name} />
    ),
  });
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accentFg,
        tabBarInactiveTintColor: colors.ink3,
        tabBarLabelStyle: { fontFamily: fonts.sansMedium, fontSize: 11 },
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.hairline },
      }}
      tabBar={(props: BottomTabBarProps) => (
        <>
          <OfflineBanner />
          <BottomTabBar {...props} />
        </>
      )}
    >
      <Tabs.Screen name="index" options={{ title: nav("home"), ...icon("house", "house.fill") }} />
      <Tabs.Screen
        name="cellar"
        options={{ title: nav("cellar"), ...icon("wineglass", "wineglass.fill") }}
      />
      <Tabs.Screen
        listeners={{
          tabPress: (event) => {
            event.preventDefault();
            router.push("/scan");
          },
        }}
        name="scan-entry"
        options={{ title: nav("scan"), ...icon("camera.viewfinder", "camera.viewfinder") }}
      />
      <Tabs.Screen
        name="places"
        options={{
          title: shell("places"),
          ...icon("square.grid.3x3", "square.grid.3x3.fill"),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: nav("profile"),
          ...icon("person.crop.circle", "person.crop.circle.fill"),
        }}
      />
    </Tabs>
  );
}

/**
 * A tab's SF Symbol, filled when the tab is selected, in the same weight as every other symbol (icon-weight.ts). The
 * tab's label is what VoiceOver reads.
 */
function TabIcon({ name, color }: { name: SFSymbol; color: ColorValue }) {
  const weight = iconWeight(TAB_ICON, useBoldText());
  return (
    <SymbolView
      accessibilityElementsHidden
      name={name}
      size={TAB_ICON}
      tintColor={color}
      weight={weight}
    />
  );
}

const TAB_ICON = 24;
