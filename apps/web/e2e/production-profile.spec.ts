import { FEATURES, SOMMELIER_PARTS, type Feature, type SommelierPart } from "@cellr/domain";
import { expect, test, type APIRequestContext, type Page, type Request } from "@playwright/test";
import {
  apiClient,
  arrive,
  audit,
  bearer,
  makeJpeg,
  PRODUCTION_PROFILE_URL,
  sql,
  STACK,
  stamp,
  wineField,
} from "./helpers";
import { modulesOf, PROFILE_DOC, resolveProfile } from "./profiles/production-profile";
import {
  ask,
  askAt,
  chosen,
  DEFAULT_URL,
  furnish,
  marker,
  modelCalls,
  program,
  refOf,
} from "./sommelier-v1plus";

/**
 * PRODUCTION-EQUIVALENT CI (docs/sprints/sommelier-interactive-ux/PROD-EQUIVALENT-CI.md). On the sixth server
 * (3105), which runs exactly the approved profile's switches over the local stack and the fake model:
 *
 *  - every known module is checked against the profile: a switch that is on shows its on-behaviour, a module that is
 *    off stays off. A module whose on-behaviour this spec cannot show yet fails as soon as the profile turns it on
 *    ("coverage missing"), so an activation cannot pass CI untested;
 *  - one journey through what is on, together: the wine search, a wine with mixed sizes and a reservation, its page
 *    with ratings and sources, the Sommelier's interactive card, planner and serving facts, "Why this wine?" (one
 *    model request; opening cards or the planner sends none), a reload, Tonight's reservation note, axe on each page.
 *
 * The profile is not in this repository and must not reach a CI log or artifact: titles are static, and in CI (with
 * the approved profile) a failure says only WHICH module or stage did not match, with no trace, screenshot or page
 * snapshot (every step that can fail runs inside `check`, which closes the pages first; Playwright's page snapshot is
 * switched off for these tests; and ci.yml does not upload this spec's results). Locally, or with the synthetic
 * profile, the original error is kept for debugging.
 */

const PROFILE = resolveProfile();
const REVEAL = !process.env.CI || (PROFILE.ok && PROFILE.source === "synthetic");
test.use({ baseURL: PRODUCTION_PROFILE_URL, ...(REVEAL ? {} : { trace: "off" }) });
test.skip(
  !PROFILE.ok && PROFILE.missing && !process.env.CI,
  `no approved profile here (E2E_PRODUCTION_PROFILE, or E2E_PROFILE_SOURCE=synthetic): see ${PROFILE_DOC}`,
);
// Playwright 1.64 writes an ARIA snapshot of the open page into error-context.md when a test fails or times out; this
// (undocumented) switch turns that off. Only for this file's tests: a worker runs one file's tests at a time, and the
// setting is put back afterwards.
const SNAPSHOT_SWITCH = "PLAYWRIGHT_NO_COPY_PROMPT";
const snapshotBefore = process.env[SNAPSHOT_SWITCH];
if (!REVEAL) process.env[SNAPSHOT_SWITCH] = "1";
test.afterAll(() => {
  if (REVEAL) return;
  if (snapshotBefore === undefined) delete process.env[SNAPSHOT_SWITCH];
  else process.env[SNAPSHOT_SWITCH] = snapshotBefore;
});

/** The approved profile, or the configuration error: in CI a missing profile fails, it never skips. */
function approved() {
  if (!PROFILE.ok) throw new Error(PROFILE.reason);
  return modulesOf(PROFILE.profile);
}

/**
 * Runs one check and reports a mismatch by the module's name alone. The pages are closed first, so Playwright keeps
 * no snapshot of them.
 */
async function check(page: Page, name: string, run: () => Promise<void>) {
  try {
    await test.step(name, run);
  } catch (error) {
    if (REVEAL) throw error;
    for (const p of page.context().pages()) await p.close().catch(() => undefined);
    throw new Error(
      `${name}: does not match the approved profile, or the profile turns on what this spec cannot show yet (see ${PROFILE_DOC})`,
    );
  }
}
/** What was observed equals what the profile says; the failure names neither. */
const same = (observed: boolean, expected: boolean) => expect(observed === expected).toBe(true);
/** A module the profile turns on whose on-behaviour this spec cannot show yet. */
const uncovered = (on: boolean) => {
  if (on)
    throw new Error(
      "module coverage missing: extend e2e/production-profile.spec.ts before this module is activated",
    );
};

const LABEL = (over: Record<string, unknown>) => ({
  is_wine_label: true,
  producer: "x",
  wine_name: "y",
  vintage: 2019,
  non_vintage: false,
  wine_type: "red",
  country_code: "FR",
  region: null,
  appellation: null,
  grapes: [],
  abv_percent: null,
  volume_ml: 750,
  text_seen: "",
  confidence: { producer: "high", wine_name: "high", vintage: "high" },
  ...over,
});
const MENU =
  "Oysters to start, then a grilled steak, and for dessert a chocolate fondant. Which wine with each course?";
const NOT_FOUND = "We couldn't find that page.";

/** What the module checks share: one household with the test cellar, and one Sommelier answer per server. */
interface Probing {
  page: Page;
  request: APIRequestContext;
  call: Awaited<ReturnType<typeof apiClient>>["call"];
  token: string;
  ids: Record<string, string>;
  own: string;
  /** A pairing question for 8 people, the model up, on 3105; its model calls; the same on the default server. */
  answer: Record<string, unknown>;
  calls: number;
  v1: Record<string, unknown>;
}
type Probe = (on: boolean) => Promise<void>;

/**
 * One check per feature switch. Typed by `Feature`: a switch added to the domain does not compile until it has a
 * check here (its on-behaviour, or `uncovered`).
 */
const featureProbes = (c: Probing): Record<Feature, Probe> => ({
  wine_search: async (on) => {
    await c.page.goto("/cellar/add");
    await expect(wineField(c.page)).toBeVisible();
    same((await c.page.getByRole("combobox", { name: /Search your wines/ }).count()) > 0, on);
  },
  scan_resolver: async (on) => {
    // the fake model knows this photo by its size
    const size = { width: 517 + test.info().parallelIndex * 7, height: 611 + (Date.now() % 97) };
    const res = await fetch(`${STACK}/__test/openai`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...size,
        content: LABEL({ producer: "Probe Estate", wine_name: "Cuvée Sonde" }),
      }),
    });
    expect(res.ok).toBe(true);
    const photo = await makeJpeg(c.page, { ...size, words: "Cuvée Sonde" });
    const scanned = await c.request.post("/api/v1/scans", {
      headers: bearer(c.token),
      multipart: {
        photo: { name: "photo.jpg", mimeType: "image/jpeg", buffer: photo },
        side: "front",
      },
    });
    expect(scanned.status()).toBe(200);
    same("resolution" in ((await scanned.json()) as object), on);
  },
  // needs scan_resolver (the validator refuses it alone); no on-check yet
  scan_record_text: async (on) => uncovered(on),
  purchase_intel: async (on) => {
    const compared = await c.call<Record<string, unknown>>(
      "post",
      "/sommelier/purchase-check/compare",
      {
        wine: {
          producer: "Probe Estate",
          name: "Cuvée Sonde",
          year: 2019,
          nonVintage: false,
          type: "red",
          countryCode: "FR",
          region: null,
          appellation: null,
          grapes: [],
        },
        priceCents: null,
      },
      200,
    );
    same("knowledge" in compared.body, on);
  },
  sources_panel: async (on) => {
    same((await c.call("get", `/wines/${c.own}/sources`)).status === 200, on);
  },
  sommelier_engine: async (on) => {
    uncovered(on);
    // the engines do not answer: the model does, once, and nothing of a plan is drawn
    expect(c.calls).toBe(1);
    expect(c.answer.source).toBe("ai");
    expect(c.answer.plan ?? null).toBeNull();
  },
  // these three need sommelier_engine (the validator refuses them without it); no on-check yet
  sommelier_buying: async (on) => uncovered(on),
  sommelier_social: async (on) => uncovered(on),
  sommelier_experiences: async (on) => uncovered(on),
  catalog_ratings: async (on) => {
    await c.page.goto("/about/ratings");
    const shown = c.page.getByRole("heading", { name: "Ratings and sources" });
    await expect(shown.or(c.page.getByRole("heading", { name: NOT_FOUND }))).toBeVisible();
    same(await shown.isVisible(), on);
  },
  community_reviews: async (on) => {
    uncovered(on);
    const bottle = (
      await c.call<{ bottleIds: string[] }>(
        "post",
        "/bottles",
        { wineId: c.own, year: 2019, quantity: 1 },
        201,
      )
    ).body.bottleIds[0]!;
    await c.call("patch", `/bottles/${bottle}`, { action: "open" }, 200);
    await c.call(
      "put",
      `/bottles/${bottle}/tasting`,
      { score: 8, descriptors: [], note: null },
      200,
    );
    const [tasting] = await sql<{ id: string }>(
      "select id from public.tastings where bottle_id = $1",
      [bottle],
    );
    const review = await c.call("put", `/tastings/${tasting!.id}/review`, {
      body: "Fine.",
      consent: true,
    });
    expect(review.status).toBe(404);
  },
  sommelier_interactive: async (on) => same(c.answer.interactive !== undefined, on),
  // The history's routes exist only with the switch; without it the chat keeps its one conversation (0046).
  sommelier_conversations: async (on) =>
    same((await c.call("get", "/sommelier/conversations")).status === 200, on),
});

/** One check per Sommelier part; typed by `SommelierPart`, so a new part does not compile without one. */
const partProbes = (c: Probing): Record<SommelierPart, Probe> => ({
  check: async (on) => same(c.answer.check !== undefined, on),
  annotate: async (on) => same(c.answer.annotations !== undefined, on),
  quantities: async (on) => same(c.answer.quantity !== undefined, on),
  menu: async (on) => {
    const q = marker();
    await program(q, {
      content: {
        ...PAIRING(c.ids),
        courses: [{ course: 1, ref: refOf(c.ids["Special Cuvée"]!), why: "Brine." }],
      },
    });
    const answer = await askAt(c.request, PRODUCTION_PROFILE_URL, c.token, `${MENU} ${q}`);
    same(answer.menu !== undefined, on);
  },
  fallback: async (on) => {
    const down = marker();
    await program(down, { status: 500 });
    const plain = await askAt(
      c.request,
      PRODUCTION_PROFILE_URL,
      c.token,
      `What goes with a grilled steak? ${down}`,
    );
    expect(plain).toMatchObject({ source: "basic", reason: "ai-down" });
    same((plain.plan ?? null) !== null, on);
  },
});

const PAIRING = (ids: Record<string, string>) => ({
  answer: "Open the Tignanello.",
  bottle_refs: [refOf(ids["Tignanello"]!)],
  verdict: "match",
  buy: [],
  used_taste: false,
});

test.describe("the approved production profile (server 3105)", () => {
  test(`every known module matches the approved profile: features ${FEATURES.join(", ")}; Sommelier parts ${SOMMELIER_PARTS.join(", ")}; never \`all\``, async ({
    page,
    request,
    isMobile,
  }) => {
    test.skip(isMobile, "API and page probes: one browser is enough");
    test.setTimeout(150_000);
    // `all` and every other malformed profile are refused before this (resolveProfile); a missing one fails here
    const { features, parts } = approved();
    let c!: Probing;
    await check(page, "setup", async () => {
      const { email } = await arrive(page, "prodprobe");
      const { call, token } = await apiClient(request, email);
      const ids = await furnish(call);
      const own = (
        await call<{ id: string }>(
          "post",
          "/wines",
          {
            producer: `Probe Estate ${stamp()}`,
            name: "Cuvée Sonde",
            type: "red",
            countryCode: "FR",
          },
          201,
        )
      ).body.id;
      // The Sommelier: one pairing question with the model up, the same on the default server (V1 as it was).
      const question = (m: string) => `We are 8 for dinner. What goes with roast lamb? ${m}`;
      const m = marker();
      await program(m, { content: PAIRING(ids) });
      const answer = await askAt(request, PRODUCTION_PROFILE_URL, token, question(m));
      const calls = (await modelCalls(m)).length;
      const v1m = marker();
      await program(v1m, { content: PAIRING(ids) });
      const v1 = await askAt(request, DEFAULT_URL, token, question(v1m));
      c = { page, request, call, token, ids, own, answer, calls, v1 };
    });

    const byFeature = featureProbes(c);
    for (const feature of FEATURES)
      await check(page, `module ${feature}`, () => byFeature[feature](features[feature]));
    const byPart = partProbes(c);
    for (const part of SOMMELIER_PARTS)
      await check(page, `Sommelier part ${part}`, () => byPart[part](parts.has(part)));
    await check(page, "the V1 decision", async () => {
      // whatever the profile adds, the wines, their order and the verdict are V1's own
      expect(chosen(c.answer)).toEqual(chosen(c.v1));
    });
  });

  test("the journey through what is on: wine search, mixed sizes and a reservation, the wine page, the Sommelier's interactive cards, 'Why this wine?', a reload, Tonight; axe on every page", async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);
    // The drift check holds every valid profile to what 3103 and 3104 test: the wine search, the sources panel,
    // ratings and the interactive answers are on in any profile that gets this far (the first test proves it on 3105).
    approved();
    const m = marker();
    const tag = `${test.info().parallelIndex}${stamp()}`;
    const wine = { producer: `Domaine Profil ${tag}`, name: `Cuvée Équivalente ${tag}` };
    let src!: Awaited<ReturnType<typeof seedSource>>;
    let householdId = "";
    let call!: Awaited<ReturnType<typeof apiClient>>["call"];
    let wineId = "";
    let vintage = "";

    await check(page, "stage: setup", async () => {
      src = await seedSource(tag, wine);
      const arrived = await arrive(page, "prodjourney");
      householdId = arrived.householdId;
      call = (await apiClient(request, arrived.email)).call;
    });

    await check(page, "stage: finding and adding the wine", async () => {
      await page.goto("/cellar/add");
      await expect(wineField(page)).toBeVisible();
      expect(await audit(page)).toEqual([]);
      await page.getByRole("combobox", { name: /Search your wines/ }).fill(wine.name);
      await page
        .getByTestId("wine-option")
        .filter({ has: page.getByText(wine.name, { exact: true }) })
        .click();
      await expect(page.getByRole("heading", { name: "A new wine" })).toBeVisible();
      await page.getByRole("button", { name: "Continue" }).click();
      await expect(page.getByRole("heading", { name: "How many, and where?" })).toBeVisible();
      await page.getByLabel("Vintage", { exact: true }).fill("2019");
      await page.getByRole("button", { name: "Add 1 bottle" }).click();
      await expect(page.getByRole("heading", { name: "Added to your cellar." })).toBeVisible();
      const [made] = await sql<{ id: string }>(
        "select id from public.wines where owner_household_id = $1",
        [householdId],
      );
      wineId = made!.id;
      // a magnum beside the 75 cl, kept for an occasion
      const magnum = (
        await call<{ bottleIds: string[] }>(
          "post",
          "/bottles",
          { wineId, year: 2019, quantity: 1, formatMl: 1500 },
          201,
        )
      ).body.bottleIds[0]!;
      await call(
        "put",
        `/bottles/${magnum}/extras`,
        {
          acquiredHow: null,
          giftFrom: null,
          occasionTitle: "Christmas dinner",
          occasionOn: new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10),
        },
        200,
      );
      const [row] = await sql<{ id: string }>(
        "select id from public.wine_vintages where wine_id = $1 and year = 2019",
        [wineId],
      );
      vintage = row!.id;
    });

    await check(page, "stage: the wine page with ratings and sources", async () => {
      await page.goto(`/cellar/${vintage}`);
      await expect(
        page.getByRole("heading", { name: new RegExp(wine.name) }).first(),
      ).toBeVisible();
      await expect(page.getByTestId("ratings-total")).toHaveText("Based on 120 ratings");
      await page.getByTestId("sources").getByText("Sources & reliability", { exact: true }).click();
      await expect(page.getByTestId("source-derived-from")).toContainText(src.providerName);
      await expect.poll(() => audit(page)).toEqual([]);
    });

    const named = `${wine.producer} ${wine.name} 2019`;
    const why = `Why do you recommend the ${named}?`;
    await check(page, "stage: the Sommelier", async () => {
      await program(why, {
        content: {
          answer: "Because its grip carries the lamb.",
          bottle_refs: [],
          verdict: "not_pairing",
          buy: [],
          used_taste: false,
        },
      });
      await program(m, {
        content: {
          // no wine named in the words: the `check` part, when on, keeps them as they are
          answer: "Open this one for the lamb.",
          bottle_refs: [refOf(vintage)],
          verdict: "match",
          buy: [],
          used_taste: false,
        },
      });
      await page.goto("/sommelier");
      const api = watchApi(page);
      const log = page.getByRole("log", { name: "Conversation" });
      await ask(page, `What goes with roast lamb? ${m}`);
      await expect(log.getByText("Open this one for the lamb.")).toBeVisible();
      expect(api.since(0)).toEqual(["POST /api/v1/sommelier"]);
      expect(await modelCalls(m)).toHaveLength(1);
      const cards = log.getByTestId("interactive-wine");
      await expect(cards).toHaveCount(1);
      // everything local: the card, how to serve it, "Do I have enough?" (no request, no model call)
      let from = api.seen.length;
      const card = cards.first();
      const header = card.getByRole("heading", { level: 3 }).getByRole("button");
      await header.click();
      await expect(header).toHaveAttribute("aria-expanded", "true");
      await expect(card.getByTestId("interactive-serving")).toBeVisible();
      const actions = card.getByRole("group", { name: "More about this wine" });
      const enough = actions.getByRole("button", { name: "Do I have enough?" });
      await enough.click();
      const planner = page.locator(`[id="${await enough.getAttribute("aria-controls")}"]`);
      await expect(planner).toBeVisible();
      await expect(planner.getByTestId("interactive-verdict")).toBeVisible();
      await expect(planner.getByTestId("interactive-formats")).toContainText("magnum");
      await expect.poll(() => audit(page)).toEqual([]);
      expect(api.since(from)).toEqual([]);
      expect(await modelCalls(m)).toHaveLength(1);

      // "Why this wine?": exactly one ordinary question, one model call, naming the wine
      from = api.seen.length;
      await actions.getByRole("button", { name: "Why this wine?" }).click();
      await expect(log.getByText("its grip carries the lamb")).toBeVisible();
      expect(api.since(from)).toEqual(["POST /api/v1/sommelier"]);
      const calls = await modelCalls(m);
      expect(calls).toHaveLength(2);
      expect(calls.at(-1)!.user.split("\nQuestion: ").pop()).toBe(why);

      // a stock follow-up: counted by the app (no model call), with its own card and planner
      from = api.seen.length;
      await ask(page, "Do I have enough for 8 people?");
      await expect(cards).toHaveCount(2);
      const stock = cards.last();
      await expect(stock).toHaveAttribute("data-vintage", vintage);
      await expect(log.getByTestId("interactive-planner").last()).toBeVisible();
      expect(api.since(from)).toEqual(["POST /api/v1/sommelier"]);
      expect(await modelCalls(m)).toHaveLength(2);
      await expect.poll(() => audit(page)).toEqual([]);

      // a reload keeps the conversation, from the kept answers: nothing is asked again
      from = api.seen.length;
      await page.reload();
      await expect(log.getByText("Open this one for the lamb.")).toBeVisible();
      await expect(log.getByText("its grip carries the lamb")).toBeVisible();
      await expect(cards).toHaveCount(2);
      expect(api.since(from).filter((r) => r.startsWith("POST /api/v1/sommelier"))).toEqual([]);
      expect(await modelCalls(m)).toHaveLength(2);
      api.stop();
    });

    await check(page, "stage: Tonight", async () => {
      const t = marker();
      await program(t, { status: 500 });
      await page.goto("/tonight");
      await page.getByLabel("Your question").fill(`Anything for tonight ${t}`);
      await page.getByRole("button", { name: "Send" }).click();
      await expect(page.getByTestId("reserved-note").first()).toContainText(
        "1 of 2 kept for Christmas dinner",
      );
      await expect.poll(() => audit(page)).toEqual([]);
    });
  });
});

/** Every request to the app's own API from now on, the product events (one per answer) apart. */
function watchApi(page: Page) {
  const seen: string[] = [];
  const listen = (r: Request) => {
    const url = new URL(r.url());
    if (url.pathname.startsWith("/api/") && url.pathname !== "/api/v1/events")
      seen.push(`${r.method()} ${url.pathname}`);
  };
  page.on("request", listen);
  return {
    seen,
    since: (from: number) => seen.slice(from),
    stop: () => page.off("request", listen),
  };
}

/**
 * A fictitious public source with one rated record (120 ratings of the 2019), as e2e/milestone1.spec.ts seeds it:
 * every source, record and rating here is written by this test.
 */
async function seedSource(tag: string, wine: { producer: string; name: string }) {
  const provider = `e2e_pp_${tag}`.toLowerCase().slice(0, 30);
  const providerName = `Profielbron ${tag}`;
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
      rights_verified_at: "2026-12-13",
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
  const externalId = `P${tag}`;
  await sql("select public.catalog_external_import($1, $2, $3::jsonb, true)", [
    provider,
    run!.id,
    JSON.stringify([
      {
        external_id: externalId,
        producer: wine.producer,
        name: wine.name,
        wine_type: "red",
        country_code: "FR",
        region: "Bourgogne",
        vintages: [2018, 2019, 2020],
      },
    ]),
  ]);
  await sql("select public.catalog_import_run_finish($1, false, '{}'::jsonb)", [run!.id]);
  // 120 ratings of the 2019 (half stars 0.5 … 5.0)
  const dist = [0, 1, 0, 3, 0, 12, 18, 46, 22, 18];
  const count = dist.reduce((a, n) => a + n, 0);
  const sumHalf = dist.reduce((a, n, i) => a + n * (i + 1), 0);
  const [rr] = await sql<{ id: string }>(
    "select public.catalog_rating_run_start($1, 'e2e-r1', null, $2, now(), 'latest-per-rater-v1', $3, $4) as id",
    [provider, "e".repeat(64), 1, count],
  );
  await sql("select public.catalog_rating_import($1, $2, $3::jsonb, true)", [
    provider,
    rr!.id,
    JSON.stringify([
      {
        external_id: externalId,
        vintage: 2019,
        count,
        sum_half: sumHalf,
        distribution: dist,
        first: "2015-01-01",
        last: "2021-06-01",
      },
    ]),
  ]);
  await sql("select public.catalog_rating_run_finish($1, false)", [rr!.id]);
  const [record] = await sql<{ id: string }>(
    "select id from public.catalog_external_records where provider_id = $1",
    [provider],
  );
  return { providerName, recordId: record!.id };
}
