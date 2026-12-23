import { STORAGE_KINDS, type StorageKind } from "@cellr/domain";
import { Choice, ChoiceGroup } from "../../ui/choice";
import { Field } from "../../ui/field";
import type { Translate } from "./copy";
import { KIND_SYMBOL } from "./kinds";

/**
 * The form parts of the place screens, after the web's new-place sheet: the kind, two to a row with its symbol, and
 * the name. Built from the shared parts (ui/choice.tsx, ui/field.tsx); the shelves and positions use ui/stepper.tsx.
 */

export function KindPicker({
  value,
  onChange,
  t,
  disabled = false,
}: {
  value: StorageKind;
  onChange: (kind: StorageKind) => void;
  t: Translate;
  disabled?: boolean;
}) {
  return (
    <ChoiceGroup columns={2} label={t("newPlace.kindLabel")}>
      {STORAGE_KINDS.map((kind) => (
        <Choice
          disabled={disabled}
          icon={KIND_SYMBOL[kind]}
          key={kind}
          label={t(`storageKinds.${kind}`)}
          onPress={() => onChange(kind)}
          selected={value === kind}
        />
      ))}
    </ChoiceGroup>
  );
}

export function NameField({
  value,
  onChange,
  t,
  placeholder,
  onSubmit,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  t: Translate;
  placeholder?: string;
  onSubmit?: () => void;
  disabled?: boolean;
}) {
  return (
    <Field
      autoCapitalize="sentences"
      autoComplete="off"
      autoCorrect={false}
      disabled={disabled}
      label={t("newPlace.nameLabel")}
      maxLength={40}
      onChange={onChange}
      {...(onSubmit ? { onSubmit } : {})}
      {...(placeholder ? { placeholder } : {})}
      value={value}
    />
  );
}
