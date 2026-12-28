import { cellarPageIds, DomainError } from "@cellr/domain";
import { authed } from "@/server/http";
import { servicesFor } from "@/server/services";

/**
 * GET ?ids=a,b,c → the pages of many wines in one answer (packages/domain/src/cellar-pages.ts), for the copy the
 * iPhone app keeps for when there is no internet. Reads only, never the AI. An id that is not there for this person is
 * named in `missing`, never an error for the others; what did not fit is named in `more`.
 */
export const GET = authed(async ({ request, ctx }) => {
  const ids = cellarPageIds(new URL(request.url).searchParams.get("ids") ?? "");
  if (ids.length === 0) throw new DomainError("VALIDATION");
  return servicesFor(ctx).cellarPages.pages(ids);
});
