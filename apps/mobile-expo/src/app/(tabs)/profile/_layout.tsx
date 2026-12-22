import { Stack } from "expo-router";
import { useTranslations } from "use-intl";
import { useLargeTitle, useStackHeader } from "../../../ui/header";

/** The Profile tab's own stack (WP8), with an iOS large title. `security` is WP1's screen. */
export default function ProfileLayout() {
  const t = useTranslations("mobile");
  const large = useLargeTitle();
  const header = useStackHeader();
  return (
    <Stack screenOptions={large}>
      <Stack.Screen name="index" options={{ title: t("profile.title") }} />
      <Stack.Screen
        name="security"
        options={{ ...header, title: t("security.title") }}
      />
    </Stack>
  );
}
