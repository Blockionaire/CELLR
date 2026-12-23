import {
  LoadFailed as SharedLoadFailed,
  Notice,
  StaleNote as SharedStaleNote,
} from "../../ui/states";
import { errorText, type Translate } from "./copy";

/**
 * The Places' words for the shared states (ui/states.tsx), which Add uses too: the same look and behaviour as every
 * other area, with the Places' own sentences.
 */
export { useOffline } from "../../ui/states";

/** A read that failed with nothing to show: "You're offline", or what went wrong; and "Try again". */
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
      title={t("mobile.places.failed")}
    />
  );
}

/** A line over what is shown, when it could not be brought up to date: what is on screen may be old. */
export function StaleNote({ error, t }: { error: unknown; t: Translate }) {
  return <SharedStaleNote message={errorText(t, error)} stale={t("mobile.places.stale")} />;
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
