import { authed } from "@/server/http";
import { servicesFor } from "@/server/services";

/**
 * GET → how much of the household's label-photo storage is kept: `{ state, usedBytes, limitBytes }`. `state` is
 * `ok`, `notice` (80% or more), `full`, or `unknown` when it cannot be read (then nothing is refused for it).
 */
export const GET = authed(async ({ ctx }) => servicesFor(ctx).images.storage());
