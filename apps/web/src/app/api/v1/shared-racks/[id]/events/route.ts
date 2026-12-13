import { SharedRackEventsQuerySchema } from "@cellr/domain";
import { authed, uuidParam } from "@/server/http";
import { servicesFor } from "@/server/services";

type Params = { id: string };

/**
 * GET ?before=<eventId>&limit=<1..100>&owner=<userId>&actor=<userId>&placement=<placementId>&bottle=<bottleId>
 * → { events, nextBefore }: the rack's history, newest first, a page at a time (`nextBefore` is the next page's
 * `before`: the id of the page's last line, or null). Lines are named by ids; no number counts them. Each event names who did it, whose bottle it was and the wine as it read then, with the spot it
 * came from and went to. `placement` follows one bottle through the rack, also across being taken out and put back.
 * Only what happened from the caller's own (latest) joining onwards, for owners too (owner decision 2026-12-06).
 * The history is append-only: no line is ever removed; when an account is deleted, its references and names in it are
 * cleared (ADR-010 §15).
 */
export const GET = authed<Params>(async ({ request, ctx, params }) => {
  const id = uuidParam(params.id);
  const sharedRacks = servicesFor(ctx).sharedRacks;
  sharedRacks.guard();
  const q = new URL(request.url).searchParams;
  const query = SharedRackEventsQuerySchema.parse({
    before: q.get("before"),
    limit: q.get("limit"),
    owner: q.get("owner"),
    actor: q.get("actor"),
    placement: q.get("placement"),
    bottle: q.get("bottle"),
  });
  return sharedRacks.events(id, query);
});
