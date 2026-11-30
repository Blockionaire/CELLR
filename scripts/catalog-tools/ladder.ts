/**
 * The concurrency ladder (docs/sprints/ratings/PERF-LADDER.md): catalogue search at 1, 2, 4, 8 and 16 concurrent
 * searches, READ-ONLY, measured inside PostgreSQL, for the proposed release gate. perf16 (perf.ts, perf-accept.ts)
 * stays the growth target, unchanged.
 *
 *   tsx ladder.ts run --db <url> [--staging-project <ref> | --production <ref> --confirm <ref>]
 *     --set ../../eval/catalog/benchmark.json --out-dir <dir>
 *     [--levels 1,2,4,8,16] [--searches 1000,2000,4000,4000,4000] [--warmup 150] [--batch auto|<n>] [--max-batch 200]
 *     [--path pilot|public|hidden] [--limit 20] [--mix kind=share,…] [--households all|with-bottles] [--provider xwines]
 *     [--records 40000] [--seed 2026] [--timeout-ms 15000] [--message-timeout-ms 120000] [--pooler auto|transaction]
 *     [--gate-p95 250 --gate-level 4 --gate-report 8]
 *     writes ladder-c<N>.json per level and ladder-summary.json; exit 1 when the MEASUREMENT is not valid (a search
 *     failed or went unanswered, the concurrency was not reached, too few searches, other load on the database),
 *     never because of the proposed gate
 *   tsx ladder.ts judge --summary ladder-summary.json [--gate-p95 250 --gate-level 4 --gate-report 8]
 *     the same verdict from a summary: the measurement checks (exit 1 on any failure) and the gate (reported only)
 *
 * How (each part reused from perf.ts --one-trip and perf-accept.ts):
 * - Per level N exactly N clients, in a CLOSED loop: each client takes the next message from one shared queue when
 *   its previous one has returned, no think time.
 * - One message = one READ-ONLY transaction (ladder-lib.ts readOnlyText: `begin transaction read only`, the role, a
 *   statement timeout and, on PostgreSQL 17+, a transaction_timeout set locally, as PostgREST does per request) with
 *   `--batch` searches, each between two readings of the server's clock (clock_timestamp) with its backend's pid.
 *   A batch of more than 1 keeps the backend busy across the runner's round trip (about 150 ms to the staging region,
 *   three times a search): with one search per message, N clients would keep only about N/4 executing. Batched, N
 *   clients keep about N executing; that is measured, not assumed.
 * - Read-only, three ways: every text is built by readOnlyText (each statement checked: a select of a known read
 *   function, or a `set local`); every connection is wrapped so that it refuses to send anything else; and every
 *   session that is the tool's own (the statistics session, and search connections opened directly, without a
 *   pooler) runs with default_transaction_read_only = on. Through the transaction pooler a session setting would
 *   reach other clients' server connections, so there the read-only transaction of each message is the guarantee.
 * - Every search sent is counted before its message goes out; a search without an answer is an error whether or not
 *   a failure was recorded for it. A message that does not come back within --message-timeout-ms (plus 10 s at the
 *   client) fails all its searches, and that client stops.
 * - Concurrency is MEASURED (perf-accept.ts concurrencyOf, overlapOf); a sampler reads pg_stat_activity on the
 *   statistics session (and counts any OTHER active backend: other load fails the measurement), and
 *   pg_stat_statements and pg_stat_database are read before and after each level (perf.ts snapshot).
 * - Client-side time per search = its SQL time plus its message's overhead (the round trip at the client minus the
 *   SQL time of its searches). Exact for a batch of 1; with a batch an approximation that errs pessimistic (every
 *   search is charged the whole message's overhead).
 * - Reports carry counts and timings only: no query text, no record, no household id; a failure is reported by its
 *   SQLSTATE, never by its message (which can quote the query).
 * - `--path hidden` (the production acceptance, ACTIVATION.md B6.5): private.catalog_search_impl, the code the app's
 *   search runs, with the scopes array['off'], so over the provider's records while its scope is still off and no
 *   person can see them; refused unless the provider's scope IS off. With `--production` (the only path there) every
 *   connection goes through production.ts: the statistics session as the other production tools connect, the search
 *   connections through the same project's transaction pooler (connectToProductionForTransactions).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Client } from "pg";
import { CATALOG_SEARCH } from "@cellr/domain";
import { isLocalHost, parseArgs, str, type Args } from "./lib";
import {
  autoBatch,
  batchCap,
  MAX_BATCH_DEFAULT,
  MAX_BATCH_LIMIT,
  buildMix,
  GATE_PROPOSAL,
  HOT_SHARE,
  HOT_SIZE,
  isReadOnlyText,
  isStatisticsRead,
  judgeGate,
  levelReport,
  measurementChecks,
  messageSql,
  mixOf,
  parseMessage,
  readOnlyText,
  summaryLine,
  SEARCH_FUNCTION,
  type Check,
  type Gate,
  type LadderPath,
  type LevelReport,
  type MessageItem,
  type Sample,
  type Sampler,
  type Search,
  type Source,
  type SummaryLine,
} from "./ladder-lib";
import { resourcesDelta, snapshot } from "./perf";
import { closeAll, openClients, poolerOf, transactionPoolerUrl } from "./pool";
import {
  connectToProduction,
  connectToProductionForTransactions,
  productionTransactionUrl,
  resolveDbUrl,
} from "./production";
import { connectToTarget, connectToTargetForTransactions } from "./target";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function numbers(v: string, what: string): number[] {
  const out = v.split(",").map((x) => Number(x.trim()));
  if (out.length === 0 || out.some((x) => !Number.isInteger(x) || x < 1))
    throw new Error(`${what}: a comma-separated list of whole numbers of at least 1`);
  return out;
}

export function gateOf(args: Args): Gate {
  const g: Gate = {
    p95_ms: Number(str(args, "gate-p95", String(GATE_PROPOSAL.p95_ms))),
    level: Number(str(args, "gate-level", String(GATE_PROPOSAL.level))),
    report: numbers(str(args, "gate-report", GATE_PROPOSAL.report.join(",")), "--gate-report"),
  };
  if (!Number.isFinite(g.p95_ms) || g.p95_ms <= 0 || !Number.isInteger(g.level) || g.level < 1)
    throw new Error("--gate-p95 and --gate-level must be positive numbers");
  return g;
}

/** A connection that refuses to send anything `allowed` does not accept (and any query parameters). */
export function guarded(c: Client, allowed: (text: string) => boolean, what: string): Client {
  return new Proxy(c, {
    get(target, prop) {
      if (prop === "query")
        return (text: string, values?: unknown[]) => {
          if (
            typeof text !== "string" ||
            !allowed(text) ||
            (values !== undefined && what !== "statistics")
          )
            throw new Error(
              `read-only guard (${what}): refused a statement the ladder may not send`,
            );
          return target.query(text, values);
        };
      const v = (target as unknown as Record<string | symbol, unknown>)[prop];
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  });
}

/** How the ladder gets its connections; replaced in tests by stub clients. */
export interface Deps {
  /** One search connection (through the transaction pooler, or direct to a local database). */
  openSearch: (url: string, args: Args) => Promise<Client>;
  /** The statistics session (sampler, snapshots), as the login role. */
  openStatistics: (url: string, args: Args) => Promise<Client>;
  /** Wait before the second statistics reading (a backend flushes its counters at most once a second). */
  flushWaitMs: number;
  sampleEveryMs: number;
  /** The client gives up on a message this long after its transaction_timeout should have ended it. */
  clientSlackMs: number;
}

const DEFAULT_DEPS: Deps = {
  openSearch: connectToTargetForTransactions,
  openStatistics: connectToTarget,
  flushWaitMs: 1500,
  sampleEveryMs: 50,
  clientSlackMs: 10_000,
};

/** `--production`: every connection through production.ts (the URL is `env:NAME`, resolved there). */
const PRODUCTION_DEPS: Deps = {
  ...DEFAULT_DEPS,
  openSearch: (_url, args) => connectToProductionForTransactions(str(args, "db"), args),
  openStatistics: (_url, args) => connectToProduction(str(args, "db"), args),
};

type Results = Array<{ rows: Array<Record<string, unknown>> }>;

/** One read-only transaction, one round trip: the result sets of `statements`. */
async function readOnly(c: Client, statements: string[]) {
  const pre = [
    "set local role service_role",
    "select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true)",
  ];
  try {
    const res = (await c.query(readOnlyText([...pre, ...statements]))) as unknown as Results;
    // results: begin, the preamble, the statements, commit
    return res.slice(1 + pre.length, 1 + pre.length + statements.length);
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    throw e;
  }
}

/** A promise that fails with code `client-timeout` after `ms`. */
function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((ok, no) => {
    const t = setTimeout(
      () => no(Object.assign(new Error("timeout"), { code: "client-timeout" })),
      ms,
    );
    p.then(
      (v) => (clearTimeout(t), ok(v)),
      (e) => (clearTimeout(t), no(e)),
    );
  });
}

export type Summary = Awaited<ReturnType<typeof run>>;

export async function run(args: Args, over: Partial<Deps> = {}) {
  const production = args.production !== undefined;
  const deps = { ...(production ? PRODUCTION_DEPS : DEFAULT_DEPS), ...over };
  const db = str(args, "db");
  const outDir = str(args, "out-dir");
  const levels = numbers(str(args, "levels", "1,2,4,8,16"), "--levels");
  const defaults: Record<number, number> = { 1: 1000, 2: 2000 };
  const searches =
    typeof args.searches === "string"
      ? numbers(args.searches, "--searches")
      : levels.map((l) => defaults[l] ?? 4000);
  if (searches.length !== levels.length) throw new Error("--searches needs one number per level");
  const warmup = Number(str(args, "warmup", "150"));
  const batchArg = str(args, "batch", "auto");
  if (
    batchArg !== "auto" &&
    !(
      Number.isInteger(Number(batchArg)) &&
      Number(batchArg) >= 1 &&
      Number(batchArg) <= MAX_BATCH_LIMIT
    )
  )
    throw new Error(`--batch auto|<searches per message, 1 to ${MAX_BATCH_LIMIT}>`);
  if (batchArg === "auto" && warmup < 10)
    throw new Error("--batch auto needs a warm-up of at least 10");
  // the most searches per message for --batch auto (ladder-lib.ts batchCap); 200 unless asked (the acceptance: 600)
  const maxBatch = Number(str(args, "max-batch", String(MAX_BATCH_DEFAULT)));
  if (!Number.isInteger(maxBatch) || maxBatch < 1 || maxBatch > MAX_BATCH_LIMIT)
    throw new Error(`--max-batch is a whole number from 1 to ${MAX_BATCH_LIMIT}`);
  if (typeof args["max-batch"] === "string" && batchArg !== "auto")
    throw new Error("--max-batch limits --batch auto only; with a fixed --batch leave it out");
  const timeoutMs = Number(str(args, "timeout-ms", "15000"));
  const messageTimeoutMs = Number(str(args, "message-timeout-ms", "120000"));
  if (!Number.isInteger(messageTimeoutMs) || messageTimeoutMs < 1000)
    throw new Error("--message-timeout-ms must be at least 1000");
  // what the app sends: the autocomplete and the scan resolver both ask for CATALOG_SEARCH.maxLimit (20)
  const limit = Number(str(args, "limit", String(CATALOG_SEARCH.maxLimit)));
  const records = Number(str(args, "records", "40000"));
  const seed = Number(str(args, "seed", "2026"));
  const provider = str(args, "provider", "xwines");
  const mix = mixOf(typeof args.mix === "string" ? args.mix : null);
  const householdsArg = str(args, "households", "all");
  if (householdsArg !== "all" && householdsArg !== "with-bottles")
    throw new Error("--households all|with-bottles");
  const path = str(args, "path", "pilot") as LadderPath;
  if (!(path in SEARCH_FUNCTION)) throw new Error("--path pilot|public|hidden");
  // the pilot search refuses production and people's search shows no hidden record: there, only the hidden path
  if (production && path !== "hidden") throw new Error("--production measures --path hidden only");
  if (!/^[a-z][a-z0-9_]{1,30}$/.test(provider)) throw new Error("--provider <provider id>");
  for (const [k, v] of Object.entries({ warmup, records, seed }))
    if (!Number.isInteger(v) || v < (k === "warmup" || k === "seed" ? 0 : 1))
      throw new Error(`--${k} must be a whole number`);
  const gate = gateOf(args);
  const poolerArg = str(args, "pooler", "auto");
  if (poolerArg !== "auto" && poolerArg !== "transaction")
    throw new Error("--pooler auto|transaction (the ladder runs one transaction per message)");
  // a local database has no pooler: the same one-transaction-per-message path runs against it directly; production's
  // search connections go to its transaction pooler (production.ts), unless its URL is the direct database
  const resolved = production ? resolveDbUrl(db) : db;
  const local = !production && isLocalHost(new URL(db).hostname);
  const direct = local || (production && productionTransactionUrl(resolved) === resolved);
  const url = production || local || poolerOf(db) === "transaction" ? db : transactionPoolerUrl(db);
  const fn = SEARCH_FUNCTION[path];
  const maxLevel = Math.max(...levels);

  // every connection is checked against the allowed targets and the database's own identity, then wrapped so that
  // it sends nothing but read-only transactions; all closed whatever happens
  const clients = await openClients(maxLevel, async () => {
    const c = guarded(await deps.openSearch(url, args), isReadOnlyText, "search");
    // a direct connection is the tool's own session: read-only by default as well (never through a pooler, where
    // a session setting would reach other clients)
    if (direct) await c.query("set default_transaction_read_only = on");
    return c;
  });
  let probe: Client | null = null;
  const reports: LevelReport[] = [];
  let transactionTimeoutMs: number | null = null;
  let sources_hidden: Record<string, unknown> | null = null;
  try {
    // the inputs, read-only: the households (with bottles or not; for the people's path a member of each), the
    // provider's records, the server's version
    const [hh, recs, members, bottles, version] = await readOnly(clients[0]!, [
      "select id::text as id from public.households order by id",
      `select producer, name, wine_type::text as type, country_code as country, region, appellation
         from public.catalog_external_records
        where provider_id = ${clients[0]!.escapeLiteral(provider)} and status = 'active'
        order by md5(id::text || ${seed}::text) limit ${records}`,
      "select household_id::text as h, min(user_id::text) as u from public.household_members group by 1",
      "select household_id::text as h, count(*)::int as n from public.bottles group by 1",
      "select current_setting('server_version_num')::int as v",
    ]);
    transactionTimeoutMs = Number(version?.rows[0]?.v) >= 170000 ? messageTimeoutMs : null;
    const memberOf = new Map((members?.rows ?? []).map((r) => [String(r.h), String(r.u)]));
    const withBottles = new Set((bottles?.rows ?? []).map((r) => String(r.h)));
    const households = (hh?.rows ?? [])
      .map((r) => String(r.id))
      .filter((id) => UUID.test(id) && (path !== "public" || memberOf.has(id)))
      .filter((id) => householdsArg === "all" || withBottles.has(id));
    if (households.length === 0) throw new Error("no household to search for");
    const sources = (recs?.rows ?? []) as unknown as Source[];
    if (sources.length < 1000)
      throw new Error(`only ${sources.length} active records of ${provider}`);
    const benchmark = (
      JSON.parse(readFileSync(str(args, "set"), "utf8")) as {
        entries: Array<{
          query: string;
          expect?: { producer: string; wine: string; type: string; country: string };
        }>;
      }
    ).entries
      .filter((e) => e.expect !== undefined)
      .map((e): Source => ({
        producer: e.expect!.producer,
        name: e.expect!.wine,
        type: e.expect!.type,
        country: e.expect!.country,
        query: e.query,
      }));
    // the hidden path: the provider must still be off (else array['off'] would not hold its records), and what else
    // the same scopes hold, or the app's scope 'public' would hold, is reported (counts only)
    if (path === "hidden") {
      const lit = clients[0]!.escapeLiteral(provider);
      const [scope, others] = await readOnly(clients[0]!, [
        `select search_scope as scope from public.catalog_providers where id = ${lit}`,
        `select count(*) filter (where p.search_scope = 'off' and e.provider_id <> ${lit})::int as other_off,
                count(*) filter (where p.search_scope = 'public')::int as public_records
           from public.catalog_external_records e join public.catalog_providers p on p.id = e.provider_id
          where e.status = 'active'`,
      ]);
      const s = scope?.rows[0]?.scope;
      if (s !== "off")
        throw new Error(
          `the hidden path measures a provider whose scope is still off; ${provider} is ${String(s ?? "not registered")}`,
        );
      sources_hidden = {
        provider_scope: "off",
        provider_active_records: sources.length < records ? sources.length : `at least ${records}`,
        other_off_records: Number(others?.rows[0]?.other_off ?? NaN),
        public_records: Number(others?.rows[0]?.public_records ?? NaN),
        note: "the hidden path searches every source in scope off (other_off_records); after the switch people search scope public (public_records plus this provider)",
      };
    }
    const plans = buildMix({
      records: sources,
      benchmark,
      households: households.length,
      levels: levels.map((level, i) => ({ level, searches: searches[i]!, warmup })),
      seed,
      mix,
    });
    const item = (s: Search): MessageItem => {
      const household = households[s.household]!;
      return {
        q: s.q,
        type: s.type,
        country: s.country,
        household,
        ...(path === "public" ? { user: memberOf.get(household)! } : {}),
      };
    };

    // the sampler and the resource snapshots: one SESSION connection, as the login role (pg_read_all_stats),
    // read-only by default and allowed nothing but statistics reads
    probe = guarded(await deps.openStatistics(db, args), isStatisticsRead, "statistics");
    await probe.query("reset role");
    await probe.query("set default_transaction_read_only = on");

    for (const level of levels) {
      const plan = plans.levels.get(level)!;
      const lanes = clients.slice(0, level);
      const deal = (list: Search[], size: number) => {
        const msgs: Search[][] = [];
        for (let i = 0; i < list.length; i += size) msgs.push(list.slice(i, i + size));
        return msgs;
      };
      type Sink = { sent: number; samples: Sample[]; overheads: number[] };
      // the closed loop: each client takes the next message from the shared queue when its previous one returned
      const loop = async (queue: Search[][], sink: Sink) => {
        let next = 0;
        await Promise.all(
          lanes.map(async (c) => {
            while (next < queue.length) {
              const msg = queue[next++]!;
              const text = messageSql(msg.map(item), {
                path,
                timeoutMs,
                limit,
                transactionTimeoutMs,
                escape: (s) => c.escapeLiteral(s),
              });
              // counted BEFORE it goes out: what is not answered below is an error, recorded or not
              sink.sent += msg.length;
              const t0 = performance.now();
              try {
                const res = (await within(
                  c.query(text),
                  messageTimeoutMs + deps.clientSlackMs,
                )) as unknown as Results;
                const clientMs = performance.now() - t0;
                const got = parseMessage(res);
                if (got.length !== msg.length)
                  throw Object.assign(new Error("short"), { code: "short-result" });
                const overhead = clientMs - got.reduce((a, g) => a + (g.end - g.start), 0);
                sink.overheads.push(overhead);
                got.forEach((g, i) =>
                  sink.samples.push({
                    kind: msg[i]!.kind,
                    repeat: msg[i]!.repeat,
                    ok: true,
                    start: g.start,
                    end: g.end,
                    pid: g.pid,
                    rows: g.rows,
                    clientMs: g.end - g.start + overhead,
                  }),
                );
              } catch (e) {
                // fail-closed: every search of a failed message is an error; only the SQLSTATE is kept
                const code = String((e as { code?: unknown }).code ?? "client");
                for (const s of msg)
                  sink.samples.push({ kind: s.kind, repeat: s.repeat, ok: false, code });
                // a client that timed out, or cannot even roll back, is gone: it takes no more messages
                if (code === "client-timeout") return;
                const usable = await within(c.query("rollback"), 10_000).then(
                  () => true,
                  () => false,
                );
                if (!usable) return;
              }
            }
          }),
        );
      };
      // the warm-up (not counted); with --batch auto it sets this level's batch from what it measured: the round
      // trip overhead and the SQL time at this level
      const warm: Sink = { sent: 0, samples: [], overheads: [] };
      await loop(
        deal(
          plan.warmup,
          batchArg === "auto"
            ? Math.max(1, Math.min(10, Math.floor(plan.warmup.length / level)))
            : Number(batchArg),
        ),
        warm,
      );
      const warmAnswered = warm.samples.filter((s) => s.ok);
      const batch =
        batchArg === "auto"
          ? autoBatch(
              warm.overheads,
              warmAnswered.map((s) => s.end! - s.start!),
              0.02,
              // at least 8 messages per client, so the level's end (the last messages) stays short
              batchCap(plan.measured.length, level, maxBatch),
            )
          : Number(batchArg);
      const sink: Sink = { sent: 0, samples: [], overheads: [] };
      // the sampler: active searches (this path) and anything else active, every sampleEveryMs
      const p = probe;
      const before = await snapshot(p, `%${fn}(%`);
      const active: number[] = [];
      const others: number[] = [];
      let on = true;
      const sampling = (async () => {
        while (on) {
          const r = await p.query<{ n: number; o: number }>(
            `select count(*) filter (where query like '%' || $1 || '(%')::int as n,
                    count(*) filter (where query not like '%' || $1 || '(%')::int as o
               from pg_stat_activity
              where state = 'active' and backend_type = 'client backend' and pid <> pg_backend_pid()`,
            [fn],
          );
          active.push(r.rows[0]!.n);
          others.push(r.rows[0]!.o);
          await new Promise((ok) => setTimeout(ok, deps.sampleEveryMs));
        }
      })();
      const cpu0 = process.cpuUsage();
      const started = performance.now();
      try {
        await loop(deal(plan.measured, batch), sink);
      } finally {
        on = false;
        await sampling;
      }
      const seconds = (performance.now() - started) / 1000;
      const cpu = process.cpuUsage(cpu0);
      await new Promise((ok) => setTimeout(ok, deps.flushWaitMs));
      const after = await snapshot(p, `%${fn}(%`);
      const mean = (xs: number[]) =>
        xs.length ? Math.round((xs.reduce((a, x) => a + x, 0) / xs.length) * 10) / 10 : 0;
      const sorted = [...active].sort((a, b) => a - b);
      const sampler: Sampler = {
        samples: active.length,
        max_active: Math.max(0, ...active),
        mean_active: mean(active),
        median_active: sorted[Math.floor(sorted.length / 2)] ?? 0,
        mean_other_active: mean(others),
        max_other_active: Math.max(0, ...others),
        note: "a whole message counts as active (an upper bound, a cross-check of the intervals); other = any other active client backend",
      };
      const report = levelReport({
        level,
        clients: lanes.length,
        batch,
        seconds,
        warmup: plan.warmup.length,
        // sent but not answered, recorded or not
        warmupErrors: warm.sent - warmAnswered.length,
        sent: sink.sent,
        samples: sink.samples,
        overheads: sink.overheads,
        sampler,
        resources: resourcesDelta(before, after),
        householdsUsed: new Set(plan.measured.map((s) => s.household)).size,
        clientCpuMs: (cpu.user + cpu.system) / 1000,
      });
      reports.push(report);
      writeFileSync(
        join(outDir, `ladder-c${level}.json`),
        JSON.stringify({ ...header(), ...report }, null, 2) + "\n",
      );
      console.log(
        `c${level}: sql p50 ${report.sql.p50} p95 ${report.sql.p95} p99 ${report.sql.p99} ms; client p95 ${report.client.p95} ms; ` +
          `${report.throughput_per_s}/s; errors ${report.errors.count}; in PostgreSQL mean ${report.database_concurrency.mean} ` +
          `peak ${report.database_concurrency.peak}; other active mean ${sampler.mean_other_active} max ${sampler.max_other_active}`,
      );
    }
  } finally {
    if (probe) {
      // the statistics session may be a pooled one: leave it as it was found
      await probe.query("reset default_transaction_read_only").catch(() => undefined);
      await probe.end().catch(() => undefined);
    }
    await closeAll(clients);
  }

  function header() {
    return {
      tool: "ladder.ts",
      target: production ? "production" : local ? "local" : "staging",
      path: fn,
      scopes: { pilot: "pilot + public", public: "public", hidden: "off" }[path],
      limit,
      households: householdsArg,
      read_only:
        "every message one read-only transaction (begin transaction read only), every statement checked before it is sent; the tool's own sessions default_transaction_read_only = on",
      pooler: direct ? "direct (one transaction per message)" : "transaction",
      message_timeout_ms: messageTimeoutMs,
      transaction_timeout: transactionTimeoutMs !== null ? "set per message" : "not available",
      timing:
        "sql: the server's clock around each search (clock_timestamp); client: sql plus its message's round-trip overhead at the runner (exact at batch 1, else pessimistic)",
      loop: "closed: exactly N clients, each sends its next message (one read-only transaction of `batch` searches) when the previous returns, no think time",
      batch_rule:
        batchArg === "auto"
          ? `auto: per level from its warm-up, enough searches per message that the round trip leaves each backend idle at most 2% of the time (1 to ${maxBatch}, and at most searches / (8 × N) so each client sends at least 8)`
          : `fixed: ${batchArg}`,
    };
  }
  const lines = reports.map(summaryLine);
  const summary = {
    ...header(),
    provider,
    ...(sources_hidden ? { sources: sources_hidden } : {}),
    mix: {
      kinds: mix,
      hot_share: HOT_SHARE,
      hot_size: HOT_SIZE,
      unique: "never repeated in the run",
      seed,
    },
    levels: lines,
    ...verdict(lines, gate),
  };
  writeFileSync(join(outDir, "ladder-summary.json"), JSON.stringify(summary, null, 2) + "\n");
  print(summary.measurement.checks, summary.gate_proposal);
  return summary;
}

/** The measurement checks of every level and the proposed gate. */
export function verdict(levels: readonly SummaryLine[], gate: Gate) {
  const checks: Check[] = levels.flatMap((l) => measurementChecks(l));
  if (levels.length === 0) checks.push({ name: "levels measured", ok: false, detail: "none" });
  return {
    measurement: { ok: checks.every((c) => c.ok), checks },
    gate_proposal: judgeGate(levels, gate),
  };
}

function print(checks: Check[], gate: ReturnType<typeof judgeGate>) {
  for (const c of checks) console.log(`${c.ok ? "  ok  " : "  FAIL"} ${c.name}: ${c.detail}`);
  console.log(`ladder measurement: ${checks.every((c) => c.ok) ? "VALID" : "NOT VALID"}`);
  console.log(`${gate.rule}: ${gate.verdict.toUpperCase()} (${gate.detail}) [${gate.status}]`);
  for (const r of gate.reported)
    console.log(
      `  reported: at ${r.level} concurrent SQL p95 ${r.sql_p95 ?? "?"} ms${r.under_threshold === null ? "" : r.under_threshold ? " (under the threshold)" : " (over the threshold)"}${!r.measured ? " (not measured)" : r.valid ? "" : " (measurement not valid)"}`,
    );
}

function judge(args: Args): number {
  const s = JSON.parse(readFileSync(str(args, "summary"), "utf8")) as { levels?: SummaryLine[] };
  // recomputed from the levels' numbers, never taken from the file's own verdict
  const v = verdict(s.levels ?? [], gateOf(args));
  print(v.measurement.checks, v.gate_proposal);
  return v.measurement.ok ? 0 : 1;
}

/** The command line: its exit code (1 when the measurement is not valid, never because of the gate). */
export async function main(argv: string[], deps: Partial<Deps> = {}): Promise<number> {
  const [cmd, ...rest] = argv;
  const args = parseArgs(rest);
  if (cmd === "run") return (await run(args, deps)).measurement.ok ? 0 : 1;
  if (cmd === "judge") return judge(args);
  throw new Error("ladder.ts run|judge");
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop()!)) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    },
  );
}
