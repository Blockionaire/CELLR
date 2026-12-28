import { after } from "next/server";
import { AddBottlesSchema } from "@cellr/domain";
import { authed, created, readJson } from "@/server/http";
import { servicesFor } from "@/server/services";

/**
 * Room for the automatic wine profile after the answer (A5, CELLR_AUTO_PROFILE, off by default): a wait for its turn
 * plus one researched call. The add itself answers as fast as before; with the switch off nothing runs after it.
 */
export const maxDuration = 300;

/**
 * POST { wineId, year|null, quantity, locationId?, slot?, priceCents?, purchasedAt? } → creates that many physical
 * bottles. With `slot` the first one goes on exactly that spot (409 if it is taken), the rest on the next free ones.
 * After the answer, a wine that came in for the first time may get its profile by itself (docs/AUTO-PROFILE.md); the
 * add never waits for it and never fails with it.
 */
export const POST = authed(async ({ request, ctx }) => {
  const input = await readJson(request, AddBottlesSchema);
  const services = servicesFor(ctx);
  const added = await services.cellar.addBottles(input);
  after(() => services.profileAfterAdd(added));
  return created(added);
});
