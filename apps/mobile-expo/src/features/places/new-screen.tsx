import { useRouter } from "expo-router";
import { Screen } from "../../ui/screen";
import { usePlacesScope, type PlacesScope } from "./hooks";
import { CreatePlaceButton, NewPlaceFields, useNewPlace } from "./new-place-form";

/**
 * A NEW PLACE, from a template: pick what it is (a wine fridge, a rack…), change what you like, then create it
 * (new-place-form.tsx). `POST /storage`; the new place opens.
 */
export function NewPlaceScreen() {
  const scope = usePlacesScope();
  if (!scope) return null;
  return <NewPlace key={scope.key} scope={scope} />;
}

function NewPlace({ scope }: { scope: PlacesScope }) {
  const router = useRouter();
  const form = useNewPlace(scope, ({ id }) =>
    router.replace({ pathname: "/places/[id]", params: { id } }),
  );
  return (
    <Screen edges={[]}>
      <NewPlaceFields form={form} />
      <CreatePlaceButton form={form} />
    </Screen>
  );
}
