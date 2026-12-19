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
 *   check   read-only, in one snapshot: what is there, row by row against what a fresh seed holds.
 *
 * WHAT IT MAY TOUCH. Only households whose id is in the review namespace (review-model.ts) and what belongs to them
 * (review-fence.ts says what that is, from the database's own foreign keys). In one transaction, before anything is
 * deleted:
 *   1. the review rows every foreign key can point at are locked (again, until a round of locks finds no new row),
 *      so nothing new can point at them or be added to a review household until the commit;
 *   2. every household found in the namespace must be one this tool made (made by nobody);
 *   3. no row OUTSIDE the namespace may point at a review row, by any key of the database: a reviewer's valuation,
 *      bottle or tasting of a review vintage in their own household would otherwise be deleted or emptied with it;
 *   4. everything outside the namespace that the work could reach (every row of the tables it writes, the profiles
 *      and the accounts) is fingerprinted row by row.
 * After the work and before the commit the fingerprints are taken again and must be the same, and everyone who was
 * in a review household must be in it again. Any of these failing undoes the whole transaction. (So does any other
 * change to those rows while it runs, by someone using the project at that moment: then run it again.)
 *
 * WHERE IT MAY RUN. A local database or an approved staging project that itself says it is staging (target.ts);
 * never production, whatever the flags. On staging it runs from .github/workflows/staging-catalog.yml only.
 *
 * WHO GETS THE CELLARS. The people named in REVIEW_MEMBER_EMAILS (their accounts must exist), or, when that is
 * empty, everyone on the project's sign-up allow-list who has an account (the list and who is on it read in one
 * statement). They become owners of every review household and switch to one in the app; nobody's active household
 * is changed, and whoever was in a review household is put back in it. No address is ever printed or written to a
 * file: the output is counts.
 */
import { writeFileSync } from "node:fs";
import type { Client } from "pg";
import { isEntryPoint, parseArgs, str } from "./lib";
import {
  REVIEW_HOUSEHOLD_LIKE,
  REVIEW_HOUSEHOLD_PREFIX,
  isReviewHouseholdId,
  reviewHouseholdId,
  type ReviewScenario,
} from "./review-model";
import {
  REVIEW_TABLES,
  buildReviewRows,
  buildScenario,
  countsOf,
  differingTables,
  expectedCounts,
  type ReviewRows,
  type ScenarioCounts,
} from "./review-rows";
import {
  SCHEMA_QUERIES,
  buildFence,
  changedTables,
  crossingsQuery,
  fingerprintQuery,
  lockQuery,
  schemaFrom,
  type Fence,
  type ForeignKeyRow,
} from "./review-fence";
import { REVIEW_SCENARIOS } from "./review-scenarios";
import { connectToTargetForTransactions } from "./target";

/** Two runs at once would delete each other's rows: the second waits for the first (released at commit). */
const LOCK = "select pg_advisory_xact_lock(hashtext('cellr-review-seed'))";
/** Rows the app holds are waited for this long, then the run stops (and changes nothing). */
const LOCK_TIMEOUT = "set local lock_timeout = '15s'";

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

/** What belongs to the namespace, read from the database's own foreign keys (review-fence.ts). */
export async function readFence(client: Client): Promise<Fence> {
  const keys = await client.query<ForeignKeyRow>(SCHEMA_QUERIES.foreignKeys);
  const columns = await client.query<{ name: string; columns: string[] }>(SCHEMA_QUERIES.columns);
  return buildFence(schemaFrom(keys.rows, columns.rows));
}

/** More rounds of locks than this means rows keep being added to the review households: the run stops. */
export const MAX_LOCK_ROUNDS = 6;

/**
 * Locks every review row a key can point at, households first (until the commit), round after round until a round
 * holds exactly the rows of the round before. Returns how many rounds that took (two when nobody else is writing).
 *
 * One round is not enough. Each table is locked by one statement, which sees what is committed when it starts, and
 * the tables are not locked parents first (review-fence.ts: a vintage's table comes before its wine's). So a row
 * that hangs from a review row, written by someone else and not yet committed when its table is locked (a new
 * vintage of a review wine, added in the app at that moment), is not locked; locking the wine then waits for that
 * writer, and afterwards the vintage is there, unlocked. A valuation in another household could then point at it
 * AFTER the check, and be deleted with it, unseen by the fingerprints too (it was not there before and is not there
 * after).
 *
 * A locked row cannot go away or change, so a round that holds the same rows as the one before locked nothing new.
 * Then nothing new can come either. A new row inside the namespace must point at a row inside it, and those are all
 * locked; a writer that took its key-share lock on one before it was locked has been waited for, so what it wrote was
 * committed, and seen, before that last round began.
 */
export async function lockNamespace(client: Client, fence: Fence): Promise<number> {
  let before: string | undefined;
  for (let round = 1; round <= MAX_LOCK_ROUNDS; round++) {
    const held: string[] = [];
    for (const table of fence.targets) {
      const r = await client.query<{ n: number; held: string }>(lockQuery(fence, table), [
        REVIEW_HOUSEHOLD_LIKE,
      ]);
      held.push(`${table} ${r.rows[0]!.n} ${r.rows[0]!.held}`);
    }
    const now = held.join("\n");
    if (now === before) return round;
    before = now;
  }
  throw new Error(
    `refusing: after ${MAX_LOCK_ROUNDS} rounds of locks, rows are still being added to the review households; ` +
      "nothing was changed, run it again",
  );
}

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

export interface Crossing {
  key: string;
  path: string;
  n: number;
}

/** Rows outside the namespace that point at a review row, per key (names of tables and keys only, never data). */
export async function outsideReferences(client: Client, fence: Fence): Promise<Crossing[]> {
  const found = await client.query<Crossing>(crossingsQuery(fence), [REVIEW_HOUSEHOLD_LIKE]);
  return found.rows;
}

async function assertNothingPointsIn(client: Client, fence: Fence): Promise<void> {
  const found = await outsideReferences(client, fence);
  if (found.length === 0) return;
  const total = found.reduce((a, c) => a + c.n, 0);
  throw new Error(
    `refusing: ${total} row(s) outside the review namespace point at review rows, and deleting would change them (` +
      found.map((c) => `${c.n} by ${c.path} [${c.key}]`).join("; ") +
      "). Move or delete those rows first; nothing was changed",
  );
}

/** Every table whose rows outside the namespace are fingerprinted: all the work writes, the people, the accounts. */
export const FINGERPRINTED = [
  ...REVIEW_TABLES.map((t) => `public.${t}`),
  "public.profiles",
  "auth.users",
] as const;

const ROW_TEXT: Readonly<Record<string, (alias: string) => string>> = {
  // a profile's last-change moment moves when its active household is put back, and an active household inside the
  // namespace is the seed's to put back: that is compared on its own (assertBackInPlace)
  "public.profiles": (r) =>
    `((to_jsonb(${r}) - 'updated_at') || jsonb_build_object('active_household_id', ` +
    `case when ${r}.active_household_id::text like $1 then null else ${r}.active_household_id end))::text`,
  // who has an account (a sign-in writes to the row itself; nothing here ever does)
  "auth.users": (r) => `${r}.id::text || ':' || coalesce(${r}.email, '')`,
};

/** Everything outside the review namespace the work could reach, fingerprinted. Compared before and after. */
export async function outsideFingerprint(
  client: Client,
  fence: Fence,
): Promise<Record<string, string>> {
  const r = await client.query<{ fingerprint: Record<string, string> }>(
    fingerprintQuery(fence, FINGERPRINTED, ROW_TEXT),
    [REVIEW_HOUSEHOLD_LIKE],
  );
  return r.rows[0]!.fingerprint;
}

function assertUntouched(before: Record<string, string>, after: Record<string, string>): void {
  const changed = changedTables(before, after);
  if (changed.length > 0)
    throw new Error(
      `refusing to commit: rows outside the review namespace changed (${changed.join(", ")}); ` +
        "if someone was using the project at this moment, run it again",
    );
}

// ---- The people looking at a review cellar --------------------------------------------------------------------------

interface InPlace {
  id: string;
  household: string;
}

/**
 * Locks the profiles of the reviewers, of everyone in a review household, and of everyone looking at one (until the
 * commit), and says who is looking at which. Nobody can switch them meanwhile: the switch would wait for the commit.
 * (Nobody can switch INTO a review household either: its row is already locked, lockNamespace.)
 */
async function lockPeople(client: Client, reviewers: readonly string[]): Promise<InPlace[]> {
  const found = await client.query<{ id: string; household: string | null }>(
    `select p.id::text as id, p.active_household_id::text as household from public.profiles p
      where p.id = any($2::uuid[]) or p.active_household_id::text like $1
         or exists (select 1 from public.household_members m where m.user_id = p.id and m.household_id::text like $1)
      order by p.id
      for update of p`,
    [REVIEW_HOUSEHOLD_LIKE, reviewers],
  );
  return found.rows.filter(
    (r): r is InPlace => r.household !== null && r.household.startsWith(REVIEW_HOUSEHOLD_PREFIX),
  );
}

/** Who was looking at a review cellar is looking at it again, if they are still one of its members. */
async function putBack(client: Client, before: readonly InPlace[]): Promise<void> {
  if (before.length === 0) return;
  // only where the delete emptied it: a value someone else wrote is never overwritten
  await client.query(
    `update public.profiles p set active_household_id = a.household
       from unnest($1::uuid[], $2::uuid[]) a(id, household)
      where p.id = a.id and p.active_household_id is null
        and exists (select 1 from public.household_members m where m.household_id = a.household and m.user_id = a.id)`,
    [before.map((p) => p.id), before.map((p) => p.household)],
  );
}

/** Exactly the people put back look at a review cellar, each at the one they were at. */
async function assertBackInPlace(client: Client, before: readonly InPlace[]): Promise<void> {
  const r = await client.query<{ expected: string[]; actual: string[] }>(
    `select array(select a.id::text || '>' || a.household::text from unnest($2::uuid[], $3::uuid[]) a(id, household)
                   where exists (select 1 from public.household_members m
                                  where m.household_id = a.household and m.user_id = a.id)
                   order by 1) as expected,
            array(select p.id::text || '>' || p.active_household_id::text from public.profiles p
                   where p.active_household_id::text like $1 order by 1) as actual`,
    [REVIEW_HOUSEHOLD_LIKE, before.map((p) => p.id), before.map((p) => p.household)],
  );
  const { expected, actual } = r.rows[0]!;
  const wrong =
    actual.filter((p) => !expected.includes(p)).length +
    expected.filter((p) => !actual.includes(p)).length;
  if (wrong > 0)
    throw new Error(
      `refusing to commit: ${wrong} person(s) would not be looking at the review household they were looking at`,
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
    await client.query(LOCK_TIMEOUT);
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
  /** How many foreign keys into the namespace were asked for rows outside it (none had one). */
  keys_checked: number;
  outside_untouched: true;
}

/** Brings the review households to exactly the scenarios' state. Also the reset. */
export async function seedReview(
  client: Client,
  options: { now: Date; emails: readonly string[]; scenarios?: readonly ReviewScenario[] },
): Promise<SeedReport> {
  const scenarios = options.scenarios ?? REVIEW_SCENARIOS;
  return inTransaction(client, async () => {
    const fence = await readFence(client);
    await lockNamespace(client, fence);
    const existing = await reviewHouseholds(client);
    const members = await resolveMembers(client, options.emails);
    if (members.ids.length === 0)
      throw new Error(
        "no reviewer has an account yet: sign in once on the staging preview with an allow-listed address, then run this again",
      );
    const inPlace = await lockPeople(client, members.ids);
    await assertNothingPointsIn(client, fence);
    const before = await outsideFingerprint(client, fence);

    await client.query("delete from public.households where id = any($1::uuid[])", [existing]);
    const rows = buildReviewRows(scenarios, { now: options.now, members: members.ids });
    for (const table of REVIEW_TABLES) await insertRows(client, table, rows[table]);
    await putBack(client, inPlace);

    await assertBackInPlace(client, inPlace);
    assertUntouched(before, await outsideFingerprint(client, fence));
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
      keys_checked: fence.crossings.length,
      outside_untouched: true as const,
    };
  });
}

/** Deletes the review households and all they hold. */
export async function removeReview(client: Client): Promise<SeedReport> {
  return inTransaction(client, async () => {
    const fence = await readFence(client);
    await lockNamespace(client, fence);
    const existing = await reviewHouseholds(client);
    // nobody is put back: whoever was in a review household is in none afterwards (the app shows their own)
    await lockPeople(client, []);
    await assertNothingPointsIn(client, fence);
    const before = await outsideFingerprint(client, fence);
    await client.query("delete from public.households where id = any($1::uuid[])", [existing]);
    await assertBackInPlace(client, []);
    assertUntouched(before, await outsideFingerprint(client, fence));
    return {
      mode: "remove" as const,
      households_removed: existing.length,
      households_written: 0,
      members: { count: 0, source: null, without_account: 0 },
      rows: {},
      keys_checked: fence.crossings.length,
      outside_untouched: true as const,
    };
  });
}

// ---- Looking -------------------------------------------------------------------------------------------------------

/** Where one household's rows of each table are ($1 is the household). */
const ROWS_OF: Readonly<Record<keyof ReviewRows, string>> = {
  households: "id = $1",
  household_members: "household_id = $1",
  cellars: "household_id = $1",
  cellar_locations: "household_id = $1",
  cellar_location_zones: "household_id = $1",
  producers: "owner_household_id = $1",
  wines: "owner_household_id = $1",
  wine_vintages: "wine_id in (select w.id from public.wines w where w.owner_household_id = $1)",
  bottles: "household_id = $1",
  bottle_extras: "household_id = $1",
  tastings: "household_id = $1",
  vintage_insights: "household_id = $1",
  vintage_valuations: "household_id = $1",
  wishlist_items: "household_id = $1",
  favorites: "wine_id in (select w.id from public.wines w where w.owner_household_id = $1)",
};

/** One household's rows of every table, as the database gives them back: one statement. */
async function storedRows(client: Client, household: string): Promise<ReviewRows> {
  const r = await client.query<{ rows: ReviewRows }>(
    `select jsonb_build_object(${REVIEW_TABLES.map(
      (t) =>
        `'${t}', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.${t} x where ${ROWS_OF[t]})`,
    ).join(", ")}) as rows`,
    [household],
  );
  return r.rows[0]!.rows;
}

export interface CheckReport {
  mode: "check";
  scenarios: Array<{
    key: string;
    present: boolean;
    /**
     * Row for row as a fresh seed writes it (every value the seed writes, every row, no row more), with the same
     * reviewers as the other review households. False after someone used the cellar: expected during a review, gone
     * after a reset.
     */
    as_seeded: boolean;
    /** The tables whose rows are not as seeded (names only). */
    changed: string[];
    members: number;
    expected: ScenarioCounts;
    actual: ScenarioCounts | null;
  }>;
  /** Households in the namespace that no scenario defines (a scenario that was removed from the code). */
  unknown_households: number;
  /** Rows outside the namespace that point at review rows: while there are any, seed and remove refuse. */
  outside_references: number;
  all_present: boolean;
  all_as_seeded: boolean;
}

export async function checkReview(
  client: Client,
  options: { now: Date; scenarios?: readonly ReviewScenario[] },
): Promise<CheckReport> {
  const scenarios = options.scenarios ?? REVIEW_SCENARIOS;
  // one snapshot: a seed running meanwhile is seen before or after, never half
  await client.query("begin transaction isolation level repeatable read, read only");
  try {
    const existing = await reviewHouseholds(client);
    const found: Array<{
      scenario: ReviewScenario;
      stored: ReviewRows | null;
      members: string[];
    }> = [];
    for (const scenario of scenarios) {
      const household = reviewHouseholdId(scenario.n);
      const stored = existing.includes(household) ? await storedRows(client, household) : null;
      const members = (stored?.household_members ?? []).map((m) => String(m.user_id)).sort();
      found.push({ scenario, stored, members });
    }
    // the seed makes the same people owners of every review household
    const memberSets = new Set(found.filter((f) => f.stored).map((f) => f.members.join(",")));
    const report: CheckReport["scenarios"] = found.map(({ scenario, stored, members }) => {
      const expected = expectedCounts(scenario, options.now);
      if (!stored)
        return {
          key: scenario.key,
          present: false,
          as_seeded: false,
          changed: [],
          members: 0,
          expected,
          actual: null,
        };
      // what the seed wrote: rebuilt for the moment it ran (the household's own row says when) and its members
      const when = new Date(String(stored.households[0]?.created_at));
      const changed: string[] = Number.isNaN(when.getTime())
        ? ["households"]
        : differingTables(buildScenario(scenario, { now: when, members }), stored);
      if (members.length === 0 && !changed.includes("household_members"))
        changed.push("household_members");
      return {
        key: scenario.key,
        present: true,
        as_seeded: changed.length === 0 && memberSets.size === 1,
        changed,
        members: members.length,
        expected,
        actual: countsOf(stored),
      };
    });
    const outside = await outsideReferences(client, await readFence(client));
    const known = new Set(scenarios.map((s) => reviewHouseholdId(s.n)));
    return {
      mode: "check",
      scenarios: report,
      unknown_households: existing.filter((id) => !known.has(id)).length,
      outside_references: outside.reduce((a, c) => a + c.n, 0),
      all_present: report.every((s) => s.present),
      all_as_seeded: report.every((s) => s.as_seeded),
    };
  } finally {
    await client.query("rollback").catch(() => undefined);
  }
}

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
          `review check: ${s.key}: ${!s.present ? "absent" : s.as_seeded ? "as seeded" : `changed since the seed (${s.changed.join(", ") || "reviewers"})`}` +
            (s.actual
              ? ` (${s.actual.wines} wines, ${s.actual.bottles_in_cellar} bottles, ${s.actual.places} places, ${s.members} member(s))`
              : ""),
        );
      if (report.unknown_households > 0)
        console.log(
          `review check: ${report.unknown_households} household(s) of a scenario no longer defined`,
        );
      if (report.outside_references > 0)
        console.log(
          `review check: ${report.outside_references} row(s) outside the namespace point at review rows; seed and remove refuse until they are gone`,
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
          `; nothing outside the review namespace changed (${report.keys_checked} keys into it checked)`,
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
