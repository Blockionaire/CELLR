import { authed, uuidParam } from "@/server/http";
import { servicesFor } from "@/server/services";

/**
 * As long as the plan allows, which is also the platform's default: written down because a paid AI answer must be kept
 * before the function is stopped (../route-time.test.ts holds the two together). A limit, not a cost of its own.
 */
export const maxDuration = 300;

type Params = { vintageId: string };

/** POST → looks up what one bottle sells for today, on the web, with sources (at most once a month). */
export const POST = authed<Params>(async ({ ctx, params }) =>
  servicesFor(ctx).insights.valuate(uuidParam(params.vintageId)),
);
