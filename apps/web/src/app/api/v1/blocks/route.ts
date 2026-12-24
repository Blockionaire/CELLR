import { BlockSchema } from "@cellr/domain";
import { authed, readJson } from "@/server/http";
import { servicesFor } from "@/server/services";

/** GET → whom I block (`ready: false` before the database step). Never who blocks me. */
export const GET = authed(async ({ ctx }) => servicesFor(ctx).safety.blocks());

/** POST { userId } → block them: our friendship, open requests and recommendations end, and neither finds the other. */
export const POST = authed(async ({ request, ctx }) => {
  const { userId } = await readJson(request, BlockSchema);
  return servicesFor(ctx).safety.block(userId);
});
