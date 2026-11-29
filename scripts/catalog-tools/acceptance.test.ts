import { describe, expect, it } from "vitest";
import {
  acceptanceVerdict,
  stateChecks,
  stateDiff,
  type AcceptanceInput,
  type BenchmarkSearch,
  type Snapshot,
} from "./acceptance";
import { pathOf, searchStatement } from "./benchmark";
import { GATE_PROPOSAL, KINDS, levelReport, summaryLine, type Sample } from "./ladder-lib";

/**
 * The production acceptance (ACTIVATION.md B6.5): its state checks, the before/after comparison, the combined
 * verdict (the run's validity decides the exit code; the proposed release gate is reported) and the benchmark's
 * hidden path.
 */
const snap = (o: Partial<Snapshot> = {}, state: Partial<Snapshot["state"]> = {}): Snapshot => ({
  provider: "xwines",
  closed: [
    { check: "no provider is public yet (until ACTIVATION.md makes one so)", ok: true },
    { check: "the community is closed (until ACTIVATION.md opens it)", ok: true },
  ],
  catalog: [
    { check: "records: 100,646 active", ok: true },
    { check: "scope: still off until ACTIVATION.md C3", ok: true },
  ],
  state: {
    scopes: { xwines: "off" },
    records: { active: 100646 },
    units: 1008593,
    ratings: 20857044,
    import_runs: 1,
    rating_runs: 1,
    verified_links: 3,
    ...state,
  },
  person_sees_provider: 0,
  hidden_finds_provider: 1,
  ...o,
});

describe("the state around the acceptance", () => {
  it("passes only with both SQL files ok, the scope off, a person seeing none and the hidden path finding one", () => {
    expect(stateChecks(snap()).every((c) => c.ok)).toBe(true);
    const failing = (s: Snapshot) => stateChecks(s).filter((c) => !c.ok).length;
    expect(failing(snap({}, { scopes: { xwines: "public" } }))).toBe(1);
    expect(failing(snap({}, { scopes: {} }))).toBe(1);
    expect(failing(snap({ person_sees_provider: 2 }))).toBe(1);
    expect(failing(snap({ person_sees_provider: null }))).toBe(1);
    expect(failing(snap({ hidden_finds_provider: 0 }))).toBe(1);
    expect(failing(snap({ closed: [{ check: "no provider is public yet", ok: false }] }))).toBe(1);
    expect(failing(snap({ closed: [] }))).toBe(1);
    expect(failing(snap({ catalog: [{ check: "records: 100,646 active", ok: false }] }))).toBe(1);
  });
  it("names a failed SQL row by its check, never by a value", () => {
    const c = stateChecks(snap({ closed: [{ check: "no provider is public yet", ok: false }] }));
    expect(c[0]!.detail).toBe("0/1 ok; failed: no provider is public yet");
  });
  it("before and after: identical, or what differs by name only", () => {
    expect(stateDiff(snap(), snap())).toEqual([]);
    expect(stateDiff(snap(), snap({}, { scopes: { xwines: "public" } }))).toEqual(["scopes"]);
    expect(stateDiff(snap(), snap({}, { units: 1, verified_links: 4 }))).toEqual([
      "units",
      "verified_links",
    ]);
    expect(stateDiff(snap(), snap({ person_sees_provider: 1 }))).toEqual(["person_sees_provider"]);
  });
});

/** A level as ladder.ts reports it (as ladder-e2e.test.ts builds them). */
function level(n: number, ms: number, o: { errors?: number; lanes?: number } = {}) {
  const lanes = o.lanes ?? n;
  const per = Math.ceil(1600 / lanes);
  const samples: Sample[] = [];
  for (let lane = 0; lane < lanes; lane++)
    for (let i = 0; i < per; i++)
      samples.push({
        kind: KINDS[i % 7]!,
        repeat: "unique",
        ok: true,
        start: i * ms,
        end: i * ms + ms,
        pid: 10 + lane,
        rows: 8,
        clientMs: ms + 150,
      });
  for (let i = 0; i < (o.errors ?? 0); i++)
    samples.push({ kind: "full", repeat: "unique", ok: false, code: "57014" });
  return summaryLine(
    levelReport({
      level: n,
      clients: n,
      batch: 50,
      seconds: 60,
      warmup: 150,
      warmupErrors: 0,
      sent: samples.length,
      samples,
      overheads: [150],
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
      householdsUsed: 50,
      clientCpuMs: 300,
    }),
  );
}
const ranks = {
  queries: 151,
  with_covered_record: 151,
  top1: 129,
  top3: 139,
  top8: 147,
  not_found: 4,
};
const bench = (o: Partial<BenchmarkSearch> = {}): BenchmarkSearch => ({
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
  near_twins: { queries: 10, sibling_offered_first: [] },
  filter: { queries: 12, rows_contradicting_the_filter: 0 },
  provider_marked_verified: 0,
  errors: 0,
  queries_with_duplicate_rows: 0,
  empty_results: 2,
  ...o,
});
const input = (o: Partial<AcceptanceInput> = {}): AcceptanceInput => ({
  ladder: {
    target: "production",
    path: "private.catalog_search_impl",
    levels: [level(1, 40), level(2, 60), level(4, 120), level(8, 300), level(16, 600)],
  },
  benchmark: bench(),
  before: snap(),
  after: snap(),
  gate: GATE_PROPOSAL,
  ...o,
});
const gateItem = (v: ReturnType<typeof acceptanceVerdict>, start: string) =>
  v.gate.find((c) => c.name.startsWith(start))!;

describe("the acceptance verdict", () => {
  it("valid and every criterion met: MET; 8 and 16 reported", () => {
    const v = acceptanceVerdict(input());
    expect(v.valid).toBe(true);
    expect(v.met).toBe(true);
    expect(gateItem(v, "8 concurrent").detail).toContain("SQL p95 300 ms");
    expect(v.growth_target).toContain(
      "perf16 growth target, unchanged, reported only): SQL p95 600 ms",
    );
    expect(v.hits!.sprint_004a_set).toBe("top1 77, top3 84, top8 92, not found 3 of 95");
  });
  it("SQL p95 of 250 ms or more at 4: NOT MET, the run still valid (the owner decides)", () => {
    const v = acceptanceVerdict(
      input({
        ladder: {
          ...input().ladder,
          levels: [level(1, 40), level(2, 60), level(4, 260), level(8, 300)],
        },
      }),
    );
    expect(v.valid).toBe(true);
    expect(v.met).toBe(false);
    expect(gateItem(v, "SQL p95").ok).toBe(false);
  });
  it("a wrong match: NOT MET, the run still valid", () => {
    for (const b of [
      bench({ provider_marked_verified: 1 }),
      bench({ filter: { queries: 12, rows_contradicting_the_filter: 2 } }),
      bench({ near_twins: { queries: 10, sibling_offered_first: ["b140"] } }),
      bench({ queries_with_duplicate_rows: 1 }),
    ]) {
      const v = acceptanceVerdict(input({ benchmark: b }));
      expect(v.valid).toBe(true);
      expect(v.met).toBe(false);
      expect(gateItem(v, "no wrong matches").ok).toBe(false);
    }
  });
  it("a failed search (ladder or benchmark) makes the run NOT VALID", () => {
    expect(acceptanceVerdict(input({ benchmark: bench({ errors: 1 }) })).valid).toBe(false);
    expect(acceptanceVerdict(input({ benchmark: null })).valid).toBe(false);
    const l = input().ladder.levels!.slice();
    l[2] = level(4, 120, { errors: 3 });
    const v = acceptanceVerdict(input({ ladder: { ...input().ladder, levels: l } }));
    expect(v.valid).toBe(false);
    expect(gateItem(v, "no failed search").ok).toBe(false);
  });
  it("8 not reached in PostgreSQL: not valid, and 8 not reported as measured", () => {
    const l = input().ladder.levels!.slice();
    l[3] = level(8, 300, { lanes: 3 });
    const v = acceptanceVerdict(input({ ladder: { ...input().ladder, levels: l } }));
    expect(v.valid).toBe(false);
    expect(gateItem(v, "8 concurrent").ok).toBe(false);
  });
  it("a state that fails or changes: not valid, and no unauthorised result shown", () => {
    for (const o of [
      { after: snap({ person_sees_provider: 1 }) },
      { after: snap({}, { units: 5 }) },
      { before: null },
      { after: snap({}, { scopes: { xwines: "public" } }) },
    ]) {
      const v = acceptanceVerdict(input(o));
      expect(v.valid, JSON.stringify(o)).toBe(false);
      expect(gateItem(v, "no unauthorised results").ok).toBe(false);
    }
  });
  it("not production or not the hidden path: not representative, so NOT MET", () => {
    const v = acceptanceVerdict(input({ ladder: { ...input().ladder, target: "local" } }));
    expect(v.valid).toBe(true);
    expect(v.met).toBe(false);
    expect(gateItem(v, "representative").ok).toBe(false);
  });
  it("carries no id, no query and no record: only counts, timings and check names", () => {
    const text = JSON.stringify(acceptanceVerdict(input()));
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/);
  });
});

describe("the benchmark through the hidden path", () => {
  it("the implementation with the scopes array['off'], limit 8; the pilot search unchanged", () => {
    expect(searchStatement("hidden")).toBe(
      "select * from private.catalog_search_impl($1, $2, $3, $4, null, 8, array['off'])",
    );
    expect(searchStatement("pilot")).toBe(
      "select * from public.catalog_search_pilot($1, $2, $3, $4, null, 8)",
    );
  });
  it("production: only the hidden path", () => {
    expect(pathOf({})).toBe("pilot");
    expect(pathOf({ path: "hidden" })).toBe("hidden");
    expect(pathOf({ path: "hidden", production: "x" })).toBe("hidden");
    expect(() => pathOf({ production: "x" })).toThrow(/hidden only/);
    expect(() => pathOf({ path: "public" })).toThrow(/pilot\|hidden/);
  });
});
