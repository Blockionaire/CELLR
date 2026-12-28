"use client";

import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { grapeNotes } from "@cellr/domain";
import { Field } from "@/ui/field";

/**
 * A wine's grapes, with commas between them, and under it what is saved under another name ("Shiraz is saved as
 * Syrah") and what is not saved because CELLR does not know it. Unknown is never called wrong: the list
 * (packages/domain grapes) is not complete.
 */
export function GrapesField({
  value,
  onChange,
  hint,
}: {
  value: string;
  onChange: (grapes: string) => void;
  /** In place of how to fill it in: where the value comes from (a scan). */
  hint?: ReactNode;
}) {
  const t = useTranslations("addBottle");
  const [typing, setTyping] = useState(false);
  const { renamed, unknown } = grapeNotes(value, typing);
  return (
    <div className="flex flex-col gap-1.5">
      <Field
        label={t("grapesLabel")}
        hint={hint ?? t("grapesHint")}
        autoComplete="off"
        autoCapitalize="words"
        maxLength={400}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setTyping(true)}
        onBlur={() => setTyping(false)}
      />
      {/* always there, so that a screen reader hears the message when it comes */}
      <div role="status" data-testid="grape-notes" className="text-small text-ink-2 empty:hidden">
        {renamed.map(({ written, name }) => (
          <p key={name}>{t("grapesSavedAs", { written, name })}</p>
        ))}
        {unknown.length > 0 && (
          <p>{t("grapesUnknown", { names: unknown.join(", "), count: unknown.length })}</p>
        )}
      </div>
    </div>
  );
}
