import { authed, uuidParam } from "@/server/http";
import { servicesFor } from "@/server/services";

type Params = { submissionId: string };

/**
 * DELETE → withdraws my own bottle-photo contribution that is still waiting (pending or approved): its photos and its
 * record are removed, and the points it earned are taken back. Its id comes from `GET /bottle-photos/status`
 * (`mine.id`). Refused when it is not mine (NOT_FOUND, the same as when it does not exist), or when a picture was
 * already published from it (CONFLICT): the published picture is another object and is not removed by this.
 */
export const DELETE = authed<Params>(async ({ ctx, params }) =>
  servicesFor(ctx).library.withdraw(uuidParam(params.submissionId)),
);
