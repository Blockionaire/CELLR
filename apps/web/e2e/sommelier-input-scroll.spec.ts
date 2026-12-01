import { expect, test, type Locator, type Page } from "@playwright/test";
import { apiClient, arrive, FEATURES_URL } from "./helpers";
import {
  ask,
  DUTCH,
  expectNoSidewaysScroll,
  furnish,
  marker,
  program,
  refOf,
  setLocale,
} from "./sommelier-v1plus";

/**
 * The sommelier's question box and the conversation's scrolling, on the narrowest phone we design for (360 px) and on
 * a desktop: the box grows with a long question to about four lines and then scrolls, with the send button in view;
 * a new answer taller than the screen is shown from its top, and a person who scrolled up to read stays where they
 * are; a long wait gets a second, calmer line, which goes with the answer or the error.
 */

test.use({ deviceScaleFactor: 1 });

const SHOTS = process.env.UX_SWEEP_SHOTS || "test-results/shots/input-scroll";
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png` });

/** The narrowest phone: 360 px wide. */
const narrow = async (page: Page, isMobile: boolean) => {
  if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
};

const logOf = (page: Page, name = "Conversation") => page.getByRole("log", { name });
/** The newest turn of the conversation (its own list items, not those of the cards inside it). */
const lastTurn = (log: Locator) => log.locator(":scope > ol > li").last();
const height = (box: Locator) => box.evaluate((el) => el.getBoundingClientRect().height);
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

test.describe("the question box", () => {
  test("grows with a long question to about four lines, then scrolls; the send button stays in view", async ({
    page,
    request,
    isMobile,
  }) => {
    await narrow(page, isMobile);
    const { email } = await arrive(page, "boxgrow");
    await furnish((await apiClient(request, email)).call);
    await page.goto("/sommelier");
    const box = page.getByLabel("Your question");
    const send = page.getByRole("button", { name: "Send" });
    await expect(page.getByTestId("boot-splash")).toBeHidden();
    await expect(box).toBeVisible();

    const single = await height(box);
    await box.fill("A short question");
    expect(await height(box)).toBe(single);

    // Three lines: the box is taller, and still shows all of it.
    await box.fill("What goes with roast lamb?\nWe are eight.\nNothing too heavy, please.");
    const three = await height(box);
    expect(three).toBeGreaterThan(single + 30);
    expect(await box.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);

    // Ten lines: about four show (24 px each, and the padding), the rest scroll inside the box.
    await box.fill(
      Array.from({ length: 10 }, (_, i) => `Line ${i + 1} of a long question`).join("\n"),
    );
    const most = await height(box);
    expect(most).toBeGreaterThan(three);
    expect(most).toBeLessThanOrEqual(4 * 24 + 20 + 1);
    expect(await box.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
    await expect(box).toBeInViewport({ ratio: 1 });
    await expect(send).toBeInViewport({ ratio: 1 });
    await expect(send).toBeEnabled();
    await expectNoSidewaysScroll(page);
    await shot(page, "box-four-lines");

    // Sent: the box is one line again.
    const m = marker();
    await program(m, { content: { answer: "Gladly.", bottle_refs: [] } });
    await box.fill(`Line one\nline two\nline three ${m}`);
    await send.click();
    await expect(logOf(page).getByText("Gladly.")).toBeVisible();
    await expect(box).toHaveValue("");
    expect(await height(box)).toBe(single);
  });
});

test.describe("a new answer", () => {
  test("taller than the screen, is shown from its top; a reader who scrolled up is not pulled down", async ({
    page,
    request,
    isMobile,
  }) => {
    await narrow(page, isMobile);
    const { email } = await arrive(page, "scrolltop");
    const ids = await furnish((await apiClient(request, email)).call);
    const ref = (name: string) => refOf(ids[name]!);
    await page.goto(`${FEATURES_URL}/sommelier`);
    const log = logOf(page);

    // A first, short answer: question and answer both in view, as before.
    const s = marker();
    await program(s, { content: { answer: "The Riesling, chilled.", bottle_refs: [] } });
    await ask(page, `Something for a summer evening? ${s}`);
    await expect(log.getByText("The Riesling, chilled.")).toBeInViewport();
    await expect(log.getByText(`Something for a summer evening? ${s}`)).toBeInViewport();

    // A menu for eight, with its cards and the guests' bottles: on a phone, taller than the screen.
    const m = marker();
    await program(m, {
      content: {
        answer:
          "From bubbles to a firm red; nothing in your cellar is sweet enough for the fondant.",
        bottle_refs: [ref("Special Cuvée"), ref("Tignanello")],
        verdict: "partial",
        buy: [],
        used_taste: false,
        courses: [
          { course: 1, ref: ref("Special Cuvée"), why: "Bubbles and brine belong together." },
          { course: 2, ref: ref("Tignanello"), why: "Grip for the char of the steak." },
          { course: 3, ref: null, why: null },
        ],
      },
    });
    await ask(
      page,
      `We are 8 for dinner. Oysters to start, then a grilled steak, and for dessert a chocolate fondant. Which wine with each course? ${m}`,
    );
    const answer = lastTurn(log);
    await expect(answer.getByTestId("menu")).toBeVisible();
    await expect(log.getByRole("status")).toHaveCount(0);
    const viewport = page.viewportSize()!;
    if (isMobile)
      expect(await answer.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(
        viewport.height,
      );
    // Its top is in view, near the top of the screen, not scrolled past.
    await expect
      .poll(() => answer.evaluate((el) => el.getBoundingClientRect().top))
      .toBeGreaterThanOrEqual(0);
    const top = await answer.evaluate((el) => el.getBoundingClientRect().top);
    expect(top).toBeLessThan(viewport.height / 2);
    await expect(answer.getByText(/From bubbles to a firm red/)).toBeInViewport();
    await expectNoSidewaysScroll(page);
    await shot(page, "answer-top");

    // The reader scrolls up to the earlier answer; what happens next on the screen leaves them there.
    await page.evaluate(() => window.scrollTo(0, 0));
    const read = await scrollY(page);
    // Rating the answer (the conversation changes, its length does not).
    const useful = answer.getByRole("button", { name: "Useful", exact: true });
    await useful.dispatchEvent("click");
    await expect(useful).toHaveAttribute("aria-pressed", "true");
    // Typing the next question (every key draws the screen again, and the box grows).
    await page.getByLabel("Your question").evaluate((el) => el.focus({ preventScroll: true }));
    await page.keyboard.type("And with the cheese");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("afterwards?");
    await expect(page.getByLabel("Your question")).toHaveValue("And with the cheese\nafterwards?");
    expect(await scrollY(page)).toBe(read);
    await expect(log.getByText("The Riesling, chilled.")).toBeInViewport();
  });
});

test.describe("a long wait", () => {
  const TEXT = {
    en: {
      log: "Conversation",
      thinking: "Thinking…",
      still: "Still working on it…",
      labels: { question: "Your question", send: "Send" },
      retry: "Try again",
    },
    nl: {
      log: "Gesprek",
      thinking: "Aan het nadenken…",
      still: "Nog even bezig…",
      labels: DUTCH,
      retry: "Probeer opnieuw",
    },
  } as const;

  for (const l of ["en", "nl"] as const)
    test(`${l}: after about 8 seconds a second, calmer line, said once; it goes with the error and with the answer`, async ({
      page,
      request,
      isMobile,
    }) => {
      const T = TEXT[l];
      await narrow(page, isMobile);
      await page.clock.install();
      const { email } = await arrive(page, `wait${l}`);
      await furnish((await apiClient(request, email)).call);
      await setLocale(email, l);
      const m = marker();
      await program(m, { content: { answer: "Worth the wait.", bottle_refs: [] } });

      // Each request to the sommelier waits until the test lets it go: failed the first time, answered after.
      let release: (ok: boolean) => void = () => {};
      await page.route("**/api/v1/sommelier", async (route) => {
        const ok = await new Promise<boolean>((resolve) => {
          release = resolve;
        });
        return ok ? route.continue() : route.abort("connectionreset");
      });
      await page.goto("/sommelier");
      const log = logOf(page, T.log);
      const status = log.getByRole("status");
      const still = status.getByTestId("still-working");

      const waitLong = async () => {
        await expect(status).toHaveText(T.thinking);
        await page.clock.fastForward(7000);
        await expect(status).toHaveText(T.thinking);
        await expect(still).toHaveCount(0);
        await page.clock.fastForward(1500);
        // Inside the status (a polite live region), once.
        await expect(still).toHaveText(T.still);
        await expect(page.getByTestId("still-working")).toHaveCount(1);
        await expect(page.getByRole("button", { name: T.labels.send })).toBeInViewport();
        await expectNoSidewaysScroll(page);
      };

      await ask(page, `Something for later? ${m}`, T.labels);
      await waitLong();
      await shot(page, `still-working-${l}`);
      release(false);
      await expect(log.getByRole("alert")).toBeVisible();
      await expect(status).toHaveCount(0);
      await expect(page.getByTestId("still-working")).toHaveCount(0);

      await log.getByRole("button", { name: T.retry }).click();
      await waitLong();
      release(true);
      await expect(log.getByText("Worth the wait.")).toBeVisible();
      await expect(status).toHaveCount(0);
      await expect(page.getByTestId("still-working")).toHaveCount(0);

      // A quick answer never shows the second line.
      const q = marker();
      await program(q, { content: { answer: "At once.", bottle_refs: [] } });
      await page.unroute("**/api/v1/sommelier");
      await ask(page, `Quickly? ${q}`, T.labels);
      await expect(log.getByText("At once.")).toBeVisible();
      await expect(page.getByTestId("still-working")).toHaveCount(0);
    });
});
