/**
 * The production acceptance before the source is made public (ACTIVATION.md B6.5, production-run.sh `acceptance`):
 * the state around the measurement and the combined verdict. READ-ONLY.
 *
 *   tsx acceptance.ts state --db <url> [--production <ref> --confirm <ref>] --provider xwines --out <file>
 *     verify-api-closed.sql and verify-production-catalog.sql (the owner's own read-only checks), the provider's state
 *     (every provider's scope, the provider's records, rating units and runs, verified links) and two searches: a
 *     signed-in person's people's search for one of the provider's own records (must find none of the provider's
 *     records while its scope is off) and the hidden path's search for the same (must find it, else the person's
 *     "none" would prove nothing). Writes the file, prints check names and pass/fail only; exit 1 on any failure.
 *   tsx acceptance.ts compare --before <file> --after <file>
 *     exit 1 unless the state is identical (a read-only run changes nothing); prints only what differs, by name
 *   tsx acceptance.ts verdict --ladder <ladder-summary.json> --benchmark <benchmark-results.json>
 *     --before <file> --after <file> [--gate-p95 250 --gate-level 4 --gate-report 8]
 *     every criterion of the PROPOSED release gate and `release gate (proposed): MET|NOT MET`. The exit code follows
 *     the validity of the run only (the ladder's measurement, no failed benchmark search, both states passing and
 *     identical), never the gate: the owner decides.
 *
 * Output: counts, timings and check names. Never a household or user id, a query, a result row or a record's name:
 * the person and the household of the behavioural check are read and used inside one rolled-back read-only
 * transaction and never leave this process.
 */
import { readFileSync, writeFileSync } from "node:fs";
import type { Client } from "pg";
import { searchableQuery } from "@cellr/domain";
import { gateOf, verdict as ladderVerdict } from "./ladder";
import { type Check, type Gate, type SummaryLine } from "./ladder-lib";
import { parseArgs, str, type Args } from "./lib";
import { connectForImport } from "./production";

const SQL_DIR = new URL("../../docs/sprints/ratings/", import.meta.url);

export interface Snapshot {
  /** The provider measured. */
  provider: string;
  /** verify-api-closed.sql: check and ok, as the SQL editor shows them. */
  closed: Array<{ check: string; ok: boolean }>;
  /** verify-production-catalog.sql: check name and ok (the details stay out of every output). */
  catalog: Array<{ check: string; ok: boolean }>;
  /** What a read-only run must leave exactly as it was. */
  state: {
    scopes: Record<string, string> | null;
    records: Record<string, number> | null;
    units: number;
    ratings: number;
    import_runs: number;
    rating_runs: number;
    verified_links: number;
  };
  /** Rows of the provider a signed-in person's search returns for one of its own records (must be 0 while off). */
  person_sees_provider: number | null;
  /** Rows of the provider the hidden path returns for the same query (must be more than 0). */
  hidden_finds_provider: number | null;
}

/** Is this state one the acceptance may run on (and end with)? Fail-closed. Pure. */
export function stateChecks(s: Snapshot): Check[] {
  const out: Check[] = [];
  const add = (name: string, ok: boolean, detail = "") => out.push({ name, ok, detail });
  const failed = (list: Snapshot["closed"]) =>
    list.filter((c) => c.ok !== true).map((c) => c.check);
  const closedFailed = failed(s.closed);
  add(
    "verify-api-closed.sql: every row ok (no provider public, the community closed)",
    s.closed.length > 0 && closedFailed.length === 0,
    `${s.closed.length - closedFailed.length}/${s.closed.length} ok${closedFailed.length ? `; failed: ${closedFailed.join("; ")}` : ""}`,
  );
  const catalogFailed = failed(s.catalog);
  add(
    "verify-production-catalog.sql: every row ok (the import complete, scope still off)",
    s.catalog.length > 0 && catalogFailed.length === 0,
    `${s.catalog.length - catalogFailed.length}/${s.catalog.length} ok${catalogFailed.length ? `; failed: ${catalogFailed.join("; ")}` : ""}`,
  );
  const scope = s.state.scopes?.[s.provider];
  add(`${s.provider}: scope off`, scope === "off", String(scope ?? "not registered"));
  add(
    "a signed-in person's search finds none of its records",
    s.person_sees_provider === 0,
    String(s.person_sees_provider ?? "not checked"),
  );
  add(
    "the hidden path finds the same record (so the person's none is meaningful)",
    typeof s.hidden_finds_provider === "number" && s.hidden_finds_provider > 0,
    String(s.hidden_finds_provider ?? "not checked"),
  );
  return out;
}

/** The names of what differs between two snapshots' state and searches (empty: identical). Pure. */
export function stateDiff(before: Snapshot, after: Snapshot): string[] {
  const pick = (s: Snapshot) => ({
    provider: s.provider,
    ...s.state,
    person_sees_provider: s.person_sees_provider,
    hidden_finds_provider: s.hidden_finds_provider,
  });
  const a = pick(before) as Record<string, unknown>;
  const b = pick(after) as Record<string, unknown>;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
    .sort();
}

/** What the benchmark's summary says about correctness: the counts the verdict reads. */
export interface BenchmarkSearch {
  sprint_004a_set?: Ranks;
  all_positive?: Ranks;
  perturbation?: Ranks;
  near_twins?: { queries: number; sibling_offered_first: string[] };
  filter?: { queries: number; rows_contradicting_the_filter: number };
  provider_marked_verified?: number;
  errors?: number;
  queries_with_duplicate_rows?: number;
  empty_results?: number;
}
interface Ranks {
  queries: number;
  with_covered_record: number;
  top1: number;
  top3: number;
  top8: number;
  not_found: number;
}

export interface AcceptanceInput {
  ladder: { target?: string; path?: string; levels?: SummaryLine[] };
  benchmark: BenchmarkSearch | null;
  before: Snapshot | null;
  after: Snapshot | null;
  gate: Gate;
}

/**
 * The run's validity (its exit code) and every criterion of the proposed release gate (reported; the owner
 * decides). Pure.
 */
export function acceptanceVerdict(x: AcceptanceInput) {
  const levels = x.ladder.levels ?? [];
  const lv = ladderVerdict(levels, x.gate);
  const b = x.benchmark;
  const fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const statesOk =
    !!x.before &&
    !!x.after &&
    stateChecks(x.before).every((c) => c.ok) &&
    stateChecks(x.after).every((c) => c.ok);
  const diff = x.before && x.after ? stateDiff(x.before, x.after) : ["no state"];
  const validity: Check[] = [
    ...lv.measurement.checks,
    {
      name: "benchmark: every query answered",
      ok: !!b && fin(b.errors) && b.errors === 0,
      detail: `${b?.errors ?? "?"} errors`,
    },
    {
      name: "the state before and after: every check passes",
      ok: statesOk,
      detail: statesOk ? "both pass" : "a check failed (see the state lines)",
    },
    {
      name: "the state after equals the state before",
      ok: diff.length === 0,
      detail: diff.length === 0 ? "identical" : `differs: ${diff.join(", ")}`,
    },
  ];
  const at = (n: number) => levels.find((l) => l.level === n);
  const valid = (n: number) => {
    const l = at(n);
    return (
      !!l && lv.measurement.checks.filter((c) => c.name.startsWith(`c${n}:`)).every((c) => c.ok)
    );
  };
  const report = x.gate.report[0] ?? 8;
  const wrong = b
    ? {
        verified: b.provider_marked_verified,
        filter: b.filter?.rows_contradicting_the_filter,
        sibling_first: b.near_twins?.sibling_offered_first?.length,
        duplicates: b.queries_with_duplicate_rows,
      }
    : null;
  const ranks = (r?: Ranks) =>
    r
      ? `top1 ${r.top1}, top3 ${r.top3}, top8 ${r.top8}, not found ${r.not_found} of ${r.with_covered_record}`
      : "?";
  const gate: Check[] = [
    {
      name: `SQL p95 < ${x.gate.p95_ms} ms at ${x.gate.level} concurrent`,
      ok: lv.gate_proposal.verdict === "met",
      detail: lv.gate_proposal.detail,
    },
    {
      name: `${report} concurrent measured and reported`,
      ok: valid(report),
      detail: at(report)
        ? `SQL p95 ${at(report)!.sql.p95} ms (${valid(report) ? "valid" : "measurement not valid"}; reported, no threshold)`
        : "not measured",
    },
    {
      name: "no failed search (ladder and benchmark)",
      ok:
        levels.length > 0 &&
        levels.every((l) => l.errors.count === 0 && l.errors.warmup === 0) &&
        !!b &&
        b.errors === 0,
      detail: `ladder ${levels.reduce((n, l) => n + l.errors.count + l.errors.warmup, 0)}, benchmark ${b?.errors ?? "?"}`,
    },
    {
      name: "no wrong matches (provider rows marked verified, rows against the filter, a near twin first, duplicate rows)",
      ok: !!wrong && Object.values(wrong).every((v) => v === 0),
      detail: wrong ? JSON.stringify(wrong) : "no benchmark",
    },
    {
      name: "no unauthorised results (scope off, nothing external for a person, before and after)",
      ok: statesOk && diff.length === 0,
      detail: statesOk && diff.length === 0 ? "held before and after" : "not shown",
    },
    {
      name: "representative: production, the real records, through the hidden path",
      ok: x.ladder.target === "production" && x.ladder.path === "private.catalog_search_impl",
      detail: `${x.ladder.target ?? "?"}, ${x.ladder.path ?? "?"}`,
    },
  ];
  const growth = at(16);
  return {
    valid: validity.every((c) => c.ok),
    validity,
    gate,
    met: gate.every((c) => c.ok),
    hits: b
      ? { sprint_004a_set: ranks(b.sprint_004a_set), all_positive: ranks(b.all_positive) }
      : null,
    growth_target: growth
      ? `at 16 concurrent (the perf16 growth target, unchanged, reported only): SQL p95 ${growth.sql.p95} ms against ${x.gate.p95_ms} ms`
      : "at 16 concurrent: not measured",
  };
}

// ---- reading the state (the database) ---------------------------------------------------------------------------

async function snapshotOf(client: Client, provider: string): Promise<Snapshot> {
  // read-only for the rest of this session, as the owner role (as the SQL editor runs the two files)
  await client.query("set session characteristics as transaction read only");
  await client.query("reset role");
  // the owner role on live production: every statement of the snapshot bounded, as the ladder's searches are
  await client.query("set statement_timeout = 15000");
  const file = (f: string) => readFileSync(new URL(f, SQL_DIR), "utf8");
  const closed = (
    await client.query<{ check: string; ok: boolean }>(file("verify-api-closed.sql"))
  ).rows.map((r) => ({ check: String(r.check), ok: r.ok === true }));
  const catalog = (
    await client.query<{ check_name: string; ok: boolean }>(file("verify-production-catalog.sql"))
  ).rows.map((r) => ({ check: String(r.check_name), ok: r.ok === true }));
  const state = (
    await client.query<{ s: Snapshot["state"] }>(
      `select json_build_object(
         'scopes', (select json_object_agg(id, search_scope order by id) from public.catalog_providers),
         'records', (select json_object_agg(status, n order by status)
                       from (select status, count(*)::int as n from public.catalog_external_records
                              where provider_id = $1 group by 1) r),
         'units', (select count(*)::int from public.catalog_rating_aggregates where provider_id = $1),
         'ratings', (select coalesce(sum(rating_count), 0)::bigint from public.catalog_rating_aggregates where provider_id = $1),
         'import_runs', (select count(*)::int from public.catalog_import_runs where provider_id = $1),
         'rating_runs', (select count(*)::int from public.catalog_rating_runs where provider_id = $1),
         'verified_links', (select count(*)::int from public.catalog_record_links where state = 'verified')
       ) as s`,
      [provider],
    )
  ).rows[0]!.s;
  // the behavioural check: one of the provider's own records, searched as the app searches it
  const term = (
    await client.query<{ t: string | null }>(
      `select producer || ' ' || name as t from public.catalog_external_records
        where provider_id = $1 and status = 'active'
          -- a record with a verified link is never a search result of its own (B7 runs before B6.5)
          and not exists (select 1 from public.catalog_record_links l
                            where l.record_id = catalog_external_records.id and l.state = 'verified')
        order by id limit 1`,
      [provider],
    )
  ).rows[0]?.t;
  const q = term ? searchableQuery(term) : null;
  let person: number | null = null;
  let hidden: number | null = null;
  if (q) {
    await client.query("begin transaction read only");
    try {
      // a real member and their household (realistic claims), used here only, never returned
      const m = (
        await client.query<{ h: string; u: string }>(
          `select household_id::text as h, user_id::text as u from public.household_members
            order by household_id, user_id limit 1`,
        )
      ).rows[0];
      if (m) {
        await client.query(
          `select set_config('request.jwt.claims', json_build_object('sub', $1::text, 'role', 'authenticated')::text, true),
                  set_config('request.jwt.claim.sub', $1::text, true)`,
          [m.u],
        );
        await client.query("set local role authenticated");
        person = (
          await client.query<{ n: number }>(
            `select count(*)::int as n from public.catalog_search($1::uuid, $2, null, null, null, 20) where provider_id = $3`,
            [m.h, q, provider],
          )
        ).rows[0]!.n;
        await client.query("set local role none");
        hidden = (
          await client.query<{ n: number }>(
            `select count(*)::int as n from private.catalog_search_impl($1::uuid, $2, null, null, null, 20, array['off'])
              where provider_id = $3`,
            [m.h, q, provider],
          )
        ).rows[0]!.n;
      }
    } finally {
      await client.query("rollback");
    }
  }
  return {
    provider,
    closed,
    catalog,
    state,
    person_sees_provider: person,
    hidden_finds_provider: hidden,
  };
}

const readJson = <T>(f: string): T | null => {
  try {
    return JSON.parse(readFileSync(f, "utf8")) as T;
  } catch {
    return null;
  }
};

function line(c: Check) {
  return `${c.ok ? "  ok  " : "  FAIL"} ${c.name}: ${c.detail}`;
}

export async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  const args: Args = parseArgs(rest);
  if (cmd === "state") {
    const provider = str(args, "provider");
    if (!/^[a-z][a-z0-9_]{1,30}$/.test(provider)) throw new Error("--provider <provider id>");
    const client = await connectForImport(str(args, "db"), args);
    let s: Snapshot;
    try {
      s = await snapshotOf(client, provider);
    } finally {
      await client.end().catch(() => undefined);
    }
    writeFileSync(str(args, "out"), JSON.stringify(s, null, 2) + "\n");
    const checks = stateChecks(s);
    for (const c of checks) console.log(line(c));
    return checks.every((c) => c.ok) ? 0 : 1;
  }
  if (cmd === "compare") {
    const before = readJson<Snapshot>(str(args, "before"));
    const after = readJson<Snapshot>(str(args, "after"));
    const diff = before && after ? stateDiff(before, after) : ["a state file is missing"];
    console.log(
      diff.length === 0
        ? "• state unchanged (scopes, records, rating units and runs, verified links, both searches)"
        : `• the state changed during a read-only run: ${diff.join(", ")}`,
    );
    return diff.length === 0 ? 0 : 1;
  }
  if (cmd === "verdict") {
    const ladder = readJson<AcceptanceInput["ladder"]>(str(args, "ladder")) ?? {};
    const bench = readJson<{ summary?: { search?: BenchmarkSearch | null } }>(
      str(args, "benchmark"),
    );
    const v = acceptanceVerdict({
      ladder,
      benchmark: bench?.summary?.search ?? null,
      before: readJson<Snapshot>(str(args, "before")),
      after: readJson<Snapshot>(str(args, "after")),
      gate: gateOf(args),
    });
    for (const c of v.validity) console.log(line(c));
    console.log(`acceptance measurement: ${v.valid ? "VALID" : "NOT VALID"}`);
    if (v.hits)
      console.log(
        `• benchmark hits: 004A set ${v.hits.sprint_004a_set}; all positives ${v.hits.all_positive}`,
      );
    console.log(`• ${v.growth_target}`);
    for (const c of v.gate)
      console.log(`${c.ok ? "  met    " : "  NOT MET"} ${c.name}: ${c.detail}`);
    console.log(`release gate (proposed): ${v.met ? "MET" : "NOT MET"}`);
    console.log(
      "  (proposed, to be confirmed by the owner as a release decision; reported, it does not decide the exit code)",
    );
    return v.valid ? 0 : 1;
  }
  throw new Error("acceptance.ts state|compare|verdict");
}

if (process.argv[1]?.endsWith("acceptance.ts"))
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    },
  );
