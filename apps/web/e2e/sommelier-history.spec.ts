import { expect, test, type Page } from "@playwright/test";
import { apiClient, arrive, audit, CONVERSATIONS_URL } from "./helpers";
import { furnish, marker, modelCalls, program } from "./sommelier-v1plus";

/**
 * THE SOMMELIER'S HISTORY ON SCREEN (Sommelier Premium, PR C), with the switch `sommelier_conversations` on (server
 * 3106): several conversations, the panel on a desktop and the sheet on a phone, search, rename, pin, delete, the
 * address that names the open conversation, and the one thing that must never happen: an answer in a conversation
 * it was not asked in. The fake model answers; nothing here costs a model call that is not counted.
 */

test.use({ baseURL: CONVERSATIONS_URL });

const shot = (name: string) => `test-results/shots/${name}-${test.info().project.name}.png`;
const phone = () => test.info().project.name === "phone";

async function answerFor(text: string, delayMs?: number) {
  const m = marker();
  await program(m, {
    content: { answer: text, bottle_refs: [], verdict: "none", buy: [] },
    ...(delayMs ? { delayMs } : {}),
  });
  return m;
}
/** The fake model's calls whose newest question carries the marker. */
const asked = async (m: string) =>
  (await modelCalls(m)).filter((c) => (c.user.split("Question: ").pop() ?? "").includes(m)).length;

const ask = async (page: Page, text: string) => {
  await page.getByLabel("Your question").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
};
const log = (page: Page) => page.getByRole("log", { name: "Conversation" });
/** The history: beside the chat on a desktop; on a phone it is opened first. */
async function history(page: Page) {
  // On a phone the desktop's panel is in the page too, not shown.
  const panel = page.getByTestId("sommelier-history").filter({ visible: true });
  if (phone() && !(await panel.isVisible()))
    await page.getByRole("button", { name: "Open conversations" }).click();
  await expect(panel).toBeVisible();
  return panel;
}
const closeHistory = async (page: Page) => {
  if (!phone()) return;
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  // The sheet leaves in a moment; until then the page under it takes no typing.
  await expect(page.getByRole("dialog")).toHaveCount(0);
};
const startNew = async (page: Page) => {
  if (phone()) await page.getByTestId("history-new-top").click();
  else await page.getByTestId("history-new").click();
  // The new conversation is there when its question box has the cursor.
  await expect(page.getByLabel("Your question")).toBeFocused();
  await expect(page.getByLabel("Your question")).toHaveValue("");
};
const row = (panel: ReturnType<Page["getByTestId"]>, title: string | RegExp) =>
  panel.getByTestId("history-row").filter({ hasText: title });

async function person(page: Page, request: Parameters<typeof apiClient>[0], label: string) {
  const { email } = await arrive(page, label);
  await furnish((await apiClient(request, email)).call);
  return email;
}

test("conversations are kept side by side: new, resumed, reloaded, renamed, pinned, searched, deleted", async ({
  page,
  request,
}) => {
  await person(page, request, "histui");
  await page.goto("/sommelier");

  // Nothing yet: the history says so, and says who can see it and for how long.
  let panel = await history(page);
  await expect(panel.getByTestId("history-empty")).toBeVisible();
  await expect(panel.getByTestId("history-retention")).toContainText("Only you can see");
  await expect(panel.getByTestId("history-retention")).toContainText("7 days");
  await closeHistory(page);

  // A first question makes a conversation; the address names it.
  const m1 = await answerFor("Open the Pavillon Rouge with the lamb.");
  await ask(page, `What goes with roast lamb? ${m1}`);
  await expect(log(page).getByText("Open the Pavillon Rouge with the lamb.")).toBeVisible();
  await expect(page).toHaveURL(/\/sommelier\?c=[0-9a-f-]{36}$/);
  const first = new URL(page.url()).searchParams.get("c")!;

  // A new conversation leaves the first one where it is.
  await startNew(page);
  await expect(page).toHaveURL(/\/sommelier$/);
  await expect(log(page).getByText("Open the Pavillon Rouge with the lamb.")).toHaveCount(0);
  await expect(page.getByLabel("Your question")).toBeFocused();
  const m2 = await answerFor("Champagne, well chilled.");
  await ask(page, `And for an aperitif? ${m2}`);
  await expect(log(page).getByText("Champagne, well chilled.")).toBeVisible();
  const second = new URL(page.url()).searchParams.get("c")!;
  expect(second).not.toBe(first);

  // Both are in the history, the one asked in last first, the open one marked.
  panel = await history(page);
  await expect(panel.getByTestId("history-row")).toHaveCount(2);
  await expect(panel.getByTestId("history-row").first()).toContainText("And for an aperitif?");
  await expect(
    row(panel, /aperitif/)
      .getByRole("button")
      .first(),
  ).toHaveAttribute("aria-current", "true");
  await page.screenshot({ path: shot("history-two") });
  expect(await audit(page)).toEqual([]);

  // Opening the first again shows it as it was, without asking the model.
  await row(panel, /roast lamb/)
    .getByRole("button")
    .first()
    .click();
  await expect(log(page).getByText("Open the Pavillon Rouge with the lamb.")).toBeVisible();
  await expect(log(page).getByText("Champagne, well chilled.")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`c=${first}$`));
  await expect(page.getByTestId("conversation-title")).toContainText("What goes with roast lamb?");

  // A follow-up continues it: the model hears this conversation only.
  const m3 = await answerFor("A Comté after it.");
  await ask(page, `Which cheese after it? ${m3}`);
  await expect(log(page).getByText("A Comté after it.")).toBeVisible();
  const heard = (await modelCalls(m3)).map((c) => c.user).join("\n");
  expect(heard).toContain("roast lamb");
  expect(heard).not.toContain("aperitif");
  expect(heard).not.toContain("well chilled");

  // A reload opens the same conversation, whole, from the server; still one model call per question.
  await page.reload();
  await expect(log(page).getByText("Open the Pavillon Rouge with the lamb.")).toBeVisible();
  await expect(log(page).getByText("A Comté after it.")).toBeVisible();
  await expect(log(page).getByText("Champagne, well chilled.")).toHaveCount(0);
  for (const m of [m1, m2, m3]) expect(await asked(m), m).toBe(1);

  // Rename (the title is the person's from then on) and pin (it goes on top, under its own heading).
  panel = await history(page);
  await row(panel, /aperitif/)
    .getByRole("button", { name: /^Actions for/ })
    .click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const field = panel.getByLabel("Name of the conversation");
  await expect(field).toBeFocused();
  await field.fill("Aperitif ideas");
  await field.press("Enter");
  await expect(row(panel, "Aperitif ideas")).toHaveCount(1);
  await row(panel, "Aperitif ideas")
    .getByRole("button", { name: /^Actions for/ })
    .click();
  await page.getByRole("menuitem", { name: "Pin" }).click();
  await expect(panel.getByRole("heading", { name: "Pinned" })).toBeVisible();
  await expect(panel.getByTestId("history-row").first()).toContainText("Aperitif ideas");
  await page.screenshot({ path: shot("history-pinned") });

  // Search: in a title and in an answer's words; the words found are shown.
  const search = panel.getByRole("searchbox", { name: "Search your conversations" });
  await search.fill("comté");
  const results = panel.getByTestId("history-results");
  await expect(results.getByTestId("history-row")).toHaveCount(1);
  await expect(results.locator("mark")).toHaveText("Comté");
  await page.screenshot({ path: shot("history-search") });
  await search.fill("zzzz-nothing");
  await expect(results).toContainText("Nothing found for");
  await search.fill("x");
  await expect(results).toContainText("Type at least two characters.");
  await search.fill("");
  await expect(panel.getByTestId("history-row")).toHaveCount(2);

  // Delete the open one, after saying so: it is gone and a new conversation is open.
  await row(panel, /roast lamb/)
    .getByRole("button", { name: /^Actions for/ })
    .click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const confirm = page.getByRole("dialog", { name: "Delete this conversation?" });
  await expect(confirm).toContainText("deleted for good");
  await confirm.getByRole("button", { name: "Delete conversation" }).click();
  await expect(panel.getByTestId("history-row")).toHaveCount(1);
  // On a phone the confirmation was a sheet over the history's sheet (ui/sheet.tsx): closing it left that one open,
  // and the page under it still does not scroll.
  if (phone()) {
    await expect(confirm).toHaveCount(0);
    await expect(panel).toBeVisible();
    await expect(page.locator("html")).toHaveClass(/overflow-hidden/);
  }
  await expect(page).toHaveURL(/\/sommelier$/);
  await expect(log(page).getByText("A Comté after it.")).toHaveCount(0);

  // The renamed, pinned one is still there after a reload (it is the server's, not this screen's).
  await page.reload();
  panel = await history(page);
  await expect(panel.getByTestId("history-row")).toHaveCount(1);
  await expect(panel.getByTestId("history-row").first()).toContainText("Aperitif ideas");

  // Delete all, only after saying so.
  await panel.getByTestId("history-delete-all").click();
  const all = page.getByRole("dialog", { name: "Delete all conversations?" });
  await expect(all).toContainText("cannot be undone");
  await all.getByRole("button", { name: "Delete everything" }).click();
  await expect(panel.getByTestId("history-empty")).toBeVisible();

  // None of it (list, open, search, rename, pin, delete) asked the model anything more.
  for (const m of [m1, m2, m3]) expect(await asked(m), m).toBe(1);
});

test("an answer goes to the conversation of its question, also when another one is opened meanwhile", async ({
  page,
  request,
}) => {
  await person(page, request, "histswitch");
  await page.goto("/sommelier");
  const m1 = await answerFor("The Tignanello.");
  await ask(page, `First conversation ${m1}`);
  await expect(log(page).getByText("The Tignanello.")).toBeVisible();
  const first = new URL(page.url()).searchParams.get("c")!;

  // A slow question in a new conversation; while it is on its way the first one is opened again.
  await startNew(page);
  const slow = await answerFor("A late answer about dessert.", 2500);
  await ask(page, `Second conversation ${slow}`);
  await expect(log(page).getByRole("status")).toBeVisible();
  let panel = await history(page);
  await row(panel, /First conversation/)
    .getByRole("button")
    .first()
    .click();
  await expect(log(page).getByText("The Tignanello.")).toBeVisible();
  // Here nothing is waiting, and the question box says why it cannot send yet.
  await expect(page.getByTestId("busy-elsewhere")).toBeVisible();
  await page.getByLabel("Your question").fill("Not yet");
  await expect(page.getByRole("button", { name: "Send" })).toBeDisabled();

  // The answer arrives: not here.
  await expect(page.getByTestId("busy-elsewhere")).toHaveCount(0, { timeout: 15_000 });
  await expect(log(page).getByText("A late answer about dessert.")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`c=${first}$`));
  await expect(log(page).getByText(/Second conversation/)).toHaveCount(0);

  // It is in its own conversation, which the history now lists first.
  panel = await history(page);
  await expect(panel.getByTestId("history-row")).toHaveCount(2);
  await row(panel, /Second conversation/)
    .getByRole("button")
    .first()
    .click();
  await expect(log(page).getByText("A late answer about dessert.")).toBeVisible();
  await expect(log(page).getByText("The Tignanello.")).toHaveCount(0);
  expect(await asked(slow)).toBe(1);
  // And on the server the same: a reload shows each with its own words.
  await page.reload();
  await expect(log(page).getByText("A late answer about dessert.")).toBeVisible();
  await expect(log(page).getByText("The Tignanello.")).toHaveCount(0);
});

test("an id that is not your own conversation shows nothing of it", async ({ page, request }) => {
  await person(page, request, "histguess");
  await page.goto("/sommelier?c=0b0f6f4e-52f1-4c5e-9a55-0c8b8a1f3c11");
  await expect(page.getByTestId("conversation-unreadable")).toContainText(
    "This conversation no longer exists.",
  );
  await expect(page.getByRole("button", { name: "Send" })).toBeDisabled();
  await page
    .getByTestId("conversation-unreadable")
    .getByRole("button", { name: "New conversation" })
    .click();
  await expect(page).toHaveURL(/\/sommelier$/);
  await expect(page.getByTestId("example-questions")).toBeVisible();
  // Something that is no id at all is simply a new conversation.
  await page.goto("/sommelier?c=../../etc");
  await expect(page.getByTestId("example-questions")).toBeVisible();
});

test("the history by keyboard, and the panel that closes", async ({ page, request }) => {
  test.skip(phone(), "a desktop's panel and keyboard");
  await person(page, request, "histkeys");
  await page.goto("/sommelier");
  for (const n of ["Alpha", "Beta", "Gamma"]) {
    const m = await answerFor(`Answer ${n}.`);
    await ask(page, `${n} question ${m}`);
    await expect(log(page).getByText(`Answer ${n}.`)).toBeVisible();
    await startNew(page);
  }
  const panel = await history(page);
  const rows = panel.locator("[data-history-row]");
  await expect(rows).toHaveCount(3);

  // From the search box Arrow Down enters the list; arrows, Home and End move; Enter opens.
  await panel.getByRole("searchbox").focus();
  await page.keyboard.press("ArrowDown");
  await expect(rows.nth(0)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press("End");
  await expect(rows.nth(2)).toBeFocused();
  await page.keyboard.press("Home");
  await expect(rows.nth(0)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(log(page).getByText("Answer Beta.")).toBeVisible();

  // F2 renames; Escape leaves the name as it was and gives the row its focus back.
  await rows.nth(1).focus();
  await page.keyboard.press("F2");
  const field = panel.getByLabel("Name of the conversation");
  await field.fill("Thrown away");
  await page.keyboard.press("Escape");
  await expect(panel.getByText("Thrown away")).toHaveCount(0);
  await expect(rows.nth(1)).toBeFocused();

  // The panel closes and opens, remembered on this device; the chat keeps its place.
  await page.getByRole("button", { name: "Hide conversations" }).click();
  await expect(panel).toBeHidden();
  await page.reload();
  await expect(page.getByTestId("sommelier-history")).toHaveCount(0);
  await expect(log(page).getByText("Answer Beta.")).toBeVisible();
  await page.getByRole("button", { name: "Show conversations" }).click();
  await expect(page.getByTestId("sommelier-history")).toBeVisible();
});
