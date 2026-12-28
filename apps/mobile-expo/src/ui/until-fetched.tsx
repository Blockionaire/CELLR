import { useContext, useSyncExternalStore, type ReactNode } from "react";
import { connection, lateOf } from "../offline/connection";
import { fromLate } from "./held-press";
import { PageAhead } from "./use-connection";

/**
 * A button that opens a form filled from a part of a wine's page (its bottles' details, its value). That part can still be
 * the saved one after the page's own answer came (offline/connection.ts, `late`), and saving the form would put old words
 * over newer ones. So until the part itself was fetched again a press waits for it, as on a page that waits for its answer;
 * when that failed the button is off (`off`), and the page says what failed and offers to try again.
 */
export function UntilFetched({
  vintageId,
  part,
  fetching,
  children,
}: {
  vintageId: string;
  part: "extras" | "insight";
  /** Whether that part is on its way. */
  fetching: boolean;
  children: (off: boolean) => ReactNode;
}) {
  const page = useContext(PageAhead);
  const late = useSyncExternalStore(connection.subscribe, () =>
    connection.get().late.includes(lateOf(vintageId, part)),
  );
  const { stage, off } = fromLate({ page, late, fetching });
  return <PageAhead.Provider value={stage}>{children(off)}</PageAhead.Provider>;
}
