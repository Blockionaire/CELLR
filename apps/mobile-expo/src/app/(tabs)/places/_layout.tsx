import { Stack } from "expo-router";
import { useTranslations } from "use-intl";
import { usePlacesScope } from "../../../features/places/hooks";
import { useLargeTitle, useStackHeader } from "../../../ui/header";

/**
 * The Places tab's own stack (WP6): the list, a place, a new place, renaming or deleting one, and moving a bottle.
 * The stack is keyed by the person and their active household: when either changes (another household chosen in
 * Profile, a new sign-in) it starts again from the list, so no screen of the household before stays open.
 */
export default function PlacesLayout() {
  const shell = useTranslations("mobile.shell");
  const t = useTranslations("mobile.places");
  const racks = useTranslations("racks");
  const large = useLargeTitle();
  const header = useStackHeader();
  const scope = usePlacesScope();
  return (
    <Stack key={scope?.key ?? "none"} screenOptions={header}>
      <Stack.Screen name="index" options={{ ...large, title: shell("places") }} />
      <Stack.Screen name="[id]" options={{ title: "" }} />
      <Stack.Screen name="new" options={{ title: t("new.title") }} />
      <Stack.Screen name="edit" options={{ title: racks("manageTitle") }} />
      <Stack.Screen name="move" options={{ title: t("move.title") }} />
    </Stack>
  );
}
