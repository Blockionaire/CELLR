import { expect, test, type APIRequestContext } from "@playwright/test";
import { api, apiClient, CONVERSATIONS_URL, sessionToken, sql, uniqueEmail } from "./helpers";
import { askAt, DEFAULT_URL, furnish, marker, modelCalls, program } from "./sommelier-v1plus";

/**
 * THE SOMMELIER'S HISTORY, OVER THE REAL STACK (Sommelier Premium, PR B). The API with the switch
 * `sommelier_conversations` on (server 3106): the app, PostgREST, migration 0081 and its functions, with a signed-in
 * person's own token. What is proven here is what unit tests with a fake database cannot: that the routes, the
 * service, the functions and their grants fit together, and that isolation holds through all of them.
 *
 * No browser: these are requests. One project is enough.
 */

test.beforeEach(() => {
  test.skip(test.info().project.name !== "desktop", "API only: once is enough");
});
const userIdOf = async (email: string) =>
  (await sql<{ id: string }>("select id from auth.users where email = $1", [email]))[0]!.id;

const NEW_ID = () => crypto.randomUUID();
type Summary = { id: string; title: string; titleSource: string; pinned: boolean };
type Saved = { conversationId: string; messageId: string; conversation?: Summary };

/** A signed-in person with a household of their own, made through the API. */
async function person(request: APIRequestContext, label: string) {
  const email = uniqueEmail(label);
  const token = await sessionToken(email);
  const made = await api(request, token, "post", "/households", { name: `House ${label}` });
  expect(made.status(), "create household").toBe(201);
  const householdId = ((await made.json()) as { id: string }).id;
  // A cellar with bottles: without one the sommelier answers from the app's own facts and asks no model.
  await furnish((await apiClient(request, email)).call);
  const at = (base: string) => {
    const call = async (
      method: "get" | "post" | "patch" | "delete",
      path: string,
      data?: unknown,
    ): Promise<{ status: number; body: Record<string, unknown> }> => {
      const res = await request[method](`${base}/api/v1${path}`, {
        headers: { authorization: `Bearer ${token}` },
        ...(data === undefined ? {} : { data }),
      });
      return { status: res.status(), body: await res.json().catch(() => ({})) };
    };
    return call;
  };
  const call = at(CONVERSATIONS_URL);
  /** Search is a POST: the words never sit in a URL (logs, history). */
  const search = (q: string) => call("post", "/sommelier/conversations/search", { q });
  return { email, token, householdId, call, search, off: at(DEFAULT_URL) };
}
/** A raw question to the history's server, for the status of a refusal. */
const post = (request: APIRequestContext, token: string, data: Record<string, unknown>) =>
  request.post(`${CONVERSATIONS_URL}/api/v1/sommelier`, {
    headers: { authorization: `Bearer ${token}` },
    data,
  });

/** A question whose answer the fake model gives; the marker makes it findable among the model's calls. */
async function programmed(text: string) {
  const m = marker();
  await program(m, { content: { answer: text, bottle_refs: [], verdict: "none", buy: [] } });
  return m;
}
const ask = async (
  request: APIRequestContext,
  token: string,
  question: string,
  extra: Record<string, unknown> = {},
) =>
  (await askAt(request, CONVERSATIONS_URL, token, question, {
    questionId: NEW_ID(),
    ...extra,
  })) as { text: string | null; saved: Saved | null };
/** The fake model's calls whose newest question carries the marker. */
const asked = async (m: string) =>
  (await modelCalls(m)).filter((c) => (c.user.split("Question: ").pop() ?? "").includes(m)).length;

test("several conversations: new, resumed, listed, opened, searched, renamed, pinned, deleted", async ({
  request,
}) => {
  const a = await person(request, "hist-a");

  // Two first questions: two conversations, each titled from its question. Nothing is replaced.
  const m1 = await programmed("Open the Barolo with the lamb.");
  const first = await ask(request, a.token, `What goes with roast lamb? ${m1}`);
  const m2 = await programmed("Champagne, well chilled.");
  const second = await ask(request, a.token, `And for an aperitif tomorrow? ${m2}`);
  expect(first.saved?.conversation?.title).toBe(`What goes with roast lamb? ${m1}`);
  expect(first.saved?.conversation?.titleSource).toBe("auto");
  expect(second.saved?.conversationId).not.toBe(first.saved?.conversationId);
  const c1 = first.saved!.conversationId;
  const c2 = second.saved!.conversationId;

  // A follow-up continues the conversation it names; the title stays.
  const m3 = await programmed("A Comté, or a mature Gouda.");
  const followUp = await ask(request, a.token, `Which cheese after it? ${m3}`, {
    conversationId: c1,
  });
  expect(followUp.saved?.conversationId).toBe(c1);
  expect(followUp.saved?.conversation?.title).toBe(first.saved?.conversation?.title);

  // The list: the one asked in last comes first; no message, no preview.
  const list = await a.call("get", "/sommelier/conversations");
  expect(list.status).toBe(200);
  const rows = list.body.conversations as Summary[];
  expect(rows.map((r) => r.id)).toEqual([c1, c2]);
  expect(list.body).toMatchObject({
    householdId: a.householdId,
    total: 2,
    next: null,
    retentionDays: 7,
  });
  expect(JSON.stringify(list.body)).not.toContain("Barolo");

  // Opening it: both exchanges in order, with the time of each answer. No model call for any of this.
  const before = await asked(m1);
  const open = await a.call("get", `/sommelier/conversations/${c1}`);
  expect(open.status).toBe(200);
  const messages = open.body.messages as Array<{
    role: string;
    text?: string;
    answer?: { text: string };
    createdAt?: string;
  }>;
  expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
  expect(messages[1]!.answer!.text).toBe("Open the Barolo with the lamb.");
  expect(messages[3]!.answer!.text).toBe("A Comté, or a mature Gouda.");
  expect(Date.parse(messages[3]!.createdAt!)).toBeGreaterThan(Date.now() - 60_000);

  // Search (a POST with the words in its body): a title, a question, an answer's words; literal text.
  const byAnswer = await a.search("comté");
  expect(byAnswer.body.results).toMatchObject([
    { conversation: { id: c1 }, matchedIn: "answer", snippet: "A Comté, or a mature Gouda." },
  ]);
  const byTitle = await a.search("APERITIF");
  expect(byTitle.body.results).toMatchObject([{ conversation: { id: c2 }, matchedIn: "title" }]);
  expect((await a.search("%%")).body.results).toEqual([]);
  expect((await a.search("x")).status).toBe(422);
  expect((await a.call("post", "/sommelier/conversations/search", {})).status).toBe(422);
  // The words in a URL are no search: the list ignores them.
  expect(
    ((await a.call("get", "/sommelier/conversations?q=APERITIF")).body.conversations as Summary[])
      .length,
  ).toBe(2);
  // A page beyond what a conversation holds is refused, not computed.
  expect((await a.call("get", `/sommelier/conversations/${c1}?before=101`)).status).toBe(422);

  // Rename and pin; a later question does not take the title back.
  const renamed = await a.call("patch", `/sommelier/conversations/${c2}`, {
    title: "  Aperitif   ideas ",
    pinned: true,
  });
  expect(renamed.body).toMatchObject({
    title: "Aperitif ideas",
    titleSource: "manual",
    pinned: true,
  });
  const m4 = await programmed("Or a fino sherry.");
  const later = await ask(request, a.token, `Something drier? ${m4}`, { conversationId: c2 });
  expect(later.saved?.conversation).toMatchObject({
    title: "Aperitif ideas",
    titleSource: "manual",
  });
  expect(
    ((await a.call("get", "/sommelier/conversations")).body.conversations as Summary[])[0],
  ).toMatchObject({ id: c2, pinned: true });

  // None of the above (list, open, search, rename, pin) asked the model anything.
  expect(await asked(m1)).toBe(before);
  expect(before).toBe(1);

  // Delete one, naming the household the screen showed: gone, with its messages; deleting it again is not an
  // error; asking in it is refused unpaid. Without the household it is refused.
  const inHouse = { householdId: a.householdId };
  expect((await a.call("delete", `/sommelier/conversations/${c1}`, {})).status).toBe(422);
  expect((await a.call("delete", `/sommelier/conversations/${c1}`, inHouse)).status).toBe(204);
  expect((await a.call("delete", `/sommelier/conversations/${c1}`, inHouse)).status).toBe(204);
  expect((await a.call("get", `/sommelier/conversations/${c1}`)).status).toBe(404);
  expect(
    await sql("select 1 from public.sommelier_messages where conversation_id = $1", [c1]),
  ).toEqual([]);
  const m5 = await programmed("Never asked.");
  const refused = await post(request, a.token, {
    messages: [{ role: "user", text: `Into the deleted one ${m5}` }],
    questionId: NEW_ID(),
    conversationId: c1,
  });
  expect(refused.status()).toBe(404);
  expect(await asked(m5)).toBe(0);

  // Delete all: only with the words and the household; then the history is empty.
  expect((await a.call("delete", "/sommelier/conversations", {})).status).toBe(422);
  expect(
    (await a.call("delete", "/sommelier/conversations", { confirm: "delete-all" })).status,
  ).toBe(422);
  const all = await a.call("delete", "/sommelier/conversations", {
    confirm: "delete-all",
    ...inHouse,
  });
  expect(all).toMatchObject({ status: 200, body: { deleted: 1 } });
  expect((await a.call("get", "/sommelier/conversations")).body).toMatchObject({
    conversations: [],
    total: 0,
  });
});

test("a question sent twice is answered once, and lands where it was first kept", async ({
  request,
}) => {
  const a = await person(request, "hist-retry");
  const m = await programmed("Open the Rioja.");
  const questionId = NEW_ID();
  const first = await ask(request, a.token, `What tonight? ${m}`, { questionId });
  // The same id again, even naming no conversation, and again at the same moment from two tabs.
  const [again, twice] = await Promise.all([
    ask(request, a.token, `What tonight? ${m}`, { questionId }),
    ask(request, a.token, `What tonight? ${m}`, { questionId }),
  ]);
  for (const reply of [again, twice]) {
    expect(reply.text).toBe("Open the Rioja.");
    expect(reply.saved).toMatchObject({
      conversationId: first.saved!.conversationId,
      messageId: first.saved!.messageId,
    });
  }
  expect(await asked(m)).toBe(1);
  expect((await a.call("get", "/sommelier/conversations")).body.total).toBe(1);

  // The same id for another conversation is no retry: refused (409), never moved, never asked.
  const m2 = await programmed("Another topic, another answer.");
  const other = await ask(request, a.token, `Another topic ${m2}`);
  const moved = await post(request, a.token, {
    messages: [{ role: "user", text: `What tonight? ${m}` }],
    questionId,
    conversationId: other.saved!.conversationId,
  });
  expect(moved.status()).toBe(409);
  expect(await asked(m)).toBe(1);
});

test("the very first send, three times at once (a double tap and a retry): one answer, one conversation", async ({
  request,
}) => {
  const a = await person(request, "hist-first");
  const m = await programmed("The Riesling.");
  const questionId = NEW_ID();
  // None of the three finds a kept answer: one asks, the others wait for it and get the same.
  const replies = await Promise.all(
    [1, 2, 3].map(() => ask(request, a.token, `Something for the fish? ${m}`, { questionId })),
  );
  const ids = new Set(replies.map((r) => `${r.saved?.conversationId}/${r.saved?.messageId}`));
  expect(ids.size).toBe(1);
  for (const reply of replies) expect(reply.text).toBe("The Riesling.");
  expect(await asked(m)).toBe(1);
  expect((await a.call("get", "/sommelier/conversations")).body.total).toBe(1);
});

test("two people sending the very same question id: each is answered and kept apart", async ({
  request,
}) => {
  const a = await person(request, "hist-key-a");
  const b = await person(request, "hist-key-b");
  const questionId = NEW_ID();
  const ma = await programmed("For a: the Barolo.");
  const mine = await ask(request, a.token, `Mine ${ma}`, { questionId });
  const mb = await programmed("For b: the Rioja.");
  // b's id is a's: b learns nothing of a (no conflict, no answer of a's), and is answered normally.
  const theirs = await ask(request, b.token, `Theirs ${mb}`, { questionId });
  expect(theirs.text).toBe("For b: the Rioja.");
  expect(theirs.saved!.conversationId).not.toBe(mine.saved!.conversationId);
  expect(await asked(mb)).toBe(1);
  // And at the same moment, both again: each gets their own answer back, nothing is asked.
  const [againA, againB] = await Promise.all([
    ask(request, a.token, `Mine ${ma}`, { questionId }),
    ask(request, b.token, `Theirs ${mb}`, { questionId }),
  ]);
  expect(againA.text).toBe("For a: the Barolo.");
  expect(againB.text).toBe("For b: the Rioja.");
  expect(await asked(ma)).toBe(1);
  expect(await asked(mb)).toBe(1);
});

test("nobody reaches another person's conversations: not in the same household, not by id, search, rating or delete", async ({
  request,
}) => {
  const a = await person(request, "hist-own");
  const b = await person(request, "hist-other");
  // b also joins a's household: sharing a cellar never shares a conversation.
  const bId = await userIdOf(b.email);
  await sql(
    "insert into public.household_members (household_id, user_id, role) values ($1, $2, 'member')",
    [a.householdId, bId],
  );
  await sql("update public.profiles set active_household_id = $1 where id = $2", [
    a.householdId,
    bId,
  ]);

  const m = await programmed("The Pauillac, for Anna's birthday.");
  const aQuestion = NEW_ID();
  const mine = await ask(request, a.token, `A secret dinner plan ${m}`, { questionId: aQuestion });
  const c = mine.saved!.conversationId;

  expect((await b.call("get", "/sommelier/conversations")).body).toMatchObject({
    conversations: [],
    total: 0,
  });
  expect((await b.call("get", `/sommelier/conversations/${c}`)).status).toBe(404);
  expect((await b.call("patch", `/sommelier/conversations/${c}`, { title: "Mine" })).status).toBe(
    404,
  );
  expect((await b.call("patch", `/sommelier/conversations/${c}`, { pinned: true })).status).toBe(
    404,
  );
  for (const q of ["secret", "Pauillac", "Anna"])
    expect((await b.search(q)).body.results, q).toEqual([]);
  // A delete says nothing and does nothing; "delete all" takes only their own (none).
  const shared = { householdId: a.householdId };
  expect((await b.call("delete", `/sommelier/conversations/${c}`, shared)).status).toBe(204);
  expect(
    (await b.call("delete", "/sommelier/conversations", { confirm: "delete-all", ...shared })).body,
  ).toEqual({ deleted: 0 });
  // Naming another household of theirs than the one they are in (a screen left open before switching): refused.
  expect(
    (
      await b.call("delete", "/sommelier/conversations", {
        confirm: "delete-all",
        householdId: b.householdId,
      })
    ).status,
  ).toBe(409);
  // Rating a's answer, asking into a's conversation, replaying a's question id: all refused.
  const rate = await request.put(`${CONVERSATIONS_URL}/api/v1/sommelier/feedback`, {
    headers: { authorization: `Bearer ${b.token}` },
    data: { messageId: mine.saved!.messageId, rating: "positive" },
  });
  expect(rate.status()).toBe(404);
  const m2 = await programmed("Never asked.");
  const into = await post(request, b.token, {
    messages: [{ role: "user", text: `Let me in ${m2}` }],
    questionId: NEW_ID(),
    conversationId: c,
  });
  expect(into.status()).toBe(404);
  // a's question id, sent by b into a's conversation: the same refusal, nothing of a's answer.
  const replay = await post(request, b.token, {
    messages: [{ role: "user", text: `Let me in ${m2}` }],
    questionId: aQuestion,
    conversationId: c,
  });
  expect(replay.status()).toBe(404);
  expect(await asked(m2)).toBe(0);

  // a's conversation is as it was.
  const still = await a.call("get", `/sommelier/conversations/${c}`);
  expect(still.status).toBe(200);
  expect(still.body.conversation).toMatchObject({ title: `A secret dinner plan ${m}` });
  expect((still.body.messages as unknown[]).length).toBe(2);
});

test("with the switch off there is no history, and a question keeps the one conversation of before", async ({
  request,
}) => {
  const a = await person(request, "hist-off");
  expect((await a.off("get", "/sommelier/conversations")).status).toBe(404);
  expect((await a.off("get", `/sommelier/conversations/${NEW_ID()}`)).status).toBe(404);
  expect(
    (await a.off("delete", "/sommelier/conversations", { confirm: "delete-all" })).status,
  ).toBe(404);
  expect((await a.off("post", "/sommelier/conversations/search", { q: "anything" })).status).toBe(
    404,
  );

  // Three questions on the default server, each naming a conversation: one 'single' conversation.
  const m = await programmed("The Chablis.");
  // A conversation id is ignored there, as before the history, whatever it is: an id, nonsense or null.
  const ignored: Array<[number, string | null]> = [
    [1, NEW_ID()],
    [2, "not-an-id"],
    [3, null],
  ];
  for (const [n, conversationId] of ignored)
    await askAt(request, DEFAULT_URL, a.token, `Question ${n} ${m}`, {
      questionId: NEW_ID(),
      conversationId,
    });
  const userId = await userIdOf(a.email);
  expect(
    await sql("select kind, title from public.sommelier_conversations where user_id = $1", [
      userId,
    ]),
  ).toEqual([{ kind: "single", title: null }]);

  // The switch goes on (the other server): that live conversation is the first of the history, with both exchanges.
  const list = await a.call("get", "/sommelier/conversations");
  expect(list.body).toMatchObject({ total: 1 });
  const adopted = (list.body.conversations as Summary[])[0]!;
  expect(adopted.title).toBe(`Question 1 ${m}`);
  const open = await a.call("get", `/sommelier/conversations/${adopted.id}`);
  expect((open.body.messages as unknown[]).length).toBe(6);
  // And off again (a rollback): the application of before sees no conversation and starts a fresh one; the history
  // is untouched by it.
  const old = await request.get(`${DEFAULT_URL}/api/v1/sommelier/conversation`, {
    headers: { authorization: `Bearer ${a.token}` },
  });
  expect(await old.json()).toEqual({ conversation: null });
  await askAt(request, DEFAULT_URL, a.token, `After the rollback ${m}`, { questionId: NEW_ID() });
  await request.delete(`${DEFAULT_URL}/api/v1/sommelier/conversation`, {
    headers: { authorization: `Bearer ${a.token}` },
  });
  expect((await a.call("get", `/sommelier/conversations/${adopted.id}`)).status).toBe(200);
});
