import { authed } from "@/server/http";
import { servicesFor } from "@/server/services";

/**
 * GET → what the signed-in person's household may do with the scanner (`ScanAccess`): its plan, whether a batch
 * ("Bulk Scan") may be started and if not why, how many intro batches are left, and the most photos a batch takes.
 * It promises nothing: starting a batch (POST /scan-sessions) decides again, in the database.
 */
export const GET = authed(async ({ ctx }) => servicesFor(ctx).scanSessions.access());
