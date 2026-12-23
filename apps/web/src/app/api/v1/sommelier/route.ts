import { AskSommelierSchema, questionOnly } from "@cellr/domain";
import { authed, confirmsPerson, readJson } from "@/server/http";
import { servicesFor } from "@/server/services";

// The sommelier ends every request well before this: SOMMELIER_REQUEST_BUDGET_MS (server/sommelier/service.ts) is
// its own deadline, and route.test.ts holds the two apart. A literal: Next.js reads it statically.
export const maxDuration = 60;

/**
 * POST { messages, questionId? } → the sommelier's answer about your cellar, with the bottles it points at. With a
 * `questionId` (the general chat) the question and its answer are kept in your conversation and the reply says
 * where (`saved`); the same id again gets the kept answer back, without asking the model twice.
 *
 * A client that does not say whose screens it shows (no `x-cellr-person`) gets its question answered on its own:
 * the conversation, state and cards it sends along are dropped before the prompt
 * (packages/domain/src/client-person.ts).
 */
export const POST = authed(async ({ request, ctx }) => {
  const ask = await readJson(request, AskSommelierSchema);
  return servicesFor(ctx).sommelierChat.ask(confirmsPerson(request) ? ask : questionOnly(ask));
});
