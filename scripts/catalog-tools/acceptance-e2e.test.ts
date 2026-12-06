import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Snapshot } from "./acceptance";
import { verdict } from "./ladder";
import { GATE_PROPOSAL, KINDS, levelReport, summaryLine, type Sample } from "./ladder-lib";

/**
 * production-run.sh acceptance END TO END (ACTIVATION.md B6.5): the real script and the real `acceptance.ts compare`
 * and `verdict`; only the tools that would connect to production are stubs on the PATH (test-stubs/acceptance), which
 * hand prepared files. What is required: the mode is READ-ONLY (no import, no rights, no provider tool), it measures
 * the hidden path through the production route, a failed search or a changed state FAILS the run, the proposed gate
 * never does, nothing about people reaches the log, and every work file is removed.
 */
const here = fileURLToPath(new URL(".", import.meta.url));
const PROD = "vvelgyhbjfmjvxkzekyz";

function level(n: number, ms: number, o: { errors?: number } = {}) {
  const per = Math.ceil(1600 / n);
  const samples: Sample[] = [];
  for (let lane = 0; lane < n; lane++)
    for (let i = 0; i < per; i++)
      samples.push({
        kind: KINDS[i % 7]!,
        repeat: "unique",
        ok: true,
        start: i * ms,
        end: i * ms + ms,
        pid: 10 + lane,
        rows: 8,
        clientMs: ms + 30,
      });
  for (let i = 0; i < (o.errors ?? 0); i++)
    samples.push({ kind: "full", repeat: "unique", ok: false, code: "57014" });
  return levelReport({
    level: n,
    clients: n,
    batch: 20,
    seconds: 60,
    warmup: 150,
    warmupErrors: 0,
    sent: samples.length,
    samples,
    overheads: [30],
    sampler: {
      samples: 100,
      max_active: n,
      mean_active: n,
      median_active: n,
      mean_other_active: 0,
      max_other_active: 0,
      note: "",
    },
    resources: null,
    householdsUsed: 40,
    clientCpuMs: 300,
  });
}
const valid = () => [level(1, 40), level(2, 60), level(4, 120), level(8, 300), level(16, 600)];

const state = (o: Partial<Snapshot> = {}, s: Partial<Snapshot["state"]> = {}): Snapshot => ({
  provider: "xwines",
  closed: [{ check: "no provider is public yet (until ACTIVATION.md makes one so)", ok: true }],
  catalog: [{ check: "scope: still off until ACTIVATION.md C3", ok: true }],
  state: {
    scopes: { xwines: "off" },
    records: { active: 100646 },
    units: 1008593,
    ratings: 20857044,
    import_runs: 1,
    rating_runs: 1,
    verified_links: 2,
    ...s,
  },
  person_sees_provider: 0,
  hidden_finds_provider: 1,
  ...o,
});
const ranks = {
  queries: 151,
  with_covered_record: 151,
  top1: 129,
  top3: 139,
  top8: 147,
  not_found: 4,
};
const benchmark = (o: Record<string, unknown> = {}) => ({
  summary: {
    search: {
      sprint_004a_set: {
        ...ranks,
        queries: 95,
        with_covered_record: 95,
        top1: 77,
        top3: 84,
        top8: 92,
        not_found: 3,
      },
      all_positive: ranks,
      perturbation: { ...ranks, queries: 40, with_covered_record: 40, top8: 38 },
      near_twins: { queries: 10, sibling_offered_first: [] },
      filter: { queries: 12, rows_contradicting_the_filter: 0 },
      provider_marked_verified: 0,
      errors: 0,
      queries_with_duplicate_rows: 0,
      empty_results: 2,
      ...o,
    },
  },
  // what the full file holds: names of results, never to be printed
  entries: [{ id: "b001", search: { top: ["Some Producer — A Wine [provider/exact]"] } }],
});

function run(
  o: {
    levels?: ReturnType<typeof level>[];
    before?: Snapshot;
    after?: Snapshot;
    bench?: object;
    env?: Record<string, string>;
  } = {},
) {
  const h = mkdtempSync(join(tmpdir(), "acceptance-e2e-"));
  mkdirSync(join(h, "run"));
  const levels = o.levels ?? valid();
  for (const l of levels)
    writeFileSync(join(h, "run", `ladder-c${l.level}.json`), JSON.stringify(l));
  const lines = levels.map(summaryLine);
  writeFileSync(
    join(h, "run", "ladder-summary.json"),
    JSON.stringify({
      tool: "ladder.ts",
      target: "production",
      path: "private.catalog_search_impl",
      scopes: "off",
      sources: { provider_scope: "off", other_off_records: 0, public_records: 0 },
      levels: lines,
      ...verdict(lines, GATE_PROPOSAL),
    }),
  );
  writeFileSync(join(h, "state-1.json"), JSON.stringify(o.before ?? state()));
  writeFileSync(join(h, "state-2.json"), JSON.stringify(o.after ?? state()));
  writeFileSync(join(h, "benchmark-results.json"), JSON.stringify(o.bench ?? benchmark()));
  const tmp = join(h, "runner");
  mkdirSync(tmp);
  const r = spawnSync("bash", [join(here, "production-run.sh"), "acceptance", tmp], {
    cwd: here,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${join(here, "test-stubs/acceptance")}:${process.env.PATH}`,
      H: h,
      PRODUCTION_DB_URL: "postgresql://stub",
      PRODUCTION_REF: PROD,
      CONFIRM_REF: PROD,
      BACKUP_CHECKED: "2026-11-29",
      XW_SHA: "x",
      RT_SHA: "x",
      VERSION: "X-Wines 1.0 (2023-01)",
      XW_URL: "https://example.invalid/x-wines",
      ...o.env,
    },
  });
  const calls = existsSync(join(h, "calls.log")) ? readFileSync(join(h, "calls.log"), "utf8") : "";
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, calls, work: join(tmp, "work") };
}

describe("production-run.sh acceptance, end to end", { timeout: 120_000 }, () => {
  it("valid and every criterion met: exit 0, the gate MET as a proposal, 8 and 16 reported", () => {
    const r = run();
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toContain("acceptance measurement: VALID");
    expect(r.stdout).toContain("release gate (proposed): MET");
    expect(r.stdout).toContain("to be confirmed by the owner");
    expect(r.stdout).toContain("• state unchanged");
    expect(r.stdout).toMatch(/• c16: \{"clients":16/);
    expect(r.stdout).toContain("perf16 growth target, unchanged, reported only");
    expect(r.stdout).toMatch(/• benchmark \(hidden path, no household\): \{"set_004a":\{"top1":77/);
    expect(r.stdout).toMatch(/met +8 concurrent measured and reported: SQL p95 300 ms/);
  });
  it("is READ-ONLY and goes through the production route: preflight, state, benchmark and ladder on the hidden path", () => {
    const r = run();
    expect(r.status, r.stderr).toBe(0);
    const calls = r.calls.trim().split("\n");
    expect(calls.map((c) => c.split(" ").slice(0, 3).join(" "))).toEqual([
      "tsx production-preflight.ts --db",
      "tsx acceptance.ts state",
      "tsx benchmark.ts --file",
      "tsx ladder.ts run",
      "tsx acceptance.ts state",
      "tsx acceptance.ts compare",
      "tsx acceptance.ts verdict",
    ]);
    const prodArgs = `--db env:PRODUCTION_DB_URL --production ${PROD} --confirm ${PROD}`;
    for (const c of calls.filter((c) => !/compare|verdict/.test(c))) expect(c).toContain(prodArgs);
    expect(r.calls).toMatch(/tsx production-preflight\.ts .*--phase before/);
    // the measurement fix of B6.5 run 46428367359 (PERF-LADDER.md §9a): 4000 searches at every level and a batch
    // limit of 600, so one fast search per client still keeps its backend at least 85% busy
    expect(r.calls).toMatch(
      /tsx ladder\.ts run .*--levels 1,2,4,8,16 --searches 4000,4000,4000,4000,4000 --batch auto --max-batch 600 /,
    );
    expect(r.calls).toMatch(
      /tsx benchmark\.ts .*--path hidden --household 00000000-0000-0000-0000-000000000000/,
    );
    expect(r.calls).toMatch(
      /tsx ladder\.ts run .*--path hidden --provider xwines --levels 1,2,4,8,16/,
    );
    expect(r.calls).not.toMatch(/import\.ts|ratings\.ts|provider\.ts|--apply|--pilot|admin_/);
  });
  it("the proposed gate not met does NOT fail the run (reported; the owner decides)", () => {
    const r = run({
      levels: [level(1, 100), level(2, 200), level(4, 400), level(8, 800), level(16, 1600)],
    });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("release gate (proposed): NOT MET");
    expect(r.stdout).toMatch(/NOT MET SQL p95 < 250 ms at 4 concurrent/);
  });
  it("a wrong match: NOT MET, still exit 0", () => {
    const r = run({ bench: benchmark({ provider_marked_verified: 1 }) });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("release gate (proposed): NOT MET");
  });
  it("a failed search fails the run (ladder or benchmark)", () => {
    const l = valid();
    l[2] = level(4, 120, { errors: 3 });
    const a = run({ levels: l, env: { LADDER_RC: "1" } });
    expect(a.status).toBe(1);
    expect(a.stdout).toContain("acceptance measurement: NOT VALID");
    const b = run({ bench: benchmark({ errors: 2 }) });
    expect(b.status).toBe(1);
    expect(b.stdout).toContain("FAIL benchmark: every query answered");
  });
  it("a state that changed during the run fails it, by name only", () => {
    const r = run({ after: state({}, { verified_links: 3 }) });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("the state changed during a read-only run: verified_links");
  });
  it("refused before measuring when the state before fails (the source public, or a person sees it)", () => {
    for (const before of [
      state({}, { scopes: { xwines: "public" } }),
      state({ person_sees_provider: 3 }),
    ]) {
      const r = run({ before, env: { STATE_RC_1: "1" } });
      expect(r.status).not.toBe(0);
      expect(r.calls).not.toContain("tsx ladder.ts run");
      expect(r.calls).not.toContain("tsx benchmark.ts");
    }
  });
  it("refused when the preflight fails", () => {
    const r = run({ env: { PREFLIGHT_RC: "1" } });
    expect(r.status).not.toBe(0);
    expect(r.calls).not.toContain("acceptance.ts state");
  });
  it("nothing about people or records reaches the log, and every work file is removed", () => {
    const r = run();
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout + r.stderr).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/,
    );
    expect(r.stdout + r.stderr).not.toContain("Some Producer");
    expect(existsSync(r.work)).toBe(false);
  });
});

describe("production-catalog.yml: the acceptance mode", () => {
  const yml = readFileSync(join(here, "../../.github/workflows/production-catalog.yml"), "utf8");
  it("is an option, accepted by the guard, in the same environment with the same typed-ref and backup inputs", () => {
    expect(yml).toMatch(/options: \[preflight, dry-run, import, verify, acceptance\]/);
    expect(yml).toContain('case "$MODE" in preflight|dry-run|import|verify|acceptance) ;;');
    expect(yml).toContain("environment: cellr-production-catalog");
    expect(yml).toContain("confirm_project_ref:");
    expect(yml).toContain("backup_checked_on:");
  });
  it("downloads the wines file only (never the ratings) for the acceptance", () => {
    const step = yml.slice(yml.indexOf("- name: The X-Wines files"), yml.indexOf("- name: Run ("));
    const wines = step.indexOf('XWines_Full_100K_wines.csv" | sha256sum');
    const stop = step.indexOf(
      'if [ "$MODE" = acceptance ]; then echo "wines file verified"; exit 0; fi',
    );
    const ratings = step.indexOf("XWines_Full_21M_ratings.zip");
    expect(wines).toBeGreaterThan(0);
    expect(stop).toBeGreaterThan(wines);
    expect(ratings).toBeGreaterThan(stop);
  });
});
