"use client";

import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { grapeNotes, grapeSlips, grapesEdit } from "@cellr/domain";
import { Field } from "@/ui/field";
import { FieldCheckNotes } from "./field-checks";

/**
 * A wine's grapes, with commas between them, and under it what is saved under another name ("Shiraz is saved as
 * Syrah") and what is not saved because CELLR does not know it. Unknown is never called wrong: the list
 * (packages/domain grapes) is not complete.
 */
export function GrapesField({
  value,
  onChange,
  hint,
  kept = [],
  told = false,
}: {
  value: string;
  onChange: (grapes: string) => void;
  /** In place of how to fill it in: where the value comes from (a scan). */
  hint?: ReactNode;
  /** An edit: the grapes the wine has. One taken out stays while another in the text is not known, and that is said. */
  kept?: readonly string[] | undefined;
  /** The form was about to save, and says so with these notes: they are there while the person is still typing too. */
  told?: boolean;
}) {
  const t = useTranslations("addBottle");
  const [focused, setFocused] = useState(false);
  const typing = focused && !told;
  const { renamed, unknown } = grapeNotes(value, typing, kept);
  const held = typing ? [] : grapesEdit(kept, value).held;
  return (
    <div className="flex flex-col gap-1.5">
      <Field
        label={t("grapesLabel")}
        data-check="grapes"
        hint={hint ?? t("grapesHint")}
        autoComplete="off"
        autoCapitalize="words"
        maxLength={400}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
      {/* always there, so that a screen reader hears the message when it comes */}
      <div role="status" data-testid="grape-notes" className="text-small text-ink-2 empty:hidden">
        {renamed.map(({ written, name }) => (
          <p key={name}>{t("grapesSavedAs", { written, name })}</p>
        ))}
        {unknown.length > 0 && (
          <p>{t("grapesUnknown", { names: unknown.join(", "), count: unknown.length })}</p>
        )}
        {held.length > 0 && (
          <p>{t("grapesHeld", { names: held.join(", "), count: held.length })}</p>
        )}
      </div>
      {/* a slip of the pen for a grape we do know: offered, never filled in */}
      <FieldCheckNotes
        checks={typing ? [] : grapeSlips(value)}
        field="grapes"
        fields={{ type: null }}
        onChange={(patch) => onChange(patch.grapes ?? value)}
      />
    </div>
  );
}
