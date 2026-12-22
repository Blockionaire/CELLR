import {
  DeleteAllSommelierConversationsSchema,
  DomainError,
  ListSommelierConversationsSchema,
} from "@cellr/domain";
import { authed, readJson } from "@/server/http";
import { servicesFor } from "@/server/services";

/**
 * The sommelier's history (switch `sommelier_conversations`; without it these routes answer 404).
 *
 * GET → { conversations, next, total, retentionDays }: a page of your conversations in your active household, pinned
 * first, then by last question. `?cursor=` (the `next` of the page before) and `?limit=` (1 to 50, default 30).
 * GET ?q=… → { results }: where the words were found in your own titles, questions and answers.
 * Neither asks the sommelier anything.
 */
export const GET = authed(async ({ request, ctx }) => {
  const query = ListSommelierConversationsSchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!query.success) throw new DomainError("VALIDATION");
  const chat = servicesFor(ctx).sommelierChat;
  return query.data.q !== undefined
    ? chat.search(query.data.q, query.data.limit)
    : chat.conversations(query.data);
});

/**
 * DELETE { confirm: "delete-all" } → { deleted }: every conversation you have in your active household. It cannot
 * be undone, so the request has to say so in words. Ratings of answers stay (they hold no words).
 */
export const DELETE = authed(async ({ request, ctx }) => {
  await readJson(request, DeleteAllSommelierConversationsSchema);
  return servicesFor(ctx).sommelierChat.removeAll();
});
