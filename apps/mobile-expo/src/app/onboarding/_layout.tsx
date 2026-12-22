import { Stack } from "expo-router";

/** Onboarding's own stack (WP7): name, create or join a household, the 18+ confirmation. */
export default function OnboardingLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
