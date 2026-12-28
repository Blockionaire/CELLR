import { PriceStepSchema } from "@cellr/domain";
import { authed, readJson } from "@/server/http";
import { servicesFor } from "@/server/services";

/** As with the look-up of one wine (../[vintageId]/value/route.ts): a paid answer must be kept before this is stopped. */
export const maxDuration = 300;

/** GET → which wines in the cellar have no price, and whether they can be looked up here. Asks nothing of the AI. */
export const GET = authed(async ({ ctx }) => servicesFor(ctx).insights.priceGaps());

/** POST { vintageId } → looks up one of them, and says what came of it. */
export const POST = authed(async ({ ctx, request }) =>
  servicesFor(ctx).insights.priceStep((await readJson(request, PriceStepSchema)).vintageId),
);
