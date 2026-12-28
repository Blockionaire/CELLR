import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { apiClient, arrive, sql } from "./helpers";
import { reviewHouseholdId, reviewId } from "../../../scripts/catalog-tools/review-model";
import { REVIEW_SCENARIOS } from "../../../scripts/catalog-tools/review-scenarios";

/**
 * By hand only: the review cellars of the staging project (docs/review-environment/REVIEW-DATASET.md), seeded into
 * the LOCAL stack by the very tool the staging workflow runs, and then looked at in the real app, as a reviewer on a
 * phone, in Dutch. It proves that what the seed writes is a cellar the app shows (Home's bottle for tonight in the
 * filled cellar, its question in the cellar without windows, nothing wider than the screen in the edge cases), and
 * it photographs every scenario.
 *
 *   REVIEW_CELLARS=1 SHOTS_DIR=/some/dir pnpm exec playwright test review-cellars --project=desktop --workers=1
 *
 * Not part of the suite: the seed only writes to a database that says it is a pilot or staging database, so this
 * marks the local stack as one, which the other specs must not find. It removes that mark and the review cellars
 * again when it is done, whatever the outcome.
 */
test.skip(!process.env.REVIEW_CELLARS, "only when asked for (REVIEW_CELLARS=1)");
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

const OUT = process.env.SHOTS_DIR ?? "test-results/review-cellars";
const TOOLS = path.resolve(import.meta.dirname, "../../../scripts/catalog-tools");
// the local stack's own Postgres (scripts/local-stack/up.sh)
const LOCAL_DB = `postgresql://postgres@127.0.0.1:${Number(process.env.LOCAL_STACK_PG_PORT ?? 54997)}/postgres?sslmode=disable`;

const tool = (mode: string, email: string) =>
  execFileSync(
    "pnpm",
    ["--silent", "exec", "tsx", "review-seed.ts", "--mode", mode, "--db", LOCAL_DB],
    {
      cwd: TOOLS,
      env: { ...process.env, REVIEW_MEMBER_EMAILS: email },
      encoding: "utf8",
    },
  );

const MARK = "e2e/review-cellars.spec.ts";

// The local stack is left as the other specs expect it: the review cellars removed by the same tool, and the pilot
// mark this spec set taken away again (only its own: a mark that was there before is not this spec's to remove).
test.afterAll(async () => {
  if (!process.env.REVIEW_CELLARS) return;
  try {
    tool("remove", "");
  } finally {
    await sql("delete from private.catalog_settings where set_by = $1", [MARK]);
  }
});

async function look(page: Page, url: string, name: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
  // arrival animations have run out
  await page.waitForTimeout(900);
  // pictures further down load when they come near the screen: pass by all of them once, then back to the top
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += window.innerHeight) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 120));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(300);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    `${name}: nothing on the page is wider than the page`,
  ).toBe(true);
  await page.screenshot({
    path: path.join(OUT, `${name}.jpg`),
    type: "jpeg",
    quality: 75,
    fullPage: true,
  });
}

test("the review cellars are cellars the app shows", async ({ page, request }) => {
  test.setTimeout(900_000);
  fs.mkdirSync(OUT, { recursive: true });
  const { email, householdId: own } = await arrive(page, "reviewer");
  await sql(
    "insert into private.catalog_settings (environment, set_by) values ('pilot', $1) on conflict (id) do nothing",
    [MARK],
  );

  expect(tool("seed", email)).toContain(`${REVIEW_SCENARIOS.length} written (`);
  // the reviewer is still in their own household: the seed moves nobody
  const [profile] = await sql<{ active_household_id: string }>(
    "select active_household_id from public.profiles where id = (select id from auth.users where email = $1)",
    [email],
  );
  expect(profile!.active_household_id).toBe(own);
  await sql(
    "update public.profiles set locale = 'nl' where id = (select id from auth.users where email = $1)",
    [email],
  );

  const { call } = await apiClient(request, email);
  const hero = page.getByTestId("tonight-hero");
  for (const scenario of REVIEW_SCENARIOS) {
    const household = reviewHouseholdId(scenario.n);
    await call("put", "/households/active", { householdId: household }, 200);
    const shot = (screen: string) => `${scenario.n}-${scenario.key}--${screen}`;

    await look(page, "/", shot("home"));
    // a bottle for tonight needs a reliable window: only the cellars that have one are given a suggestion
    const suggests = scenario.wines.some((w) =>
      w.vintages.some((v) => v.phase === "peak" || v.phase === "ready" || v.phase === "developing"),
    );
    if (suggests) await expect(hero).toHaveAttribute("data-pick", /.+/);
    else expect(await hero.getAttribute("data-pick")).toBeNull();

    await look(page, "/cellar", shot("cellar"));
    await look(page, "/insights", shot("insights"));
    await look(page, "/wishlist", shot("wishlist"));
    await look(page, "/cellar/history", shot("history"));
    const first = scenario.wines.find((w) => w.vintages.length > 0);
    if (first) {
      const v = first.vintages[0]!;
      const vintage = reviewId(
        scenario.key,
        "vintage",
        first.key,
        v.age === null ? "nv" : `age-${v.age}`,
      );
      await look(page, `/cellar/${vintage}`, shot("wine"));
      await expect(page.getByRole("heading", { name: first.name }).first()).toBeVisible();
    }
  }

  // the reset: after using a cellar, the same command brings it back, and the reviewer stays where they were
  await call("post", "/wines", { producer: "Eigen", name: "Proefwijn", type: "red" }, 201);
  expect(tool("check", email)).toContain("edge: changed since the seed");
  expect(tool("seed", email)).toContain(`${REVIEW_SCENARIOS.length} household(s) removed`);
  expect(tool("check", email)).toContain("edge: as seeded");
  await look(page, "/", "after-reset--home");
  const [after] = await sql<{ active_household_id: string }>(
    "select active_household_id from public.profiles where id = (select id from auth.users where email = $1)",
    [email],
  );
  expect(after!.active_household_id).toBe(reviewHouseholdId(REVIEW_SCENARIOS.at(-1)!.n));
});
