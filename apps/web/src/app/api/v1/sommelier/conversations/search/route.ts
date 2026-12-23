import { SearchSommelierConversationsSchema } from "@cellr/domain";
import { authed, readJson } from "@/server/http";
import { servicesFor } from "@/server/services";

/**
 * POST { q, limit?, householdId } → { householdId, results }: where the words were found in your own titles,
 * questions and answers, in your active household, which must be the one the screen shows (`householdId`; another is
 * 409) (switch `sommelier_conversations`; without it 404). The words go in the body, so no address that a log or a
 * browser's history keeps holds them. Asks the sommelier nothing.
 */
export const POST = authed(async ({ request, ctx }) => {
  const chat = servicesFor(ctx).sommelierChat;
  chat.requireHistory();
  const body = await readJson(request, SearchSommelierConversationsSchema);
  return chat.search(body);
});
