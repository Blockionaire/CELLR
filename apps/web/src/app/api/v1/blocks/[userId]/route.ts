import { authed, uuidParam } from "@/server/http";
import { servicesFor } from "@/server/services";

/** DELETE → no longer block them. It brings nothing back: a friendship starts with a new request. */
export const DELETE = authed<{ userId: string }>(async ({ ctx, params }) =>
  servicesFor(ctx).safety.unblock(uuidParam(params.userId)),
);
