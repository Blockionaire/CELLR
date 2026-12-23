import { Stack } from "expo-router";
import { useTranslations } from "use-intl";
import { useStackHeader } from "../../ui/header";

/**
 * Onboarding's own stack (WP7): name, create or join a household, the 18+ confirmation; and deleting the account,
 * which every signed-in person can reach, also before they have a household (features/account/routes.ts).
 */
export default function OnboardingLayout() {
  const t = useTranslations("mobile");
  const header = useStackHeader();
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen
        name="delete-account"
        options={{ ...header, headerShown: true, title: t("profile.deleteAccount.screenTitle") }}
      />
    </Stack>
  );
}
