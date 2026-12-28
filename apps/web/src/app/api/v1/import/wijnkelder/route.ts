import { DomainError, ImportRequestSchema } from "@cellr/domain";
import { z } from "zod";
import { authed, readJson } from "@/server/http";
import { LIMITS } from "@/server/ratelimit/service";
import { servicesFor } from "@/server/services";

/** Writing a few thousand rows takes a moment. */
export const maxDuration = 60;

/** Hosting platforms refuse bigger bodies anyway; the browser sends only the parts it needs. */
const MAX_IMPORT_BYTES = 4 * 1024 * 1024;

/**
 * POST { backup, dryRun?, scoreScale?, idempotencyKey?, again? } → what the old Wijnkelder backup would become (dryRun,
 * the default), or the same report after it has been written into the household. Sent again with the same key it is
 * written once; the same file with another key is refused (409) unless `again` names the import the person was shown.
 */
export const POST = authed(async ({ request, ctx }) => {
  const input = await readJson(request, ImportRequestSchema, {
    maxBytes: MAX_IMPORT_BYTES,
    tooLarge: "That is more than we can bring in at once. Try a smaller file.",
  });
  const services = servicesFor(ctx);
  if (!input.dryRun) await services.limiter.enforce(LIMITS.import);
  return services.cellar.importWijnkelder(input);
});

/** GET ?key= → what became of the import sent with that key, for a client whose answer was lost. Writes nothing. */
export const GET = authed(async ({ request, ctx }) => {
  const key = z.uuid().safeParse(new URL(request.url).searchParams.get("key"));
  if (!key.success) throw new DomainError("VALIDATION");
  return servicesFor(ctx).cellar.importStatus(key.data);
});
