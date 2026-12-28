import type { CopyProgress } from "../../offline/progress";
import type { Translate } from "../places/copy";

/** What the line in Profile says; null: nothing. */
export function offlineWords(
  t: Translate,
  progress: CopyProgress | null,
  /** No connection, or a saved copy on screen: nothing is being saved now. */
  readOnly: boolean,
): string | null {
  if (!progress || progress.wines === 0) return null;
  const { wines, saved, filling, full } = progress;
  if (saved === wines) return t("mobile.profile.offline.all", { wines });
  if (filling && !readOnly) return t("mobile.profile.offline.saving", { wines, saved });
  return t(full ? "mobile.profile.offline.full" : "mobile.profile.offline.part", { wines, saved });
}
