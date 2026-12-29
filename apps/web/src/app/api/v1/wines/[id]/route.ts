import { UpdateWineSchema } from "@cellr/domain";
import { authed, readJson, uuidParam } from "@/server/http";
import { servicesFor } from "@/server/services";

type Params = { id: string };

/**
 * PATCH { name?, region?, countryCode?, appellation?, grapes?, grapesRemoved?, producer? + producerWas? } → corrects a wine
 * the household added itself. `grapes` only adds; a grape goes when it is named in `grapesRemoved`. `producer` only when the
 * wine says `producerEditable`; `producerWas` is the one the person saw.
 */
export const PATCH = authed<Params>(async ({ request, ctx, params }) => {
  const patch = await readJson(request, UpdateWineSchema);
  return servicesFor(ctx).cellar.updateWine(uuidParam(params.id), patch);
});
