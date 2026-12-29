import { UpdateWishSchema } from "@cellr/domain";
import { authed, readJson, uuidParam } from "@/server/http";
import { servicesFor } from "@/server/services";

type Params = { id: string };

/**
 * GET → one wish with everything already known about its wine (`WishCardView`): reads only, never the AI. A wish of
 * another household is "not found", as one that does not exist.
 */
export const GET = authed<Params>(async ({ ctx, params }) =>
  servicesFor(ctx).wishlist.card(uuidParam(params.id)),
);

/** PATCH { year?, note?, maxPriceCents? } → changes a wish. */
export const PATCH = authed<Params>(async ({ request, ctx, params }) =>
  servicesFor(ctx).wishlist.update(uuidParam(params.id), await readJson(request, UpdateWishSchema)),
);

/** DELETE → takes it off the list (bought it, or changed our minds). */
export const DELETE = authed<Params>(async ({ ctx, params }) =>
  servicesFor(ctx).wishlist.remove(uuidParam(params.id)),
);
