import fs from "node:fs";
import { expect, test, type Locator, type Page, type Request } from "@playwright/test";
import { apiClient, arrive, audit, INTERACTIVE_URL, sql } from "./helpers";
import {
  ask,
  DEFAULT_URL,
  DUTCH,
  expectNoSidewaysScroll,
  furnish,
  marker,
  modelCalls,
  program,
  refOf,
  setLocale,
} from "./sommelier-v1plus";

/**
 * SOMMELIER INTERACTIVE UX 1.0, THE WHOLE JOURNEY AND THE SWEEP (PR D; blueprint §4.5, §5 and the common rules of
 * §4). On the server with the switch `sommelier_interactive` on:
 *
 *  - the journey: a pairing question, a card opened, how to serve it, "Heb ik genoeg?", the people changed and set
 *    back, "Waarom deze wijn?" (one ordinary question: one request, one model call, naming the wine), a stock
 *    follow-up that still counts that wine, a reload with the kept answers intact, the wine's page and `?where=1`.
 *    Every app request and every fake-model call is counted: none for anything local;
 *  - motion: with reduced motion an opened panel is whole and opaque in the very first frame; opening pushes only the
 *    answer's own content down (the earlier turns and the question field do not move); a kept conversation does not
 *    play its entrance again;
 *  - the sweep: axe collapsed, open and with the planner, on a phone (390, 360 and 320 wide) and the desktop; the
 *    keyboard alone; a visible focus; one announcement per change; light and dark; Dutch and English; nothing
 *    wider than the screen;
 *  - kept answers without the part, or with one that does not hold, are drawn as today; with the switch off nothing
 *    of this is drawn.
 */

test.use({ baseURL: INTERACTIVE_URL });

const OUT = "test-results/shots/d";
const write = (name: string, value: unknown) => {
  console.log(`[${name} ${test.info().project.name}] ${JSON.stringify(value)}`);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(
    `${OUT}/${name}-${test.info().project.name}.json`,
    JSON.stringify(value, null, 2),
  );
};

/**
 * Every request to the app's own API from now on. The product event an answer sends (`POST /api/v1/events`, once per
 * answer, as for every typed question) is counted apart, so each step's own requests can be compared exactly; a
 * local step makes neither.
 */
function watchApi(page: Page) {
  const seen: string[] = [];
  let events = 0;
  const listen = (r: Request) => {
    const url = new URL(r.url());
    if (!url.pathname.startsWith("/api/")) return;
    if (url.pathname === "/api/v1/events") events++;
    else seen.push(`${r.method()} ${url.pathname}`);
  };
  page.on("request", listen);
  return {
    seen,
    since: (from: number) => seen.slice(from),
    events: () => events,
    stop: () => page.off("request", listen),
  };
}

const header = (card: Locator) => card.getByRole("heading", { level: 3 }).getByRole("button");
const panelOf = async (page: Page, card: Locator) =>
  page.locator(`[id="${await header(card).getAttribute("aria-controls")}"]`);

/** The pairing answer of the (fake) model: the Tignanello first, the Pavillon Rouge second. */
async function pairing(ids: Record<string, string>, text: string) {
  const m = marker();
  await program(m, {
    content: {
      answer: text,
      bottle_refs: [refOf(ids["Tignanello"]!), refOf(ids["Pavillon Rouge"]!)],
      verdict: "match",
      buy: [],
      used_taste: false,
    },
  });
  return m;
}

/**
 * The model's answer to "why this wine?". It is told apart by the question's own words (the action's text, the same
 * for every person with this cellar), so it points at no card: another person's ids would not be theirs.
 */
async function because(question: string, text: string) {
  await program(question, {
    content: { answer: text, bottle_refs: [], verdict: "not_pairing", buy: [], used_taste: false },
  });
}

/** Waits until the page stops moving: its scroll position and height the same over a few frames. */
async function settled(page: Page) {
  let last = "";
  await expect
    .poll(
      async () => {
        const now = await page.evaluate(
          () =>
            new Promise<string>((done) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() =>
                  done(`${Math.round(scrollY)}:${document.documentElement.scrollHeight}`),
                ),
              ),
            ),
        );
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [150] },
    )
    .toBe(true);
}

/** The newest question the model was asked (the chat so far comes before it). */
const lastCall = (calls: Awaited<ReturnType<typeof modelCalls>>) =>
  calls.at(-1)!.user.split("\nQuestion: ").pop()!;

test("the journey: a card, serving, 'Heb ik genoeg?', people and reset, 'Waarom deze wijn?', reload, the wine page", async ({
  page,
  request,
  isMobile,
}) => {
  test.slow();
  const { email } = await arrive(page, "uxjourney");
  const { call } = await apiClient(request, email);
  const ids = await furnish(call);
  await setLocale(email, "nl");
  const why = "Waarom raad je de Antinori Tignanello 2018 aan?";
  await because(why, "Omdat de Tignanello met zijn stevige tannine het lam draagt.");
  const m = await pairing(ids, "Open de Tignanello, of anders de Pavillon Rouge.");
  const counts: Record<string, unknown> = {};
  await page.goto("/sommelier");
  const api = watchApi(page);
  const log = page.getByRole("log", { name: "Gesprek" });

  // 1. A pairing question: one request, one model call.
  let from = api.seen.length;
  await ask(page, `Wat past bij lamsbout? ${m}`, DUTCH);
  await expect(log.getByText("of anders de Pavillon Rouge")).toBeVisible();
  const cards = log.getByTestId("interactive-wine");
  await expect(cards).toHaveCount(2);
  // The answer's product event (one, as for any question) has gone out before anything local is done.
  await expect.poll(() => api.events()).toBe(1);
  counts.ask = {
    api: api.since(from),
    events: api.events(),
    model: (await modelCalls(m)).length,
  };
  expect(api.since(from)).toEqual(["POST /api/v1/sommelier"]);
  expect(await modelCalls(m)).toHaveLength(1);

  // 2. Everything local: open the card, how to serve it (a step ticked), "Heb ik genoeg?", people, reset.
  from = api.seen.length;
  const tignanello = cards.filter({ hasText: "Tignanello" });
  await header(tignanello).click();
  await expect(header(tignanello)).toHaveAttribute("aria-expanded", "true");
  const serving = tignanello.getByTestId("interactive-serving");
  await expect(serving).toBeVisible();
  await expect(serving).toContainText("°C");
  const step = serving.getByTestId("interactive-serving-steps").getByRole("button").first();
  await step.click();
  await expect(step).toHaveAttribute("aria-pressed", "true");
  await expect(tignanello.getByTestId("interactive-window")).toBeVisible();

  const actions = tignanello.getByRole("group", { name: "Verder met deze wijn" });
  const enough = actions.getByRole("button", { name: "Heb ik genoeg?" });
  const whyButton = actions.getByRole("button", { name: "Waarom deze wijn?" });
  await expect(whyButton).toHaveAccessibleDescription(`Stuurt de vraag: ${why}`);
  await expect(enough).toHaveAttribute("aria-expanded", "false");
  const planner = page.locator(`[id="${await enough.getAttribute("aria-controls")}"]`);
  await expect(planner).toBeHidden();
  await enough.click();
  await expect(enough).toHaveAttribute("aria-expanded", "true");
  await expect(planner).toBeVisible();
  // No number was asked: a dinner for four, by the rule of thumb (6 bottles in the cellar).
  await expect(planner.getByTestId("interactive-planner-start")).toBeVisible();
  await expect(planner.getByTestId("interactive-verdict")).toHaveText("Ruim genoeg: 4 over");
  await planner.getByRole("textbox", { name: /^Personen/ }).fill("14");
  await planner.getByRole("textbox", { name: /^Personen/ }).press("Enter");
  await expect(planner.getByTestId("interactive-verdict")).toHaveText("1 fles te weinig");
  await expect(planner.getByTestId("interactive-planner-changed")).toHaveText("Aangepast");
  await planner.getByRole("button", { name: /^Personen.*: Meer$/ }).click();
  await expect(planner.getByRole("slider", { name: /^Personen/ })).toHaveValue("15");
  await planner.getByRole("button", { name: "Herstel" }).click();
  await expect(planner.getByTestId("interactive-verdict")).toHaveText("Ruim genoeg: 4 over");
  await expect(planner.getByTestId("interactive-planner-changed")).toHaveCount(0);
  // Closed again with the same button; opened once more for the rest.
  await enough.click();
  await expect(planner).toBeHidden();
  await enough.click();
  await expect(planner).toBeVisible();
  counts.local = {
    api: api.since(from),
    events: api.events(),
    model: (await modelCalls(m)).length - 1,
  };
  expect(api.since(from)).toEqual([]);
  expect(api.events()).toBe(1);
  expect(await modelCalls(m)).toHaveLength(1);

  // 3. "Waarom deze wijn?": exactly one ordinary question, whose last user message names the wine.
  from = api.seen.length;
  await whyButton.click();
  await expect(log.getByText(why)).toBeVisible();
  await expect(log.getByText("stevige tannine")).toBeVisible();
  const calls = await modelCalls(m);
  await expect.poll(() => api.events()).toBe(2);
  counts.why = { api: api.since(from), events: api.events(), model: calls.length - 1 };
  expect(api.since(from)).toEqual(["POST /api/v1/sommelier"]);
  expect(calls).toHaveLength(2);
  expect(lastCall(calls)).toBe(why);
  expect((await modelCalls(why)).filter((c) => c.user.includes(m))).toHaveLength(1);
  // The newest answer with cards offers it (POLISH-SPRINT item 7): the answer to "why" has none, so the pairing
  // answer still does, and its planner action stays.
  await expect(tignanello.getByTestId("interactive-why")).toHaveCount(1);
  await expect(enough).toBeVisible();

  // 4. PR #181: a stock follow-up still counts the wine asked about, from the app alone (no model call).
  from = api.seen.length;
  await ask(page, "Heb ik genoeg voor 8 personen?", DUTCH);
  await expect(log.getByTestId("interactive-wine")).toHaveCount(3);
  const stockCard = log.getByTestId("interactive-wine").last();
  await expect(stockCard).toHaveAttribute("data-vintage", ids["Tignanello"]!);
  await expect(stockCard.getByTestId("interactive-verdict")).toBeVisible();
  await expect.poll(() => api.events()).toBe(3);
  counts.stock = {
    api: api.since(from),
    events: api.events(),
    model: (await modelCalls(m)).length - 2,
  };
  expect(api.since(from)).toEqual(["POST /api/v1/sommelier"]);
  expect(await modelCalls(m)).toHaveLength(2);

  // 5. A reload: the kept answers as they were, from the kept conversation; no model call.
  from = api.seen.length;
  await page.reload();
  await expect(log.getByText("of anders de Pavillon Rouge")).toBeVisible();
  await expect(log.getByText("stevige tannine")).toBeVisible();
  await expect(log.getByTestId("interactive-wine")).toHaveCount(3);
  await expect(log.getByTestId("interactive-counted").first()).toBeVisible();
  // The stock answer is the newest turn: its planner opens at once with its own number.
  await expect(log.getByTestId("interactive-planner").last()).toBeVisible();
  counts.reload = {
    api: api.since(from),
    events: api.events(),
    model: (await modelCalls(m)).length - 2,
  };
  expect(api.since(from).filter((r) => r.startsWith("POST /api/v1/sommelier"))).toEqual([]);
  expect(await modelCalls(m)).toHaveLength(2);

  // 6. The wine page, and "where is it?" on it (the wine page reads what it shows; no model call).
  from = api.seen.length;
  const first = log.getByTestId("interactive-wine").first();
  await header(first).click();
  await first.getByTestId("interactive-view").click();
  await expect(page).toHaveURL(new RegExp(`/cellar/${ids["Tignanello"]}$`));
  await expect(page.getByRole("heading", { name: /Tignanello/ }).first()).toBeVisible();
  await page.goBack();
  await expect(log.getByTestId("interactive-wine")).toHaveCount(3);
  const again = log.getByTestId("interactive-wine").first();
  // Back on the screen it scrolls to the newest answer and that answer's planner glides open: wait until the page
  // stands still before tapping (a tap in those first frames could land where the link was a moment before).
  await settled(page);
  if ((await header(again).getAttribute("aria-expanded")) === "false") await header(again).click();
  await expect(header(again)).toHaveAttribute("aria-expanded", "true");
  await settled(page);
  await again.getByTestId("interactive-where").click();
  await expect(page).toHaveURL(new RegExp(`/cellar/${ids["Tignanello"]}\\?where=1$`));
  await expect(page.getByTestId("where-sheet")).toBeVisible();
  expect(await modelCalls(m)).toHaveLength(2);
  counts.navigate = { api: api.since(from), model: (await modelCalls(m)).length - 2 };
  counts.modelTotal = (await modelCalls(m)).length;
  counts.isMobile = isMobile;
  api.stop();
  write("journey-counts", counts);
});

test("motion: reduced motion opens in the first frame; opening moves nothing outside the answer; no replayed entrance", async ({
  page,
  request,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
  const { email } = await arrive(page, "uxmotion");
  const { call } = await apiClient(request, email);
  const ids = await furnish(call);
  await setLocale(email, "nl");
  await page.goto("/sommelier");
  const log = page.getByRole("log", { name: "Gesprek" });
  const m1 = await pairing(ids, "Eerst: de Tignanello, of de Pavillon Rouge.");
  await ask(page, `Wat past bij lamsbout? ${m1}`, DUTCH);
  await expect(log.getByText("Eerst: de Tignanello")).toBeVisible();
  const m2 = await pairing(ids, "Dan: weer de Tignanello, of de Pavillon Rouge.");
  await ask(page, `En bij hertenbiefstuk? ${m2}`, DUTCH);
  await expect(log.getByText("Dan: weer de Tignanello")).toBeVisible();
  const cards = log.getByTestId("interactive-wine");
  await expect(cards).toHaveCount(4);
  // Let the entrance settle.
  await page.waitForTimeout(800);

  // Opening a card of the newest answer: the turns before it and the question field stay where they are.
  const turns = log.locator(":scope > ol > li");
  const earlier = turns.nth(1); // the first answer
  const question = turns.nth(2); // the second question
  const composer = page.getByLabel("Je vraag");
  const place = async () => ({
    scrollY: await page.evaluate(() => window.scrollY),
    earlier: (await earlier.boundingBox())!.y,
    question: (await question.boundingBox())!.y,
    composer: (await composer.boundingBox())!.y,
  });
  const newest = cards.nth(2);
  await header(newest).scrollIntoViewIfNeeded();
  const before = await place();
  await header(newest).click();
  await expect(newest.getByTestId("interactive-serving")).toBeVisible();
  await page.waitForTimeout(800); // the glide has ended
  const after = await place();
  const panel = await panelOf(page, newest);
  const grown = (await panel.boundingBox())!.height;
  write("layout-shift", { before, after, grown });
  expect(grown).toBeGreaterThan(200);
  expect(Math.abs(after.scrollY - before.scrollY)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(after.earlier - before.earlier)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(after.question - before.question)).toBeLessThanOrEqual(0.5);
  if (isMobile) expect(Math.abs(after.composer - before.composer)).toBeLessThanOrEqual(0.5);
  // On the desktop the question field follows the conversation (sticky, not fixed): scrolled to the very end, the
  // answer growing below pushes it down to where it docks, 16 px above the window's foot, and no further.
  else {
    const dock = await composer.evaluate(
      (el) => window.innerHeight - 16 - el.closest("form > div")!.getBoundingClientRect().bottom,
    );
    expect(after.composer).toBeGreaterThanOrEqual(before.composer - 0.5);
    expect(Math.abs(dock)).toBeLessThanOrEqual(1);
  }
  await header(newest).click();
  await expect(newest.getByTestId("interactive-serving")).toBeHidden();

  // Reduced motion: open, the panel is whole and opaque in the very first frame after the tap (sampled in the first
  // animation frame, before anything is painted), and shut, hidden at once. No waiting.
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const card of [cards.nth(0), cards.nth(3)]) {
    const button = header(card);
    await button.scrollIntoViewIfNeeded();
    const frame = await button.evaluate(
      (el) =>
        new Promise<Record<string, unknown>>((done) => {
          const panel = document.getElementById(el.getAttribute("aria-controls")!)!;
          (el as HTMLButtonElement).click();
          requestAnimationFrame(() => {
            const style = getComputedStyle(panel);
            done({
              hidden: panel.hidden,
              inert: panel.inert,
              opacity: style.opacity,
              whole: panel.getBoundingClientRect().height >= panel.scrollHeight - 1,
              tall: panel.getBoundingClientRect().height > 100,
            });
          });
        }),
    );
    expect(frame).toEqual({ hidden: false, inert: false, opacity: "1", whole: true, tall: true });
    const shut = await button.evaluate(
      (el) =>
        new Promise<boolean>((done) => {
          const panel = document.getElementById(el.getAttribute("aria-controls")!)!;
          (el as HTMLButtonElement).click();
          requestAnimationFrame(() =>
            done(panel.hidden && getComputedStyle(panel).display === "none"),
          );
        }),
    );
    expect(shut).toBe(true);
  }

  // A reload with reduced motion: the stock-less answers come back closed; one opened is whole at once.
  await page.reload();
  await expect(cards).toHaveCount(4);
  await header(cards.nth(3)).click();
  const reopened = await panelOf(page, cards.nth(3));
  expect(
    await reopened.evaluate((el) => ({
      opacity: getComputedStyle(el).opacity,
      whole: el.getBoundingClientRect().height >= el.scrollHeight - 1,
    })),
  ).toEqual({ opacity: "1", whole: true });
  await page.emulateMedia({ reducedMotion: "no-preference" });

  // A kept conversation is simply there: no answer part plays its entrance again (backlog S2-33).
  await page.reload();
  await expect(cards).toHaveCount(4);
  const playing = await log.evaluate(
    (el) =>
      el
        .getAnimations({ subtree: true })
        .filter((a) => (a as CSSAnimation).animationName === "rise-in").length,
  );
  expect(playing).toBe(0);
  expect(await log.locator(".reveal").count()).toBe(0);
});

/** The sizes the sweep looks at, per project: a phone at 390 (iPhone 13), 360×740 and 320×568; the desktop. */
const SIZES = (mobile: boolean) =>
  mobile
    ? [null, { width: 360, height: 740 }, { width: 320, height: 568 }]
    : [{ width: 1280, height: 800 }];

test("the sweep: axe collapsed, open and with the planner; light and dark; no sideways scroll; at every size", async ({
  page,
  request,
  isMobile,
}) => {
  test.slow();
  const { email } = await arrive(page, "uxsweep");
  const { call } = await apiClient(request, email);
  const ids = await furnish(call);
  await setLocale(email, "nl");
  await page.goto("/sommelier");
  const log = page.getByRole("log", { name: "Gesprek" });
  const m = await pairing(ids, "Open de Tignanello, of anders de Pavillon Rouge.");
  await ask(page, `Wat past bij lamsbout? ${m}`, DUTCH);
  const cards = log.getByTestId("interactive-wine");
  await expect(cards).toHaveCount(2);
  const sizes: Record<string, unknown> = {};
  for (const size of SIZES(isMobile)) {
    if (size) await page.setViewportSize(size);
    const name = size ? `${size.width}x${size.height}` : "iphone13";
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      // Collapsed.
      await audit(page);
      await expectNoSidewaysScroll(page);
      // Open, both cards.
      for (const card of [cards.nth(0), cards.nth(1)]) {
        await header(card).click();
        await expect(header(card)).toHaveAttribute("aria-expanded", "true");
      }
      await page.waitForTimeout(500);
      await audit(page);
      await expectNoSidewaysScroll(page);
      // With the planner.
      const enough = cards.nth(0).getByTestId("interactive-enough");
      await enough.click();
      await expect(cards.nth(0).getByTestId("interactive-planner")).toBeVisible();
      await audit(page);
      await expectNoSidewaysScroll(page);
      // The people slider has a track wide enough to aim at, at every size (Polish Sprint item 1: 76 px at 320 before):
      // at least 140 px, its −, + and field still 44 px; and the keyboard moves it a person at a time.
      const planner = cards.nth(0).getByTestId("interactive-planner");
      const people = planner.getByRole("group", { name: "Personen", exact: true });
      const track = people.getByRole("slider");
      const trackBox = (await track.boundingBox())!;
      expect(trackBox.width, `${name}: the people slider's track`).toBeGreaterThanOrEqual(140);
      for (const control of [
        ...(await people.getByRole("button").all()),
        people.getByRole("textbox"),
      ])
        expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      const before = Number(await track.inputValue());
      await track.focus();
      await page.keyboard.press("ArrowRight");
      await expect(track).toHaveValue(String(before + 1));
      await page.keyboard.press("ArrowLeft");
      await expect(track).toHaveValue(String(before));
      // Every control of the card is at least 44 px high, and its actions wrap instead of scrolling.
      const actions = cards.nth(0).getByTestId("interactive-actions");
      for (const button of await actions.getByRole("button").all())
        expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await actions.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      // The collapsed card's summary is never cramped: the name has room.
      sizes[`${name}-${scheme}`] = {
        name: Math.round(
          (await cards.nth(0).getByTestId("interactive-summary").boundingBox())!.width,
        ),
        peopleTrack: Math.round(trackBox.width),
      };
      await enough.click();
      for (const card of [cards.nth(0), cards.nth(1)]) await header(card).click();
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  write("sweep-sizes", sizes);
});

test("the keyboard alone: Tab order, Enter and Space, arrows on the sliders, Escape traps nothing; a visible focus; one announcement", async ({
  page,
  request,
  isMobile,
}) => {
  test.skip(isMobile, "keyboard walkthrough on the desktop");
  const { email } = await arrive(page, "uxkeys");
  const { call } = await apiClient(request, email);
  const ids = await furnish(call);
  await page.goto("/sommelier");
  const log = page.getByRole("log", { name: "Conversation" });
  const m = await pairing(ids, "Open the Tignanello, or else the Pavillon Rouge.");
  await ask(page, `What goes with roast lamb? ${m}`);
  const cards = log.getByTestId("interactive-wine");
  await expect(cards).toHaveCount(2);
  const card = cards.nth(0);
  const focused = () =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      return {
        testId: el.dataset.testid ?? el.closest("[data-testid]")?.getAttribute("data-testid") ?? "",
        name: el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 40) ?? "",
        outline: getComputedStyle(el).outlineStyle,
      };
    });

  // To the card's button, by Tab alone from the start of the answer; Enter opens it, Space closes it.
  // (Reached by the keyboard, so the browser shows the focus as it does for a keyboard user.)
  await header(card).focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(header(card)).toBeFocused();
  expect((await focused()).outline).not.toBe("none");
  await page.keyboard.press("Enter");
  await expect(header(card)).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Space");
  await expect(header(card)).toHaveAttribute("aria-expanded", "false");
  // Shut, nothing inside it is in the Tab order: the next stop is the card's own "take this bottle".
  await page.keyboard.press("Tab");
  expect((await focused()).testId).toBe("interactive-take");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(header(card)).toHaveAttribute("aria-expanded", "true");

  // Open, Tab walks through it in reading order and reaches both actions.
  const stops: string[] = [];
  for (let n = 0; n < 30; n++) {
    await page.keyboard.press("Tab");
    const at = await focused();
    stops.push(at.testId || at.name);
    expect(at.outline, `focus visible on ${at.testId || at.name}`).not.toBe("none");
    if (at.testId === "interactive-why") break;
  }
  const enoughAt = stops.indexOf("interactive-enough");
  expect(enoughAt).toBeGreaterThan(-1);
  expect(stops.at(-1)).toBe("interactive-why");
  // In reading order: the serving steps (three, each a button), then the two actions.
  expect(stops, stops.join(" › ")).toEqual([
    "interactive-serving-steps",
    "interactive-serving-steps",
    "interactive-serving-steps",
    "interactive-enough",
    "interactive-why",
  ]);

  // "Do I have enough?" by Enter; the people slider by arrow keys; one announcement for a burst of changes.
  await card.getByTestId("interactive-enough").focus();
  await page.keyboard.press("Enter");
  const planner = card.getByTestId("interactive-planner");
  await expect(planner).toBeVisible();
  await page.evaluate(() => {
    const said: string[] = [];
    (window as unknown as { said: string[] }).said = said;
    for (const status of document.querySelectorAll('[data-testid="interactive-status"]'))
      new MutationObserver(() => said.push(status.textContent ?? "")).observe(status, {
        childList: true,
        characterData: true,
        subtree: true,
      });
  });
  const slider = planner.getByRole("slider", { name: /^People/ });
  await slider.focus();
  for (let n = 0; n < 10; n++) await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveValue("14");
  await expect(planner.getByTestId("interactive-verdict")).toHaveText("1 bottle short");
  await page.waitForTimeout(1_200);
  const said = await page.evaluate(() => (window as unknown as { said: string[] }).said);
  expect(said).toEqual(["1 bottle short"]);
  // Escape traps nothing: the focus stays where it is, and Tab moves on.
  await page.keyboard.press("Escape");
  await expect(slider).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(slider).not.toBeFocused();
  await audit(page);
});

test("kept answers: without the part as today, with a part that does not hold without it; English; the switch off draws nothing", async ({
  page,
  request,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 568 });
  const { email } = await arrive(page, "uxkept");
  const { call } = await apiClient(request, email);
  const ids = await furnish(call);
  await page.goto("/sommelier");
  const log = page.getByRole("log", { name: "Conversation" });
  const m1 = await pairing(ids, "First: the Tignanello, or the Pavillon Rouge.");
  await ask(page, `What goes with roast lamb? ${m1}`);
  await expect(log.getByText("First: the Tignanello")).toBeVisible();
  const m2 = await pairing(ids, "Then: the Tignanello again, or the Pavillon Rouge.");
  await ask(page, `And with venison? ${m2}`);
  await expect(log.getByTestId("interactive-wine")).toHaveCount(4);
  // English: the actions in English, and the "why" question names the wine.
  const why = log.getByTestId("interactive-wine").nth(2).getByTestId("interactive-why");
  await expect(why).toHaveText("Why this wine?");
  await expect(why).toHaveAccessibleDescription(
    "Sends the question: Why do you recommend the Antinori Tignanello 2018?",
  );
  await expectNoSidewaysScroll(page);

  // The first kept answer loses its part (an answer from before the sprint); the second gets one that does not hold.
  const kept = (order: "asc" | "desc", change: string) =>
    sql(
      `update public.sommelier_messages set answer = ${change}
       where id = (select m.id from public.sommelier_messages m
         where m.user_id = (select id from auth.users where email = $1) and m.role = 'assistant'
         order by m.seq ${order} limit 1)`,
      [email],
    );
  await kept("asc", "answer - 'interactive'");
  await kept("desc", `jsonb_set(answer, '{interactive,v}', '2'::jsonb)`);
  await page.reload();
  await expect(log.getByText("First: the Tignanello")).toBeVisible();
  await expect(log.getByText("Then: the Tignanello again")).toBeVisible();
  // Both drawn as today: today's cards, with their way to the wine, and nothing interactive.
  await expect(log.locator('[data-testid^="interactive-"]')).toHaveCount(0);
  await expect(log.getByRole("link", { name: /Tignanello/ })).toHaveCount(2);
  await expectNoSidewaysScroll(page);

  // The switch off (the default server): the same kind of answer, with nothing of the interactive drawing.
  await page.goto(`${DEFAULT_URL}/sommelier`);
  const m3 = await pairing(ids, "Off: the Tignanello, or the Pavillon Rouge.");
  await ask(page, `And with duck? ${m3}`);
  await expect(log.getByText("Off: the Tignanello")).toBeVisible();
  await expect(page.locator('[data-testid^="interactive-"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Why this wine?" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Do I have enough?" })).toHaveCount(0);
});
