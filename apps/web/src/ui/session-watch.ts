import type { QueryClient } from "@tanstack/react-query";

/**
 * Watches who `GET /me` says is signed in (the query `["me"]`, whether fetched, handed over by the page or set
 * after a change). When it is someone else than before (another account signed in, in another tab, on the same
 * browser), nothing cached about the previous person may stay on screen to be acted on: `onOtherPerson` runs once,
 * after the cache was cleared (the app reloads the page then, as after signing out). Returns the unsubscribe.
 *
 * A screen that sends who it showed (a consent change, `userId`) is also refused by the server in that case; this
 * catches it earlier, at the next read of `/me` (a refocused tab refetches it).
 */
export function watchSession(client: QueryClient, onOtherPerson: () => void): () => void {
  let seen: string | null = null;
  let done = false;
  const check = () => {
    const me = client.getQueryData<{ userId?: unknown }>(["me"]);
    const userId = typeof me?.userId === "string" ? me.userId : null;
    if (userId === null || done) return;
    if (seen === null) seen = userId;
    else if (userId !== seen) {
      done = true;
      client.clear();
      onOtherPerson();
    }
  };
  check();
  return client.getQueryCache().subscribe((event) => {
    if (event.query.queryKey[0] === "me" && event.query.queryKey.length === 1) check();
  });
}
