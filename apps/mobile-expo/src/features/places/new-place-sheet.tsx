import { Sheet } from "../../ui/sheet";
import { useText } from "./hooks";
import { CreatePlaceButton, NewPlaceFields, type NewPlaceForm } from "./new-place-form";

/**
 * A NEW PLACE WITHOUT LEAVING WHERE YOU ARE: the form of new-place-form.tsx in a sheet, for a step that asks where a
 * bottle goes. What is under it stays as it was. It cannot be closed while the place is being made; closed after an
 * attempt without an answer, the places are read again, so that a place that was made after all shows in the picker.
 *
 * The form (`useNewPlace`) belongs to the screen, not to the step this is shown in: an attempt that may have gone
 * through, and the name it used, must outlive going a step back, or the next one makes a second place.
 */
export function NewPlaceSheet({
  form,
  open,
  onClose,
}: {
  form: NewPlaceForm;
  open: boolean;
  onClose: () => void;
}) {
  const t = useText();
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
