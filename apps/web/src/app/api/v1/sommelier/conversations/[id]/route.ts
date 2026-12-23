import {
  DeleteSommelierConversationSchema,
  DomainError,
  SommelierConversationPageSchema,
  UpdateSommelierConversationSchema,
} from "@cellr/domain";
import { authed, readJson, uuidParam } from "@/server/http";
import { servicesFor } from "@/server/services";

type Params = { id: string };

/**
 * One conversation of the sommelier's history (switch `sommelier_conversations`; without it 404, before anything of
 * the request is read). An id that is not your own live conversation in your active household is 404, whatever the
 * reason.
 *
 * GET → { conversation, messages, nextBefore }: its newest messages, oldest first; `?before=` (the `nextBefore` of
 * the page after, at most 100) for older ones, `?limit=` exchanges (1 to 50, default 20); `?householdId=` the
 * household the screen shows (another than your active one is 409). The answer names its household. Opening a
 * conversation asks the sommelier nothing: the answers are the kept ones, of when they were given.
 */
export const GET = authed<Params>(async ({ request, ctx, params }) => {
  const chat = servicesFor(ctx).sommelierChat;
  chat.requireHistory();
  const query = SommelierConversationPageSchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!query.success) throw new DomainError("VALIDATION");
  return chat.conversation(uuidParam(params.id), query.data);
});

/**
 * PATCH { title } or { pinned }, with { userId, householdId } → the conversation: your own title (kept from then on),
 * or pinned or not; one change per request (both is 422). `userId` and `householdId`: the person and the household
 * the screen shows; anyone or anything else is 409, and nothing changes.
 */
export const PATCH = authed<Params>(async ({ request, ctx, params }) => {
  const chat = servicesFor(ctx).sommelierChat;
  chat.requireHistory();
  return chat.update(
    uuidParam(params.id),
    await readJson(request, UpdateSommelierConversationSchema),
  );
});

/**
 * DELETE { householdId, userId } → 204: the conversation and its messages, in the household the screen showed it in,
 * by the person it showed (both checked as for "delete all"). Also 204 when it was already gone.
 */
export const DELETE = authed<Params>(async ({ request, ctx, params }) => {
  const chat = servicesFor(ctx).sommelierChat;
  chat.requireHistory();
  const id = uuidParam(params.id);
  const body = await readJson(request, DeleteSommelierConversationSchema);
  await chat.remove(id, body);
});
