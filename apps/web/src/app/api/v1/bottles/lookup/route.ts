import { AddLookupSchema } from "@cellr/domain";
import { authed, readJson } from "@/server/http";
import { servicesFor } from "@/server/services";

/**
 * POST { keys: uuid[] } (1 to 30 idempotency keys of POST /bottles) → { adds: [{ key, result }] }: only the keys
 * whose bottles are already in this household's cellar, each with what was added then (an `AddBottlesResult` read
 * back from the bottles as they are now, `replayed: true`; `result: null` when those bottles were removed since).
 *
 * A read, sent as POST because it carries a list: nothing is added or changed, and it can be repeated freely. A
 * Bulk Scan batch that is picked up again asks it once, so a photo whose bottles went in just before the tab closed
 * is shown as added. Keys of another household are simply not known. 422: no keys, more than 30, or not UUIDs.
 */
export const POST = authed(async ({ request, ctx }) => {
  const { keys } = await readJson(request, AddLookupSchema);
  return { adds: await servicesFor(ctx).addLookup.lookup(keys) };
});
