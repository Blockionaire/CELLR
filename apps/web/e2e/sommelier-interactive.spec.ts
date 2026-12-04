import { expect, test, type Page } from "@playwright/test";
import { apiClient, arrive, audit, INTERACTIVE_URL, sessionToken } from "./helpers";
import {
  ask,
  askAt,
  chosen,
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
 * SOMMELIER INTERACTIVE UX 1.0, THE FOUNDATION (PR A). With the switch `sommelier_interactive` on (its own server,
 * playwright.config.ts), a chat answer with cards carries the app's own counted facts per wine and the chat draws
 * them, plainly: stock, where it lies (a link that opens the wine page's "where is it?"), the drinking window and
 * how to serve it. The same answer is drawn after a reload, from the kept conversation. A stock answer about one
 * wine is still the app's own lines without a model. With the switch off (the default server) nothing of this is
 * sent or drawn.
 */

const shot = (name: string) => `test-results/shots/${name}-${test.info().project.name}.png`;
const drawn = (page: Page) => page.locator('[data-testid^="interactive-"]');

async function advice(ids: Record<string, string>, text: string) {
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

test.describe("the switch off (the default server)", () => {
  test("an answer with cards carries no interactive part, and nothing of it is drawn, also after a reload", async ({
    page,
    request,
  }) => {
    const { email } = await arrive(page, "uxoff");
    const { call } = await apiClient(request, email);
    const ids = await furnish(call);
    const m = await advice(ids, "The Tignanello, or the Pavillon Rouge.");
    await page.goto("/sommelier");
    const log = page.getByRole("log", { name: "Conversation" });
    await ask(page, `What goes with roast lamb? ${m}`);
    await expect(log.getByText("or the Pavillon Rouge")).toBeVisible();
    await expect(log.getByRole("link", { name: /Tignanello/ }).first()).toBeVisible();
    await expect(drawn(page)).toHaveCount(0);
    await page.reload();
    await expect(log.getByText("or the Pavillon Rouge")).toBeVisible();
    await expect(drawn(page)).toHaveCount(0);

    // The same question, asked of both servers: only the one with the switch adds the part, and adds nothing else.
    const token = await sessionToken(email);
    const m2 = await advice(ids, "Again the Tignanello, or the Pavillon Rouge.");
    const off = await askAt(request, DEFAULT_URL, token, `And with venison? ${m2}`);
    expect(off).not.toHaveProperty("interactive");
    expect(off.bottles).toHaveLength(2);
    const m3 = await advice(ids, "Again the Tignanello, or the Pavillon Rouge.");
    const on = await askAt(request, INTERACTIVE_URL, token, `And with venison? ${m3}`);
    expect(chosen(on)).toEqual(chosen(off));
    const part = on.interactive as { v: number; wines: Array<{ vintageId: string }> };
    expect(part.v).toBe(1);
    expect(part.wines.map((w) => w.vintageId)).toEqual([ids["Tignanello"], ids["Pavillon Rouge"]]);
  });
});

test.describe("the switch on", () => {
  test.use({ baseURL: INTERACTIVE_URL });

  test("an answer with cards: each wine with its counted stock, place, window and serving; kept over a reload; the place opens 'where is it?'", async ({
    page,
    request,
    isMobile,
  }) => {
    if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
    const { email } = await arrive(page, "uxon");
    const { call } = await apiClient(request, email);
    const ids = await furnish(call);
    await setLocale(email, "nl");
    const m = await advice(ids, "Open de Tignanello, of anders de Pavillon Rouge.");
    await page.goto("/sommelier");
    const log = page.getByRole("log", { name: "Gesprek" });
    await ask(page, `Wat past bij lamsbout? ${m}`, DUTCH);
    await expect(log.getByText("of anders de Pavillon Rouge")).toBeVisible();
    expect(await modelCalls(m)).toHaveLength(1);

    const wines = log.getByTestId("interactive-wine");
    await expect(wines).toHaveCount(2);
    const tignanello = wines.filter({ hasText: "Tignanello" });
    await expect(tignanello.getByTestId("interactive-stock")).toHaveText("6 flessen · 6 vrij");
    await expect(
      wines.filter({ hasText: "Pavillon Rouge" }).getByTestId("interactive-stock"),
    ).toHaveText("3 flessen · 3 vrij");
    // The card is collapsed at first (PR B); its header button opens the rest in place.
    const open = tignanello.getByRole("heading", { level: 3 }).getByRole("button");
    await expect(open).toHaveAttribute("aria-expanded", "false");
    await open.click();
    const where = tignanello.getByRole("link", { name: /Wine fridge/ });
    await expect(where).toHaveAttribute("href", `/cellar/${ids["Tignanello"]}?where=1`);
    await expect(tignanello.getByTestId("interactive-window")).toBeVisible();
    // Serving facts are the answer's own annotation (the part `annotate` runs here), with what they rest on.
    await expect(tignanello.getByTestId("interactive-serving")).toContainText("°C");
    await expect(tignanello.getByTestId("interactive-serving-basis")).not.toBeEmpty();
    // Today's card is still there, with its way to take the bottle.
    await expect(tignanello.locator(`a[href="/cellar/${ids["Tignanello"]}?pick=1"]`)).toBeVisible();
    // No planner is open for advice, and the newest answer does not say when it was counted.
    await expect(log.getByTestId("interactive-planner").first()).toBeHidden();
    await expect(log.getByTestId("interactive-counted")).toHaveCount(0);
    await expectNoSidewaysScroll(page);
    await expect.poll(() => audit(page)).toEqual([]);
    await page.screenshot({ path: shot("sommelier-interactive-nl"), fullPage: true });

    // The kept answer is drawn the same after a reload, and says when it was counted.
    await page.reload();
    await expect(log.getByText("of anders de Pavillon Rouge")).toBeVisible();
    await expect(wines).toHaveCount(2);
    await expect(tignanello.getByTestId("interactive-stock")).toHaveText("6 flessen · 6 vrij");
    await expect(tignanello.getByTestId("interactive-serving")).toContainText("°C");
    await expect(log.getByTestId("interactive-counted")).toContainText("Geteld");
    await expect.poll(() => audit(page)).toEqual([]);
    await open.click();

    // The place is the way to the wine page's own "where is it?".
    await where.click();
    await expect(page).toHaveURL(new RegExp(`/cellar/${ids["Tignanello"]}\\?where=1$`));
    await expect(page.getByTestId("where-sheet")).toBeVisible();
    await expect.poll(() => audit(page)).toEqual([]);
  });

  test("a stock answer about one wine: the app's own lines, no model asked, and its numbers beside it", async ({
    page,
    request,
  }) => {
    const { email } = await arrive(page, "uxstock");
    const { call } = await apiClient(request, email);
    const ids = await furnish(call);
    const m1 = marker();
    await program(m1, {
      content: {
        answer: "The Tignanello 2018 is a powerful Tuscan.",
        bottle_refs: [refOf(ids["Tignanello"]!)],
        verdict: "not_pairing",
        buy: [],
        used_taste: false,
      },
    });
    await page.goto("/sommelier");
    const log = page.getByRole("log", { name: "Conversation" });
    await ask(page, `Tell me about the Tignanello ${m1}`);
    await expect(log.getByText("powerful Tuscan")).toBeVisible();

    const m2 = marker();
    await ask(
      page,
      `How many bottles do I need for 6 people and how many of those do I have? ${m2}`,
    );
    await expect(
      log.getByText(
        "Antinori Tignanello 2018: 6 bottles in your cellar, 0 reserved, 6 free to open.",
      ),
    ).toBeVisible();
    expect(await modelCalls(m2)).toHaveLength(0);
    const planner = log.getByTestId("interactive-planner").last();
    await expect(planner).toBeVisible();
    await expect(planner.getByTestId("interactive-verdict")).toHaveText(
      "More than enough: 3 to spare",
    );
    await expect(planner.getByTestId("interactive-need")).toContainText(
      "3 bottles of 75 cl needed",
    );
    await expect(planner.getByTestId("interactive-free")).toHaveText("6 bottles free to open");
    await expectNoSidewaysScroll(page);
    await expect.poll(() => audit(page)).toEqual([]);
    await page.screenshot({ path: shot("sommelier-interactive-stock"), fullPage: true });

    // Kept with the answer: the same numbers after a reload (still the newest turn), with when they were counted.
    await page.reload();
    await expect(log.getByText("6 free to open.", { exact: false }).last()).toBeVisible();
    await expect(log.getByTestId("interactive-wine")).toHaveCount(2);
    await expect(planner.getByTestId("interactive-verdict")).toHaveText(
      "More than enough: 3 to spare",
    );
    await expect(log.getByTestId("interactive-planner").first()).toBeHidden();
    await expect(log.getByTestId("interactive-counted").last()).toContainText("Counted");
    expect(await modelCalls(m2)).toHaveLength(0);
  });

  test("?where=1 on a wine without a place is ignored; ?pick=1 wins over it", async ({
    page,
    request,
  }) => {
    const { email } = await arrive(page, "uxwhere");
    const { call } = await apiClient(request, email);
    const ids = await furnish(call);
    const w = (
      await call<{ id: string }>(
        "post",
        "/wines",
        {
          producer: "Domaine Loose",
          name: "Sans Place",
          type: "red",
          countryCode: "FR",
          region: "Rhône",
        },
        201,
      )
    ).body;
    await call(
      "post",
      "/bottles",
      { wineId: w.id, year: 2020, quantity: 1, locationId: null },
      201,
    );
    const cellar = (
      await call<{ items: Array<{ vintageId: string; wineName: string }> }>(
        "get",
        "/cellar",
        undefined,
        200,
      )
    ).body;
    const loose = cellar.items.find((i) => i.wineName === "Sans Place")!.vintageId;

    await page.goto(`/cellar/${loose}?where=1`);
    await expect(page.getByRole("heading", { name: /Sans Place/ }).first()).toBeVisible();
    await expect(page.getByTestId("where-sheet")).toHaveCount(0);

    await page.goto(`/cellar/${ids["Tignanello"]}?where=1`);
    await expect(page.getByTestId("where-sheet")).toBeVisible();

    await page.goto(`/cellar/${ids["Tignanello"]}?pick=1&where=1`);
    await expect(page.getByRole("heading", { name: /Tignanello/ }).first()).toBeVisible();
    await expect(page.getByTestId("where-sheet")).toHaveCount(0);
  });
});
