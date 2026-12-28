import { Stack } from "expo-router";
import { AboveTabBar } from "../../../ui/tab-bar";

/**
 * The Cellar tab's own stack (WP4). The list draws its own header (features/cellar/cellar-screen.tsx) and does not make
 * room for the tab bar yet, so it ends above it (ui/tab-bar-space.ts).
 */
export default function CellarLayout() {
  return (
    <AboveTabBar>
      <Stack screenOptions={{ headerShown: false }} />
    </AboveTabBar>
  );
}
