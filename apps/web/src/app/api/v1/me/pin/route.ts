import { SetPinSchema } from "@cellr/domain";
import { authed, readJson } from "@/server/http";
import { servicesFor } from "@/server/services";

/**
 * GET → is there a sign-in PIN (and can there be one yet)? `confirmed`: may this session set or change it now without
 * confirming an emailed code first (`POST /me/pin/code`, then `POST /me/pin/confirm`)?
 */
export const GET = authed(async ({ ctx }) => servicesFor(ctx).pin.status());

/**
 * PUT { pin } → set or change my sign-in PIN. Only for a session that began with an emailed code less than 10 minutes
 * ago, or that confirmed one in the last 10 minutes: REAUTH_REQUIRED (403) otherwise. A PIN sign-in never counts.
 */
export const PUT = authed(async ({ request, ctx }) => {
  const { pin } = await readJson(request, SetPinSchema);
  return servicesFor(ctx).pin.set(pin);
});

/** DELETE → no PIN any more: sign in with an emailed code. Needs no code: it only takes a way in away. */
export const DELETE = authed(async ({ ctx }) => servicesFor(ctx).pin.remove());
