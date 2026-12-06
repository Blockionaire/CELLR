import { authed, uuidParam } from "@/server/http";
import { servicesFor } from "@/server/services";

type Params = { id: string };

/**
 * GET → the photos of the signed-in person's batch and the answer kept for each:
 * { status: "open" | "completed" | "expired", pending, items: [{ item, readings, result | null }] }.
 *
 * `item` is the id sent as `sessionItem` with the photo; `result` is what POST /scans answered for its latest
 * settled reading (null: never answered, not kept, or cleared when the batch was completed). A device that picks a
 * batch up again asks this BEFORE it reads a photo a second time: an answer that was paid for and never arrived is
 * got back here for free. `pending` > 0: a reading is still being worked on; ask again in a moment.
 *
 * It costs nothing, reads only, and tells nobody but the batch's starter (in the household it was started in).
 * 404: not this person's batch, an id that is not a UUID, or no batches are kept here: drop the id.
 */
export const GET = authed<Params>(async ({ ctx, params }) =>
  servicesFor(ctx).scanSessions.items(uuidParam(params.id)),
);
