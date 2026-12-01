import { z } from "zod";
import { authed, created, readJson } from "@/server/http";
import { servicesFor } from "@/server/services";

/**
 * POST {} → starts a batch for the signed-in person in their household: 201 { session: { id, limit, expiresAt } }.
 * Send `id` as `sessionId` with each photo of the batch (POST /scans). Starting again before any photo was sent
 * gives the same batch back; starting again after that closes the old batch and gives a new one.
 *
 * { session: null } (still 201) means this deployment keeps no batches on the server and does not need to: run the
 * batch without a `sessionId`, as before.
 *
 * 403 FORBIDDEN: the household may not start a batch (it needs Premium, or the server cannot check right now);
 * GET /scan-sessions/access says which.
 */
export const POST = authed(async ({ request, ctx }) => {
  await readJson(request, z.object({}), { optional: true });
  return created({ session: await servicesFor(ctx).scanSessions.start() });
});
