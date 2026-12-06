import { ScanSessionSummarySchema } from "@cellr/domain";
import { authed, readJson, uuidParam } from "@/server/http";
import { servicesFor } from "@/server/services";

type Params = { id: string };

/**
 * POST { winesAdded, bottlesAdded, skipped, failed, photosContributed } → closes the batch with what it came to
 * (five counts, nothing else) and answers what the server itself counted:
 * { status: "completed", photoCount, readings, modelCalls, cacheHits, textHits }. Completing twice answers the same.
 *
 * 404: not this person's batch (or no batches are kept here). 409: the batch was replaced by a newer one or expired
 * before it was completed.
 */
export const POST = authed<Params>(async ({ request, ctx, params }) => {
  const summary = await readJson(request, ScanSessionSummarySchema);
  return servicesFor(ctx).scanSessions.complete(uuidParam(params.id), summary);
});
