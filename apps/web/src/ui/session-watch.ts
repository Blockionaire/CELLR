import type { QueryClient } from "@tanstack/react-query";
import { bindClientPerson } from "@/lib/api";

/**
 * Watches who `GET /me` says is signed in (the query `["me"]`, whether fetched, handed over by the page or set
 * after a change). When it is someone else than before (another account signed in, in another tab, on the same
 * browser), nothing cached about the previous person may stay on screen to be acted on: `onOtherPerson` runs once,
 * after the cache was cleared (the app reloads the page then, as after signing out). Returns the unsubscribe.
 *
 * While it watches, every request says whose screens it was put together for: the first person `/me` named here
 * (`x-cellr-person`, packages/domain/src/client-person.ts). The server refuses a request for someone else with a
 * 409 before it does anything, and that answer starts over the same way. A screen that sends who it showed (a
 * consent change, `userId`) is refused in that case too; a read of `/me` (a refocused tab refetches it) is refused
 * as well, since it carries the header. The header stays the same after starting over, until the page is gone: what
 * the old page still sends in that moment (the next photo of a batch) is the previous person's, and must be refused.
 */
export function watchSession(client: QueryClient, onOtherPerson: () => void): () => void {
  let seen: string | null = null;
  let done = false;
  const startOver = () => {
    if (done) return;
    done = true;
    client.clear();
    onOtherPerson();
  };
  const check = () => {
    const me = client.getQueryData<{ userId?: unknown }>(["me"]);
    const userId = typeof me?.userId === "string" ? me.userId : null;
    if (userId === null || done) return;
    if (seen === null) seen = userId;
    else if (userId !== seen) startOver();
  };
  check();
  const unbind = bindClientPerson(() => seen, startOver);
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.query.queryKey[0] === "me" && event.query.queryKey.length === 1) check();
  });
  return () => {
    unsubscribe();
    unbind();
  };
}
