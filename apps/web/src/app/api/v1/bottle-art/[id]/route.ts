import { DomainError } from "@cellr/domain";
import { authed, imageResponse, uuidParam } from "@/server/http";
import { servicesFor } from "@/server/services";

type Params = { id: string };

const TYPES = ["image/png", "image/webp"] as const;

/**
 * GET ?size=full|small → a wine's published 2D bottle picture, read as the viewer: the storage policy lets it through only while it is
 * the published picture of a wine they can see right now. A catalogue wine's picture is the same for everyone and its
 * id changes with every new picture, so it may be kept; a household's own picture is never stored by the browser, so
 * leaving the household (or the picture being taken off) takes it away at once. `small` is the version for lists and
 * for the copy a phone keeps; while there is none it is answered with the picture itself, kept for a day only.
 */
export const GET = authed<Params>(async ({ request, ctx, params }) => {
  const size = new URL(request.url).searchParams.get("size") ?? "full";
  if (size !== "full" && size !== "small") throw new DomainError("VALIDATION");
  const file = await servicesFor(ctx).library.artFile(uuidParam(params.id), size);
  return imageResponse(file.bytes, {
    type: TYPES.find((type) => type === file.type) ?? "image/jpeg",
    noStore: !file.shared,
    forNow: !file.asAsked,
  });
});
