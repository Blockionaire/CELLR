import {
  DeleteAllSommelierConversationsSchema,
  DomainError,
  ListSommelierConversationsSchema,
} from "@cellr/domain";
import { authed, readJson } from "@/server/http";
import { servicesFor } from "@/server/services";

/**
 * The sommelier's history (switch `sommelier_conversations`; without it these routes answer 404, before anything of
 * the request is read).
 *
 * GET → { householdId, conversations, next, total, retentionDays }: a page of your conversations in your active
 * household (named, so a delete from this screen can send it back), pinned first, then by last question. `?cursor=` (the `next` of the page before) and `?limit=` (1 to 50, default 30).
 * `?householdId=`: the household the screen shows (that of the first page); another than your active one is 409.
 * Searching is POST /api/v1/sommelier/conversations/search. Neither asks the sommelier anything.
 */
export const GET = authed(async ({ request, ctx }) => {
  const chat = servicesFor(ctx).sommelierChat;
  chat.requireHistory();
  const query = ListSommelierConversationsSchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!query.success) throw new DomainError("VALIDATION");
  return chat.conversations(query.data);
});

/**
 * DELETE { confirm: "delete-all", householdId, userId } → { deleted }: every conversation you have in that household,
 * the one the screen showed, at the moment the request arrives. It cannot be undone, so the request has to say so in
 * words. `userId` is the person the screen showed: anyone else than the one signed in is refused (409), nothing is
 * deleted. A household you belong to that is not your active one is refused (409: a screen of before a switch); one
 * you have left may be named, to erase what you kept there. Ratings of answers stay (they hold no words).
 */
export const DELETE = authed(async ({ request, ctx }) => {
  const chat = servicesFor(ctx).sommelierChat;
  chat.requireHistory();
  const body = await readJson(request, DeleteAllSommelierConversationsSchema);
  return chat.removeAll(body);
});
