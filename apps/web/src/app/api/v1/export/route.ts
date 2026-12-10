import { DomainError, exportFileName } from "@cellr/domain";
import { exportV2Stream } from "@/server/export/stream";
import { authed } from "@/server/http";
import { LIMITS } from "@/server/ratelimit/service";
import { servicesFor } from "@/server/services";

export const maxDuration = 60;

const headers = (exportedAt: string) => ({
  "Content-Type": "application/json; charset=utf-8",
  "Content-Disposition": `attachment; filename="${exportFileName(new Date(exportedAt))}"`,
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
});

/**
 * GET → everything the household keeps, as one readable file to download: export version 1, as always.
 * GET ?version=2 → version 2 (sprint 1C): version 1 plus each place's template, bottles per position, look and
 * temperature zones, and each bottle's index. Only where the Smart Cellar API reads; anywhere else, and for any other
 * version, 422 and nothing is read. Where Shared Racks is open for the person, it also has ALL of their shared-rack
 * history (no limit of lines, ADR-010 §15.5): the file is then streamed page by page, one such export at a time and a
 * few an hour (LIMITS.exportStream, LIMITS.exportStreamHour), checked before anything is read.
 */
export const GET = authed(async ({ request, ctx }) => {
  const version = new URL(request.url).searchParams.get("version") ?? "1";
  if (version !== "1" && version !== "2")
    throw new DomainError("VALIDATION", "That export version isn't available.");
  const services = servicesFor(ctx);
  if (version === "1") {
    await services.limiter.enforce(LIMITS.export);
    const data = await services.export.everything();
    return new Response(JSON.stringify(data, null, 2), { headers: headers(data.exportedAt) });
  }
  if (services.export.streamsHistory) {
    await services.limiter.enforce(LIMITS.exportStream);
    await services.limiter.enforce(LIMITS.exportStreamHour);
  }
  await services.limiter.enforce(LIMITS.export);
  const parts = await services.export.everythingV2();
  return new Response(exportV2Stream(parts), { headers: headers(parts.data.exportedAt) });
});
