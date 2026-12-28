import { DomainError, SaveTastingSchema } from "@cellr/domain";
import { z } from "zod";
import { authed, readJson, uuidParam } from "@/server/http";
import { servicesFor } from "@/server/services";

type Params = { id: string };

/** PUT { score?, descriptors?, note? } → "how was it?" for a bottle that has been opened (replaces your earlier answer). */
export const PUT = authed<Params>(async ({ request, ctx, params }) => {
  const input = await readJson(request, SaveTastingSchema);
  return servicesFor(ctx).cellar.saveTasting(uuidParam(params.id), input);
});

/** `?id=…&updatedAt=…`, both or neither: only that answer, as it was then (the app's Undo of a rating it saved). */
const Only = z
  .object({ id: z.uuid(), updatedAt: z.iso.datetime({ offset: true }) })
  .partial()
  .refine((only) => (only.id === undefined) === (only.updatedAt === undefined));

/** DELETE → takes back what you said about this bottle; with `id` and `updatedAt`, only that very answer. */
export const DELETE = authed<Params>(async ({ request, ctx, params }) => {
  const query = new URL(request.url).searchParams;
  const only = Only.safeParse({
    id: query.get("id") ?? undefined,
    updatedAt: query.get("updatedAt") ?? undefined,
  });
  if (!only.success) throw new DomainError("VALIDATION");
  const { id, updatedAt } = only.data;
  return servicesFor(ctx).cellar.deleteTasting(
    uuidParam(params.id),
    id && updatedAt ? { id, updatedAt } : undefined,
  );
});
