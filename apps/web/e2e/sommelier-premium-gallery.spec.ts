import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import {
  apiClient,
  arrive,
  CONVERSATIONS_URL,
  INTERACTIVE_URL,
  sessionToken,
  sql,
} from "./helpers";
import { askAt, furnish, program, refOf, setLocale } from "./sommelier-v1plus";

/**
 * Not a test: the camera of Sommelier Premium (docs/sprints/sommelier-premium/ACCEPTANCE.md §4). It draws the
 * screen of before (the production profile, server 3105) and the new one (switch `sommelier_conversations`, server
 * 3106) at 320, 375, 390, 430, 768, 1280 and 1440 px, in Dutch and English, in Maison and Noir, and films the
 * motion. Synthetic data and the fake model only. The pictures are not kept in the repository.
 *
 *   SOMMELIER_GALLERY=1 GALLERY_OUT=/some/dir pnpm exec playwright test sommelier-premium-gallery --project=desktop --workers=1 --trace off
 */
test.skip(!process.env.SOMMELIER_GALLERY, "only when asked for (SOMMELIER_GALLERY=1)");
test.describe.configure({ mode: "serial" });

const OUT = process.env.GALLERY_OUT ?? "test-results/sommelier-premium-gallery";
const WIDTHS = [320, 375, 390, 430, 768, 1280, 1440] as const;
const heightOf = (w: number) => (w >= 1280 ? (w === 1280 ? 800 : 900) : w === 768 ? 1024 : 844);
const THEMES = { maison: "light", noir: "dark" } as const;
type Locale = "en" | "nl";

const WORDS = {
  en: {
    lamb: "What should I open with roast lamb tonight?",
    lambAnswer:
      "Open the Pavillon Rouge 2015. It is in its drinking window, and its cedar and blackcurrant carry roast lamb well. Decant it for half an hour and serve it just under room temperature.",
    cheese: "And which cheese afterwards?",
    cheeseAnswer:
      "A Comté of eighteen months or older. Its nutty depth sits well beside what is left of the Pavillon Rouge.",
    best: "Which bottles are at their best this year?",
    bestAnswer:
      "Two stand out. The Tignanello 2018 has just opened up, and the Riesling Schlossberg 2020 is at its freshest now.",
    fish: "A white for grilled fish on Saturday?",
    fishAnswer:
      "The Riesling Schlossberg 2020: dry, mineral and bright enough for grilled fish with lemon.",
    dinner: "Plan the wines for a dinner for six",
    dinnerAnswer:
      "Start with the Bollinger, pour the Riesling with the first course and keep the Tignanello for the main.",
    more: [
      ["What do we start with?", "The Bollinger Special Cuvée, well chilled, as people arrive."],
      [
        "And with the main course?",
        "The Tignanello 2018. You have six bottles, so two for the table leaves plenty.",
      ],
      [
        "How cold should the champagne be?",
        "Around 8 °C: two hours in the fridge, or twenty minutes in ice and water.",
      ],
      ["When do I decant the red?", "An hour before the main course is served."],
      [
        "What if two guests prefer white?",
        "Keep the Riesling going. With one bottle, pour it for those two only.",
      ],
    ],
    tonight: "What should I open tonight?",
    tonightAnswer: "The Pavillon Rouge 2015. It is ready, and you have three bottles.",
    slow: "Something for a slow Sunday lunch?",
    search: "comté",
    renamed: "Sunday lamb",
  },
  nl: {
    lamb: "Wat open ik vanavond bij lamsbout?",
    lambAnswer:
      "Open de Pavillon Rouge 2015. Hij zit in zijn drinkvenster en zijn ceder en zwarte bes passen goed bij lamsbout. Decanteer hem een half uur en schenk hem net onder kamertemperatuur.",
    cheese: "En welke kaas daarna?",
    cheeseAnswer:
      "Een Comté van achttien maanden of ouder. De nootachtige diepte past goed bij wat er nog van de Pavillon Rouge over is.",
    best: "Welke flessen zijn dit jaar op hun best?",
    bestAnswer:
      "Twee springen eruit. De Tignanello 2018 is net opengegaan en de Riesling Schlossberg 2020 is nu op zijn frist.",
    fish: "Een witte wijn bij gegrilde vis op zaterdag?",
    fishAnswer:
      "De Riesling Schlossberg 2020: droog, mineraal en fris genoeg voor gegrilde vis met citroen.",
    dinner: "Plan de wijnen voor een diner voor zes",
    dinnerAnswer:
      "Begin met de Bollinger, schenk de Riesling bij het voorgerecht en bewaar de Tignanello voor het hoofdgerecht.",
    more: [
      [
        "Waar beginnen we mee?",
        "De Bollinger Special Cuvée, goed gekoeld, als de gasten binnenkomen.",
      ],
      [
        "En bij het hoofdgerecht?",
        "De Tignanello 2018. Je hebt zes flessen, dus twee voor de tafel laat genoeg over.",
      ],
      [
        "Hoe koud moet de champagne zijn?",
        "Rond 8 °C: twee uur in de koelkast, of twintig minuten in ijs en water.",
      ],
      ["Wanneer decanteer ik de rode?", "Een uur voordat het hoofdgerecht op tafel komt."],
      [
        "En als twee gasten liever wit drinken?",
        "Blijf de Riesling schenken. Met één fles schenk je hem alleen voor die twee.",
      ],
    ],
    tonight: "Wat zal ik vanavond openen?",
    tonightAnswer: "De Pavillon Rouge 2015. Hij is op dronk en je hebt drie flessen.",
    slow: "Iets voor een lange zondagse lunch?",
    search: "comté",
    renamed: "Zondags lam",
  },
} as const;

interface Seeded {
  locale: Locale;
  email: string;
  state: Awaited<ReturnType<BrowserContext["storageState"]>>;
  /** Another person, for the screen of before. */
  before: Awaited<ReturnType<BrowserContext["storageState"]>>;
  lamb: string;
  dinner: string;
}

const box = (page: Page) => page.locator("textarea").first();
const send = (page: Page) => page.locator("form button[type='submit']").first();
const calm = async (page: Page) => {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))),
  );
  await page.waitForTimeout(150);
};
async function snap(page: Page, set: string, name: string, waiting = false) {
  const file = path.join(OUT, set, `${name}.jpg`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // `waiting`: a question is on its way, so the network is not idle and must not be waited for.
  if (waiting) await page.waitForTimeout(500);
  else await calm(page);
  await page.screenshot({ path: file, type: "jpeg", quality: 82 });
}

/** A person with a cellar, a history of four conversations (new server) and one kept conversation (before). */
async function seed(browser: Browser, request: Parameters<typeof apiClient>[0], locale: Locale) {
  const w = WORDS[locale];
  const context = await browser.newContext({ baseURL: CONVERSATIONS_URL });
  const page = await context.newPage();
  const { email } = await arrive(page, `gal${locale}`);
  const ids = await furnish((await apiClient(request, email)).call);
  await setLocale(email, locale);
  const token = await sessionToken(email);
  const card = (answer: string, ...wines: string[]) => ({
    content: { answer, bottle_refs: wines.map((n) => refOf(ids[n]!)), verdict: "none", buy: [] },
  });
  await program(w.lamb, card(w.lambAnswer, "Pavillon Rouge"));
  await program(w.cheese, card(w.cheeseAnswer));
  await program(w.best, card(w.bestAnswer, "Tignanello", "Riesling Schlossberg"));
  await program(w.fish, card(w.fishAnswer, "Riesling Schlossberg"));
  await program(w.dinner, card(w.dinnerAnswer, "Special Cuvée", "Tignanello"));
  await program(w.tonight, card(w.tonightAnswer, "Pavillon Rouge"));
  for (const [q, a] of w.more) await program(q, card(a));
  await program(w.slow, { ...card(w.tonightAnswer, "Pavillon Rouge"), delayMs: 6000 } as never);

  const ask = async (base: string, question: string, conversationId?: string) =>
    (
      (await askAt(request, base, token, question, {
        questionId: crypto.randomUUID(),
        ...(conversationId ? { conversationId } : {}),
      })) as { saved: { conversationId: string } | null }
    ).saved?.conversationId;

  const dinner = (await ask(CONVERSATIONS_URL, w.dinner))!;
  for (const [q] of w.more) await ask(CONVERSATIONS_URL, q, dinner);
  const fish = (await ask(CONVERSATIONS_URL, w.fish))!;
  const best = (await ask(CONVERSATIONS_URL, w.best))!;
  const lamb = (await ask(CONVERSATIONS_URL, w.lamb))!;
  await ask(CONVERSATIONS_URL, w.cheese, lamb);
  // The history's headings: one pinned, one of yesterday, one of last week, one of today.
  await sql("update public.sommelier_conversations set pinned_at = now() where id = $1", [best]);
  await sql(
    "update public.sommelier_conversations set last_activity_at = now() - interval '1 day' where id = $1",
    [fish],
  );
  await sql(
    "update public.sommelier_conversations set last_activity_at = now() - interval '4 days' where id = $1",
    [dinner],
  );
  // The screen of before: its one kept conversation, of a person of its own (a kept conversation of the same
  // person would be taken into the history, as migration 0081 does for a conversation that is still alive).
  const beforeContext = await browser.newContext({ baseURL: INTERACTIVE_URL });
  const earlier = await arrive(await beforeContext.newPage(), `galb${locale}`);
  await furnish((await apiClient(request, earlier.email)).call);
  await setLocale(earlier.email, locale);
  const earlierToken = await sessionToken(earlier.email);
  for (const question of [w.lamb, w.cheese])
    await askAt(request, INTERACTIVE_URL, earlierToken, question, {
      questionId: crypto.randomUUID(),
    });
  const before = await beforeContext.storageState();
  await beforeContext.close();

  const state = await context.storageState();
  await context.close();
  return { locale, email, state, before, lamb, dinner } satisfies Seeded;
}

const people: Partial<Record<Locale, Seeded>> = {};
test.beforeAll(async ({ browser, request }) => {
  test.setTimeout(300_000);
  for (const locale of ["en", "nl"] as const) people[locale] = await seed(browser, request, locale);
});

async function open(
  browser: Browser,
  who: Seeded,
  base: string,
  width: number,
  theme: keyof typeof THEMES,
  extra: Parameters<Browser["newContext"]>[0] = {},
) {
  const context = await browser.newContext({
    baseURL: base,
    storageState: who.state,
    viewport: { width, height: heightOf(width) },
    deviceScaleFactor: 2,
    colorScheme: THEMES[theme],
    hasTouch: width < 1024,
    locale: who.locale === "nl" ? "nl-NL" : "en-GB",
    timezoneId: "Europe/Amsterdam",
    serviceWorkers: "block",
    ...extra,
  });
  return { context, page: await context.newPage() };
}
const alive = async (page: Page) => {
  await expect(box(page)).toBeVisible();
  await calm(page);
};

for (const locale of ["en", "nl"] as const)
  for (const theme of ["maison", "noir"] as const)
    test(`the matrix · ${locale} · ${theme}`, async ({ browser }) => {
      test.setTimeout(900_000);
      const who = people[locale]!;
      for (const width of WIDTHS) {
        const tag = `${locale}__${theme}__${width}`;
        // ---- before: the same server without the switch ------------------------------------------------------------------
        {
          const { context, page } = await open(browser, who, INTERACTIVE_URL, width, theme, {
            storageState: who.before,
          });
          await page.goto("/sommelier");
          await alive(page);
          await snap(page, "before", `conversation__${tag}`);
          await context.close();
        }
        // ---- after: the switch on ----------------------------------------------------------------------------
        const { context, page } = await open(browser, who, CONVERSATIONS_URL, width, theme);
        await page.goto("/sommelier");
        await alive(page);
        await snap(page, "after", `start__${tag}`);

        await page.goto(`/sommelier?c=${who.lamb}`);
        await alive(page);
        await expect(page.getByTestId("answered-at").first()).toBeVisible();
        await snap(page, "after", `conversation__${tag}`);

        if (width < 1024) {
          await page.getByTestId("history-open").click();
          await expect(
            page
              .getByTestId("sommelier-history")
              .filter({ visible: true })
              .getByTestId("history-row")
              .first(),
          ).toBeVisible();
          await snap(page, "after", `history__${tag}`);
          await page.keyboard.press("Escape");
          await expect(page.getByRole("dialog")).toHaveCount(0);
        } else {
          const panel = page.getByTestId("sommelier-history").filter({ visible: true });
          await panel.getByRole("searchbox").fill(WORDS[locale].search);
          await expect(panel.getByTestId("history-results").getByTestId("history-row")).toHaveCount(
            1,
          );
          await snap(page, "after", `history__${tag}`);
          await panel.getByRole("searchbox").fill("");
        }

        await page.goto(`/sommelier?c=${who.dinner}`);
        await alive(page);
        await expect(page.getByTestId("answered-at").first()).toBeVisible();
        await snap(page, "after", `long__${tag}`);
        await context.close();
      }
    });

for (const theme of ["maison", "noir"] as const)
  test(`the states · en · ${theme}`, async ({ browser, request }) => {
    test.setTimeout(900_000);
    const who = people.en!;
    const w = WORDS.en;
    for (const width of [390, 1280] as const) {
      const tag = `en__${theme}__${width}`;
      const phone = width < 1024;
      const { context, page } = await open(browser, who, CONVERSATIONS_URL, width, theme);
      const panel = page.getByTestId("sommelier-history").filter({ visible: true });
      const showHistory = async () => {
        if (phone && !(await panel.isVisible())) await page.getByTestId("history-open").click();
        await expect(panel.getByTestId("history-row").first()).toBeVisible();
      };
      const lambRow = () => panel.getByTestId("history-row").filter({ hasText: /roast lamb/ });

      // A card opened; the way back down.
      await page.goto(`/sommelier?c=${who.lamb}`);
      await alive(page);
      const card = page.getByRole("article").first();
      await card.getByRole("button", { expanded: false }).first().click();
      await page.waitForTimeout(700);
      await card.scrollIntoViewIfNeeded();
      await snap(page, "states", `card-open__${tag}`);
      await page.goto(`/sommelier?c=${who.dinner}`);
      await alive(page);
      await expect(page.getByTestId("answered-at").first()).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(page.getByTestId("jump-latest")).toBeVisible();
      await snap(page, "states", `jump-to-latest__${tag}`);

      // The history's own states.
      await showHistory();
      await lambRow().getByRole("button").nth(1).click();
      await expect(page.getByRole("menu")).toBeVisible();
      await snap(page, "states", `row-menu__${tag}`);
      await page.getByRole("menuitem").first().click();
      await expect(panel.locator("input[maxlength='80']")).toBeFocused();
      await snap(page, "states", `rename__${tag}`);
      await page.keyboard.press("Escape");
      await lambRow().getByRole("button").nth(1).click();
      await page.getByRole("menuitem").last().click();
      await expect(page.getByRole("dialog").last()).toBeVisible();
      await snap(page, "states", `delete-one__${tag}`);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(phone ? 1 : 0);
      await panel.getByTestId("history-delete-all").click();
      await expect(page.getByRole("dialog").last()).toBeVisible();
      await snap(page, "states", `delete-all__${tag}`);
      await page.keyboard.press("Escape");
      // The sheet leaves in a moment; until then nothing under it takes typing.
      await expect(page.getByRole("dialog")).toHaveCount(phone ? 1 : 0);
      await panel.getByRole("searchbox").fill("zzz nothing");
      await expect(panel.getByTestId("history-results")).toContainText("zzz nothing");
      await snap(page, "states", `search-empty__${tag}`);
      await panel.getByRole("searchbox").fill("");
      if (!phone) {
        await page.getByTestId("history-hide").click();
        await snap(page, "states", `panel-hidden__${tag}`);
        await page.getByTestId("history-show").click();
      } else {
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);
      }

      // Gone, a failure with its retry, and a question still on its way elsewhere.
      await page.goto("/sommelier?c=0b0f6f4e-52f1-4c5e-9a55-0c8b8a1f3c11");
      await expect(page.getByTestId("conversation-unreadable")).toBeVisible();
      await snap(page, "states", `gone__${tag}`);
      await page.goto("/sommelier");
      await alive(page);
      await page.route("**/api/v1/sommelier", (route) => route.abort());
      await box(page).fill(w.tonight);
      await send(page).click();
      await expect(page.getByRole("log").getByRole("alert")).toBeVisible();
      await snap(page, "states", `failed__${tag}`);
      await page.unroute("**/api/v1/sommelier");
      await page.goto("/sommelier");
      await alive(page);
      await box(page).fill(w.slow);
      await send(page).click();
      await expect(page.getByRole("log").getByRole("status")).toBeVisible();
      await snap(page, "states", `thinking__${tag}`, true);
      await showHistory();
      await lambRow().getByRole("button").first().click();
      await expect(page.getByTestId("busy-elsewhere")).toBeVisible();
      await snap(page, "states", `busy-elsewhere__${tag}`, true);
      await expect(page.getByTestId("busy-elsewhere")).toHaveCount(0, { timeout: 20_000 });

      // Offline: what was loaded stays, and the history says so.
      await context.setOffline(true);
      await page.evaluate(() => window.dispatchEvent(new Event("offline")));
      await showHistory();
      await snap(page, "states", `offline__${tag}`);
      await context.setOffline(false);
      await context.close();

      // Windows High Contrast.
      {
        const forced = await open(browser, who, CONVERSATIONS_URL, width, theme, {
          forcedColors: "active",
        });
        await forced.page.goto(`/sommelier?c=${who.lamb}`);
        await alive(forced.page);
        await snap(forced.page, "states", `forced-colours__${tag}`);
        await forced.context.close();
      }
      // Nobody's history yet: the empty states.
      {
        const fresh = await browser.newContext({
          baseURL: CONVERSATIONS_URL,
          viewport: { width, height: heightOf(width) },
          deviceScaleFactor: 2,
          colorScheme: THEMES[theme],
          serviceWorkers: "block",
        });
        const p = await fresh.newPage();
        const { email } = await arrive(p, "galnew");
        await p.goto("/sommelier");
        await alive(p);
        await snap(p, "states", `empty-cellar__${tag}`);
        await furnish((await apiClient(request, email)).call);
        await p.goto("/sommelier");
        await alive(p);
        if (phone) await p.getByTestId("history-open").click();
        await expect(p.getByTestId("history-empty").filter({ visible: true })).toBeVisible();
        await snap(p, "states", `empty-history__${tag}`);
        await fresh.close();
      }
    }
  });

test("the motion, filmed (en, maison; and once with reduced motion)", async ({ browser }) => {
  test.setTimeout(600_000);
  const who = people.en!;
  const w = WORDS.en;
  /**
   * Filmed through the browser's own screencast (a frame whenever the picture changes) and put together by the
   * machine's ffmpeg: Playwright's recorder needs a build of its own that is not always installed.
   */
  const film = async (
    name: string,
    width: number,
    reduced: boolean,
    act: (page: Page) => Promise<void>,
  ) => {
    const dir = path.join(OUT, ".frames", name);
    fs.mkdirSync(dir, { recursive: true });
    const { context, page } = await open(browser, who, CONVERSATIONS_URL, width, "maison", {
      deviceScaleFactor: 1,
      reducedMotion: reduced ? "reduce" : "no-preference",
    });
    const cdp = await context.newCDPSession(page);
    const frames: Array<{ file: string; at: number }> = [];
    cdp.on("Page.screencastFrame", (frame) => {
      const file = path.join(dir, `${String(frames.length).padStart(5, "0")}.jpg`);
      fs.writeFileSync(file, Buffer.from(frame.data, "base64"));
      frames.push({ file, at: frame.metadata.timestamp ?? 0 });
      void cdp.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {});
    });
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 85, everyNthFrame: 1 });
    await act(page);
    await page.waitForTimeout(600);
    await cdp.send("Page.stopScreencast");
    await context.close();
    // Each frame is shown until the next one came.
    const list = frames
      .map((f, i) => {
        const next = frames[i + 1];
        const seconds = next ? Math.max(0.016, next.at - f.at) : 0.8;
        return `file '${f.file}'\nduration ${seconds.toFixed(3)}`;
      })
      .join("\n");
    fs.writeFileSync(path.join(dir, "frames.txt"), `${list}\nfile '${frames.at(-1)!.file}'\n`);
    fs.mkdirSync(path.join(OUT, "motion"), { recursive: true });
    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-loglevel",
        "error",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        path.join(dir, "frames.txt"),
        "-vf",
        "fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        "23",
        "-movflags",
        "+faststart",
        path.join(OUT, "motion", `${name}.mp4`),
      ],
      { stdio: "inherit" },
    );
    fs.rmSync(dir, { recursive: true, force: true });
  };
  const beat = (page: Page, ms = 700) => page.waitForTimeout(ms);
  const phoneTour = async (page: Page) => {
    await page.goto("/sommelier");
    await alive(page);
    await beat(page, 900);
    // A first question: the wait, then the answer in its parts.
    await box(page).fill(w.tonight);
    await beat(page, 400);
    await send(page).click();
    await expect(page.getByRole("article").first()).toBeVisible({ timeout: 20_000 });
    await beat(page, 900);
    // A card opens and closes.
    const card = page.getByRole("article").first();
    await card.getByRole("button", { expanded: false }).first().click();
    await beat(page, 1200);
    await card.getByRole("button", { expanded: true }).first().click();
    await beat(page);
    // The history: the sheet, another conversation, a new one.
    await page.getByTestId("history-open").click();
    await beat(page, 1100);
    await page
      .getByTestId("sommelier-history")
      .filter({ visible: true })
      .getByTestId("history-row")
      .filter({ hasText: /dinner for six/ })
      .getByRole("button")
      .first()
      .click();
    await beat(page, 1200);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
    await beat(page, 900);
    await page.getByTestId("jump-latest").click();
    await beat(page, 1100);
    await page.getByTestId("history-new-top").click();
    await beat(page, 1000);
  };
  await film("phone-390", 390, false, phoneTour);
  await film("phone-390-reduced-motion", 390, true, phoneTour);
  await film("desktop-1280", 1280, false, async (page) => {
    await page.goto(`/sommelier?c=${who.lamb}`);
    await alive(page);
    await beat(page, 900);
    const panel = page.getByTestId("sommelier-history").filter({ visible: true });
    const card = page.getByRole("article").first();
    await card.getByRole("button", { expanded: false }).first().click();
    await beat(page, 1200);
    await card.getByRole("button", { expanded: true }).first().click();
    await beat(page);
    await panel
      .getByTestId("history-row")
      .filter({ hasText: /dinner for six/ })
      .getByRole("button")
      .first()
      .click();
    await beat(page, 1100);
    await panel.getByRole("searchbox").pressSequentially("comté", { delay: 90 });
    await beat(page, 1100);
    await panel.getByRole("searchbox").fill("");
    await page.getByTestId("history-hide").click();
    await beat(page, 900);
    await page.getByTestId("history-show").click();
    await beat(page, 900);
    await panel.getByTestId("history-new").click();
    await beat(page, 1100);
  });
});
