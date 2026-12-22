import { Stack } from "expo-router";

/** The Cellar tab's own stack (WP4). The list draws its own header (features/cellar/cellar-screen.tsx). */
export default function CellarLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
