import { LoadFailed as SharedLoadFailed, Notice } from "../../ui/states";
import { errorText, type Translate } from "../places/copy";
import type { Problem } from "./model";

/**
 * The Profile screens' words for the shared states (src/ui): fields, choices and sections are the shared ones
 * (ui/field.tsx, ui/choice.tsx, ui/section.tsx); what is left here only puts the Profile's own sentences in them.
 */

/** A form check that failed on the phone, before anything was sent. */
export function problemText(t: Translate, problem: Problem): string {
  return problem.kind === "known" ? t(`errors.known.${problem.key}`) : t("errors.VALIDATION");
}

/** A read that failed with nothing to show (ui/states.tsx), under the Profile's title. */
export function LoadFailed({
  error,
  onRetry,
  t,
  retrying = false,
}: {
  error: unknown;
  onRetry: () => void;
  t: Translate;
  retrying?: boolean;
}) {
  return (
    <SharedLoadFailed
      error={error}
      message={errorText(t, error)}
      onRetry={onRetry}
      retrying={retrying}
      title={t("mobile.profile.loadFailed")}
    />
  );
}

/** A write that failed: what went wrong and, when it may have gone through, what trying again does. */
export function WriteFailed({
  error,
  note,
  t,
}: {
  error: unknown;
  note?: string | null;
  t: Translate;
}) {
  return <Notice message={errorText(t, error)} note={note ?? null} />;
}
