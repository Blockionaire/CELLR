import { expect, test, type Locator, type Page } from "@playwright/test";
import { ERROR_MESSAGES } from "@cellr/domain";
import { apiClient, arrive, audit, FEATURES_URL, sessionToken, sql, STACK } from "./helpers";
import {
  ask,
  askAt,
  DEFAULT_URL,
  expectNoSidewaysScroll,
  furnish,
  marker,
  modelCalls,
  program,
  refOf,
  setLocale,
} from "./sommelier-v1plus";

/**
 * Sommelier V1+ release: a sweep of the whole experience, as a person meets it, on a phone and a desktop, in English
 * and Dutch, with every V1+ part on (the features server) and with none (the default server, as production is
 * today). It covers what the part-by-part specs leave between them: first use with an empty cellar on both servers
 * and in both languages, the loading state, failures in Dutch, one conversation that holds a guest count, a menu and
 * a two-wine choice (drawn the same after a reload and on the server without the parts), and answers kept in an
 * older shape. Screenshots are taken at device scale 1, for a person to look at (UX_SWEEP_SHOTS names the folder).
 */

test.use({ deviceScaleFactor: 1 });

const SHOTS = process.env.UX_SWEEP_SHOTS || "test-results/shots/ux-sweep";
const shot = (page: Page, name: string, fullPage = true) =>
  page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png`, fullPage });

const SERVERS = [
  ["v1", DEFAULT_URL],
  ["all", FEATURES_URL],
] as const;

const TEXT = {
  en: {
    question: "Your question",
    send: "Send",
    log: "Conversation",
    thinking: "Thinking…",
    newChat: "New conversation",
    emptyTitle: "Your sommelier needs a cellar",
    emptyAction: "Add your first bottle",
    chipBottles: "How many bottles do I have?",
    chipSpace: "How much storage space is available?",
    zero: "Your cellar holds 0 bottles of 0 different wines, with no free spots.",
    nothing: "Nothing stands out right now. Add a few bottles and ask again.",
    pairing: "These bottles from your cellar suit that best:",
    down: "The sommelier couldn’t be reached just now, so this answer comes straight from your cellar.",
    failed: "That didn’t work.",
    retry: "Try again",
    network: "We couldn't reach CELLR. Check your connection and try again.",
    internal: "Something went wrong on our side. Please try again.",
    aiNote: "Advice from an AI that has read your cellar list. Drink windows are estimates.",
    steak: "What goes with a grilled steak?",
    menuTitle: "Your menu, course by course",
  },
  nl: {
    question: "Je vraag",
    send: "Verstuur",
    log: "Gesprek",
    thinking: "Aan het nadenken…",
    newChat: "Nieuw gesprek",
    emptyTitle: "Je sommelier heeft een kelder nodig",
    emptyAction: "Voeg je eerste fles toe",
    chipBottles: "Hoeveel flessen heb ik?",
    chipSpace: "Hoeveel opslagruimte heb ik nog vrij?",
    zero: "Je kelder telt 0 flessen van 0 verschillende wijnen, met geen vrije plekken.",
    nothing: "Op dit moment valt niets op. Voeg een paar flessen toe en vraag het opnieuw.",
    pairing: "Deze flessen uit je kelder passen er het best bij:",
    down: "De sommelier was nu niet bereikbaar, dus dit antwoord komt rechtstreeks uit je kelder.",
    failed: "Dat lukte niet.",
    retry: "Probeer opnieuw",
    network: "We konden CELLR niet bereiken. Controleer je verbinding en probeer opnieuw.",
    internal: "Er ging iets mis aan onze kant. Probeer opnieuw.",
    aiNote: "Advies van een AI die je kelderlijst heeft gelezen. Drinkvensters zijn schattingen.",
    steak: "Wat schenk ik bij een gegrilde biefstuk?",
    menuTitle: "Je menu, gang voor gang",
  },
} as const;
type Locale = keyof typeof TEXT;
const LOCALES = ["en", "nl"] as const satisfies readonly Locale[];

const labels = (l: Locale) => ({ question: TEXT[l].question, send: TEXT[l].send });
const logOf = (page: Page, l: Locale) => page.getByRole("log", { name: TEXT[l].log });
/** The newest turn of the conversation (its own list items, not those of the cards inside it). */
const lastTurn = (log: Locator) => log.locator(":scope > ol > li").last();

/** The model fails, after a while: long enough to see the screen wait. */
async function failSlowly(match: string, delayMs: number) {
  const res = await fetch(`${STACK}/__test/openai`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ match, status: 500, delayMs }),
  });
  expect(res.ok).toBe(true);
}

/** Every kept question of this person goes; the next visit starts with an empty conversation. */
const forget = (email: string) =>
  sql(
    "delete from public.sommelier_conversations where user_id = (select id from auth.users where email = $1)",
    [email],
  );

test.describe("first use: an empty cellar", () => {
  test("both servers, both languages: the invitation, two questions that have an answer, no model asked", async ({
    page,
  }) => {
    // Signed out, on either server: the sign-in, which comes back here afterwards.
    for (const [, base] of SERVERS) {
      await page.goto(`${base}/sommelier`);
      await expect(page).toHaveURL(`${base}/sign-in?next=%2Fsommelier`);
    }
    const { email } = await arrive(page, "uxfirst");
    for (const l of LOCALES) {
      await setLocale(email, l);
      const T = TEXT[l];
      for (const [server, base] of SERVERS) {
        await page.goto(`${base}/sommelier`);
        await expect(page.locator("html")).toHaveAttribute("lang", l);
        await expect(page.getByRole("heading", { name: T.emptyTitle })).toBeVisible();
        await expect(page.getByRole("link", { name: T.emptyAction })).toHaveAttribute(
          "href",
          "/cellar/add",
        );
        await expect(page.getByTestId("purchase-check-entry")).toBeVisible();
        const examples = page.getByTestId("example-questions").getByRole("button");
        await expect(examples).toHaveText([T.chipBottles, T.chipSpace]);
        // Nothing about taste or more ideas while there is nothing to advise on.
        await expect(page.getByTestId("use-taste")).toHaveCount(0);
        await expect(page.getByTestId("more-ideas")).toHaveCount(0);
        await expect(page.getByRole("button", { name: T.send })).toBeDisabled();
        await expectNoSidewaysScroll(page);
        await expect.poll(() => audit(page)).toEqual([]);
        await shot(page, `first-empty-${server}-${l}`);
      }
    }

    // In Dutch on the features server: the counted answer, and a pairing question says plainly that there is
    // nothing yet, without a model being asked (nothing to word, nothing to pay for).
    const T = TEXT.nl;
    await page.goto(`${FEATURES_URL}/sommelier`);
    await page.getByRole("button", { name: T.chipBottles }).click();
    const log = logOf(page, "nl");
    await expect(log.getByText(T.zero)).toBeVisible();
    const m = marker();
    await program(m, { content: { answer: "Should not be heard.", bottle_refs: [] } });
    await ask(page, `${T.steak} ${m}`, labels("nl"));
    await expect(log.getByText(T.nothing)).toBeVisible();
    await expect(log.getByRole("article")).toHaveCount(0);
    await expect(log.getByRole("alert")).toHaveCount(0);
    expect(await modelCalls(m)).toHaveLength(0);
    await shot(page, "first-asked-all-nl");

    // The same kept conversation on the server without the parts, drawn the same; a new conversation brings the
    // invitation back.
    await page.goto(`${DEFAULT_URL}/sommelier`);
    await expect(log.getByText(T.zero)).toBeVisible();
    await expect(log.getByText(T.nothing)).toBeVisible();
    await expect(page.getByRole("heading", { name: T.emptyTitle })).toHaveCount(0);
    await page.getByRole("button", { name: T.newChat }).click();
    await expect(page.getByRole("heading", { name: T.emptyTitle })).toBeVisible();
  });
});

test.describe("waiting and failing", () => {
  for (const l of LOCALES)
    test(`${l}: while it thinks nothing can be sent twice; the model down is V1's plain answer, or the engines' plan with the fallback`, async ({
      page,
      request,
    }) => {
      const { email } = await arrive(page, `uxwait${l}`);
      await furnish((await apiClient(request, email)).call);
      await setLocale(email, l);
      const T = TEXT[l];
      for (const [server, base] of SERVERS) {
        await forget(email);
        const m = marker();
        await failSlowly(m, 1500);
        await page.goto(`${base}/sommelier`);
        await ask(page, `${T.steak} ${m}`, labels(l));
        const log = logOf(page, l);
        // The loading state: said in words, the send button busy, no new conversation under the question.
        await expect(log.getByRole("status")).toHaveText(T.thinking);
        await expect(page.getByRole("button", { name: T.send })).toBeDisabled();
        await expect(page.getByRole("button", { name: T.newChat })).toBeDisabled();
        await shot(page, `wait-thinking-${server}-${l}`, false);
        if (server === "v1") {
          // Without the fallback part: V1's plain answer, its reason said, the red bottles as cards.
          await expect(log.getByText(T.pairing)).toBeVisible();
          await expect(log.getByText(T.down)).toBeVisible();
          await expect(log.getByTestId("plan")).toHaveCount(0);
        } else {
          await expect(log.getByTestId("plan")).toBeVisible();
          await expect(log.getByTestId("answer-reason")).toHaveText(T.down);
        }
        await expect(
          log.getByRole("link", { name: /Pavillon Rouge|Tignanello/ }).first(),
        ).toBeVisible();
        await expect(log.getByRole("status")).toHaveCount(0);
        await expect(page.getByRole("button", { name: T.newChat })).toBeEnabled();
        expect(await modelCalls(m)).toHaveLength(1);
        await expectNoSidewaysScroll(page);
        await shot(page, `wait-down-${server}-${l}`);
      }
    });

  for (const l of LOCALES)
    test(`${l}: a request that does not arrive, and one the server fails, say so in the person's language and can be tried again`, async ({
      page,
      request,
    }) => {
      const { email } = await arrive(page, `uxfail${l}`);
      await furnish((await apiClient(request, email)).call);
      await setLocale(email, l);
      const T = TEXT[l];
      for (const [server, base] of SERVERS) {
        await forget(email);
        const m = marker();
        await program(m, { content: { answer: "Back again.", bottle_refs: [] } });
        let failures = 0;
        await page.route(`${base}/api/v1/sommelier`, (route) => {
          failures += 1;
          if (failures === 1) return route.abort("connectionreset");
          if (failures === 2)
            return route.fulfill({
              status: 500,
              contentType: "application/json",
              // What the API itself sends when something fails on its side: the stock English sentence.
              body: JSON.stringify({
                error: { code: "INTERNAL", message: ERROR_MESSAGES.INTERNAL, retryable: true },
              }),
            });
          return route.continue();
        });
        await page.goto(`${base}/sommelier`);
        await ask(page, `Anything? ${m}`, labels(l));
        const log = logOf(page, l);
        const alert = log.getByRole("alert");
        await expect(alert).toHaveText(`${T.failed} ${T.network}${T.retry}`);
        await expectNoSidewaysScroll(page);
        await shot(page, `fail-network-${server}-${l}`, false);
        await alert.getByRole("button", { name: T.retry }).click();
        await expect(log.getByRole("alert")).toHaveText(`${T.failed} ${T.internal}${T.retry}`);
        await log.getByRole("button", { name: T.retry }).click();
        await expect(log.getByText("Back again.")).toBeVisible();
        await expect(log.getByRole("alert")).toHaveCount(0);
        // One question on screen, not one per try.
        await expect(log.getByText(`Anything? ${m}`)).toHaveCount(1);
        await page.unroute(`${base}/api/v1/sommelier`);
      }
    });
});

test.describe("one evening, every part on", () => {
  const SAY = {
    en: {
      guests: "We are 8 for dinner. What goes with roast lamb?",
      guestsLine: "For 8 people at dinner: about 4 bottles in all",
      menu: "Oysters to start, then a grilled steak, and for dessert a chocolate fondant. Which wine with each course?",
      compare: "The Tignanello or the Pavillon Rouge with the steak?",
      words: {
        guests: "The Pavillon Rouge for the lamb, or the Tignanello if you want more grip.",
        menu: "From bubbles to a firm red; nothing in your cellar is sweet enough for the fondant.",
        compare: "The Tignanello: its grip stands up to the char.",
        why: ["Bubbles and brine belong together.", "Grip for the char of the steak."],
      },
    },
    nl: {
      guests: "We zijn met 8 personen. Wat schenk ik bij de lamsbout?",
      guestsLine: "Voor 8 personen aan tafel: ongeveer 4 flessen in totaal",
      menu: "Vooraf oesters, daarna een gegrilde biefstuk en als toetje een chocoladefondant. Welke wijn per gang?",
      compare: "De Tignanello of de Pavillon Rouge bij de biefstuk?",
      words: {
        guests: "De Pavillon Rouge bij het lam, of de Tignanello als je meer grip wilt.",
        menu: "Van bubbels naar een stevige rode; niets in je kelder is zoet genoeg voor de fondant.",
        compare: "De Tignanello: zijn grip kan het geroosterde aan.",
        why: ["Bubbels en zilt horen bij elkaar.", "Grip voor de korst van de biefstuk."],
      },
    },
  } as const;

  for (const l of LOCALES)
    test(`${l}: guests, a menu of three courses and a choice of two, kept and drawn the same without the parts`, async ({
      page,
      request,
    }) => {
      const { email } = await arrive(page, `uxeve${l}`);
      const ids = await furnish((await apiClient(request, email)).call);
      await setLocale(email, l);
      const S = SAY[l];
      const T = TEXT[l];
      const ref = (name: string) => refOf(ids[name]!);
      await page.goto(`${FEATURES_URL}/sommelier`);
      const log = logOf(page, l);

      // Guests: the app counts the bottles, and the cards carry their facts.
      const g = marker();
      await program(g, {
        content: {
          answer: S.words.guests,
          bottle_refs: [ref("Pavillon Rouge"), ref("Tignanello")],
          verdict: "match",
          buy: [],
          used_taste: false,
        },
      });
      await ask(page, `${S.guests} ${g}`, labels(l));
      await expect(log.getByText(S.words.guests)).toBeVisible();
      await expect(log.getByTestId("quantity")).toContainText(S.guestsLine);
      await expect(log.getByTestId("annotation")).toHaveCount(2);

      // A menu of three courses, the third without a wine of the cellar.
      const mm = marker();
      await program(mm, {
        content: {
          answer: S.words.menu,
          bottle_refs: [ref("Special Cuvée"), ref("Tignanello")],
          verdict: "partial",
          buy: [],
          used_taste: false,
          courses: [
            { course: 1, ref: ref("Special Cuvée"), why: S.words.why[0] },
            { course: 2, ref: ref("Tignanello"), why: S.words.why[1] },
            { course: 3, ref: null, why: null },
          ],
        },
      });
      await ask(page, `${S.menu} ${mm}`, labels(l));
      const menu = log.getByTestId("menu");
      await expect(menu).toBeVisible();
      await expect(menu.getByRole("heading", { name: T.menuTitle })).toBeVisible();
      await expect(menu.getByTestId("menu-course")).toHaveCount(3);
      await expect(menu.getByTestId("menu-course").nth(2).getByRole("article")).toHaveCount(0);
      await expect(menu.getByTestId("menu-course").nth(2).getByTestId("menu-note")).toBeVisible();

      // This one or that one: both wines as cards, the sommelier's choice first.
      const c = marker();
      await program(c, {
        content: {
          answer: S.words.compare,
          bottle_refs: [ref("Tignanello")],
          verdict: "match",
          buy: [],
          used_taste: false,
        },
      });
      await ask(page, `${S.compare} ${c}`, labels(l));
      await expect(log.getByText(S.words.compare)).toBeVisible();
      const compareCards = lastTurn(log).getByRole("article");
      await expect(compareCards).toHaveCount(2);
      await expect(compareCards.nth(0).getByRole("link", { name: "Tignanello" })).toBeVisible();
      await expect(compareCards.nth(1).getByRole("link", { name: "Pavillon Rouge" })).toBeVisible();
      expect((await modelCalls(c))[0]!.user).toContain("Compare: ");

      await expect(log.getByText(T.aiNote)).toHaveCount(3);
      await expectNoSidewaysScroll(page);
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await expect.poll(() => audit(page)).toEqual([]);
        await shot(page, `evening-all-${l}-${scheme}`);
      }
      await page.emulateMedia({ colorScheme: "light" });

      // Kept: the same three answers after a reload, and on the server that has none of the parts.
      const drawn = async () => {
        const kept = logOf(page, l);
        await expect(kept.getByTestId("quantity").first()).toContainText(S.guestsLine);
        await expect(kept.getByTestId("menu").getByTestId("menu-course")).toHaveCount(3);
        await expect(lastTurn(kept).getByRole("article")).toHaveCount(2);
        await expect(kept.getByTestId("annotation").first()).toBeVisible();
        await expect(kept.getByTestId("answer-feedback")).toHaveCount(3);
        await expectNoSidewaysScroll(page);
      };
      await page.reload();
      await drawn();
      await page.goto(`${DEFAULT_URL}/sommelier`);
      await drawn();
      await shot(page, `evening-kept-v1-${l}`);
    });
});

test.describe("answers kept in an older shape", () => {
  test("a V1 answer from before the parts, a bottle without its newer fields, an unknown field and an unreadable answer", async ({
    page,
    request,
  }) => {
    const { email } = await arrive(page, "uxold");
    const ids = await furnish((await apiClient(request, email)).call);
    const token = await sessionToken(email);
    // Kept by the server without the parts, as production keeps them today: the model's price, no checks, no facts.
    const old = crypto.randomUUID();
    const m = marker();
    await program(m, {
      content: {
        answer: "The Tignanello will do for the curry, but it is not ideal.",
        bottle_refs: [refOf(ids["Tignanello"]!)],
        verdict: "partial",
        buy: [
          {
            wine: "Alsace Gewurztraminer, e.g. Trimbach",
            why: "Spice and lychee.",
            price: "about €20",
          },
        ],
        used_taste: false,
      },
    });
    await askAt(request, DEFAULT_URL, token, `Something for a Thai curry? ${m}`, {
      questionId: old,
    });
    const facts = crypto.randomUUID();
    await askAt(request, DEFAULT_URL, token, "How many bottles do I have?", { questionId: facts });
    const broken = crypto.randomUUID();
    await askAt(request, DEFAULT_URL, token, "What is at its peak?", { questionId: broken });

    // The first answer as an older app kept it: no `personal`, bottles without `reserved` and `image`; and a field
    // this app does not know. The third answer can no longer be drawn.
    await sql(
      `update public.sommelier_messages
          set answer = (answer - 'personal')
            || jsonb_build_object(
                 'bottles', (select jsonb_agg(b - 'reserved' - 'image') from jsonb_array_elements(answer->'bottles') b),
                 'laterField', jsonb_build_object('kind', 'unknown'))
        where reply_to = $1`,
      [old],
    );
    await sql(
      `update public.sommelier_messages set answer = '{"source":"ai","bottles":"not a list"}'::jsonb where reply_to = $1`,
      [broken],
    );

    for (const l of LOCALES) {
      await setLocale(email, l);
      for (const [server, base] of SERVERS) {
        await page.goto(`${base}/sommelier`);
        const log = logOf(page, l);
        await expect(log.getByText(`Something for a Thai curry? ${m}`)).toBeVisible();
        await expect(log.getByText("The Tignanello will do for the curry")).toBeVisible();
        await expect(log.getByTestId("verdict")).toBeVisible();
        await expect(log.getByRole("link", { name: "Tignanello" })).toBeVisible();
        // The model's own price, as it was shown then (the answer was never checked).
        await expect(log.getByTestId("buy")).toContainText("about €20");
        await expect(
          log.getByText(l === "en" ? /Your cellar holds 12 bottles/ : /Je kelder telt 12 flessen/),
        ).toBeVisible();
        // The unreadable one is left out with its question; the rest is there.
        await expect(log.getByText("What is at its peak?")).toHaveCount(0);
        await expect(log.getByTestId("answer-feedback")).toHaveCount(2);
        await expectNoSidewaysScroll(page);
        await shot(page, `old-shape-${server}-${l}`);
      }
    }

    // And the conversation goes on from it: the old answer is what the next question carries along.
    const next = marker();
    await program(next, { content: { answer: "Then the Riesling.", bottle_refs: [] } });
    await ask(page, `And with dessert? ${next}`, labels("nl"));
    await expect(logOf(page, "nl").getByText("Then the Riesling.")).toBeVisible();
    const [call] = await modelCalls(next);
    expect(call!.user).toContain("Sommelier: The Tignanello will do for the curry");
    expect(call!.user).not.toContain("What is at its peak?");
  });
});

test.describe("keyboard", () => {
  test.skip(({ isMobile }) => isMobile, "a hardware keyboard");

  test("the question box is reached by Tab, shows where focus is, and keeps it after sending", async ({
    page,
    request,
  }) => {
    const { email } = await arrive(page, "uxkeys");
    const ids = await furnish((await apiClient(request, email)).call);
    const m = marker();
    await program(m, {
      content: { answer: "Open the Tignanello.", bottle_refs: [refOf(ids["Tignanello"]!)] },
    });
    await page.goto(`${FEATURES_URL}/sommelier`);
    const box = page.getByLabel(TEXT.en.question);
    await expect(page.getByTestId("boot-splash")).toBeHidden();
    await box.focus();
    await shot(page, "keys-box-focus", false);
    await box.fill(`Hello ${m}`);
    await box.press("Enter");
    await expect(logOf(page, "en").getByText("Open the Tignanello.")).toBeVisible();
    await expect(box).toBeFocused();
    // From the box, Shift+Tab walks back through the answer: the thumbs and the card are reachable.
    await page.keyboard.press("Shift+Tab");
    await expect(page.locator(":focus")).toBeVisible();
    await shot(page, "keys-back-focus", false);
  });
});
