import { LookUpValueSchema } from "@cellr/domain";
import { authed, readJson, uuidParam } from "@/server/http";
import { servicesFor } from "@/server/services";

/**
 * As long as the plan allows, which is also the platform's default: written down because a paid AI answer must be kept
 * before the function is stopped (../route-time.test.ts holds the two together). A limit, not a cost of its own.
 */
export const maxDuration = 300;

type Params = { vintageId: string };

/**
 * POST { automatic? } → looks up what one bottle sells for today, on the web, with sources (at most once a month).
 * `automatic`: the client asks by itself; without it, or without a body, it is a person's own tap.
 */
export const POST = authed<Params>(async ({ request, ctx, params }) => {
  const id = uuidParam(params.vintageId);
  const input = await readJson(request, LookUpValueSchema, { optional: true });
  return servicesFor(ctx).insights.valuate(id, input);
});
