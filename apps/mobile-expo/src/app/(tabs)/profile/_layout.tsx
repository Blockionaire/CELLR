import { Stack } from "expo-router";
import { useTranslations } from "use-intl";
import { useAccountScope } from "../../../features/account/hooks";
import { useLargeTitle, useStackHeader } from "../../../ui/header";

/** A screen of Profile opened from elsewhere (the offer to set a PIN) has Profile under it, to go back to. */
export const unstable_settings = { anchor: "index" };

/**
 * The Profile tab's own stack (WP8), with an iOS large title on its first screen. `security` is WP1's screen.
 * The stack is keyed by the person and their active household: when either changes (another household chosen, one
 * left or deleted, a new sign-in) it starts again from its first screen, so no screen of the household before stays
 * open.
 */
export default function ProfileLayout() {
  const t = useTranslations();
  const large = useLargeTitle();
  const header = useStackHeader();
  const scope = useAccountScope();
  return (
    <Stack key={scope?.key ?? "none"} screenOptions={header}>
      <Stack.Screen name="index" options={{ ...large, title: t("mobile.profile.title") }} />
      <Stack.Screen name="name" options={{ title: t("profile.nameLabel") }} />
      <Stack.Screen name="language" options={{ title: t("profile.languageLabel") }} />
      <Stack.Screen name="households" options={{ title: t("profile.yourHouseholds") }} />
      <Stack.Screen name="household" options={{ title: t("profile.householdSection") }} />
      <Stack.Screen name="add-household" options={{ title: t("profile.addHouseholdTitle") }} />
      <Stack.Screen name="feedback" options={{ title: t("feedback.title") }} />
      <Stack.Screen
        name="delete-account"
        options={{ title: t("mobile.profile.deleteAccount.screenTitle") }}
      />
      <Stack.Screen name="security" options={{ title: t("mobile.security.title") }} />
    </Stack>
  );
}
