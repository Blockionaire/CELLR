import { ContentReportSchema } from "@cellr/domain";
import { authed, readJson } from "@/server/http";
import { servicesFor } from "@/server/services";

/**
 * POST { kind, id, reason, detail? } → report a person, a recommendation I received, a published review or a tasting
 * note I can read, to the people who run CELLR. Who reports is the session's person; 20 a day; reporting the same
 * thing again while it is open changes nothing. 404 when there is nothing of someone else's there that I can see.
 */
export const POST = authed(async ({ request, ctx }) =>
  servicesFor(ctx).safety.report(await readJson(request, ContentReportSchema)),
);
