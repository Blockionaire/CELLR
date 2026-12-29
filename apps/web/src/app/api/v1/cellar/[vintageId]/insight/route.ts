import { SaveMyValueSchema, WriteProfileSchema } from "@cellr/domain";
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

/**
 * POST { rewriteIn? } → asks the AI for a profile of this vintage (an estimate), keeps it, and returns it. `rewriteIn`: the
 * person asked to have one that is in another language written in theirs; without it a stored one stays in its own.
 */
export const POST = authed<Params>(async ({ request, ctx, params }) => {
  const id = uuidParam(params.vintageId);
  const { rewriteIn } = await readJson(request, WriteProfileSchema, { optional: true });
  return servicesFor(ctx).insights.generate(id, { rewriteIn });
});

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
