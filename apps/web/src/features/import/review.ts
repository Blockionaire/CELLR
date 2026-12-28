import {
  bottlesPresent,
  bottlesTotal,
  cellarBottles,
  plannedBottles,
  type CellarView,
  type ImportOutcome,
  type ImportRequest,
  type WijnkelderBackup,
} from "@cellr/domain";
import { api, householdShown } from "@/lib/api";

/** What the review of a chosen file is about, asked once and kept with it. */
export interface Reviewed {
  outcome: ImportOutcome;
  /**
   * The household the review was made for. Everything that follows is sent for that one, also when the page shows
   * another by then (switched in another tab): the server refuses it instead of bringing the cellar in there.
   */
  household: string | null;
  /**
   * Bottles of this file that stand in the cellar already, out of all it would put there. The server only knows files
   * it kept (migration 0091): not one brought over before that, nor bottles that were added by hand.
   */
  here: { already: number; of: number };
}

export const sendImport = (input: ImportRequest, household: string | null) =>
  api.post<ImportOutcome>("/import/wijnkelder", input, { household });

/** Reads what a backup would bring, and compares it with the cellar bottle for bottle, as the phone does. */
export async function reviewBackup(
  backup: WijnkelderBackup,
  language?: ImportRequest["language"],
): Promise<Reviewed> {
  const household = householdShown();
  const outcome = await sendImport({ backup, dryRun: true, language }, household);
  const planned = plannedBottles(backup);
  const of = bottlesTotal(planned);
  // after the dry run, which the server refuses when another household is active by now
  const already =
    of === 0
      ? 0
      : bottlesPresent(planned, cellarBottles((await api.get<CellarView>("/cellar")).items));
  return { outcome, household, here: { already, of } };
}
