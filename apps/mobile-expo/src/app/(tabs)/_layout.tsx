import { useRouter } from "expo-router";
import { Tabs, type BottomTabBarButtonProps, type BottomTabBarProps } from "expo-router/js-tabs";
import type { SFSymbol } from "expo-symbols";
import { useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { AppErrorBoundary } from "../../ui/error-boundary";
import { CLEAR_BAR, TabBar, TabButton } from "../../ui/tab-bar";
import { BAR_HEIGHT } from "../../ui/tab-bar-model";
import { TabBarSpace } from "../../ui/tab-bar-space";

export const ErrorBoundary = AppErrorBoundary;

/**
 * THE TABS: Home, Cellar, Scan, Places, Profile (docs/mobile/NATIVE-APP-PLAN.md §2). Each tab is a folder or file
 * of its own work package: `index.tsx` Home (WP7), `cellar/` (WP4), `places/` (WP6), `profile/` (WP8; its
 * `security.tsx` is WP1's). Scan is no screen of its own: its tab opens the scanner as a modal over the tabs
 * (`/scan`, WP5). The bar, with the offline line in it, is ui/tab-bar.tsx; the pages run on under its glass.
 */
export default function TabsLayout() {
  const router = useRouter();
  const nav = useTranslations("nav");
  const shell = useTranslations("mobile.shell");
  const home = useSafeAreaInsets().bottom;
  const [measured, setMeasured] = useState<number | null>(null);
  /** A tab: its name, its place in the bar for VoiceOver ("Cellar, tab, 2 of 5") and how it is drawn. */
  const tab = (
    index: number,
    title: string,
    icon: SFSymbol,
    selectedIcon: SFSymbol,
    raised = false,
  ) => ({
    title,
    tabBarAccessibilityLabel: shell("tab", { name: title, index, count: 5 }),
    tabBarButton: (button: BottomTabBarButtonProps) => (
      <TabButton
        button={button}
        icon={icon}
        label={title}
        raised={raised}
        selectedIcon={selectedIcon}
      />
    ),
  });
  return (
    // Until the bar has been laid out, what it will be without the offline line.
    <TabBarSpace.Provider value={measured ?? BAR_HEIGHT + home}>
      <Tabs
        screenOptions={{ headerShown: false, tabBarStyle: CLEAR_BAR }}
        tabBar={(props: BottomTabBarProps) => <TabBar {...props} onHeight={setMeasured} />}
      >
        <Tabs.Screen name="index" options={tab(1, nav("home"), "house", "house.fill")} />
        <Tabs.Screen name="cellar" options={tab(2, nav("cellar"), "wineglass", "wineglass.fill")} />
        <Tabs.Screen
          listeners={{
            tabPress: (event) => {
              event.preventDefault();
              router.push("/scan");
            },
          }}
          name="scan-entry"
          options={tab(3, nav("scan"), "camera.viewfinder", "camera.viewfinder", true)}
        />
        <Tabs.Screen
          name="places"
          options={tab(4, shell("places"), "square.grid.3x3", "square.grid.3x3.fill")}
        />
        <Tabs.Screen
          name="profile"
          options={tab(5, nav("profile"), "person.crop.circle", "person.crop.circle.fill")}
        />
      </Tabs>
    </TabBarSpace.Provider>
  );
}
