import { SaveMyValueSchema } from "@cellr/domain";
import { authed, readJson, uuidParam } from "@/server/http";
import { servicesFor } from "@/server/services";

/**
 * As long as the plan allows, which is also the platform's default: written down because a paid AI answer must be kept
 * before the function is stopped (../route-time.test.ts holds the two together). A limit, not a cost of its own.
 */
export const maxDuration = 300;

type Params = { vintageId: string };

/** GET → the saved AI profile of this vintage and the household's own value, if any. */
export const GET = authed<Params>(async ({ ctx, params }) =>
  servicesFor(ctx).insights.get(uuidParam(params.vintageId)),
);

/** POST → asks the AI for a profile of this vintage (an estimate), keeps it, and returns it. */
export const POST = authed<Params>(async ({ ctx, params }) =>
  servicesFor(ctx).insights.generate(uuidParam(params.vintageId)),
);

/**
 * PATCH → the profile from what already exists (the household's own, or the shared profile of this exact wine and
 * vintage, which is then kept for the household). Never asks the AI and never counts against the hourly allowance:
 * an answer without a profile means "nothing to reuse", and POST is the paid way to have one written.
 */
export const PATCH = authed<Params>(async ({ ctx, params }) =>
  servicesFor(ctx).insights.reuse(uuidParam(params.vintageId)),
);

/** PUT { myValueCents } → the household's own value per bottle (null clears it). */
export const PUT = authed<Params>(async ({ request, ctx, params }) => {
  const { myValueCents } = await readJson(request, SaveMyValueSchema);
  return servicesFor(ctx).insights.saveMyValue(uuidParam(params.vintageId), myValueCents);
});
