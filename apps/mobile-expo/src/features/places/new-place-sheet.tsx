import { Sheet } from "../../ui/sheet";
import { useText, type PlacesScope } from "./hooks";
import { CreatePlaceButton, NewPlaceFields, useNewPlace } from "./new-place-form";

/**
 * A NEW PLACE WITHOUT LEAVING WHERE YOU ARE: the form of new-place-form.tsx in a sheet, for a step that asks where a
 * bottle goes. What is under it stays as it was, and `onMade` gets the place once the household's places are read
 * again, so the picker can open on it. It cannot be closed while the place is being made; closed after an attempt
 * without an answer, the places are read again, so that a place that was made after all shows in the picker.
 */
export function NewPlaceSheet({
  scope,
  open,
  onClose,
  onMade,
}: {
  scope: PlacesScope;
  open: boolean;
  onClose: () => void;
  onMade: (place: { id: string; label: string }) => void;
}) {
  const t = useText();
  const form = useNewPlace(scope, onMade, { again: true });
  return (
    <Sheet
      footer={<CreatePlaceButton form={form} />}
      locked={form.write.busy}
      onClose={() => {
        if (form.write.uncertain) void form.reread();
        onClose();
      }}
      open={open}
      title={t("newPlace.title")}
    >
      <NewPlaceFields form={form} />
    </Sheet>
  );
}
