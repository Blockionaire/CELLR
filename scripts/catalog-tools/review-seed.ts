/**
 * The review cellars on the staging project: put them there, put them back as they were, take them away, look.
 *
 *   REVIEW_MEMBER_EMAILS=… pnpm --filter @cellr/catalog-tools exec tsx review-seed.ts --mode seed|remove|check
 *     --db <url> [--staging-project <ref>] [--out <file.json>]
 *
 *   seed    every review household is brought to exactly what review-scenarios.ts says: the households of the
 *           namespace are deleted with all they hold and written again, in one transaction. Running it twice gives
 *           the same cellars with the same ids, so this is also the RESET after a review session.
 *   remove  the review households are deleted with all they hold. Nothing else.
 *   check   read-only: what is there, against what a fresh seed holds.
 *
 * WHAT IT MAY TOUCH. Only households whose id is in the review namespace (review-model.ts) and what belongs to
 * them. Before anything is deleted, every household found there must be one this tool made (made by nobody); after
 * the work and before the commit, everything OUTSIDE the namespace is counted again and must be as it was. Either
 * failing undoes the whole transaction.
 *
 * WHERE IT MAY RUN. A local database or an approved staging project that itself says it is staging (target.ts);
 * never production, whatever the flags. On staging it runs from .github/workflows/staging-catalog.yml only.
 *
 * WHO GETS THE CELLARS. The people named in REVIEW_MEMBER_EMAILS (their accounts must exist), or, when that is
 * empty, everyone on the project's sign-up allow-list who has an account. They become owners of every review
 * household and switch to one in the app; nobody's active household is changed. No address is ever printed or
 * written to a file: the output is counts.
 */
import { writeFileSync } from "node:fs";
import type { Client } from "pg";
import { isEntryPoint, parseArgs, str } from "./lib";
import {
  REVIEW_HOUSEHOLD_LIKE,
  REVIEW_NAME_PREFIX,
  isReviewHouseholdId,
  reviewHouseholdId,
  type ReviewScenario,
} from "./review-model";
import {
  REVIEW_TABLES,
  buildReviewRows,
  expectedCounts,
  type ReviewRows,
  type ScenarioCounts,
} from "./review-rows";
import { REVIEW_SCENARIOS } from "./review-scenarios";
import { connectToTargetForTransactions } from "./target";

/** Two runs at once would delete each other's rows: the second waits for the first (released at commit). */
const LOCK = "select pg_advisory_xact_lock(hashtext('cellr-review-seed'))";

// ---- Who reviews ---------------------------------------------------------------------------------------------------

/** Addresses that can never receive a sign-in mail: test users of the load seed and of local runs. */
const RESERVED_ADDRESS = "(\\.test|\\.example|\\.invalid|\\.localhost|@example\\.(com|org|net))$";

export function parseEmails(value: string | undefined): string[] {
  return [
    ...new Set(
      (value ?? "")
        .split(/[\s,;]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}

export interface Members {
  ids: string[];
  /** "named": REVIEW_MEMBER_EMAILS; "allow-list": everyone on the sign-up list with an account. */
  source: "named" | "allow-list";
  /** Named addresses without an account (a person who has not signed in yet). */
  without_account: number;
}

export async function resolveMembers(client: Client, emails: readonly string[]): Promise<Members> {
  if (emails.length > 0) {
    const found = await client.query<{ id: string }>(
      `select u.id from auth.users u join public.profiles p on p.id = u.id
        where lower(u.email) = any($1::text[]) order by u.id`,
      [emails],
    );
    return {
      ids: found.rows.map((r) => r.id),
      source: "named",
      without_account: emails.length - found.rows.length,
    };
  }
  // An empty list means sign-up is open to anyone (is_signup_allowed then says yes to every address): then "everyone
  // who may sign up" is not a list of reviewers. How long the list is and who is on it are read in ONE statement, so
  // at one moment: a list emptied between two reads can never make everyone a reviewer. (is_signup_allowed is a
  // stable function: it reads with the statement's snapshot.)
  const found = await client.query<{ listed: number; ids: string[] }>(
    `select l.n as listed,
            array(select u.id::text from auth.users u join public.profiles p on p.id = u.id
                   where l.n > 0 and private.is_signup_allowed(u.email) and lower(u.email) !~ $1
                   order by u.id) as ids
       from (select count(*)::int as n from private.allowed_signups) l`,
    [RESERVED_ADDRESS],
  );
  const { listed, ids } = found.rows[0]!;
  if (listed === 0)
    throw new Error(
      "the sign-up allow-list is empty, so it names no reviewer: set REVIEW_MEMBER_EMAILS in the cellr-staging environment",
    );
  return { ids, source: "allow-list", without_account: 0 };
}

// ---- The fences ----------------------------------------------------------------------------------------------------

/** The households in the namespace. Every one must be this tool's: made by nobody, with an id of the exact shape. */
async function reviewHouseholds(client: Client): Promise<string[]> {
  const found = await client.query<{ id: string; ours: boolean }>(
    `select id::text as id, created_by is null as ours from public.households where id::text like $1 order by id`,
    [REVIEW_HOUSEHOLD_LIKE],
  );
  const foreign = found.rows.filter((r) => !r.ours || !isReviewHouseholdId(r.id));
  if (foreign.length > 0)
    throw new Error(
      `refusing: ${foreign.length} household(s) in the review namespace were not made by this tool`,
    );
  return found.rows.map((r) => r.id);
}

/** Everything outside the review namespace, counted. Compared before and after: it must not move. */
export async function outsideCounts(client: Client): Promise<Record<string, number>> {
  const r = await client.query<{ counts: Record<string, number> }>(
    `select jsonb_build_object(
       'households',        (select count(*) from public.households        where id::text not like $1),
       'household_members', (select count(*) from public.household_members where household_id::text not like $1),
       'cellar_locations',  (select count(*) from public.cellar_locations  where household_id::text not like $1),
       'bottles',           (select count(*) from public.bottles           where household_id::text not like $1),
       'tastings',          (select count(*) from public.tastings          where household_id::text not like $1),
       'vintage_insights',  (select count(*) from public.vintage_insights  where household_id::text not like $1),
       'wishlist_items',    (select count(*) from public.wishlist_items    where household_id::text not like $1),
       'producers',         (select count(*) from public.producers where owner_household_id is null or owner_household_id::text not like $1),
       'wines',             (select count(*) from public.wines     where owner_household_id is null or owner_household_id::text not like $1),
       'wine_vintages',     (select count(*) from public.wine_vintages v join public.wines w on w.id = v.wine_id
                              where w.owner_household_id is null or w.owner_household_id::text not like $1),
       'users',             (select count(*) from auth.users),
       'profiles',          (select count(*) from public.profiles)
     ) as counts`,
    [REVIEW_HOUSEHOLD_LIKE],
  );
  return r.rows[0]!.counts;
}

function assertUntouched(before: Record<string, number>, after: Record<string, number>): void {
  const moved = Object.keys(before).filter((k) => before[k] !== after[k]);
  if (moved.length > 0)
    throw new Error(
      `refusing to commit: rows outside the review namespace changed (${moved.join(", ")})`,
    );
}

// ---- Writing -------------------------------------------------------------------------------------------------------

/** One statement per table: the rows as JSON, read into the table's own column types by the database. */
async function insertRows(
  client: Client,
  table: keyof ReviewRows,
  rows: ReviewRows[keyof ReviewRows],
) {
  if (rows.length === 0) return;
  const columns = Object.keys(rows[0]!);
  if (!columns.every((c) => /^[a-z_]+$/.test(c)))
    throw new Error(`${table}: unexpected column name`);
  const list = columns.join(", ");
  await client.query(
    `insert into public.${table} (${list})
     select ${list} from jsonb_populate_recordset(null::public.${table}, $1::jsonb)`,
    [JSON.stringify(rows)],
  );
}

async function inTransaction<T>(client: Client, work: () => Promise<T>): Promise<T> {
  await client.query("begin");
  try {
    await client.query(LOCK);
    const out = await work();
    // deferred checks (a place's zones) are asked now, so a refusal undoes the work instead of failing the commit
    await client.query("set constraints all immediate");
    await client.query("commit");
    return out;
  } catch (e) {
    await client.query("rollback").catch(() => undefined);
    throw e;
  }
}

export interface SeedReport {
  mode: "seed" | "remove";
  households_removed: number;
  households_written: number;
  members: { count: number; source: Members["source"] | null; without_account: number };
  rows: Record<string, number>;
  outside_untouched: true;
}

/** Brings the review households to exactly the scenarios' state. Also the reset. */
export async function seedReview(
  client: Client,
  options: { now: Date; emails: readonly string[]; scenarios?: readonly ReviewScenario[] },
): Promise<SeedReport> {
  const scenarios = options.scenarios ?? REVIEW_SCENARIOS;
  return inTransaction(client, async () => {
    const existing = await reviewHouseholds(client);
    const members = await resolveMembers(client, options.emails);
    if (members.ids.length === 0)
      throw new Error(
        "no reviewer has an account yet: sign in once on the staging preview with an allow-listed address, then run this again",
      );
    const before = await outsideCounts(client);
    // who was looking at a review cellar: deleting it would send them back to their own household
    const active = await client.query<{ id: string; household: string }>(
      `select id, active_household_id::text as household from public.profiles where active_household_id::text like $1`,
      [REVIEW_HOUSEHOLD_LIKE],
    );
    await client.query("delete from public.households where id = any($1::uuid[])", [existing]);

    const rows = buildReviewRows(scenarios, { now: options.now, members: members.ids });
    for (const table of REVIEW_TABLES) await insertRows(client, table, rows[table]);

    for (const p of active.rows)
      await client.query(
        `update public.profiles set active_household_id = $2
          where id = $1 and exists (select 1 from public.household_members m where m.household_id = $2 and m.user_id = $1)`,
        [p.id, p.household],
      );
    // a reviewer's active household is not a count: it is compared on its own
    assertUntouched(before, await outsideCounts(client));
    return {
      mode: "seed" as const,
      households_removed: existing.length,
      households_written: rows.households.length,
      members: {
        count: members.ids.length,
        source: members.source,
        without_account: members.without_account,
      },
      rows: Object.fromEntries(REVIEW_TABLES.map((t) => [t, rows[t].length])),
      outside_untouched: true as const,
    };
  });
}

/** Deletes the review households and all they hold. */
export async function removeReview(client: Client): Promise<SeedReport> {
  return inTransaction(client, async () => {
    const existing = await reviewHouseholds(client);
    const before = await outsideCounts(client);
    await client.query("delete from public.households where id = any($1::uuid[])", [existing]);
    assertUntouched(before, await outsideCounts(client));
    return {
      mode: "remove" as const,
      households_removed: existing.length,
      households_written: 0,
      members: { count: 0, source: null, without_account: 0 },
      rows: {},
      outside_untouched: true as const,
    };
  });
}

// ---- Looking -------------------------------------------------------------------------------------------------------

export interface CheckReport {
  mode: "check";
  scenarios: Array<{
    key: string;
    present: boolean;
    /** As a fresh seed holds it. False after someone used the cellar: expected during a review, gone after a reset. */
    as_seeded: boolean;
    members: number;
    expected: ScenarioCounts;
    actual: ScenarioCounts | null;
  }>;
  /** Households in the namespace that no scenario defines (a scenario that was removed from the code). */
  unknown_households: number;
  all_present: boolean;
  all_as_seeded: boolean;
}

export async function checkReview(
  client: Client,
  options: { now: Date; scenarios?: readonly ReviewScenario[] },
): Promise<CheckReport> {
  const scenarios = options.scenarios ?? REVIEW_SCENARIOS;
  const existing = await reviewHouseholds(client);
  const report: CheckReport["scenarios"] = [];
  for (const scenario of scenarios) {
    const household = reviewHouseholdId(scenario.n);
    const present = existing.includes(household);
    const expected = expectedCounts(scenario, options.now);
    let actual: ScenarioCounts | null = null;
    let members = 0;
    let named = false;
    if (present) {
      const r = await client.query<{ counts: ScenarioCounts; members: number; named: boolean }>(
        `select jsonb_build_object(
           'places',            (select count(*) from public.cellar_locations where household_id = $1),
           'wines',             (select count(*) from public.wines where owner_household_id = $1),
           'bottles_in_cellar', (select count(*) from public.bottles where household_id = $1 and status = 'in_cellar'),
           'bottles_placed',    (select count(*) from public.bottles where household_id = $1 and status = 'in_cellar' and location_id is not null),
           'bottles_gone',      (select count(*) from public.bottles where household_id = $1 and status <> 'in_cellar'),
           'profiles',          (select count(*) from public.vintage_insights where household_id = $1),
           'wishlist',          (select count(*) from public.wishlist_items where household_id = $1)
         ) as counts,
         (select count(*)::int from public.household_members where household_id = $1) as members,
         (select name = $2 from public.households where id = $1) as named`,
        [household, `${REVIEW_NAME_PREFIX}${scenario.name}`],
      );
      actual = r.rows[0]!.counts;
      members = r.rows[0]!.members;
      named = r.rows[0]!.named;
    }
    report.push({
      key: scenario.key,
      present,
      as_seeded:
        present && named && JSON.stringify(sorted(actual!)) === JSON.stringify(sorted(expected)),
      members,
      expected,
      actual,
    });
  }
  const known = new Set(scenarios.map((s) => reviewHouseholdId(s.n)));
  return {
    mode: "check",
    scenarios: report,
    unknown_households: existing.filter((id) => !known.has(id)).length,
    all_present: report.every((s) => s.present),
    all_as_seeded: report.every((s) => s.as_seeded),
  };
}

const sorted = (o: object) =>
  Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));

// ---- The command ---------------------------------------------------------------------------------------------------

/**
 * The command. The mode is read, and the target judged (target.ts: a local database or an approved staging project,
 * never production), before a connection is opened; the database's own mark is checked right after it is.
 */
export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  const args = parseArgs([...argv]);
  const mode = str(args, "mode");
  if (mode !== "seed" && mode !== "remove" && mode !== "check")
    throw new Error("--mode seed|remove|check");
  const client = await connectToTargetForTransactions(str(args, "db"), args);
  try {
    const now = new Date();
    const report =
      mode === "seed"
        ? await seedReview(client, { now, emails: parseEmails(process.env.REVIEW_MEMBER_EMAILS) })
        : mode === "remove"
          ? await removeReview(client)
          : await checkReview(client, { now });
    if (typeof args.out === "string")
      writeFileSync(args.out, JSON.stringify(report, null, 1) + "\n");
    if (report.mode === "check") {
      for (const s of report.scenarios)
        console.log(
          `review check: ${s.key}: ${!s.present ? "absent" : s.as_seeded ? "as seeded" : "changed since the seed"}` +
            (s.actual
              ? ` (${s.actual.wines} wines, ${s.actual.bottles_in_cellar} bottles, ${s.actual.places} places, ${s.members} member(s))`
              : ""),
        );
      if (report.unknown_households > 0)
        console.log(
          `review check: ${report.unknown_households} household(s) of a scenario no longer defined`,
        );
    } else {
      const total = Object.values(report.rows).reduce((a, b) => a + b, 0);
      console.log(
        `review ${report.mode}: ${report.households_removed} household(s) removed, ${report.households_written} written` +
          (report.mode === "seed"
            ? ` (${total} rows; ${report.members.count} reviewer(s) from the ${report.members.source === "named" ? "named addresses" : "allow-list"}` +
              (report.members.without_account > 0
                ? `, ${report.members.without_account} named address(es) without an account`
                : "") +
              ")"
            : "") +
          "; nothing outside the review namespace changed",
      );
    }
  } finally {
    await client.end();
  }
}

if (isEntryPoint(import.meta.url)) {
  main().catch((e) => {
    console.error(`review seed: STOP: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  });
}
