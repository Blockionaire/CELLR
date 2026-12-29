import { Stack, usePreventRemove, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useKeyboardShown } from "../../ui/keyboard";
import { UnderOfflineLine } from "../../ui/offline-banner";
import { Screen } from "../../ui/screen";
import { useScreenReader } from "../../ui/screen-reader";
import { usePlacesScope, type PlacesScope } from "./hooks";
import { CreatePlaceButton, NewPlaceFields, NewPlacePreview, useNewPlace } from "./new-place-form";

/**
 * A NEW PLACE, from a template: pick what it is (a wine fridge, a rack…), change what you like, then create it
 * (new-place-form.tsx). `POST /storage`, then its design; the new place opens.
 *
 * The preview stays at the top while the controls under it are used, except while the keyboard is up (it scrolls away
 * with the rest, so the name field has the room) and while VoiceOver is on (a view that stays put while the rest
 * scrolls confuses its reading order). The page is held (no back button, no swipe) while the place and
 * its design are being saved.
 */
export function NewPlaceScreen() {
  const scope = usePlacesScope();
  if (!scope) return null;
  return (
    <UnderOfflineLine>
      <NewPlace key={scope.key} scope={scope} />
    </UnderOfflineLine>
  );
}

function NewPlace({ scope }: { scope: PlacesScope }) {
  const router = useRouter();
  const typing = useKeyboardShown();
  const reader = useScreenReader();
  const [made, setMade] = useState<string | null>(null);
  const form = useNewPlace(scope, ({ id }) => setMade(id));
  // opened once the page is free again: while it is held, iOS would keep it
  const busy = form.busy;
  useEffect(() => {
    if (made && !busy) router.replace({ pathname: "/places/[id]", params: { id: made } });
  }, [made, busy, router]);
  usePreventRemove(form.busy, () => undefined);
  return (
    <>
      <Stack.Screen options={{ gestureEnabled: !form.busy, headerBackVisible: !form.busy }} />
      <Screen edges={[]} stickyHeaderIndices={typing || reader ? undefined : [0]}>
        <NewPlacePreview form={form} where="page" />
        <NewPlaceFields form={form} />
        <CreatePlaceButton form={form} />
      </Screen>
    </>
  );
}
