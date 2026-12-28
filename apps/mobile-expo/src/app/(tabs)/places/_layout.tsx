import { Stack } from "expo-router";
import { useTranslations } from "use-intl";
import { usePlacesScope } from "../../../features/places/hooks";
import { useLargeTitle, useStackHeader } from "../../../ui/header";

/**
 * The Places tab (WP6): the list. A place, a new one, managing one and moving a bottle are over the tabs (src/app/places),
 * since they are opened from a wine's page, "Where is it?" and the scanner too, and must go back there.
 * It is keyed by the person and their active household: when either changes (another household chosen in
 * Profile, a new sign-in) it starts again from the list, so no screen of the household before stays open.
 */
export default function PlacesLayout() {
  const shell = useTranslations("mobile.shell");
  const large = useLargeTitle();
  const header = useStackHeader();
  const scope = usePlacesScope();
  return (
    <Stack key={scope?.key ?? "none"} screenOptions={header}>
      <Stack.Screen name="index" options={{ ...large, title: shell("places") }} />
    </Stack>
  );
}
