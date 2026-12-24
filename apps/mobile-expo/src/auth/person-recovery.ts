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
 * 3. That read goes through the person's own `GET /me` query, the one every screen and the root layout's guard
 *    watch, so they see each outcome: the answer (the app carries on for the verified person), or that it failed
 *    (offline: the screens show the error with their retry, not an endless opening screen). An answer about someone
 *    else never reaches them.
 *
 * Nothing that was refused is sent again by itself. One recovery runs at a time per session: a refusal while it runs
 * (its own `GET /me` included) is handled by that recovery; one in a session that began since gets its own.
 *
 * AFTER A 409 HOUSEHOLD_CHANGED (R-NAT-7, api/household-header.ts): the person is the same, but the household the
 * refused write was meant for is no longer the active one (switched on the web or another device). `household()`
 * only reads `GET /me` again, through the same query; everything else follows from that answer at the places that
 * already own it (the root layout drops the other households' answers, scan/scope.ts drops a scan of the other
 * household, the keyed screens start again). It is owned here too, so that one refusal never starts two clean-ups:
 * while a person recovery of this session runs, it is that recovery's `GET /me` (and its outcome) that counts; and
 * several refusals at once read `GET /me` once.
 */
export type PersonRecovery = ((refusedFor: string | null) => Promise<void>) & {
  /** After a 409 HOUSEHOLD_CHANGED: `GET /me` again, unless a recovery of this session already reads it. */
  household(): Promise<void>;
};

export function createPersonRecovery(deps: {
  api: ApiClient;
  session: Pick<SessionManager, "getSnapshot" | "epoch" | "wipe">;
  client: QueryClient;
  /** Drops the scan in progress, photo files included, when it is this person's. */
  dropScan: (userId: string) => Promise<void> | void;
}): PersonRecovery {
  const { api, session, client } = deps;
  let running: { epoch: number; done: Promise<void> } | null = null;
  let rereading: { epoch: number; done: Promise<void> } | null = null;

  const recover = async (refusedFor: string | null, epoch: number): Promise<void> => {
    const { userId } = session.getSnapshot();
    if (refusedFor !== null) {
      await deps.dropScan(refusedFor);
      // the current person's `GET /me` stays, watched as it is, and is started over below
      client.removeQueries({
        predicate: ({ queryKey }) =>
          queryKey[1] === refusedFor && !(queryKey[0] === "me" && refusedFor === userId),
      });
    }
    if (userId === null || session.epoch() !== epoch) return;
    const queryKey = meKey(userId);
    // Also drops a read still on its way (the refused one itself, perhaps): its outcome is not the new read's.
    client.getQueryCache().find({ queryKey, exact: true })?.reset();
    try {
      await client.fetchQuery({
        queryKey,
        queryFn: async ({ signal }) => {
          const me = await fetchMe(api, signal);
          if (me.userId !== userId) throw new SomeoneElseError();
          return me;
        },
        staleTime: 0,
      });
    } catch (error) {
      // the session's token is not the session's person; anything else is on the screens, with their retry
      const untrusted = error instanceof PersonChangedError || error instanceof SomeoneElseError;
      if (untrusted && session.epoch() === epoch) await session.wipe();
    }
  };

  const reread = async (epoch: number): Promise<void> => {
    const { userId } = session.getSnapshot();
    if (userId === null || session.epoch() !== epoch) return;
    const filters = { queryKey: meKey(userId), exact: true };
    // A read still on its way may have been answered before the switch: it is replaced by a new one.
    await client.cancelQueries(filters);
    // Offline, or refused for the person (whose recovery then owns it): the screens show the outcome, with their
    // retry. Read whether or not a screen watches it now: the scope of every household write is taken from it.
    await client.refetchQueries(filters).catch(() => undefined);
  };

  const person = (refusedFor: string | null): Promise<void> => {
    const epoch = session.epoch();
    if (running?.epoch === epoch) return running.done;
    const mine = {
      epoch,
      done: recover(refusedFor, epoch).finally(() => {
        if (running === mine) running = null;
      }),
    };
    running = mine;
    return mine.done;
  };

  const household = (): Promise<void> => {
    const epoch = session.epoch();
    if (running?.epoch === epoch) return running.done;
    if (rereading?.epoch === epoch) return rereading.done;
    const mine = {
      epoch,
      done: reread(epoch).finally(() => {
        if (rereading === mine) rereading = null;
      }),
    };
    rereading = mine;
    return mine.done;
  };

  return Object.assign(person, { household });
}

/** `GET /me` answered about someone else than the session's user. */
class SomeoneElseError extends Error {}
