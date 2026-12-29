import { z } from "zod";
import { bottleLibrary, getAdminSession } from "@/server/admin/service";
import { makeSmallBottleArt } from "@/server/bottle-library/small";
import { checkOrigin, readForm } from "@/server/http";
import { logError } from "@/server/log";

export const maxDuration = 60;
/** No picture is begun after this: the last one still has time to finish, and the answer to be sent. */
const STOP_AFTER_MS = 40_000;

/**
 * POST { after? } → makes the small version of up to 20 bottle pictures that have none (server/bottle-library/small.ts)
 * and returns to the photos' page with what was done. It only adds files. Pressed by an admin, never by itself; the
 * same checks as the upload of a picture (same origin, and the admin check again).
 */
export async function POST(request: Request) {
  const started = Date.now();
  const session = await getAdminSession();
  if (!session) return new Response(null, { status: 404 });
  const back = (query: Record<string, string>) =>
    new Response(null, {
      status: 303,
      headers: {
        location: `/admin/bottle-photos?${new URLSearchParams(query).toString()}#small-pictures`,
        "cache-control": "no-store",
      },
    });
  try {
    checkOrigin(request);
  } catch {
    return new Response(null, { status: 403 });
  }
  try {
    const after = z.uuid().safeParse((await readForm(request, 4 * 1024)).get("after"));
    const run = await bottleLibrary.makeMissingSmall(session, makeSmallBottleArt, {
      after: after.success ? after.data : null,
      deadline: started + STOP_AFTER_MS,
    });
    if (run === null || run === "missing") return back({ small: "missing" });
    return back({
      small: "done",
      made: String(run.made),
      failed: String(run.failed),
      left: String(run.left),
      ...(run.next && { after: run.next }),
    });
  } catch (error) {
    logError("bottle_art_small_run_failed", error);
    return back({ small: "failed" });
  }
}
