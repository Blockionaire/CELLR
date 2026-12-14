import { expect, test, type Page } from "@playwright/test";
import { apiClient, arrive, audit, CONVERSATIONS_URL, PREVIEW_URL } from "./helpers";
import { expectNoSidewaysScroll, furnish, marker, program, refOf } from "./sommelier-v1plus";

/**
 * CELLR SOMMELIER, REDRAWN (Sommelier Premium, PR D), with the switch `sommelier_conversations` on (server 3106):
 * the name, the start screen, the question box that stays where it is, answers as editorial type, and the moment an
 * answer from the history was given. What the switch leaves alone (the screen of before) is held by the specs that
 * run on the default server.
 */

test.use({ baseURL: CONVERSATIONS_URL });

const shot = (name: string) => `test-results/shots/${name}-${test.info().project.name}.png`;
const phone = () => test.info().project.name === "phone";
const log = (page: Page) => page.getByRole("log", { name: "Conversation with CELLR Sommelier" });
const box = (page: Page) => page.getByLabel("Your question");
const ask = async (page: Page, text: string) => {
  await box(page).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
};

test("the start screen greets, suggests from the cellar and begins a conversation", async ({
  page,
  request,
}) => {
  const { email } = await arrive(page, "premstart");
  await furnish((await apiClient(request, email)).call);
  await page.goto("/sommelier");

  await expect(page).toHaveTitle(/CELLR Sommelier/);
  await expect(page.getByRole("heading", { level: 1, name: "CELLR Sommelier" })).toBeVisible();
  const start = page.getByTestId("sommelier-start");
  await expect(start.getByText(/^Good (morning|afternoon|evening), Joost$/)).toBeVisible();
  await expect(start.getByRole("button", { name: /Open tonight/ })).toBeVisible();
  await expect(start.getByRole("button", { name: /At its best now/ })).toBeVisible();
  await expectNoSidewaysScroll(page);
  // The cards have arrived (they rise in one after the other; half-arrived they are half-transparent).
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState === "finished"),
  );
  expect(await audit(page)).toEqual([]);
  await page.screenshot({ path: shot("premium-start"), fullPage: true });

  // "Wine with dinner" starts the question and leaves the rest to the person.
  await start.getByTestId("start-pairing").click();
  await expect(box(page)).toBeFocused();
  await expect(box(page)).toHaveValue("Which wine goes with ");

  // A card asks its question at once: the fake model's default answer comes back under the sommelier's name.
  await box(page).fill("");
  await start.getByRole("button", { name: /Open tonight/ }).click();
  await expect(log(page).getByText("What should I open tonight?")).toBeVisible();
  await expect(start).toHaveCount(0);
  await expect(log(page).getByText("CELLR Sommelier").first()).toBeVisible();

  // Back on a new conversation, the one just had is offered to pick up again.
  await page.getByTestId(phone() ? "history-new-top" : "history-new").click();
  const recent = page.getByTestId("start-recent");
  await expect(recent.getByRole("button", { name: /What should I open tonight\?/ })).toBeVisible();
  await recent.getByRole("button").first().click();
  await expect(log(page).getByText("What should I open tonight?")).toBeVisible();
});

test("the question box does not move when a card opens, and an answer from the history says when it was given", async ({
  page,
  request,
}) => {
  const { email } = await arrive(page, "premdock");
  const ids = await furnish((await apiClient(request, email)).call);
  const m = marker();
  await program(m, {
    content: {
      answer: "Open the Pavillon Rouge tonight.",
      bottle_refs: [refOf(ids["Pavillon Rouge"]!)],
    },
  });
  await page.goto("/sommelier");
  await ask(page, `What should I open? ${m}`);
  await expect(log(page).getByText("Open the Pavillon Rouge tonight.")).toBeVisible();

  const top = async () => Math.round((await box(page).boundingBox())!.y);
  const measure = async (width: number, height: number) => {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const before = await top();
    // Everything in the answer that opens: the card, and what it offers once open.
    const card = log(page).getByRole("article").first();
    const opener = card.getByRole("button", { expanded: false }).first();
    await opener.click();
    await expect(card.getByRole("button", { expanded: true }).first()).toBeVisible();
    await page.waitForTimeout(600); // the glide has ended
    const open = await top();
    await card.getByRole("button", { expanded: true }).first().click();
    // Closed is when the panel is gone (its glide has a tail), not a number of milliseconds later.
    await expect(card.locator("[inert]").first()).toBeHidden();
    const closed = await top();
    test.info().annotations.push({
      type: "composer",
      description: `${width}x${height}: before ${before}px, card open ${open}px, closed ${closed}px`,
    });
    expect(open - before, `${width}x${height} open`).toBe(0);
    expect(closed - before, `${width}x${height} closed`).toBe(0);
  };
  if (phone()) for (const w of [320, 375, 390, 430]) await measure(w, 780);
  else
    for (const [w, h] of [
      [1280, 800],
      [1440, 900],
    ] as const)
      await measure(w, h);

  // After a reload the answer is one of the history: it carries its moment.
  await page.reload();
  await expect(log(page).getByText("Open the Pavillon Rouge tonight.")).toBeVisible();
  await expect(log(page).getByTestId("answered-at")).toContainText("Answer from");
  await expectNoSidewaysScroll(page);
  expect(await audit(page)).toEqual([]);
  await page.screenshot({ path: shot("premium-conversation") });
});

test("in forced colours (Windows High Contrast) the drinking window's 'now' mark is still drawn (issue 224)", async ({
  page,
}) => {
  test.skip(phone(), "one browser is enough: the rule is the style sheet's");
  await page.emulateMedia({ forcedColors: "active" });
  // The chart kit's drinking window stands in /design, open on the server that calls itself a preview.
  await page.goto(`${PREVIEW_URL}/design`);
  const mark = page.getByTestId("drink-window-now").first();
  await mark.scrollIntoViewIfNeeded();
  const at = (await mark.boundingBox())!;
  // The top of the mark stands above the track: there it is the mark against the page, or nothing at all.
  const clip = { x: Math.floor(at.x), y: Math.floor(at.y), width: 2, height: 3 };
  const drawn = await page.screenshot({ clip });
  const beside = await page.screenshot({ clip: { ...clip, x: clip.x + 8 } });
  expect(drawn.equals(beside), "the mark has the page's own colour: it is not drawn").toBe(false);
  // And the check itself sees the difference: without the rule the mark is the page's colour, as it was.
  await mark.evaluate((el) => el.classList.remove("forced-colors:bg-[CanvasText]"));
  expect((await page.screenshot({ clip })).equals(beside), "without the rule").toBe(true);
});
