import {
  DomainError,
  SommelierConversationPageSchema,
  UpdateSommelierConversationSchema,
} from "@cellr/domain";
import { authed, readJson, uuidParam } from "@/server/http";
import { servicesFor } from "@/server/services";

type Params = { id: string };

/**
 * One conversation of the sommelier's history (switch `sommelier_conversations`; without it 404). An id that is not
 * your own live conversation in your active household is 404, whatever the reason.
 *
 * GET → { conversation, messages, nextBefore }: its newest messages, oldest first; `?before=` (the `nextBefore` of
 * the page after) for older ones, `?limit=` exchanges (1 to 50, default 20). Opening a conversation asks the
 * sommelier nothing: the answers are the kept ones, of when they were given.
 */
export const GET = authed<Params>(async ({ request, ctx, params }) => {
  const query = SommelierConversationPageSchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!query.success) throw new DomainError("VALIDATION");
  return servicesFor(ctx).sommelierChat.conversation(uuidParam(params.id), query.data);
});

/** PATCH { title?, pinned? } → the conversation: your own title (kept from then on), pinned or not. */
export const PATCH = authed<Params>(async ({ request, ctx, params }) =>
  servicesFor(ctx).sommelierChat.update(
    uuidParam(params.id),
    await readJson(request, UpdateSommelierConversationSchema),
  ),
);

/** DELETE → 204: the conversation and its messages. Also 204 when it was already gone. */
export const DELETE = authed<Params>(async ({ ctx, params }) => {
  await servicesFor(ctx).sommelierChat.remove(uuidParam(params.id));
});
