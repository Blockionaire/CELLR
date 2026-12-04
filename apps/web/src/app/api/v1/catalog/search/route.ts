import { CatalogSearchQuerySchema } from "@cellr/domain";
import type { CatalogSearchTiming } from "@/server/catalog/search";
import { authed } from "@/server/http";
import { baseHeaders } from "@/server/http-response";
import { logInfo } from "@/server/log";
import { servicesFor } from "@/server/services";

type Context = { params: Promise<Record<string, never>> };

const timings = new WeakMap<Request, CatalogSearchTiming>();

/**
 * GET ?q=&type=&country=&region=&limit= → ranked wine names for autocomplete: the household's own wines, the
 * catalogue, and enabled provider records. Bounded (at most 20), rate-limited, searched in the database only.
 * A search the browser cancelled (the person typed on) stops at the next step instead of running to the end; it is
 * answered with an empty 499 that nobody reads, and is not logged as an error.
 */
const handle = authed(async ({ request, ctx }) => {
  const p = new URL(request.url).searchParams;
  const input = CatalogSearchQuerySchema.parse({
    q: p.get("q") ?? "",
    type: p.get("type") ?? undefined,
    country: p.get("country") ?? undefined,
    region: p.get("region") ?? undefined,
    limit: p.get("limit") ?? undefined,
  });
  const timing: CatalogSearchTiming = {};
  timings.set(request, timing);
  try {
    return await servicesFor(ctx).catalogSearch.search(input, request.signal, timing);
  } catch (error) {
    // The caller is gone (the service stopped at its next step): nobody reads an answer, and it is not an error.
    if (request.signal.aborted) return new Response(null, { status: 499, headers: baseHeaders() });
    throw error;
  }
});

const ms = (value: number | undefined) => (value === undefined ? undefined : Math.round(value));

/**
 * The route's server time, the measure of the HTTP check and Phase D (ACTIVATION.md: p95 under 300 ms): the whole
 * request including sign-in, sent as `Server-Timing` and as one log line per search. Durations and the status only:
 * never the query, a result, a user or a household (the log rule of `server/log.ts`).
 */
export async function GET(request: Request, context: Context): Promise<Response> {
  const startedAt = performance.now();
  const response = await handle(request, context);
  const totalMs = performance.now() - startedAt;
  const timing = timings.get(request) ?? {};
  timings.delete(request);
  const parts = [`total;dur=${totalMs.toFixed(1)}`];
  if (timing.prepMs !== undefined) parts.push(`prep;dur=${timing.prepMs.toFixed(1)}`);
  if (timing.searchMs !== undefined) parts.push(`db;dur=${timing.searchMs.toFixed(1)}`);
  try {
    response.headers.set("Server-Timing", parts.join(", "));
  } catch {
    // a response with immutable headers keeps its own; the log line below still carries the timing
  }
  logInfo("catalog_search_timing", {
    status: response.status,
    total_ms: ms(totalMs),
    prep_ms: ms(timing.prepMs),
    db_ms: ms(timing.searchMs),
  });
  return response;
}
