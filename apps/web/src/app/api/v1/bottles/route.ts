import { after } from "next/server";
import { AddBottlesSchema } from "@cellr/domain";
import { autoProfileCanRun } from "@/server/env";
import { authed, created, readJson } from "@/server/http";
import { addThenProfile } from "@/server/insights/auto-profile";
import { servicesFor } from "@/server/services";

/**
 * Room for the automatic wine profile after the answer (A5, CELLR_AUTO_PROFILE, off by default): its wait and its
 * calls end before this, with time kept to settle (server/insights/auto-profile.ts, AUTO_PROFILE.routeMs). The add
 * itself answers as fast as before; with the switch off nothing runs after it.
 */
export const maxDuration = 300;

/**
 * POST { wineId, year|null, quantity, locationId?, slot?, priceCents?, purchasedAt? } → creates that many physical
 * bottles. With `slot` the first one goes on exactly that spot (409 if it is taken), the rest on the next free ones.
 * With CELLR_AUTO_PROFILE on, the answer says `autoProfile: true` and, when a profile was really started for a wine
 * that came in for the first time, `profileWriting: true`; that profile is written after the answer
 * (docs/AUTO-PROFILE.md). The add waits at most a moment for that decision and never fails with it.
 */
export const POST = authed(async ({ request, ctx, startedAt }) => {
  // the deadline counts from the route's entry (`authed`), before the session was looked up
  const input = await readJson(request, AddBottlesSchema);
  const services = servicesFor(ctx);
  return created(
    await addThenProfile(
      {
        addBottles: (bottles) => services.cellar.addBottles(bottles),
        planAutoProfile: services.planAutoProfile,
        runAutoProfile: services.runAutoProfile,
      },
      input,
      // on only when it can really run: the switch, the AI key and both budgets (otherwise nobody would write it)
      { enabled: autoProfileCanRun(), later: after, startedAt },
    ),
  );
});
