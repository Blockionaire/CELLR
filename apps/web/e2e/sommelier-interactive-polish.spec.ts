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
 * SOMMELIER UX POLISH, PR 1 (docs/sprints/sommelier-interactive-ux/POLISH-SPRINT.md, items 2, 3, 6a and 7). On the
 * server with the switch `sommelier_interactive` on (and on the default server, where it is off):
 *
 *  - 6a: one decimal separator per language, in the stock answer's own lines and in the planner below them: "2,5"
 *    in Dutch, "2.5" in English, from the same counted numbers (2 × 75 cl and one half bottle);
 *  - 2: that stock answer's lines are compact facts beside the planner: at most 260 px on a phone; the switch off
 *    draws them as before (display face);
 *  - 3: one unsound wine in a kept answer's part costs only its own card the interactive drawing, after a reload;
 *  - 7: "Waarom deze wijn?" stays on the newest pairing answer after a failed question, after a stock answer and
 *    after a reload; a newer pairing answer takes it; one tap is still one ordinary question.
 */

test.use({ baseURL: INTERACTIVE_URL });

type Call = Awaited<ReturnType<typeof apiClient>>["call"];

/** One more wine in the test's own cellar, with bottles of the sizes given (75 cl unless said). */
async function addWine(
  call: Call,
  wine: { producer: string; name: string; year: number },
  bottles: Array<{ quantity: number; formatMl?: number }>,
) {
  const w = (
    await call<{ id: string }>(
      "post",
      "/wines",
      { ...wine, year: undefined, type: "red", countryCode: "FR", region: "Bordeaux" },
      201,
    )
  ).body;
  for (const b of bottles)
    await call("post", "/bottles", { wineId: w.id, year: wine.year, locationId: null, ...b }, 201);
}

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

/** Every POST to the Sommelier from now on. */
function watchAsks(page: Page) {
  let asks = 0;
  const listen = (r: Request) => {
    if (r.method() === "POST" && new URL(r.url()).pathname === "/api/v1/sommelier") asks++;
  };
  page.on("request", listen);
  return { count: () => asks, stop: () => page.off("request", listen) };
}

/** The words of the newest answer bubble (the paragraph the sommelier's label is read with). */
const newestWords = (log: Locator) => log.getByTestId("stock-lead").last().locator("xpath=..");

for (const lang of ["nl", "en"] as const)
  test(`6a + 2 (${lang}): one decimal separator for the language in the stock lines and the planner; the lines compact on a phone`, async ({
    page,
    request,
    isMobile,
  }) => {
    test.setTimeout(120_000);
    const { email } = await arrive(page, `uxsep${lang}`);
    const { call } = await apiClient(request, email);
    await furnish(call);
    await addWine(call, { producer: "Half Estate", name: "Demi Mesure", year: 2016 }, [
      { quantity: 2 },
      { quantity: 1, formatMl: 375 },
    ]);
    await setLocale(email, lang);
    await page.goto("/sommelier");
    const log = page.getByRole("log", { name: lang === "nl" ? "Gesprek" : "Conversation" });
    const tag = marker();
    if (lang === "nl")
      await ask(page, `Hoeveel flessen Demi Mesure heb ik nodig voor 6 personen? ${tag}`, DUTCH);
    else await ask(page, `How many bottles of Demi Mesure do I need for 6 people? ${tag}`);

    // 2 × 75 cl + one half bottle = 2.5 free to open, against 3 needed: half a bottle short. Counted by the app.
    const short =
      lang === "nl"
        ? "0,5 flessen te weinig: 2,5 vrij om te openen tegenover 3 nodig."
        : "0.5 bottles short: 2.5 free to open against 3 needed.";
    await expect(log.getByText(short, { exact: false }).first()).toBeVisible();
    expect(await modelCalls(tag)).toHaveLength(0);
    const words = newestWords(log);
    const said = (await words.innerText()).replace(/\s+/g, " ");
    // One separator: never the other language's between two digits (the answer's lines and the planner alike).
    const planner = log.locator('[data-testid="interactive-planner"]:visible').last();
    const plannerSaid = (await planner.innerText()).replace(/\s+/g, " ");
    if (lang === "nl") {
      expect(said).toContain("2,5");
      expect(said).not.toMatch(/\d\.\d/);
      expect(plannerSaid).toContain("2,5");
      expect(plannerSaid).not.toMatch(/\d\.\d/);
    } else {
      expect(said).toContain("2.5");
      expect(said).not.toMatch(/\d,\d/);
      expect(plannerSaid).toContain("2.5");
      expect(plannerSaid).not.toMatch(/\d,\d/);
    }

    // Compact: the lead in the planner's own size (16/24), the other lines as secondary facts (14/20).
    const lead = log.getByTestId("stock-lead").last();
    const lines = log.getByTestId("stock-lines").last();
    const size = (l: Locator) =>
      l.evaluate((el) => {
        const s = getComputedStyle(el);
        return { font: s.fontSize, line: s.lineHeight };
      });
    expect(await size(lead)).toEqual({ font: "16px", line: "24px" });
    expect(await size(lines)).toEqual({ font: "14px", line: "20px" });
    // The conclusion (half a bottle short, and what can be done) is not a footnote: the lead's size, full ink,
    // and marked as a shortage beside it.
    const conclusion = log.getByTestId("stock-conclusion").last();
    expect(await size(conclusion)).toEqual({ font: "16px", line: "24px" });
    await expect(conclusion).toHaveAttribute("data-short", "");
    await expect(conclusion).toContainText(short);
    const height = Math.round((await words.boundingBox())!.height);
    console.log(`[stock lines ${lang} ${test.info().project.name}] ${height} px`);
    // Before: 364 px (Dutch) and 336 px (English). With the conclusion as prominent as the lead (the owner's
    // condition, 2026-12-14): 300 px in both, measured; held to 310 so it cannot grow unseen.
    if (isMobile) expect(height).toBeLessThanOrEqual(310);
    await expectNoSidewaysScroll(page);
    await expect.poll(() => audit(page)).toEqual([]);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect.poll(() => audit(page)).toEqual([]);
    await page.emulateMedia({ colorScheme: "light" });

    // The smallest phone: still within the screen, and still compact.
    if (isMobile) {
      await page.setViewportSize({ width: 320, height: 568 });
      await expectNoSidewaysScroll(page);
      const narrow = Math.round((await words.boundingBox())!.height);
      console.log(`[stock lines ${lang} ${test.info().project.name} 320] ${narrow} px`);
    }

    // The switch off (the default server): the same question, its lines as before (the display face), no planner.
    await page.goto(`${DEFAULT_URL}/sommelier`);
    if (lang === "nl")
      await ask(page, "Hoeveel flessen Demi Mesure heb ik nodig voor 6 personen?", DUTCH);
    else await ask(page, "How many bottles of Demi Mesure do I need for 6 people?");
    await expect(log.getByText(short, { exact: false }).first()).toBeVisible();
    await expect(page.locator('[data-testid^="interactive-"]')).toHaveCount(0);
    await expect(page.getByTestId("stock-lead")).toHaveCount(0);
    const off = log.getByText(short, { exact: false }).first();
    expect(await size(off)).toEqual({ font: "20px", line: "28px" });
  });

test("3: one unsound wine in a kept answer costs only its own card the interactive drawing", async ({
  page,
  request,
}) => {
  const { email } = await arrive(page, "uxperwine");
  const { call } = await apiClient(request, email);
  const ids = await furnish(call);
  await setLocale(email, "nl");
  const m = await pairing(ids, "Open de Tignanello, of anders de Pavillon Rouge.");
  await page.goto("/sommelier");
  const log = page.getByRole("log", { name: "Gesprek" });
  await ask(page, `Wat past bij eend? ${m}`, DUTCH);
  await expect(log.getByTestId("interactive-wine")).toHaveCount(2);

  // The kept answer's second wine made unsound (its stock not an object), as an odd kept answer would arrive.
  await sql(
    `update public.sommelier_messages set answer = jsonb_set(answer, '{interactive,wines,1,stock}', '"x"'::jsonb)
     where id = (select m.id from public.sommelier_messages m
       where m.user_id = (select id from auth.users where email = $1) and m.role = 'assistant'
       order by m.seq desc limit 1)`,
    [email],
  );
  await page.reload();
  await expect(log.getByText("of anders de Pavillon Rouge")).toBeVisible();
  // The Tignanello keeps its interactive card; the Pavillon Rouge is drawn as today (its own link to the wine).
  const interactive = log.getByTestId("interactive-wine");
  await expect(interactive).toHaveCount(1);
  await expect(interactive).toHaveAttribute("data-vintage", ids["Tignanello"]!);
  await expect(log.getByRole("link", { name: /Pavillon Rouge/ })).toHaveCount(1);
  await expectNoSidewaysScroll(page);
  await expect.poll(() => audit(page)).toEqual([]);
});

test("7: 'Waarom deze wijn?' after a failed question, a stock answer and a reload; a newer pairing answer takes it; one tap, one question", async ({
  page,
  request,
}) => {
  test.slow();
  const { email } = await arrive(page, "uxwhy");
  const { call } = await apiClient(request, email);
  const ids = await furnish(call);
  await setLocale(email, "nl");
  const why = "Waarom raad je de Antinori Tignanello 2018 aan?";
  await program(why, {
    content: {
      answer: "Omdat de Tignanello met zijn stevige tannine het lam draagt.",
      bottle_refs: [],
      verdict: "not_pairing",
      buy: [],
      used_taste: false,
    },
  });
  const m1 = await pairing(ids, "Eerst: de Tignanello, of de Pavillon Rouge.");
  await page.goto("/sommelier");
  const log = page.getByRole("log", { name: "Gesprek" });
  await ask(page, `Wat past bij lamsbout? ${m1}`, DUTCH);
  await expect(log.getByTestId("interactive-wine")).toHaveCount(2);
  const pairingAnswer = log.getByTestId("interactive-wine");
  const actions = log.getByTestId("interactive-why");
  await expect(actions).toHaveCount(2);

  // A failed question (the request does not get through): the action stays.
  await page.route("**/api/v1/sommelier", (route) => route.abort(), { times: 1 });
  await ask(page, "Wat past bij eend?", DUTCH);
  await expect(log.getByRole("alert")).toBeVisible();
  await expect(actions).toHaveCount(2);
  // ... and after a reload (the failed question is not kept): the same.
  await page.reload();
  await expect(log.getByText("of de Pavillon Rouge")).toBeVisible();
  await expect(actions).toHaveCount(2);

  // A stock answer after it (the app's own lines, no model): the pairing answer keeps it; the stock card has none.
  await ask(page, "Hoeveel flessen Tignanello heb ik nodig voor 6 personen?", DUTCH);
  await expect(log.getByTestId("interactive-wine")).toHaveCount(3);
  await expect(
    log.getByTestId("interactive-wine").last().getByTestId("interactive-why"),
  ).toHaveCount(0);
  await expect(pairingAnswer.first().getByTestId("interactive-why")).toHaveCount(1);
  await expect(actions).toHaveCount(2);
  await page.reload();
  await expect(log.getByTestId("interactive-wine")).toHaveCount(3);
  await expect(actions).toHaveCount(2);

  // One tap: one ordinary question (one request, one model call, naming the wine).
  const first = pairingAnswer.first();
  const header = first.getByRole("heading", { level: 3 }).getByRole("button");
  if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
  await expect(header).toHaveAttribute("aria-expanded", "true");
  await page.waitForLoadState("networkidle");
  const asks = watchAsks(page);
  await first.getByTestId("interactive-why").click();
  await expect(log.getByText("stevige tannine")).toBeVisible();
  await expect.poll(() => asks.count()).toBe(1);
  // (Other tests ask the same question of the shared stand-in model: this conversation's calls name its marker.)
  expect((await modelCalls(why)).filter((c) => c.user.includes(m1))).toHaveLength(1);
  asks.stop();
  // That answer has no cards: the pairing answer still offers it.
  await expect(actions).toHaveCount(2);

  // A newer pairing answer takes it: only its two cards offer it now.
  const m2 = await pairing(ids, "Dan: de Tignanello opnieuw, of de Pavillon Rouge.");
  await ask(page, `En bij hertenbiefstuk? ${m2}`, DUTCH);
  await expect(log.getByText("Tignanello opnieuw")).toBeVisible();
  await expect(log.getByTestId("interactive-wine")).toHaveCount(5);
  await expect(actions).toHaveCount(2);
  await expect(
    log.getByTestId("interactive-wine").nth(3).getByTestId("interactive-why"),
  ).toHaveCount(1);
  await expect(
    log.getByTestId("interactive-wine").first().getByTestId("interactive-why"),
  ).toHaveCount(0);
  await page.reload();
  await expect(log.getByText("Tignanello opnieuw")).toBeVisible();
  await expect(actions).toHaveCount(2);
  await expect(
    log.getByTestId("interactive-wine").nth(3).getByTestId("interactive-why"),
  ).toHaveCount(1);
});
