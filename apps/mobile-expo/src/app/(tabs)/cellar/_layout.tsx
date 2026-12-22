import { Stack } from "expo-router";

/** The Cellar tab's own stack (WP4). The list draws its own header for now (index.tsx). */
export default function CellarLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
