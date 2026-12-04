import { expect, test, type BrowserContextOptions, type Page } from "@playwright/test";
import { apiClient, arrive, MILESTONE1_URL, sql, stamp } from "./helpers";

/**
 * Go-live acceptance of milestone 1 (docs/sprints/ratings/ACTIVATION.md, C3–C4): the switches production will have
 * (external ratings, sources panel, wine search; community reviews and the scan resolver off), on their own test
 * server. What a signed-in person does from the search to the rating, and what must never happen on the way: a
 * wine linked to an external record without an admin's decision, a rating that is not real, another household's
 * wines, a community score. Every source, record and rating here is fictitious, written by these tests.
 */
test.use({ baseURL: MILESTONE1_URL });

const marker = () => `${test.info().parallelIndex}${stamp()}`;
const SEARCH_LABEL = "Search your wines, or add a new one";
const combobox = (page: Page) => page.getByRole("combobox", { name: SEARCH_LABEL });
const options = (page: Page) => page.getByTestId("wine-option");
/** The results whose wine name is exactly this (a reserve is never counted as the wine it resembles). */
const named = (page: Page, name: string) =>
  options(page).filter({ has: page.getByText(name, { exact: true }) });

// 2019: 120 ratings, average 958 / 240 = 3.99 stars; NV: 8 ratings, 53 / 16 = 3.31. In half stars (0.5 … 5.0).
const DIST_2019 = [0, 1, 0, 3, 0, 12, 18, 46, 22, 18];
const DIST_NV = [0, 0, 0, 1, 0, 2, 3, 2, 0, 0];
const count = (d: number[]) => d.reduce((a, n) => a + n, 0);
const sumHalf = (d: number[]) => d.reduce((a, n, i) => a + n * (i + 1), 0);

type RecordSeed = { key: string; producer: string; name: string; rated: boolean };

/**
 * A public source of CELLR's own fictitious records, cleared to show ratings, with these records; a rated record has
 * 2019 and NV ratings and none for 2018 or 2020. Its own provider id per test, so switching it off touches no other.
 */
async function seedSource(m: string, records: RecordSeed[]) {
  const provider = `e2e_m1_${m}`.toLowerCase().slice(0, 30);
  const providerName = `Mijlpaalbron ${m}`;
  await sql("select public.catalog_provider_register($1::jsonb)", [
    JSON.stringify({ id: provider, name: providerName }),
  ]);
  await sql("select public.admin_catalog_provider_rights($1, $2::jsonb, $3, $4)", [
    provider,
    JSON.stringify({
      license: "CC0-1.0",
      attribution: "CELLR test fixture (not real data)",
      may_store: true,
      may_display: true,
      commercial_use: true,
      may_display_ratings: true,
      rights_status: "verified",
      rights_evidence: "Fictitious records written by CELLR for its own end-to-end tests",
      rights_verified_at: "2026-11-29",
      rights_verified_by: "e2e",
      search_scope: "public",
    }),
    "CELLR's own test data",
    "e2e",
  ]);
  const [run] = await sql<{ id: string }>(
    "select public.catalog_import_run_start($1, 'e2e-1', null, null, null, now()) as id",
    [provider],
  );
  await sql("select public.catalog_external_import($1, $2, $3::jsonb, true)", [
    provider,
    run!.id,
    JSON.stringify(
      records.map((r) => ({
        external_id: `${r.key}${m}`,
        producer: r.producer,
        name: r.name,
        wine_type: "red",
        country_code: "FR",
        region: "Bourgogne",
        vintages: [2018, 2019, 2020],
      })),
    ),
  ]);
  await sql("select public.catalog_import_run_finish($1, false, '{}'::jsonb)", [run!.id]);
  const rated = records.filter((r) => r.rated);
  const units = rated.flatMap((r) => [
    {
      external_id: `${r.key}${m}`,
      vintage: 2019,
      count: count(DIST_2019),
      sum_half: sumHalf(DIST_2019),
      distribution: DIST_2019,
      first: "2015-01-01",
      last: "2021-06-01",
    },
    {
      external_id: `${r.key}${m}`,
      vintage: null,
      count: count(DIST_NV),
      sum_half: sumHalf(DIST_NV),
      distribution: DIST_NV,
    },
  ]);
  const [rr] = await sql<{ id: string }>(
    "select public.catalog_rating_run_start($1, 'e2e-r1', null, $2, now(), 'latest-per-rater-v1', $3, $4) as id",
    [provider, "e".repeat(64), units.length, rated.length * (count(DIST_2019) + count(DIST_NV))],
  );
  await sql("select public.catalog_rating_import($1, $2, $3::jsonb, true)", [
    provider,
    rr!.id,
    JSON.stringify(units),
  ]);
  await sql("select public.catalog_rating_run_finish($1, false)", [rr!.id]);
  const ids = await sql<{ external_id: string; id: string }>(
    "select external_id, id from public.catalog_external_records where provider_id = $1",
    [provider],
  );
  const recordId = (key: string) => ids.find((r) => r.external_id === `${key}${m}`)!.id;
  return { provider, providerName, recordId };
}

/** Two curated CELLR catalogue wines of one producer (the wines that exist before any external source). */
async function seedCatalogue(m: string) {
  const producer = `Château Repère ${m}`;
  const names = { lune: `Cuvée Lune ${m}`, soleil: `Cuvée Soleil ${m}` };
  await sql("select public.catalog_import($1::jsonb, true)", [
    JSON.stringify(
      Object.values(names).map((name) => ({
        producer,
        producer_country: "FR",
        name,
        type: "red",
        region: "Bourgogne",
        vintages: [2019],
        sources: [{ name: "Producer website", url: `https://repere-${m}.example/` }],
      })),
    ),
  ]);
  const rows = await sql<{ id: string; name: string }>(
    `select w.id, w.name from public.wines w join public.producers p on p.id = w.producer_id
      where p.name = $1 and w.status = 'canonical'`,
    [producer],
  );
  const id = (name: string) => rows.find((r) => r.name === name)!.id;
  return { producer, names, lune: id(names.lune), soleil: id(names.soleil) };
}

/**
 * Uncaught errors in the page and server errors behind it, for "without errors". One answer is not an error here:
 * the wine page asks for its AI profile (`/insight`), and the local stack's stand-in model answers only what a test
 * programmed, so it says AI_UNAVAILABLE (503), which the page shows as such. The AI profile is not part of milestone 1.
 */
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("response", (r) => {
    if (r.status() === 503 && new URL(r.url()).pathname.endsWith("/insight")) return;
    if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
  });
  return errors;
}

/** A page that does not exist for this person: the app's own "not found" (inside the app it streams, so a 200). */
async function expectNotFound(page: Page) {
  await expect(page.getByRole("heading", { name: "We couldn't find that page." })).toBeVisible();
  await expect(page.getByTestId("ratings-panel")).toHaveCount(0);
}

async function addOneBottle(page: Page, year: string) {
  await expect(page.getByRole("heading", { name: "How many, and where?" })).toBeVisible();
  await page.getByLabel("Vintage", { exact: true }).fill(year);
  await page.getByRole("button", { name: "Add 1 bottle" }).click();
  await expect(page.getByRole("heading", { name: "Added to your cellar." })).toBeVisible();
}

const vintageOf = async (wineId: string, year: number | null) =>
  (
    await sql<{ id: string }>(
      "select id from public.wine_vintages where wine_id = $1 and year is not distinct from $2",
      [wineId, year],
    )
  )[0]!.id;

/** The panel as milestone 1 shows it: the external part only, the community part empty and nothing to publish. */
async function expectNoCommunity(page: Page) {
  const panel = page.getByTestId("ratings-panel");
  const community = panel.getByText("CELLR community", { exact: true }).locator("..");
  await expect(community).toContainText("–");
  await expect(community).toContainText("0 ratings");
  await expect(panel.getByText("Reviews from the CELLR community")).toHaveCount(0);
  await expect(panel.getByTestId("reviews")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: /Share your review|Be the first/ })).toHaveCount(
    0,
  );
  // the distribution is read, not a filter of reviews
  await expect(panel.getByRole("group", { name: "How the ratings are spread" })).toBeVisible();
  await expect(
    panel.getByRole("group", { name: "How the ratings are spread" }).getByRole("button"),
  ).toHaveCount(0);
}

test.describe("milestone 1: from the search to the rating", () => {
  test("search by exact name, prefix and typo; the right record and vintage into the own cellar; its real rating and count; the method; reload and search again", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const m = marker();
    const wine = { producer: `Domaine Mijlpaal ${m}`, name: `Cuvée Étoile ${m}` };
    const reserve = `Cuvée Étoile Réserve ${m}`;
    const src = await seedSource(m, [
      { key: "E", ...wine, rated: true },
      { key: "R", producer: wine.producer, name: reserve, rated: false },
    ]);
    const errors = watchErrors(page);
    const { householdId } = await arrive(page, "m1-journey");

    await page.goto("/cellar/add");
    const field = combobox(page);
    // ---- exact (accents and case as typed), a prefix of each word, and a typo: the same record each time ----
    await field.fill(wine.name);
    await expect(named(page, wine.name)).toHaveAttribute("data-match", "exact");
    await expect(named(page, wine.name)).toHaveAttribute("data-source", "provider");
    await expect(named(page, wine.name)).toContainText("External source, not verified");
    await expect(named(page, wine.name)).toContainText(src.providerName);
    await field.fill(`cuv etoi ${m}`);
    await expect(named(page, wine.name)).toHaveAttribute("data-match", "prefix");
    // an ambiguous name: the reserve is its own result, never folded into the wine it resembles
    await expect(named(page, reserve)).toHaveCount(1);
    await field.fill(`cuvee etolie ${m}`);
    await expect(named(page, wine.name)).toHaveAttribute("data-match", "fuzzy");

    // ---- choosing it: the form to check, with the record's real ratings right there ----
    await field.fill(wine.name);
    await named(page, wine.name).click();
    await expect(page.getByRole("heading", { name: "A new wine" })).toBeVisible();
    await expect(page.getByTestId("new-wine-notice")).toContainText(src.providerName);
    const panel = page.getByTestId("ratings-panel");
    await expect(panel.getByTestId("ratings-total")).toHaveText("Based on 128 ratings"); // all vintages: 120 + 8
    const vintages = panel.getByRole("group", { name: "Vintage" }).getByRole("button");
    // only the vintages that were rated; NV is its own choice, never a year
    await expect(vintages).toHaveText(["All vintages", "2019", "NV"]);
    await panel.getByRole("button", { name: "2019", exact: true }).click();
    await expect(panel.getByTestId("ratings-total")).toHaveText("Based on 120 ratings");
    await expect(panel.getByTestId("cellr-score")).toHaveText("4.0");
    await expect(panel.getByText("External ratings", { exact: true }).locator("..")).toContainText(
      "120 ratings",
    );
    await panel.getByRole("button", { name: "NV", exact: true }).click();
    await expect(panel.getByTestId("ratings-total")).toHaveText("Based on 8 ratings");
    await expect(panel.getByTestId("cellr-score")).toHaveText("3.3");
    await expectNoCommunity(page);
    await expect(page.getByLabel("Producer")).toHaveValue(wine.producer);
    await expect(page.getByLabel("Wine name")).toHaveValue(wine.name);
    await page.getByRole("button", { name: "Continue" }).click();
    await addOneBottle(page, "2019");

    // the household's own wine, made from the record it chose; no link to anything was made, nothing canonical
    const own = await sql<{ id: string; status: string }>(
      "select id, status from public.wines where owner_household_id = $1",
      [householdId],
    );
    expect(own.map((w) => w.status)).toEqual(["provisional"]);
    const wineId = own[0]!.id;
    expect(
      await sql(
        "select record_id from public.wine_record_origins where wine_id = $1 and unlinked_at is null",
        [wineId],
      ),
    ).toEqual([{ record_id: src.recordId("E") }]);
    expect(
      await sql(
        "select count(*)::int as n from public.catalog_record_links where record_id = any ($1::uuid[])",
        [[src.recordId("E"), src.recordId("R")]],
      ),
    ).toEqual([{ n: 0 }]);

    // ---- into the cellar and onto the wine's page: the 2019 rating with its real count ----
    await page.getByRole("link", { name: "See my cellar" }).click();
    await expect(page).toHaveURL(/\/cellar$/);
    await page
      .getByRole("link", { name: new RegExp(wine.name) })
      .first()
      .click();
    await expect(page).toHaveURL(new RegExp(`/cellar/${await vintageOf(wineId, 2019)}`));
    await expect(page.getByTestId("ratings-total")).toHaveText("Based on 120 ratings");
    await expect(page.getByTestId("cellr-score")).toHaveText("4.0");
    await expectNoCommunity(page);
    // the source, credited where the details came from
    const sources = page.getByTestId("sources");
    await sources.getByText("Sources & reliability", { exact: true }).click();
    await expect(page.getByTestId("source-derived-from")).toContainText(src.providerName);

    // ---- the method and the citation, and back ----
    await page.getByRole("link", { name: "How we score" }).click();
    await expect(page).toHaveURL(/\/about\/ratings$/);
    await expect(page.getByRole("heading", { name: "Ratings and sources" })).toBeVisible();
    await expect(page.getByText(/X-Wines: A Wine Dataset/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Read the paper" })).toHaveAttribute(
      "href",
      "https://doi.org/10.3390/bdcc7010020",
    );
    await page.goBack();
    await expect(page.getByTestId("ratings-total")).toHaveText("Based on 120 ratings");
    await page.reload();
    await expect(page.getByTestId("ratings-total")).toHaveText("Based on 120 ratings");

    // ---- search again, after a reload too: the wine is now the household's own, first ----
    await page.goto("/cellar/add");
    await combobox(page).fill(wine.name);
    await expect(options(page).first()).toHaveAttribute("data-source", "owned");
    await expect(options(page).first()).toContainText("In your cellar ×1");
    await page.reload();
    await combobox(page).fill(`etoile ${m}`);
    await expect(options(page).first()).toHaveAttribute("data-source", "owned");
    await expect(named(page, reserve)).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test("existing CELLR wines: ratings only through a link an admin verified; an import's suggestion gives none, and the search keeps the record apart", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const m = marker();
    const cat = await seedCatalogue(m);
    const src = await seedSource(m, [
      { key: "L", producer: cat.producer, name: cat.names.lune, rated: true },
      { key: "S", producer: cat.producer, name: cat.names.soleil, rated: true },
    ]);
    // the import only suggests: an exact identity is never linked by itself
    expect(
      await sql<{ state: string }>(
        "select state from public.catalog_record_links where record_id = any ($1::uuid[]) order by state",
        [[src.recordId("L"), src.recordId("S")]],
      ),
    ).toEqual([{ state: "suggested" }, { state: "suggested" }]);
    // the admin's review (Admin → External sources; e2e/admin-sources.spec.ts drives the screen) verifies one of them
    await sql(
      "select public.admin_catalog_record_decide($1, $2, 'verified', 'e2e: the same wine', null)",
      [src.recordId("L"), cat.lune],
    );
    const errors = watchErrors(page);
    const { email } = await arrive(page, "m1-identity");
    const { call } = await apiClient(request, email);

    await page.goto("/cellar/add");
    await combobox(page).fill(`repere ${m}`);
    const lune = named(page, cat.names.lune);
    const soleil = named(page, cat.names.soleil);
    // the verified record is the catalogue wine now: one result, CELLR's
    await expect(lune).toHaveCount(1);
    await expect(lune).toHaveAttribute("data-source", "catalog");
    await expect(lune).toContainText("CELLR catalogue");
    // the suggested one stays two things: the catalogue wine, and the external record beside it
    await expect(soleil.and(page.locator('[data-source="catalog"]'))).toHaveCount(1);
    await expect(soleil.and(page.locator('[data-source="provider"]'))).toHaveCount(1);
    await expect(soleil.and(page.locator('[data-source="provider"]'))).toContainText(
      "External source, not verified",
    );

    // the verified wine: its bottle, its page, its record's ratings
    await lune.click();
    await addOneBottle(page, "2019");
    await page.goto(`/cellar/${await vintageOf(cat.lune, 2019)}`);
    await expect(page.getByTestId("ratings-total")).toHaveText("Based on 120 ratings");
    await expect(page.getByTestId("cellr-score")).toHaveText("4.0");
    await expectNoCommunity(page);

    // the suggested wine: chosen as the catalogue wine, it has no ratings at all, and nothing is made up
    await page.goto("/cellar/add");
    await combobox(page).fill(cat.names.soleil);
    await soleil.and(page.locator('[data-source="catalog"]')).click();
    await addOneBottle(page, "2019");
    await page.goto(`/cellar/${await vintageOf(cat.soleil, 2019)}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("ratings-panel")).toHaveCount(0);
    await expect(page.getByTestId("cellr-score")).toHaveCount(0);
    await expect(page.getByText(/Based on \d/)).toHaveCount(0);

    // the API says the same
    type Ratings = {
      available: boolean;
      vintages: Array<{ year: number | null; external: { count: number } | null }>;
      reviews: unknown[];
    };
    const verified = await call<Ratings>("get", `/wines/${cat.lune}/ratings`, undefined, 200);
    expect(verified.body.available).toBe(true);
    expect(verified.body.vintages.map((v) => [v.year, v.external?.count])).toEqual([
      [2019, 120],
      [null, 8],
    ]);
    expect(verified.body.reviews).toEqual([]);
    const suggested = await call<Ratings>("get", `/wines/${cat.soleil}/ratings`, undefined, 200);
    expect(suggested.body).toMatchObject({ available: false, vintages: [], reviews: [] });
    expect(errors).toEqual([]);
  });

  test("switching the source off hides its records and ratings at once, on the pages and in the API, and deletes nothing", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const m = marker();
    const cat = await seedCatalogue(m);
    const src = await seedSource(m, [
      { key: "L", producer: cat.producer, name: cat.names.lune, rated: true },
      { key: "X", producer: `Domaine Uit ${m}`, name: `Cuvée Uit ${m}`, rated: true },
    ]);
    await sql(
      "select public.admin_catalog_record_decide($1, $2, 'verified', 'e2e: the same wine', null)",
      [src.recordId("L"), cat.lune],
    );
    const { email } = await arrive(page, "m1-off");
    const { call } = await apiClient(request, email);
    // a catalogue wine with a verified link, and a wine of the household's own made from the other record
    await call("post", "/bottles", { wineId: cat.lune, year: 2019, quantity: 1 }, 201);
    const own = await call<{ id: string }>(
      "post",
      "/wines",
      {
        producer: `Domaine Uit ${m}`,
        name: `Cuvée Uit ${m}`,
        type: "red",
        countryCode: "FR",
        region: "Bourgogne",
        sourceRecordId: src.recordId("X"),
      },
      201,
    );
    await call("post", "/bottles", { wineId: own.body.id, year: 2019, quantity: 1 }, 201);
    const record = src.recordId("X");
    const search = `/catalog/search?q=${encodeURIComponent(`cuvee uit ${m}`)}`;
    type Search = { results: Array<{ recordId: string | null; kind: string }> };

    // on: everything is there
    expect(
      (await call<Search>("get", search, undefined, 200)).body.results.map((r) => r.recordId),
    ).toContain(record);
    expect(
      (await call<{ available: boolean }>("get", `/catalog/records/${record}/ratings`)).body
        .available,
    ).toBe(true);
    for (const id of [cat.lune, own.body.id])
      expect(
        (await call<{ available: boolean }>("get", `/wines/${id}/ratings`)).body.available,
      ).toBe(true);
    await page.goto(`/catalog/${record}`);
    await expect(page.getByTestId("ratings-total")).toHaveText("Based on 128 ratings");
    await expectNoCommunity(page);
    await page.goto(`/cellar/${await vintageOf(own.body.id, 2019)}`);
    await expect(page.getByTestId("ratings-total")).toHaveText("Based on 120 ratings");
    const before = await sql(
      `select (select count(*)::int from public.catalog_external_records where provider_id = $1) as records,
              (select count(*)::int from public.catalog_rating_aggregates a
                 join public.catalog_external_records e on e.id = a.record_id where e.provider_id = $1) as ratings,
              (select count(*)::int from public.bottles b join public.wine_vintages v on v.id = b.vintage_id
                where v.wine_id = any ($2::uuid[])) as bottles`,
      [src.provider, [cat.lune, own.body.id]],
    );

    // off (what Admin → External sources → "Switch off" calls): no redeploy, no wait
    await sql("select public.admin_catalog_provider_disable($1, $2, $3)", [
      src.provider,
      "e2e: milestone 1 rollback",
      "e2e",
    ]);
    expect(
      (await call<Search>("get", search, undefined, 200)).body.results.map((r) => r.recordId),
    ).not.toContain(record);
    expect((await call("get", `/catalog/records/${record}`)).status).toBe(404);
    expect(
      (
        await call<{ available: boolean }>(
          "get",
          `/catalog/records/${record}/ratings`,
          undefined,
          200,
        )
      ).body.available,
    ).toBe(false);
    for (const id of [cat.lune, own.body.id])
      expect(
        (await call<{ available: boolean }>("get", `/wines/${id}/ratings`, undefined, 200)).body
          .available,
      ).toBe(false);
    // the pages: the wine page that was open has no ratings when it is loaded again; the record page is gone
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("ratings-panel")).toHaveCount(0);
    await page.goto(`/cellar/${await vintageOf(cat.lune, 2019)}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("ratings-panel")).toHaveCount(0);
    await page.goto(`/catalog/${record}`);
    await expectNotFound(page);
    // and in the search on screen
    await page.goto("/cellar/add");
    await combobox(page).fill(`cuvee uit ${m}`);
    await expect(page.getByTestId("wine-search")).toHaveAttribute("data-status", "ready");
    await expect(options(page).filter({ hasText: src.providerName })).toHaveCount(0);
    // nothing was deleted: switching back on (a new decision) would show the same numbers
    expect(
      await sql(
        `select (select count(*)::int from public.catalog_external_records where provider_id = $1) as records,
                (select count(*)::int from public.catalog_rating_aggregates a
                   join public.catalog_external_records e on e.id = a.record_id where e.provider_id = $1) as ratings,
                (select count(*)::int from public.bottles b join public.wine_vintages v on v.id = b.vintage_id
                  where v.wine_id = any ($2::uuid[])) as bottles`,
        [src.provider, [cat.lune, own.body.id]],
      ),
    ).toEqual(before);
  });

  test("the community stays closed, and one household never sees another's wines, bottles or tastings", async ({
    page,
    request,
    browser,
  }) => {
    test.setTimeout(90_000);
    const m = marker();
    const wine = { producer: `Domaine Huis ${m}`, name: `Cuvée Privé ${m}` };
    const src = await seedSource(m, [{ key: "P", ...wine, rated: true }]);
    const a = await arrive(page, "m1-house-a");
    const clientA = await apiClient(request, a.email);
    const made = await clientA.call<{ id: string }>(
      "post",
      "/wines",
      {
        ...wine,
        type: "red",
        countryCode: "FR",
        region: "Bourgogne",
        sourceRecordId: src.recordId("P"),
      },
      201,
    );
    const added = await clientA.call<{ bottleIds: string[] }>(
      "post",
      "/bottles",
      { wineId: made.body.id, year: 2019, quantity: 2 },
      201,
    );
    const bottle = added.body.bottleIds[0]!;
    await clientA.call("patch", `/bottles/${bottle}`, { action: "open" }, 200);
    await clientA.call(
      "put",
      `/bottles/${bottle}/tasting`,
      { score: 9, descriptors: ["elegant"], note: `PRIVATE note ${m}` },
      200,
    );
    const [tasting] = await sql<{ id: string }>(
      "select id from public.tastings where bottle_id = $1",
      [bottle],
    );
    const vintage = await vintageOf(made.body.id, 2019);

    // A, with a scored tasting: the external rating, and nothing of a community to publish to or read
    await page.goto(`/cellar/${vintage}`);
    await expect(page.getByTestId("ratings-total")).toHaveText("Based on 120 ratings");
    await expectNoCommunity(page);
    await expect(page.getByTestId("ratings-panel")).not.toContainText("PRIVATE");
    const ratings = await clientA.call<Record<string, unknown>>(
      "get",
      `/wines/${made.body.id}/ratings`,
      undefined,
      200,
    );
    expect(ratings.body).toMatchObject({ reviewable: false, communityOpen: false, reviews: [] });
    // publishing does not exist in milestone 1, whatever the database's own gate says
    expect(
      (
        await clientA.call("put", `/tastings/${tasting!.id}/review`, {
          body: "Mooi.",
          consent: true,
        })
      ).status,
    ).toBe(404);
    expect(
      await sql("select count(*)::int as n from public.community_reviews where tasting_id = $1", [
        tasting!.id,
      ]),
    ).toEqual([{ n: 0 }]);
    // the record page: what the source says it is, the same external part, no reviews
    await page.goto(`/catalog/${src.recordId("P")}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      `${wine.producer} ${wine.name}`,
    );
    await expect(page.getByText("Bourgogne · FR")).toBeVisible();
    await expect(page.getByText("Vintages: 2020, 2019, 2018")).toBeVisible();
    await expect(page.getByTestId("ratings-total")).toHaveText("Based on 128 ratings");
    await expectNoCommunity(page);

    // B, another household
    const other = await browser.newContext({
      ...(test.info().project.use as BrowserContextOptions),
      baseURL: MILESTONE1_URL,
    });
    const pageB = await other.newPage();
    const errorsB = watchErrors(pageB);
    const b = await arrive(pageB, "m1-house-b");
    const clientB = await apiClient(request, b.email);
    // A's wine page and bottle are not B's to open
    await pageB.goto(`/cellar/${vintage}`);
    await expectNotFound(pageB);
    await expect(pageB.getByText(wine.name)).toHaveCount(0);
    expect((await clientB.call("get", `/cellar/${vintage}/extras`)).status).toBe(404);
    expect(
      (
        await clientB.call("put", `/bottles/${bottle}/tasting`, {
          score: 2,
          descriptors: ["elegant"],
          note: "B was here",
        })
      ).status,
    ).toBe(404);
    expect(
      await sql("select score::int as score, note from public.tastings where id = $1", [
        tasting!.id,
      ]),
    ).toEqual([{ score: 9, note: `PRIVATE note ${m}` }]);
    // A's wine's ratings: the same answer as for a wine that does not exist (nothing told, not even that it exists)
    const theirs = await clientB.call("get", `/wines/${made.body.id}/ratings`);
    const nobody = await clientB.call("get", `/wines/00000000-0000-4000-8000-00000000f00d/ratings`);
    expect([theirs.status, theirs.body]).toEqual([nobody.status, nobody.body]);
    // the search: the public record, yes; A's wine and A's bottles, never
    await pageB.goto("/cellar/add");
    await combobox(pageB).fill(wine.name);
    const found = named(pageB, wine.name);
    await expect(found).toHaveCount(1);
    await expect(found).toHaveAttribute("data-source", "provider");
    await expect(found).not.toContainText("In your cellar");
    const api = await clientB.call<{ results: Array<Record<string, unknown>> }>(
      "get",
      `/catalog/search?q=${encodeURIComponent(wine.name)}`,
      undefined,
      200,
    );
    expect(api.body.results.some((r) => r.wineId === made.body.id)).toBe(false);
    expect(JSON.stringify(api.body)).not.toContain(a.householdId);
    expect(JSON.stringify(api.body)).not.toContain("PRIVATE");
    expect(errorsB).toEqual([]);
    await other.close();
  });

  test("every external record is shown with its source's credit, verbatim; the same record added twice is one wine", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const m = marker();
    const wine = { producer: `Domaine Crédit ${m}`, name: `Cuvée Crédit ${m}` };
    const src = await seedSource(m, [{ key: "C", ...wine, rated: true }]);
    const errors = watchErrors(page);
    const { householdId } = await arrive(page, "m1-credit");
    const CREDIT = "Source: CELLR test fixture (not real data) · licence CC0-1.0";
    const NOT_VERIFIED = "not verified by CELLR";
    const NO_ENDORSEMENT = `${src.providerName} is not affiliated with and does not endorse CELLR.`;

    // the search: under the results, the credit of the source whose record is listed
    await page.goto("/cellar/add");
    await combobox(page).fill(wine.name);
    await expect(named(page, wine.name)).toHaveAttribute("data-source", "provider");
    // (other tests' sources can be listed too, for a similar name: each is credited once, this one among them)
    const credits = page
      .getByTestId("wine-search-credits")
      .locator(`[data-testid="record-credit"][data-provider-name="${src.providerName}"]`);
    await expect(credits).toHaveCount(1);
    await expect(credits).toContainText(CREDIT);
    await expect(credits).toContainText(NOT_VERIFIED);
    await expect(credits).toContainText(NO_ENDORSEMENT);

    // the form the record starts: the same credit with the notice
    await named(page, wine.name).click();
    await expect(page.getByRole("heading", { name: "A new wine" })).toBeVisible();
    const formCredit = page.getByTestId("record-credit");
    await expect(formCredit).toContainText(CREDIT);
    await expect(formCredit).toContainText(NO_ENDORSEMENT);
    await page.getByRole("button", { name: "Continue" }).click();
    await addOneBottle(page, "2019");

    // the same record again: the household's wine is reused, nothing is made twice, its origin is kept once
    await page.goto("/cellar/add");
    await combobox(page).fill(wine.name);
    await options(page).filter({ hasText: src.providerName }).first().click();
    await expect(page.getByRole("heading", { name: "A new wine" })).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();
    await addOneBottle(page, "2018");
    const own = await sql<{ id: string }>(
      "select id from public.wines where owner_household_id = $1",
      [householdId],
    );
    expect(own).toHaveLength(1);
    expect(
      await sql(
        "select record_id from public.wine_record_origins where wine_id = $1 and unlinked_at is null",
        [own[0]!.id],
      ),
    ).toEqual([{ record_id: src.recordId("C") }]);

    // the record's own page: the credit, whatever its ratings
    await page.goto(`/catalog/${src.recordId("C")}`);
    const pageCredit = page.getByTestId("record-credit");
    await expect(pageCredit).toContainText(CREDIT);
    await expect(pageCredit).toContainText(NOT_VERIFIED);
    await expect(pageCredit).toContainText(NO_ENDORSEMENT);

    // Koopcheck's manual search: the record chosen, with its credit
    await page.goto("/sommelier/purchase-check");
    await page.getByRole("button", { name: "Search by name instead" }).click();
    await page.getByRole("combobox").fill(wine.name);
    await expect(page.getByTestId("wine-search-credits")).toContainText(CREDIT);
    await options(page).filter({ hasText: src.providerName }).first().click();
    await expect(page.getByTestId("pc-chosen")).toHaveAttribute("data-source", "provider");
    await expect(page.getByTestId("pc-confirm").getByTestId("record-credit")).toContainText(CREDIT);
    expect(errors).toEqual([]);
  });

  test("ratings that come slowly or not at all: the form works meanwhile, then the real numbers, or none", async ({
    page,
  }) => {
    const m = marker();
    const wine = { producer: `Domaine Traag ${m}`, name: `Cuvée Traag ${m}` };
    const src = await seedSource(m, [{ key: "T", ...wine, rated: true }]);
    const { householdId } = await arrive(page, "m1-slow");
    const RATINGS = `**/api/v1/catalog/records/${src.recordId("T")}/ratings`;

    // slow: held until the test lets it go
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route(RATINGS, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/cellar/add");
    await combobox(page).fill(wine.name);
    await named(page, wine.name).click();
    await expect(page.getByRole("heading", { name: "A new wine" })).toBeVisible();
    await expect(page.getByTestId("ratings-panel")).toHaveCount(0);
    await expect(page.getByTestId("cellr-score")).toHaveCount(0); // no number before the real one
    await expect(page.getByLabel("Wine name")).toBeEditable(); // waiting never blocks the form
    release();
    await expect(page.getByTestId("ratings-total")).toHaveText("Based on 128 ratings");

    // failing (a dropped connection; a fresh page, so nothing is remembered): no ratings block, no number, and
    // adding still works
    await page.unroute(RATINGS);
    await page.route(RATINGS, (route) => route.abort("failed"));
    await page.goto("/cellar/add");
    await combobox(page).fill(wine.name);
    const failed = page.waitForEvent("requestfailed", (r) => r.url().includes("/ratings"));
    await named(page, wine.name).click();
    await failed;
    await expect(page.getByRole("heading", { name: "A new wine" })).toBeVisible();
    await expect(page.getByTestId("ratings-panel")).toHaveCount(0);
    await expect(page.getByTestId("cellr-score")).toHaveCount(0);
    await page.getByRole("button", { name: "Continue" }).click();
    await addOneBottle(page, "2019");
    expect(
      await sql("select count(*)::int as n from public.wines where owner_household_id = $1", [
        householdId,
      ]),
    ).toEqual([{ n: 1 }]);
  });
});
