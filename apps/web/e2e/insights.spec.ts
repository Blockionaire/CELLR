import { expect, test, type APIRequestContext, type BrowserContextOptions } from "@playwright/test";
import { api, apiClient, arrive, audit, sessionToken, sql, STACK } from "./helpers";

const shot = (name: string) => `test-results/shots/${name}.png`;
const project = () => test.info().project.name;

const marker = () =>
  `[${test.info().parallelIndex}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}]`;

async function program(
  match: string,
  plan: { content?: unknown; sequence?: unknown[]; status?: number; consulted?: string[] },
) {
  const res = await fetch(`${STACK}/__test/openai`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ match, ...plan }),
  });
  expect(res.ok).toBe(true);
}

/** What a price lookup on the web answers, and the pages the "search" opened. */
const offer = (name: string, url: string, price: number) => ({
  name,
  url,
  price,
  vintage: 2015,
  bottle_ml: 750,
  same_wine: true,
});
const VALUE = {
  low: 40,
  high: 60,
  basis: "Two Dutch shops, October 2026.",
  sources: [
    offer("Wijnhandel Test", "https://wijnhandel.example/margaux-2015", 40),
    offer("Made up", "https://not-visited.example/x", 10),
    offer("Slijterij Test", "https://slijterij.example/margaux-2015", 60),
  ],
};
const CONSULTED = [
  "https://wijnhandel.example/margaux-2015?utm_source=openai",
  "https://slijterij.example/margaux-2015",
];

const PROFILE = {
  summary: "A ripe, structured Bordeaux with plenty of life ahead.",
  style: "Full-bodied red",
  grapes: ["Merlot", "Cabernet Franc"],
  tasting: "Plum, cedar and a little graphite.",
  serving_temp_min_c: 16,
  serving_temp_max_c: 18,
  decant_minutes: 45,
  abv_percent: 13.5,
  pairings: ["Roast lamb", "Hard cheese"],
  aging: "Should keep improving for another ten years.",
  body: 4,
  tannin: 4,
  sweetness: 1,
  acidity: 3,
  flavors: [
    { group: "black_fruit", notes: ["Plum", "Blackcurrant"] },
    { group: "oak", notes: ["Cedar"] },
  ],
  pairing_kinds: ["lamb", "cheese"],
  drink_from_year: 2022,
  drink_until_year: 2040,
  country_code: "FR",
  region: "Bordeaux",
  appellation: "Pauillac",
  confidence: "medium",
  evidence: "producer",
  sources: [],
};

async function furnish(
  request: APIRequestContext,
  email: string,
  m: string,
  quantity = 2,
): Promise<{ wineId: string; vintageId: string; bottleIds: string[]; token: string }> {
  const { call, token } = await apiClient(request, email);
  const wine = (
    await call<{ id: string }>(
      "post",
      "/wines",
      {
        producer: "Insight Estate",
        name: `Wine ${m}`,
        type: "red",
        countryCode: "FR",
        region: "Bordeaux",
      },
      201,
    )
  ).body;
  const added = (
    await call<{ bottleIds: string[] }>(
      "post",
      "/bottles",
      { wineId: wine.id, year: 2015, quantity, locationId: null, priceCents: 3000 },
      201,
    )
  ).body;
  const [vintage] = await sql<{ id: string }>(
    "select id from public.wine_vintages where wine_id = $1",
    [wine.id],
  );
  return { wineId: wine.id, vintageId: vintage!.id, bottleIds: added.bottleIds, token };
}

test.describe("a wine's profile", () => {
  test("ask the AI, see it as an estimate with a value, and set your own", async ({
    page,
    request,
  }) => {
    const { email } = await arrive(page, "insight");
    const m = marker();
    const { vintageId } = await furnish(request, email, m);
    // the profile first, then the price lookup (same wine name, so one plan answers both in turn)
    await program(m, { sequence: [PROFILE, VALUE], consulted: CONSULTED });

    await page.goto(`/cellar/${vintageId}`);
    await expect(page.getByTestId("worth")).toHaveCount(0);
    await page.getByRole("button", { name: "Tell me about this wine" }).click();

    const card = page.getByTestId("insight");
    await expect(card.getByText(PROFILE.summary)).toBeVisible();
    await expect(card.getByText("Merlot, Cabernet Franc")).toBeVisible();
    await expect(card.getByText("16–18 °C")).toBeVisible();
    await expect(card.getByText(/an estimate, not a fact/)).toBeVisible();
    // The taste, the aromas and the dishes, the way wine apps show them.
    const taste = page.getByTestId("taste");
    await expect(taste.getByRole("meter", { name: "Body" })).toHaveAttribute("aria-valuenow", "4");
    await expect(taste.getByText("Dark fruit")).toBeVisible();
    await expect(taste.getByText("Plum, Blackcurrant")).toBeVisible();
    await expect(page.getByTestId("pairs").getByText("Lamb", { exact: true })).toBeVisible();
    await expect(page.getByTestId("pairs").getByText("Cheese", { exact: true })).toBeVisible();

    // The value is looked up on the web, with the page it came from (the made-up one is dropped).
    await page.getByRole("button", { name: "Look up the value" }).click();
    // Half way between 40 and 60
    await expect(page.getByTestId("worth")).toContainText(/50[.,]00/);
    await expect(page.getByTestId("value")).toContainText("in shops and auctions");
    const sources = page.getByTestId("value-sources").getByRole("link");
    await expect(sources).toHaveCount(2);
    await expect(sources.first()).toHaveAttribute(
      "href",
      "https://wijnhandel.example/margaux-2015",
    );
    // ...and only once a month
    await expect(page.getByText(/Can be looked up again from/)).toBeVisible();
    // The drinking window now comes from the AI, and the page says so
    await expect(page.getByText(/An estimate by the AI/)).toBeVisible();
    // The layout's default title can appear before the vintage metadata replaces it.
    // Audit this wine's page only once that replacement has happened.
    await expect(page.locator("head > title")).toContainText(`Insight Estate Wine ${m}`);
    await page.screenshot({ path: shot(`insight-${project()}`), fullPage: true });
    expect(await audit(page)).toEqual([]);

    // Kept: no second call after a reload.
    await expect(page.getByTestId("insight").getByText(PROFILE.summary)).toBeVisible();

    // Own value wins over the estimate.
    await page.getByRole("button", { name: "Enter my own value" }).click();
    await page.getByLabel(/What is one bottle worth now/).fill("70");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByTestId("worth")).toContainText(/70[.,]00/);
    await expect(page.getByTestId("value")).toContainText("Your own value.");
    await page.getByRole("button", { name: "Change my value" }).click();
    await page.getByRole("button", { name: "Use the estimate instead" }).click();
    await expect(page.getByTestId("worth")).toContainText(/50[.,]00/);

    const calls = await (
      await fetch(`${STACK}/__test/openai/calls?match=${encodeURIComponent(m)}`)
    ).json();
    expect((calls as { calls: unknown[] }).calls).toHaveLength(2);

    // Asking again for the profile changes nothing: it is written once.
    const again = await api(
      request,
      await sessionToken(email),
      "post",
      `/cellar/${vintageId}/insight`,
    );
    expect(again.status()).toBe(200);
    const after = await (
      await fetch(`${STACK}/__test/openai/calls?match=${encodeURIComponent(m)}`)
    ).json();
    expect((after as { calls: unknown[] }).calls).toHaveLength(2);
    // ...and the value cannot be looked up again this month.
    expect(
      (
        await api(request, await sessionToken(email), "post", `/cellar/${vintageId}/value`)
      ).status(),
    ).toBe(409);
  });

  test("a catalogue wine is researched once and reused by another household; another vintage is researched", async ({
    page,
    browser,
    request,
  }) => {
    const m = marker();
    // A wine from the shared catalogue (curated, canonical), with two vintages.
    const [producer] = await sql<{ id: string }>(
      "insert into public.producers (name, status, origin, country_code) values ($1, 'canonical', 'verified', 'FR') returning id",
      [`Shared Estate ${m}`],
    );
    const [wine] = await sql<{ id: string }>(
      "insert into public.wines (producer_id, name, wine_type, country_code, region, status, origin) values ($1, $2, 'red', 'FR', 'Bordeaux', 'canonical', 'verified') returning id",
      [producer!.id, `Cuvée ${m}`],
    );
    const [v2019] = await sql<{ id: string }>(
      "insert into public.wine_vintages (wine_id, year) values ($1, 2019) returning id",
      [wine!.id],
    );
    const [v2020] = await sql<{ id: string }>(
      "insert into public.wine_vintages (wine_id, year) values ($1, 2020) returning id",
      [wine!.id],
    );
    const consulted = ["https://shared-estate.example/cuvee-2019"];
    await program(m, {
      content: {
        ...PROFILE,
        summary: "Shared Estate's cuvée: a classic, structured Bordeaux.",
        confidence: "high",
        evidence: "exact_wine",
        sources: [{ name: "Shared Estate", url: consulted[0] }],
      },
      consulted,
    });
    const researchCalls = async () =>
      (
        (await (
          await fetch(`${STACK}/__test/openai/calls?match=${encodeURIComponent(m)}`)
        ).json()) as { calls: unknown[] }
      ).calls.length;

    const households: Array<{ email: string; householdId: string; close: () => Promise<void> }> =
      [];
    for (const label of ["sharedA", "sharedB", "sharedC"]) {
      const context = await browser.newContext(test.info().project.use as BrowserContextOptions);
      const who = await arrive(await context.newPage(), label);
      households.push({ ...who, close: () => context.close() });
    }
    const [a, b, c] = households;
    const add = async (email: string, year: number) => {
      const { call } = await apiClient(request, email);
      await call(
        "post",
        "/bottles",
        { wineId: wine!.id, year, quantity: 1, locationId: null, priceCents: 2750 },
        201,
      );
    };
    const profile = async (email: string, vintageId: string) => {
      const res = await api(
        request,
        await sessionToken(email),
        "post",
        `/cellar/${vintageId}/insight`,
      );
      expect(res.status()).toBe(200);
      return (await res.json()) as { insight: { output: { summary: string } } | null };
    };

    // Household A adds Wine X 2019: one research call, and the profile becomes shared.
    await add(a!.email, 2019);
    expect((await profile(a!.email, v2019!.id)).insight?.output.summary).toContain("Shared Estate");
    expect(await researchCalls()).toBe(1);
    // Household A adds another bottle: still one.
    await add(a!.email, 2019);
    await profile(a!.email, v2019!.id);
    expect(await researchCalls()).toBe(1);
    // Household B adds the same wine and vintage: reused, no call, no AI usage, no budget.
    await add(b!.email, 2019);
    expect((await profile(b!.email, v2019!.id)).insight?.output.summary).toContain("Shared Estate");
    expect(await researchCalls()).toBe(1);
    expect(
      await sql("select 1 from public.ai_usage where household_id = $1", [b!.householdId]),
    ).toHaveLength(0);
    // Household C adds the 2020 vintage: researched, never served the 2019 profile.
    await add(c!.email, 2020);
    await profile(c!.email, v2020!.id);
    expect(await researchCalls()).toBe(2);

    // What is shared is public wine knowledge only: one row per vintage and language, no price, no household.
    const sharedRows = await sql<{ vintage_id: string; text: string }>(
      "select vintage_id, output::text as text from public.shared_wine_profiles where vintage_id in ($1, $2) order by vintage_id",
      [v2019!.id, v2020!.id],
    );
    expect(sharedRows).toHaveLength(2);
    for (const row of sharedRows) {
      expect(row.text).not.toMatch(/2750|27\.5|paid/);
      for (const h of households) expect(row.text).not.toContain(h.householdId);
    }
    expect(
      await sql<{ cache_result: string }>(
        "select cache_result from public.vintage_insights where household_id = $1",
        [b!.householdId],
      ),
    ).toEqual([{ cache_result: "hit" }]);
    for (const h of households) await h.close();
    await page.close();
  });

  test("when the AI can't, nothing is stored and the person is told kindly", async ({
    page,
    request,
  }) => {
    const { email } = await arrive(page, "insightfail");
    const m = marker();
    const { vintageId } = await furnish(request, email, m);
    await program(m, { status: 500 });

    await page.goto(`/cellar/${vintageId}`);
    await page.getByRole("button", { name: "Tell me about this wine" }).click();
    await expect(page.getByTestId("insight").getByRole("alert")).toBeVisible();
    await expect(page.getByRole("button", { name: "Tell me about this wine" })).toBeVisible();
    expect(
      await sql("select 1 from public.vintage_insights where vintage_id = $1", [vintageId]),
    ).toHaveLength(0);
  });

  test("a price without a page the search really opened is not kept; that there was none is, and it is not paid for again", async ({
    page,
    request,
  }) => {
    const { email } = await arrive(page, "insightabsurd");
    const m = marker();
    const { vintageId } = await furnish(request, email, m);
    await program(m, {
      sequence: [PROFILE, { ...VALUE, sources: [VALUE.sources[1]] }],
      consulted: CONSULTED,
    });

    await page.goto(`/cellar/${vintageId}`);
    await page.getByRole("button", { name: "Tell me about this wine" }).click();
    await expect(page.getByTestId("insight").getByText(PROFILE.summary)).toBeVisible();
    await page.getByRole("button", { name: "Look up the value" }).click();
    // An answer, not a failure: it stands where the value would, with its day, and no alert says it once more.
    const value = page.getByTestId("value");
    const missed = page.getByTestId("value-missed");
    await expect(missed).toContainText("no price with a trustworthy source was found");
    await expect(value.getByRole("alert")).toHaveCount(0);
    await expect(page.getByTestId("worth")).toHaveCount(0);
    expect(
      await sql("select 1 from public.vintage_valuations where vintage_id = $1", [vintageId]),
    ).toHaveLength(0);
    const kept = await sql<{ at: string }>(
      "select looked_up_at::text as at from public.valuation_misses where vintage_id = $1",
      [vintageId],
    );
    expect(kept).toHaveLength(1);

    // The day it was in the reader's own time zone, and a day from which it may be asked again: the first that begins
    // nowhere on earth (14 hours ahead of UTC) before the two weeks are over. No button until then.
    const lookedUp = new Date(kept[0]!.at);
    const own = await page.evaluate(
      (ms) =>
        new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" }).format(
          ms,
        ),
      lookedUp.getTime(),
    );
    const again = new Intl.DateTimeFormat("en", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(
      Math.ceil((lookedUp.getTime() + (14 * 24 + 14) * 3_600_000) / 86_400_000) * 86_400_000,
    );
    const lookUp = page.getByRole("button", { name: /Look up (the value|again)/ });
    const saidSo = async () => {
      await expect(missed).toContainText(`Looked up on ${own}`);
      await expect(value).toContainText(`Can be looked up again from ${again}`);
      await expect(lookUp).toHaveCount(0);
    };
    await saidSo();
    await page.reload();
    await saidSo();

    // Another client that asks anyway, by itself or by a tap, is refused before anything is paid for.
    const calls = async () =>
      (
        (await (
          await fetch(`${STACK}/__test/openai/calls?match=${encodeURIComponent(m)}`)
        ).json()) as { calls: unknown[] }
      ).calls.length;
    expect(await calls()).toBe(2);
    const token = await sessionToken(email);
    for (const body of [undefined, {}, { automatic: true }])
      expect((await api(request, token, "post", `/cellar/${vintageId}/value`, body)).status()).toBe(
        409,
      );
    expect(await calls()).toBe(2);

    // Two weeks later the button is back.
    await sql(
      "update public.valuation_misses set looked_up_at = now() - interval '15 days' where vintage_id = $1",
      [vintageId],
    );
    await page.reload();
    await expect(lookUp).toBeVisible();
  });

  test("a look-up whose search reports no page failed: said as that, nothing kept, and it may be tried again", async ({
    page,
    request,
  }) => {
    const { email } = await arrive(page, "insightnosearch");
    const m = marker();
    const { vintageId } = await furnish(request, email, m);
    await program(m, { sequence: [PROFILE, VALUE] });

    await page.goto(`/cellar/${vintageId}`);
    await page.getByRole("button", { name: "Tell me about this wine" }).click();
    await expect(page.getByTestId("insight").getByText(PROFILE.summary)).toBeVisible();
    await page.getByRole("button", { name: "Look up the value" }).click();
    const alert = page.getByTestId("value").getByRole("alert");
    await expect(alert).toBeVisible();
    await expect(alert).not.toContainText("No price");
    await expect(page.getByRole("button", { name: "Look up the value" })).toBeVisible();
    await expect(page.getByTestId("value-missed")).toHaveCount(0);
    expect(
      await sql("select 1 from public.valuation_misses where vintage_id = $1", [vintageId]),
    ).toHaveLength(0);
  });
});

test.describe("where a bottle came from and what it is kept for", () => {
  test("mark a bottle as a gift for a day, and Home reminds you", async ({ page, request }) => {
    const { email } = await arrive(page, "extras");
    const { vintageId } = await furnish(request, email, marker());
    const soon = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);

    await page.goto(`/cellar/${vintageId}`);
    await page
      .getByRole("button", { name: /^Details of the bottle/ })
      .first()
      .click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("radio", { name: "A gift" }).click();
    await sheet.getByLabel("Who gave it to you?").fill("Oma");
    await sheet.getByLabel("Keeping it for a special moment?").fill("Christmas dinner");
    await sheet.getByLabel("On which day?").fill(soon);
    await page.screenshot({ path: shot(`extras-sheet-${project()}`) });
    await sheet.getByRole("button", { name: "Save" }).click();

    await expect(page.getByTestId("bottle-chips")).toContainText(
      "A gift from Oma · Kept for Christmas dinner",
    );

    await page.goto("/");
    const reminders = page.getByTestId("reminders");
    await expect(reminders).toContainText("Christmas dinner");
    await expect(reminders).toContainText("In 3 days");
    await page.screenshot({ path: shot(`home-reminders-${project()}`), fullPage: true });
    expect(await audit(page)).toEqual([]);

    // A date for the occasion needs the occasion itself; clearing everything takes the reminder away.
    await page.goto(`/cellar/${vintageId}`);
    await page
      .getByRole("button", { name: /^Details of the bottle/ })
      .first()
      .click();
    await page.getByRole("dialog").getByLabel("Keeping it for a special moment?").fill("");
    await page.getByRole("dialog").getByRole("radio", { name: "Not saying" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    // the sheet closes once the server has saved it: leaving before that would race the save
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goto("/");
    await expect(page.getByTestId("reminders")).toHaveCount(0);
  });

  test("tell it while adding bottles, and it is there on the wine", async ({ page, request }) => {
    const { email } = await arrive(page, "extrasadd");
    const m = marker();
    const { wineId, vintageId } = await furnish(request, email, m, 1);

    await page.goto(`/cellar/add?wine=${wineId}&year=2018`);
    await page.getByText("More details").click();
    await page.getByRole("radio", { name: "A gift" }).click();
    await page.getByLabel("Who gave it to you?").fill("Tante Els");
    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    await expect(page.getByRole("heading", { name: "Added to your cellar." })).toBeVisible();

    const [added] = await sql<{ id: string }>(
      "select id from public.wine_vintages where wine_id = $1 and year = 2018",
      [wineId],
    );
    await page.goto(`/cellar/${added!.id}`);
    await expect(page.getByTestId("bottle-chips")).toContainText("A gift from Tante Els");
    void vintageId;
  });

  test("a bought bottle remembers where", async ({ page, request }) => {
    const { email } = await arrive(page, "extrasshop");
    const m = marker();
    const { wineId } = await furnish(request, email, m, 1);
    await page.goto(`/cellar/add?wine=${wineId}&year=2017`);
    await page.getByText("More details").click();
    await page.getByLabel("Bought at").fill("Wijnhandel Vos");
    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    await expect(page.getByRole("heading", { name: "Added to your cellar." })).toBeVisible();
    const rows = await sql<{ purchased_from: string }>(
      "select b.purchased_from from public.bottles b join public.wine_vintages v on v.id = b.vintage_id where v.wine_id = $1 and v.year = 2017",
      [wineId],
    );
    expect(rows).toEqual([{ purchased_from: "Wijnhandel Vos" }]);
  });
});

test.describe("it all stays in the household", () => {
  test("another household can neither read the profile nor change a bottle's extras", async ({
    page,
    browser,
    request,
  }) => {
    const { email } = await arrive(page, "insiso");
    const { vintageId, bottleIds, token } = await furnish(request, email, marker());
    await api(request, token, "put", `/bottles/${bottleIds[0]}/extras`, {
      acquiredHow: "gift",
      giftFrom: "Oma",
      occasionTitle: null,
      occasionOn: null,
    });

    const context = await browser.newContext(test.info().project.use as BrowserContextOptions);
    const otherPage = await context.newPage();
    const other = await arrive(otherPage, "insisoother");
    const otherToken = await sessionToken(other.email);
    expect((await api(request, otherToken, "get", `/cellar/${vintageId}/insight`)).status()).toBe(
      404,
    );
    expect((await api(request, otherToken, "post", `/cellar/${vintageId}/insight`)).status()).toBe(
      404,
    );
    expect((await api(request, otherToken, "get", `/cellar/${vintageId}/extras`)).status()).toBe(
      404,
    );
    const stolen = await api(request, otherToken, "put", `/bottles/${bottleIds[0]}/extras`, {
      acquiredHow: "bought",
      giftFrom: null,
      occasionTitle: null,
      occasionOn: null,
    });
    expect(stolen.ok()).toBe(false);
    await context.close();

    const [row] = await sql<{ acquired_how: string; gift_from: string }>(
      "select acquired_how, gift_from from public.bottle_extras where bottle_id = $1",
      [bottleIds[0]],
    );
    expect(row).toEqual({ acquired_how: "gift", gift_from: "Oma" });
  });

  test("the API wants a real shape", async ({ page, request }) => {
    const { email } = await arrive(page, "insshape");
    const { vintageId, bottleIds, token } = await furnish(request, email, marker());
    const put = (data: unknown) =>
      api(request, token, "put", `/bottles/${bottleIds[0]}/extras`, data);
    expect(
      (
        await put({ acquiredHow: "stolen", giftFrom: null, occasionTitle: null, occasionOn: null })
      ).status(),
    ).toBe(422);
    expect(
      (
        await put({
          acquiredHow: null,
          giftFrom: null,
          occasionTitle: null,
          occasionOn: "2026-12-25",
        })
      ).status(),
    ).toBe(422);
    expect(
      (
        await api(request, token, "put", `/cellar/${vintageId}/insight`, { myValueCents: -1 })
      ).status(),
    ).toBe(422);
    expect(
      (
        await api(request, token, "put", `/cellar/${vintageId}/insight`, { myValueCents: 1234 })
      ).status(),
    ).toBe(200);
    expect((await api(request, token, "get", "/reminders")).status()).toBe(200);
  });
});
