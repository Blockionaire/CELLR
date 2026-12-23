import type { Me } from "@cellr/domain";
import type { QueryClient } from "@tanstack/react-query";
import { fetchMe } from "../api/cellar";
import { PersonChangedError, type ApiClient } from "../api/client";
import { meKey } from "../api/keys";
import type { SessionManager } from "./session";

/**
 * AFTER A 409 PERSON_CHANGED (H5): the server says a request was made for someone else than the session's user. The
 * app starts over for whoever the session is, in this order:
 *
 * 1. The scan of the person the refused request was made for is dropped, its photo included (`dropScan`), and so is
 *    everything kept for that person in the query cache (every key starts with the person, api/keys.ts).
 * 2. The identity is established again: `GET /me` now, with the session's own token and person header. An answer
 *    about someone else than the session's user, or a second PERSON_CHANGED, means the session cannot be trusted:
 *    it is wiped (signed out), never retried.
 * 3. That answer is put in the cache as the person's `GET /me`, which is what every screen and the root layout's guard
 *    read: the app carries on for the verified person.
 *
 * Nothing that was refused is sent again by itself. One recovery runs at a time: a refusal while it runs (its own
 * `GET /me` included) is handled by that recovery.
 */
export function createPersonRecovery(deps: {
  api: ApiClient;
  session: Pick<SessionManager, "getSnapshot" | "epoch" | "wipe">;
  client: QueryClient;
  /** Drops the scan in progress, photo files included, when it is this person's. */
  dropScan: (userId: string) => Promise<void> | void;
}): (refusedFor: string | null) => Promise<void> {
  const { api, session, client } = deps;
  let running: Promise<void> | null = null;

  const recover = async (refusedFor: string | null): Promise<void> => {
    if (refusedFor !== null) {
      await deps.dropScan(refusedFor);
      client.removeQueries({ predicate: (query) => query.queryKey[1] === refusedFor });
    }
    const userId = session.getSnapshot().userId;
    if (userId === null) return;
    const epoch = session.epoch();
    let me: Me;
    try {
      me = await fetchMe(api);
    } catch (error) {
      // refused again: the session's token is not the session's person; anything else: the screens read it again
      if (error instanceof PersonChangedError && session.epoch() === epoch) await session.wipe();
      return;
    }
    if (session.epoch() !== epoch) return; // signed out, or someone else signed in, meanwhile
    if (me.userId !== userId) {
      await session.wipe();
      return;
    }
    client.setQueryData(meKey(userId), me);
  };

  return (refusedFor) => {
    if (running) return running;
    running = recover(refusedFor).finally(() => {
      running = null;
    });
    return running;
  };
}
