import fs from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { aiWindow, apiClient, arrive, audit, INTERACTIVE_URL, settled } from "./helpers";
import { makeBottlePng, publishArt } from "./hero-art";
import {
  ask,
  DUTCH,
  expectNoSidewaysScroll,
  marker,
  modelCalls,
  program,
  refOf,
  setLocale,
} from "./sommelier-v1plus";

/**
 * SOMMELIER INTERACTIVE UX 1.0, THE MINI WINE CARD AND THE SERVING CARD (PR B; blueprint §4.1 and §4.4). On the
 * server with the switch `sommelier_interactive` on: each wine of an answer is a small card that opens in place, by
 * tap and by keyboard, without a single request; open, it shows how to serve the wine (the answer's own facts, as a
 * fiche and as steps that can be ticked), where it lies and the way to its page. Phone (390, 360 and 320 wide) and
 * desktop, Dutch and English, light and dark.
 */

test.use({ baseURL: INTERACTIVE_URL });

const SHOTS = "test-results/shots";
const shot = (name: string) => `${SHOTS}/cards-${name}-${test.info().project.name}.png`;
/** The collapsed card is about 110–120 px high (blueprint §4.1); this is the most it may be. */
const COLLAPSED_MAX = 130;
/** A picture of one card leaves out what floats over the page (the question field, the bottom bar). */
const BARE = ".fixed { visibility: hidden !important; }";

const LONG = "Réserve de la Comtesse";

/** A fridge with two wines in it (one with a 2D picture, one with a bottle kept for an occasion) and one loose. */
async function cellar(page: Page, call: Awaited<ReturnType<typeof apiClient>>["call"]) {
  const fridge = (
    await call<{ id: string }>(
      "post",
      "/storage",
      { label: "Wine fridge", kind: "fridge", rows: 4, cols: 6 },
      201,
    )
  ).body;
  const add = async (
    wine: Record<string, unknown>,
    year: number,
    quantity: number,
    locationId: string | null,
  ) => {
    const w = (await call<{ id: string }>("post", "/wines", wine, 201)).body;
    const { bottleIds } = (
      await call<{ bottleIds: string[] }>(
        "post",
        "/bottles",
        { wineId: w.id, year, quantity, locationId },
        201,
      )
    ).body;
    return { wineId: w.id, bottleIds };
  };
  const tignanello = await add(
    { producer: "Antinori", name: "Tignanello", type: "red", countryCode: "IT", region: "Tuscany" },
    2018,
    6,
    fridge.id,
  );
  const comtesse = await add(
    {
      producer: "Château Pichon Longueville Comtesse de Lalande",
      name: LONG,
      type: "red",
      countryCode: "FR",
      region: "Bordeaux",
    },
    2016,
    3,
    fridge.id,
  );
  await add(
    { producer: "Domaine Loose", name: "Sans Place", type: "white", countryCode: "FR" },
    2022,
    1,
    null,
  );
  const on = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
  await call(
    "put",
    `/bottles/${comtesse.bottleIds[0]}/extras`,
    { acquiredHow: null, giftFrom: null, occasionTitle: "Jubilee", occasionOn: on },
    200,
  );
  await publishArt(tignanello.wineId, await makeBottlePng(page, "#1f2a1c", "#efe6d0"));
  const items = (
    await call<{ items: Array<{ vintageId: string; wineName: string }> }>(
      "get",
      "/cellar",
      undefined,
      200,
    )
  ).body.items;
  return Object.fromEntries(items.map((i) => [i.wineName, i.vintageId])) as Record<string, string>;
}

/** An answer of the (fake) model that points at the three wines. */
async function advise(ids: Record<string, string>, text: string) {
  const m = marker();
  await program(m, {
    content: {
      answer: text,
      bottle_refs: [refOf(ids["Tignanello"]!), refOf(ids[LONG]!), refOf(ids["Sans Place"]!)],
      verdict: "match",
      buy: [],
      used_taste: false,
    },
  });
  return m;
}

const header = (card: Locator) => card.getByRole("heading", { level: 3 }).getByRole("button");
const height = async (l: Locator) => Math.round((await l.boundingBox())!.height);

/** Requests to the app's API from here on (a local interaction makes none). */
function apiRequests(page: Page) {
  const seen: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api")) seen.push(`${r.method()} ${r.url()}`);
  });
  return seen;
}

function record(name: string, value: unknown) {
  const file = `${SHOTS}/cards-heights-${test.info().project.name}.json`;
  fs.mkdirSync(SHOTS, { recursive: true });
  const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  fs.writeFileSync(file, JSON.stringify({ ...all, [name]: value }, null, 2));
}

test("an answer's wines are small cards that open in place: by tap and by keyboard, with no request", async ({
  page,
  request,
  isMobile,
}) => {
  test.slow();
  test.setTimeout(240_000);
  const { email, householdId } = await arrive(page, "cardsnl");
  const { call } = await apiClient(request, email);
  const ids = await cellar(page, call);
  await setLocale(email, "nl");
  // A window the app knows, so the card carries its phase.
  await aiWindow(householdId, "Tignanello", 2024, 2034);
  const m = await advise(ids, "Open de Tignanello; de Comtesse of de witte kan ook.");
  await page.goto("/sommelier");
  const log = page.getByRole("log", { name: "Gesprek" });
  await ask(page, `Wat past bij lamsbout? ${m}`, DUTCH);
  await expect(log.getByText("de Comtesse of de witte kan ook")).toBeVisible();

  const cards = log.getByTestId("interactive-wine");
  await expect(cards).toHaveCount(3);
  const [tignanello, comtesse, loose] = [cards.nth(0), cards.nth(1), cards.nth(2)];

  // Collapsed: producer, wine, vintage, the counted bottles (with the reserved one), the phase; nothing else.
  await expect(header(tignanello)).toHaveAttribute("aria-expanded", "false");
  await expect(header(tignanello)).toContainText("Antinori");
  await expect(header(tignanello)).toContainText("Tignanello");
  await expect(header(tignanello)).toContainText("2018");
  await expect(tignanello.getByTestId("interactive-stock")).toHaveText("6 flessen · 6 vrij");
  await expect(tignanello.getByTestId("interactive-reserved")).toHaveCount(0);
  await expect(header(tignanello)).toContainText("Op zijn best");
  await expect(comtesse.getByTestId("interactive-stock")).toHaveText("3 flessen · 2 vrij");
  await expect(comtesse.getByTestId("interactive-reserved")).toHaveText("1 gereserveerd");
  // The button is named by the wine; its figures and phase describe it.
  await expect(header(tignanello)).toHaveAccessibleName("Antinori Tignanello 2018");
  await expect(header(tignanello)).toHaveAccessibleDescription(/6 flessen · 6 vrij.*Op zijn best/);
  await expect(header(comtesse)).toHaveAccessibleName(
    `Château Pichon Longueville Comtesse de Lalande ${LONG} 2016`,
  );
  await expect(header(loose)).toContainText("1 fles · 1 vrij");
  // The picture: the library's 2D picture where the wine has one, the drawn bottle on its stage otherwise.
  await expect(tignanello.locator('[data-art="true"] img')).toBeVisible();
  await expect(comtesse.locator("[data-art]")).toHaveCount(0);
  await expect(comtesse.locator('svg[viewBox="0 0 100 320"]')).toBeVisible();
  for (const card of [tignanello, comtesse, loose]) {
    await expect(card.getByTestId("interactive-serving")).toBeHidden();
    await expect(card.getByTestId("interactive-view")).toBeHidden();
  }
  // "Take this bottle" is the first card's footer, beside the header button; the others have it inside, when open.
  await expect(tignanello.getByTestId("interactive-take")).toBeVisible();
  await expect(tignanello.getByTestId("interactive-take")).toHaveAttribute(
    "href",
    `/cellar/${ids["Tignanello"]}?pick=1`,
  );
  await expect(log.locator('[data-testid="interactive-take"]:visible')).toHaveCount(1);
  expect(await header(tignanello).locator("a, button").count()).toBe(0);

  // The collapsed height at every width, and no sideways scroll.
  const sizes = isMobile
    ? [
        { width: 390, height: 844 },
        { width: 360, height: 740 },
        { width: 320, height: 640 },
      ]
    : [{ width: 1280, height: 800 }];
  for (const size of sizes) {
    await page.setViewportSize(size);
    await settled(log);
    const measured = {
      firstHeader: await height(header(tignanello)),
      firstCardWithFooter: await height(tignanello),
      reservedLongName: await height(comtesse),
      noPlace: await height(loose),
    };
    record(`collapsed-${size.width}`, measured);
    // The long name with a reserved bottle may wrap on the narrowest phone; everywhere else each card holds.
    expect(measured.firstHeader, `header at ${size.width}`).toBeLessThanOrEqual(COLLAPSED_MAX);
    expect(measured.noPlace, `card at ${size.width}`).toBeLessThanOrEqual(COLLAPSED_MAX);
    if (size.width >= 360)
      expect(measured.reservedLongName, `card at ${size.width}`).toBeLessThanOrEqual(
        COLLAPSED_MAX + 28,
      );
    expect((await header(tignanello).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // A wrapped figure starts its line where the first one does: its dot is clipped, never left dangling.
    const stockBox = (await comtesse.getByTestId("interactive-stock").boundingBox())!;
    const reservedBox = (await comtesse.getByTestId("interactive-reserved").boundingBox())!;
    if (reservedBox.y > stockBox.y + 4)
      expect(Math.abs(reservedBox.x - stockBox.x), `wrap at ${size.width}`).toBeLessThanOrEqual(1);
    else expect(reservedBox.x).toBeGreaterThan(stockBox.x + stockBox.width);
    await expectNoSidewaysScroll(page);
    if (size.width !== 320) await expect.poll(() => audit(page)).toEqual([]);
    await page.screenshot({ path: shot(`collapsed-nl-light-${size.width}`), fullPage: true });
  }
  if (isMobile) await page.setViewportSize({ width: 360, height: 740 });

  // From here on: no request to the API and no model call, whatever is opened, closed or ticked.
  await page.waitForLoadState("networkidle");
  const api = apiRequests(page);

  // By tap (or click).
  const press = (l: Locator) => (isMobile ? l.tap() : l.click());
  await press(header(tignanello));
  await expect(header(tignanello)).toHaveAttribute("aria-expanded", "true");
  await expect(tignanello.getByTestId("interactive-serving")).toBeVisible();
  await settled(tignanello);
  // The others stay as they were; a second one opens beside it.
  await expect(header(comtesse)).toHaveAttribute("aria-expanded", "false");
  await press(header(comtesse));
  await expect(comtesse.getByTestId("interactive-view")).toBeVisible();
  await expect(comtesse.getByTestId("interactive-take")).toBeVisible();
  await expect(comtesse.getByTestId("interactive-take")).toHaveAttribute(
    "href",
    `/cellar/${ids[LONG]}?pick=1`,
  );
  await expect(header(tignanello)).toHaveAttribute("aria-expanded", "true");
  await press(header(comtesse));
  await expect(header(comtesse)).toHaveAttribute("aria-expanded", "false");
  await expect(comtesse.getByTestId("interactive-view")).toBeHidden();

  // Open: type and origin, the serving fiche with its basis, the steps, the place and the way to the wine.
  await expect(tignanello.getByTestId("interactive-origin")).toContainText(
    "Rood · Tuscany, Italië",
  );
  const serving = tignanello.getByTestId("interactive-serving");
  await expect(serving.locator("[data-cell]")).toHaveCount(4);
  await expect(serving.locator('[data-cell="temperature"] [data-value]')).toHaveText(
    /^\d+–\d+ °C$/,
  );
  await expect(serving.getByTestId("interactive-serving-basis")).toHaveText("vuistregel");
  await expect(tignanello.getByTestId("interactive-noserve")).toHaveCount(0);
  const where = tignanello.getByTestId("interactive-where");
  await expect(where).toHaveAttribute("href", `/cellar/${ids["Tignanello"]}?where=1`);
  await expect(where).toContainText("Ligt in Wine fridge");
  await expect(tignanello.getByTestId("interactive-view")).toHaveAttribute(
    "href",
    `/cellar/${ids["Tignanello"]}`,
  );
  // Every control is big enough to tap.
  for (const control of await tignanello.locator("a:visible, button:visible").all())
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // The steps are the fiche's facts; a step is ticked on the screen only.
  const steps = serving.getByTestId("interactive-serving-steps").getByRole("button");
  const temperature = await serving.locator('[data-cell="temperature"] [data-value]').innerText();
  await expect(steps.last()).toContainText(temperature);
  await expect(steps.first()).toHaveAttribute("aria-pressed", "false");
  await press(steps.first());
  await expect(steps.first()).toHaveAttribute("aria-pressed", "true");
  await expectNoSidewaysScroll(page);
  await expect.poll(() => audit(page)).toEqual([]);
  await page.screenshot({ path: shot("expanded-nl-light"), fullPage: true });
  await serving.screenshot({ path: shot("serving-nl-light"), style: BARE });
  await press(steps.first());
  await expect(steps.first()).toHaveAttribute("aria-pressed", "false");

  // A wine without a place says so, and has no link to "where is it?".
  await press(header(loose));
  await expect(loose.getByTestId("interactive-where")).toHaveText("Nog geen plek");
  await expect(loose.locator('a[href*="where=1"]')).toHaveCount(0);
  await settled(loose);
  await loose.scrollIntoViewIfNeeded();
  await loose.screenshot({ path: shot("no-place-nl-light"), style: BARE });
  await press(header(loose));

  // By keyboard: Enter and Space on the header button.
  await header(comtesse).focus();
  await page.keyboard.press("Enter");
  await expect(header(comtesse)).toHaveAttribute("aria-expanded", "true");
  await expect(comtesse.getByTestId("interactive-serving")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(header(comtesse)).toHaveAttribute("aria-expanded", "false");
  await expect(comtesse.getByTestId("interactive-serving")).toBeHidden();
  await page.keyboard.press("Space");
  await expect(header(comtesse)).toHaveAttribute("aria-expanded", "true");
  // Tab goes on into the open card: the first step.
  await page.keyboard.press("Tab");
  await expect(
    comtesse.getByTestId("interactive-serving-steps").getByRole("button").first(),
  ).toBeFocused();
  await page.keyboard.press("Space");
  await expect(
    comtesse.getByTestId("interactive-serving-steps").getByRole("button").first(),
  ).toHaveAttribute("aria-pressed", "true");
  await header(comtesse).focus();
  await page.keyboard.press("Enter");
  await expect(header(comtesse)).toHaveAttribute("aria-expanded", "false");

  // Dark: the same card, collapsed and open.
  await page.emulateMedia({ colorScheme: "dark" });
  await settled(log);
  await expect.poll(() => audit(page)).toEqual([]);
  await page.screenshot({ path: shot("expanded-nl-dark"), fullPage: true });
  await tignanello
    .getByTestId("interactive-serving")
    .screenshot({ path: shot("serving-nl-dark"), style: BARE });
  await press(header(tignanello));
  await expect(header(tignanello)).toHaveAttribute("aria-expanded", "false");
  await expect(tignanello.getByTestId("interactive-serving")).toBeHidden();
  await expect.poll(() => audit(page)).toEqual([]);
  await page.screenshot({ path: shot("collapsed-nl-dark"), fullPage: true });
  await page.emulateMedia({ colorScheme: "light" });

  // Nothing was asked of the server in all of that.
  expect(api).toEqual([]);
  expect(await modelCalls(m)).toHaveLength(1);
});

test("with reduced motion the card simply opens and closes; its links lead to the wine and to 'where is it?'", async ({
  page,
  request,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
  const { email } = await arrive(page, "cardsnav");
  const { call } = await apiClient(request, email);
  const ids = await cellar(page, call);
  const m = await advise(ids, "Open the Tignanello; the Comtesse or the white would do too.");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/sommelier");
  const log = page.getByRole("log", { name: "Conversation" });
  await ask(page, `What goes with roast lamb? ${m}`);
  const cards = log.getByTestId("interactive-wine");
  await expect(cards).toHaveCount(3);
  const tignanello = cards.nth(0);
  const press = (l: Locator) => (isMobile ? l.tap() : l.click());
  // With reduced motion the card simply opens and closes: open, its panel is whole and opaque within a frame or
  // two (never left at the closed glide's height 0 or opacity 0).
  await press(header(tignanello));
  await expect(tignanello.getByTestId("interactive-serving")).toBeVisible();
  const panel = page.locator(`[id="${await header(tignanello).getAttribute("aria-controls")}"]`);
  await expect
    .poll(
      () =>
        panel.evaluate((el) => ({
          opacity: getComputedStyle(el).opacity,
          whole: el.getBoundingClientRect().height >= el.scrollHeight - 1,
          inert: (el as HTMLElement).inert,
        })),
      { timeout: 1_000 },
    )
    .toEqual({ opacity: "1", whole: true, inert: false });
  expect((await panel.boundingBox())!.height).toBeGreaterThan(200);
  await press(header(tignanello));
  await expect(tignanello.getByTestId("interactive-serving")).toBeHidden();
  await press(header(tignanello));
  await page.emulateMedia({ reducedMotion: "no-preference" });

  // The links lead to the wine's page, and to "where is it?" on it.
  await press(tignanello.getByTestId("interactive-view"));
  await expect(page).toHaveURL(new RegExp(`/cellar/${ids["Tignanello"]}$`));
  await expect(page.getByRole("heading", { name: /Tignanello/ }).first()).toBeVisible();
  await page.goBack();
  await expect(cards).toHaveCount(3);
  await press(header(tignanello));
  await press(tignanello.getByTestId("interactive-where"));
  await expect(page).toHaveURL(new RegExp(`/cellar/${ids["Tignanello"]}\\?where=1$`));
  await expect(page.getByTestId("where-sheet")).toBeVisible();
});

test("in English, and a stock answer's card: open at once, with no serving facts and no serving card", async ({
  page,
  request,
  isMobile,
}) => {
  test.slow();
  if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
  const { email } = await arrive(page, "cardsen");
  const { call } = await apiClient(request, email);
  const ids = await cellar(page, call);
  const m = await advise(ids, "Open the Tignanello; the Comtesse or the white would do too.");
  await page.goto("/sommelier");
  const log = page.getByRole("log", { name: "Conversation" });
  await ask(page, `What goes with roast lamb? ${m}`);
  await expect(log.getByText("the Comtesse or the white would do too")).toBeVisible();
  const cards = log.getByTestId("interactive-wine");
  await expect(cards).toHaveCount(3);
  const press = (l: Locator) => (isMobile ? l.tap() : l.click());

  await expect(cards.nth(1).getByTestId("interactive-stock")).toHaveText("3 bottles · 2 free");
  await expect(cards.nth(1).getByTestId("interactive-reserved")).toHaveText("1 reserved");
  await expect(header(cards.nth(0))).toHaveAccessibleName("Antinori Tignanello 2018");
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await settled(log);
    await expect.poll(() => audit(page)).toEqual([]);
    await page.screenshot({ path: shot(`collapsed-en-${scheme}`), fullPage: true });
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForLoadState("networkidle");
  const api = apiRequests(page);
  await press(header(cards.nth(1)));
  const serving = cards.nth(1).getByTestId("interactive-serving");
  await expect(serving).toBeVisible();
  await settled(cards.nth(1));
  await expect(serving.getByRole("heading", { name: "Serving" })).toBeVisible();
  await expect(serving.getByTestId("interactive-serving-basis")).toHaveText("rule of thumb");
  await expect(cards.nth(1).getByTestId("interactive-origin")).toContainText(
    "Red · Bordeaux, France",
  );
  await expect(cards.nth(1).getByTestId("interactive-where")).toContainText("In Wine fridge");
  await expect(cards.nth(1).getByTestId("interactive-view")).toContainText("View wine");
  await expectNoSidewaysScroll(page);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await settled(log);
    await expect.poll(() => audit(page)).toEqual([]);
    await page.screenshot({ path: shot(`expanded-en-${scheme}`), fullPage: true });
  }
  await page.emulateMedia({ colorScheme: "light" });
  expect(api).toEqual([]);

  // A stock question about the wine just shown: the app's own answer, whose card starts open. It carries no
  // serving facts (they belong to an answer whose words were checked against them), so no serving card.
  const m2 = marker();
  await program(m2, {
    content: {
      answer: "The Tignanello 2018 is a powerful Tuscan.",
      bottle_refs: [refOf(ids["Tignanello"]!)],
      verdict: "not_pairing",
      buy: [],
      used_taste: false,
    },
  });
  await ask(page, `Tell me about the Tignanello ${m2}`);
  await expect(log.getByText("powerful Tuscan")).toBeVisible();
  const m3 = marker();
  await ask(page, `How many bottles do I need for 6 people and how many of those do I have? ${m3}`);
  await expect(log.getByText("6 free to open.", { exact: false })).toBeVisible();
  expect(await modelCalls(m3)).toHaveLength(0);
  await expect(cards).toHaveCount(5);
  const stock = cards.nth(4);
  await expect(header(stock)).toHaveAttribute("aria-expanded", "true");
  await expect(stock.getByTestId("interactive-serving")).toHaveCount(0);
  // No serving facts: no serving card, and no line about it.
  await expect(stock.getByTestId("interactive-noserve")).toHaveCount(0);
  await expect(stock.getByRole("heading", { name: "Serving" })).toHaveCount(0);
  await expect(stock.getByTestId("interactive-where")).toBeVisible();
  await settled(stock);
  await expectNoSidewaysScroll(page);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await settled(log);
    await expect.poll(() => audit(page)).toEqual([]);
    await stock.scrollIntoViewIfNeeded();
    await stock.screenshot({ path: shot(`no-serving-en-${scheme}`), style: BARE });
  }
  await page.emulateMedia({ colorScheme: "light" });

  // Brought back with reduced motion: the card that starts open is open, its panel whole and opaque.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await expect(cards).toHaveCount(5);
  await expect(header(cards.nth(4))).toHaveAttribute("aria-expanded", "true");
  await expect(cards.nth(4).getByTestId("interactive-where")).toBeVisible();
  const panel = page.locator(`[id="${await header(cards.nth(4)).getAttribute("aria-controls")}"]`);
  await expect
    .poll(() =>
      panel.evaluate((el) => ({
        opacity: getComputedStyle(el).opacity,
        whole: el.getBoundingClientRect().height >= el.scrollHeight - 1,
        inert: (el as HTMLElement).inert,
      })),
    )
    .toEqual({ opacity: "1", whole: true, inert: false });
});
