import { expect, test, type Page } from "@playwright/test";
import { apiClient, arrive, audit, CONVERSATIONS_URL, sessionToken } from "./helpers";
import {
  askAt,
  expectNoSidewaysScroll,
  furnish,
  marker,
  modelCalls,
  program,
  refOf,
} from "./sommelier-v1plus";

/**
 * SOMMELIER PREMIUM, THE WHOLE OF IT (PR E), with the switch `sommelier_conversations` on (server 3106): what the
 * history, the redrawn screen and the interactive answers must do together, and what the independent reviews found
 * (docs/sprints/sommelier-premium/ACCEPTANCE.md). The parts on their own are held by `sommelier-history`,
 * `sommelier-history-api` and `sommelier-premium`; the screen with the switch off by the specs of the default
 * server and of the production profile.
 */

test.use({ baseURL: CONVERSATIONS_URL });

const phone = () => test.info().project.name === "phone";
const log = (page: Page) => page.getByRole("log", { name: "Conversation with CELLR Sommelier" });
const box = (page: Page) => page.getByLabel("Your question");
const ask = async (page: Page, text: string) => {
  await box(page).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
};
async function answerFor(text: string, extra: Record<string, unknown> = {}) {
  const m = marker();
  await program(m, {
    content: { answer: text, bottle_refs: [], verdict: "none", buy: [] },
    ...extra,
  });
  return m;
}
const asked = async (m: string) =>
  (await modelCalls(m)).filter((c) => (c.user.split("Question: ").pop() ?? "").includes(m)).length;
async function history(page: Page) {
  const panel = page.getByTestId("sommelier-history").filter({ visible: true });
  if (phone() && !(await panel.isVisible()))
    await page.getByRole("button", { name: "Open conversations" }).click();
  await expect(panel).toBeVisible();
  return panel;
}
const startNew = async (page: Page) => {
  if (phone()) await page.getByTestId("history-new-top").click();
  else await page.getByTestId("history-new").click();
  await expect(box(page)).toBeFocused();
  await expect(box(page)).toHaveValue("");
};
const nav = (page: Page) =>
  page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
const conversationIn = (page: Page) => new URL(page.url()).searchParams.get("c");

async function person(page: Page, request: Parameters<typeof apiClient>[0], label: string) {
  const { email } = await arrive(page, label);
  const ids = await furnish((await apiClient(request, email)).call);
  return { email, ids };
}

test("the address follows the open conversation: the back button and the sommelier's own tab", async ({
  page,
  request,
}) => {
  await person(page, request, "accaddr");
  await page.goto("/sommelier");
  const m1 = await answerFor("The first answer.");
  await ask(page, `First question ${m1}`);
  await expect(log(page).getByText("The first answer.")).toBeVisible();
  const first = conversationIn(page)!;
  await startNew(page);
  const m2 = await answerFor("The second answer.");
  await ask(page, `Second question ${m2}`);
  await expect(log(page).getByText("The second answer.")).toBeVisible();
  const second = conversationIn(page)!;
  expect(second).not.toBe(first);

  // Another screen and back: the conversation that was open last, not the one the page was first drawn for.
  await nav(page).getByRole("link", { name: "Cellar" }).click();
  await expect(page).toHaveURL(/\/cellar/);
  await page.goBack();
  await expect(log(page).getByText("The second answer.")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`c=${second}$`));
  await expect(log(page).getByText("The first answer.")).toHaveCount(0);

  // The sommelier's own tab while it is open: the conversation stays, and the address names it again.
  await nav(page).getByRole("link", { name: "Sommelier" }).click();
  await expect(log(page).getByText("The second answer.")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`c=${second}$`));

  // Coming back through the tab from another screen: still the same one.
  await nav(page).getByRole("link", { name: "Cellar" }).click();
  await expect(page).toHaveURL(/\/cellar/);
  await nav(page).getByRole("link", { name: "Sommelier" }).click();
  await expect(log(page).getByText("The second answer.")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`c=${second}$`));

  // None of this asked the model again.
  for (const m of [m1, m2]) expect(await asked(m), m).toBe(1);
});

test("search results follow a rename, a pin and a delete made from them", async ({
  page,
  request,
}) => {
  await person(page, request, "accsearch");
  await page.goto("/sommelier");
  const m1 = await answerFor("Serve the Riesling with the trout.");
  await ask(page, `What goes with smoked trout? ${m1}`);
  await expect(log(page).getByText("Serve the Riesling with the trout.")).toBeVisible();
  await startNew(page);
  const m2 = await answerFor("A Barolo, decanted.");
  await ask(page, `And with braised beef? ${m2}`);
  await expect(log(page).getByText("A Barolo, decanted.")).toBeVisible();

  const panel = await history(page);
  await panel.getByRole("searchbox", { name: "Search your conversations" }).fill("trout");
  const results = panel.getByTestId("history-results");
  const found = results.getByTestId("history-row");
  await expect(found).toHaveCount(1);

  // Renamed from the results: the result shows the new name at once.
  await found.getByRole("button", { name: /^Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const field = panel.getByLabel("Name of the conversation");
  await field.fill("Fish supper");
  await field.press("Enter");
  await expect(found).toContainText("Fish supper");
  // The keyboard is back on the row that was renamed.
  await expect(found.locator("[data-history-row]")).toBeFocused();

  // Pinned from the results: its menu now offers to undo it.
  await found.getByRole("button", { name: /^Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Pin" }).click();
  await found.getByRole("button", { name: /^Actions for/ }).click();
  await expect(page.getByRole("menuitem", { name: "Unpin" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Deleted from the results: it is gone from them, and from the list; the count is right (one left).
  await found.getByRole("button", { name: /^Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page
    .getByRole("dialog", { name: "Delete this conversation?" })
    .getByRole("button", { name: "Delete conversation" })
    .click();
  await expect(found).toHaveCount(0);
  await panel.getByRole("searchbox", { name: "Search your conversations" }).fill("");
  await expect(panel.getByTestId("history-row")).toHaveCount(1);
  await panel.getByTestId("history-delete-all").click();
  const all = page.getByRole("dialog", { name: "Delete all conversations?" });
  await expect(all).toContainText("Your one conversation is deleted for good");
  await expect(all).toContainText("kept as ratings");
});

test("a question that fails after its conversation was left is said, with the way back to it", async ({
  page,
  request,
}) => {
  await person(page, request, "accfail");
  await page.goto("/sommelier");
  const m1 = await answerFor("An answer to keep.");
  await ask(page, `A first conversation ${m1}`);
  await expect(log(page).getByText("An answer to keep.")).toBeVisible();

  // A new conversation whose first question is lost on the way, slowly.
  await startNew(page);
  await page.route("**/api/v1/sommelier", async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.abort();
  });
  await ask(page, "A question that will not arrive");
  await expect(log(page).getByRole("status")).toBeVisible();
  const panel = await history(page);
  await panel
    .getByTestId("history-row")
    .filter({ hasText: /A first conversation/ })
    .getByRole("button")
    .first()
    .click();
  await expect(log(page).getByText("An answer to keep.")).toBeVisible();

  // It fails: said here, in the conversation that is open, and not written into it.
  const toast = page.getByText("Your question in the other conversation was not answered.");
  await expect(toast).toBeVisible({ timeout: 15_000 });
  await expect(log(page).getByRole("alert")).toHaveCount(0);
  await page.unroute("**/api/v1/sommelier");

  // The way back: the conversation that asked, with its question and "try again"; this time it arrives.
  await page.getByRole("button", { name: "Show question" }).click();
  await expect(log(page).getByText("A question that will not arrive")).toBeVisible();
  await log(page).getByRole("alert").getByRole("button", { name: "Try again" }).click();
  await expect(log(page).getByRole("alert")).toHaveCount(0, { timeout: 15_000 });
  await expect(page).toHaveURL(/\/sommelier\?c=[0-9a-f-]{36}$/);
});

test("a conversation deleted elsewhere: the next question says so and is offered again in a new one", async ({
  page,
  request,
}) => {
  const { email } = await person(page, request, "accgone");
  await page.goto("/sommelier");
  const m1 = await answerFor("Here while it lasts.");
  await ask(page, `Soon gone ${m1}`);
  await expect(log(page).getByText("Here while it lasts.")).toBeVisible();
  const id = conversationIn(page)!;

  // Another device deletes it.
  const gone = await request.delete(`${CONVERSATIONS_URL}/api/v1/sommelier/conversations/${id}`, {
    headers: { authorization: `Bearer ${await sessionToken(email)}` },
  });
  expect(gone.status()).toBe(204);

  const m2 = await answerFor("Answered in a new conversation.");
  await ask(page, `A follow-up ${m2}`);
  // The old words are gone with it; the question waits in a new conversation.
  await expect(log(page).getByRole("alert")).toContainText("This conversation no longer exists.");
  await expect(log(page).getByText("Here while it lasts.")).toHaveCount(0);
  await expect(page).toHaveURL(/\/sommelier$/);
  // The model was not asked for a conversation that is not there.
  expect(await asked(m2)).toBe(0);
  await log(page).getByRole("alert").getByRole("button", { name: "Try again" }).click();
  await expect(log(page).getByText("Answered in a new conversation.")).toBeVisible();
  expect(conversationIn(page)).not.toBe(id);
  expect(await asked(m2)).toBe(1);
  const panel = await history(page);
  await expect(panel.getByTestId("history-row")).toHaveCount(1);
});

test("a long conversation: earlier messages a page at a time, the reader stays put, the question box stays put", async ({
  page,
  request,
}) => {
  test.slow();
  const { email, ids } = await person(page, request, "acclong");
  const token = await sessionToken(email);
  // Twenty-two exchanges, asked through the API (the screen shows the last twenty and offers the rest).
  const m = marker();
  await program(m, {
    content: { answer: "Open the Pavillon Rouge.", bottle_refs: [refOf(ids["Pavillon Rouge"]!)] },
  });
  let conversationId: string | undefined;
  for (let i = 1; i <= 22; i++) {
    const reply = (await askAt(request, CONVERSATIONS_URL, token, `Question number ${i} ${m}`, {
      questionId: crypto.randomUUID(),
      ...(conversationId ? { conversationId } : {}),
    })) as { saved: { conversationId: string } | null };
    conversationId = reply.saved!.conversationId;
  }
  const calls = (await modelCalls(m)).length;

  const started = Date.now();
  await page.goto(`/sommelier?c=${conversationId}`);
  await expect(log(page).getByText(`Question number 22 ${m}`)).toBeVisible();
  test.info().annotations.push({
    type: "timing",
    description: `open a 22-exchange conversation by address: ${Date.now() - started} ms to its last question on screen`,
  });
  await expect(log(page).getByText(`Question number 2 ${m}`)).toHaveCount(0);
  await expect(log(page).getByRole("article")).toHaveCount(20);

  // The reader is at the end; scrolled up, the way back down is offered.
  // (The moment on an answer is drawn by the browser: once it is there, the screen is alive and at its end.)
  await expect(log(page).getByTestId("answered-at").first()).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByTestId("jump-latest")).toBeVisible();

  // Earlier messages come in front; the message that was at the top stays where the reader had it.
  const anchor = log(page).getByText(`Question number 3 ${m}`);
  const before = (await anchor.boundingBox())!.y;
  await page.getByTestId("older-messages").click();
  await expect(log(page).getByText(`Question number 1 ${m}`)).toBeVisible();
  await expect(page.getByTestId("older-messages")).toHaveCount(0);
  await expect(log(page).getByRole("article")).toHaveCount(22);
  expect((await anchor.boundingBox())!.y).toBeGreaterThanOrEqual(before);

  // With twenty-two answers on screen and the reader at the top, a card that opens does not move the question box.
  const top = async () => Math.round((await box(page).boundingBox())!.y);
  const y = await top();
  const card = log(page).getByRole("article").first();
  await card.scrollIntoViewIfNeeded();
  const y0 = await top();
  expect(y0).toBe(y);
  await card.getByRole("button", { expanded: false }).first().click();
  await expect(card.getByRole("button", { expanded: true }).first()).toBeVisible();
  await page.waitForTimeout(600);
  expect(await top()).toBe(y);

  // Back to the newest words.
  await page.getByTestId("jump-latest").click();
  await expect(page.getByTestId("jump-latest")).toHaveCount(0);
  await expectNoSidewaysScroll(page);
  expect(await audit(page)).toEqual([]);
  // Opening, paging back and reading asked the model nothing.
  expect((await modelCalls(m)).length).toBe(calls);
});

test("an answer from the history is a record of its moment; what it leads to is the cellar of now", async ({
  page,
  request,
}) => {
  const { ids } = await person(page, request, "accnow");
  const m = marker();
  await program(m, {
    content: { answer: "Open the Pavillon Rouge.", bottle_refs: [refOf(ids["Pavillon Rouge"]!)] },
  });
  await page.goto("/sommelier");
  await ask(page, `What should I open? ${m}`);
  await expect(log(page).getByText("Open the Pavillon Rouge.")).toBeVisible();

  await page.reload();
  // From the history now: its moment is on it, and the model was asked once, when the question was.
  await expect(log(page).getByTestId("answered-at")).toContainText("Answer from");
  expect((await modelCalls(m)).length).toBe(1);
  // The card leads to the wine's own page, which reads the cellar as it is today.
  const card = log(page).getByRole("article").first();
  await card.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/(wines|cellar|bottles)\//);
  expect((await modelCalls(m)).length).toBe(1);
});
