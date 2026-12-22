import { Stack } from "expo-router";
import { useTranslations } from "use-intl";
import { useLargeTitle } from "../../../ui/header";

/** The Places tab's own stack (WP6), with an iOS large title. */
export default function PlacesLayout() {
  const shell = useTranslations("mobile.shell");
  return (
    <Stack screenOptions={useLargeTitle()}>
      <Stack.Screen name="index" options={{ title: shell("places") }} />
    </Stack>
  );
}
