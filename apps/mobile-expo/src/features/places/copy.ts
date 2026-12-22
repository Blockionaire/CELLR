import { ERROR_MESSAGES, knownMessage, type ErrorCode } from "@cellr/domain";
import { ApiError } from "../../api/client";
import { wineLine, type Cell, type FormProblem } from "./model";
import { sessionGone } from "./writes";

/**
 * THE PLACES' WORDS that are built from data (WP6): what VoiceOver reads for a spot, what a failure says. Plain
 * TypeScript over a translator, so copy.test.ts checks them in English and Dutch against the real catalogue.
 * The words are the web's (`placement`, `racks`, `newPlace`, `errors`) wherever the web has them, and the app's own
 * (`mobile.places`) for what only the app shows.
 */

/** A translator over the whole catalogue, as `useTranslations()` gives it (the keys are checked by the tests). */
export type Translate = (key: string, values?: Record<string, string | number>) => string;

/** "Shelf 2, spot 5: free", "Shelf 2, spot 5: Producer · Wine 2019", or "…: this bottle, now". */
export function spotLabel(t: Translate, cell: Cell, currentBottleId?: string | null): string {
  const at = { row: cell.row, col: cell.col };
  if (!cell.bottle) return t("placement.spot.free", at);
  if (currentBottleId && cell.bottle.bottleId === currentBottleId)
    return t("placement.spot.current", at);
  return t("placement.spot.taken", { ...at, wine: wineLine(cell.bottle) });
}

/** "Rack · shelf 2 · spot 5", or "no place". */
export function whereLabel(
  t: Translate,
  where: { unit: string; row: number; col: number } | null,
): string {
  return where ? t("placement.where.spot", where) : t("placement.where.none");
}

/**
 * A failed call in the person's words, as the web words it (`errorMessage` in apps/web/src/lib/api.ts): the
 * network sentence; a server sentence the web knows, translated (`errors.known.*`); any other sentence of the
 * server as it was written; else the code's own sentence. Null when the session ended or changed hands: the screen
 * is going away and says nothing, of this person or the next.
 */
export function errorText(t: Translate, error: unknown): string | null {
  if (sessionGone(error)) return null;
  if (!(error instanceof ApiError)) return t("errors.INTERNAL");
  if (error.code === "NETWORK") return t("errors.network");
  const known = knownMessage(error.serverMessage);
  if (known) return t(`errors.known.${known}`);
  const stock = ERROR_MESSAGES[error.code as ErrorCode] as string | undefined;
  if (error.serverMessage && error.serverMessage !== stock) return error.serverMessage;
  return t(`errors.${error.code}`);
}

/** A form check that failed on the phone, before anything was sent. */
export function problemText(t: Translate, problem: FormProblem): string {
  if (problem.kind === "known") return t(`errors.known.${problem.key}`);
  if (problem.kind === "nameTaken") return t("newPlace.nameTaken", { name: problem.name });
  return t("errors.VALIDATION");
}
