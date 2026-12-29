import { describe, expect, it } from "vitest";
import {
  AdminRateLimitUsageSchema,
  summarizeRateLimits,
  budgetUse,
  isAdminUser,
  parseAdminAllowlist,
  parseAdminPage,
  parseAdminRange,
  summarizeAiCosts,
  sumActivity,
  type AdminAiCosts,
  summarizeRecognitionCache,
  summarizeRecognitionPaths,
  AdminRecognitionPathsSchema,
  compareRecognitionPeriods,
  summarizeSharedProfiles,
  catalogShare,
  WATCH,
  watchWarnings,
  classifyWatch,
  type AdminSignUpWatch,
} from "./admin";

const A = "0b6f2c1e-6a1d-4f7e-9a3b-2c4d5e6f7a8b";
const B = "1c7a3d2f-7b2e-4a8f-8b4c-3d5e6f7a8b9c";

describe("who is an admin", () => {
  it("a listed, verified user id is", () => {
    const list = parseAdminAllowlist(` ${A} , ${B.toUpperCase()} `);
    expect(isAdminUser(A, list)).toBe(true);
    expect(isAdminUser(B, list)).toBe(true);
  });
  it("fails closed: unset, empty, or any malformed entry admits nobody", () => {
    for (const raw of [
      undefined,
      null,
      "",
      "  ",
      `${A},not-a-uuid`,
      `${A},`,
      "admin@cellr.app",
      "*",
      `${A};${B}`,
    ])
      expect(parseAdminAllowlist(raw).size).toBe(0);
    expect(isAdminUser(A, parseAdminAllowlist(`${A},x`))).toBe(false);
  });
  it("only the exact id counts: no email, prefix, empty or spoofed value", () => {
    const list = parseAdminAllowlist(A);
    for (const claim of [
      null,
      undefined,
      "",
      "admin",
      A.slice(0, 8),
      `${A} `,
      B,
      "admin@cellr.app",
    ])
      expect(isAdminUser(claim, list)).toBe(false);
  });
});

describe("what a page asks for", () => {
  it("ranges are 7, 30 or 90 days; anything else is the default", () => {
    expect(parseAdminRange("7")).toBe(7);
    expect(parseAdminRange(["90", "7"])).toBe(90);
    for (const v of [undefined, "14", "-7", "30;drop", "1e9"]) expect(parseAdminRange(v)).toBe(30);
  });
  it("pages are whole, from 1, bounded", () => {
    expect(parseAdminPage("3")).toBe(3);
    for (const v of [undefined, "0", "-2", "abc", "99999999"]) expect(parseAdminPage(v)).toBe(1);
    expect(parseAdminPage("2.7")).toBe(2);
  });
});

const costs = (over: Partial<AdminAiCosts["totals"]> = {}): AdminAiCosts => ({
  from: "a",
  to: "b",
  totals: {
    calls: 10,
    ok: 6,
    failed: 1,
    timeout: 1,
    rate_limited: 0,
    blocked: 2,
    known_cost: 13450,
    unknown_calls: 1,
    unknown_held: 9000,
    tokens_in: 13000,
    tokens_cached_in: 0,
    tokens_out: 1600,
    web_searches: 3,
    avg_latency_ms: 600,
    ...over,
  },
  by_day: [],
  by_task: [],
  by_model: [],
});

describe("AI costs", () => {
  it("rates are over calls that reached the provider; unknown cost is apart, never free", () => {
    const s = summarizeAiCosts(costs());
    expect(s).toMatchObject({
      sent: 8,
      successRate: 6 / 8,
      timeoutRate: 1 / 8,
      knownCostUsdMicro: 13450,
    });
    expect(s).toMatchObject({
      unknownCostCalls: 1,
      unknownHeldUsdMicro: 9000,
      searchFeesUsdMicro: 30000,
    });
  });
  it("no calls: rates are unavailable, not 0%", () => {
    const s = summarizeAiCosts(costs({ calls: 0, ok: 0, failed: 0, timeout: 0, blocked: 0 }));
    expect([s.successRate, s.failureRate, s.timeoutRate]).toEqual([null, null, null]);
  });
  it("the budget counts recorded usage and outstanding holds, each once", () => {
    const u = budgetUse(
      {
        recorded_day: 22450,
        recorded_month: 50000,
        holds_day: 5000,
        holds_month: 5000,
        holds_open: 1,
      },
      { daily: 100000, monthly: null },
    );
    expect(u.day).toMatchObject({ total: 27450, share: 0.2745 });
    expect(u.month).toMatchObject({ total: 55000, limit: null, share: null });
  });
});

describe("activity", () => {
  it("sums the days; extraction success is null without any extraction", () => {
    const day = (over = {}) => ({
      day: "2026-10-01",
      signups: 1,
      active: 2,
      scans: 0,
      extraction_ok: 0,
      extraction_failed: 0,
      sommelier: 1,
      insights: 0,
      valuations: 0,
      tonight: 1,
      cellar_3d: 0,
      bottles_added: 3,
      ...over,
    });
    expect(sumActivity([day(), day({ active: 5 })])).toMatchObject({
      signups: 2,
      sommelier: 2,
      tonight: 2,
      bottlesAdded: 6,
      peakActive: 5,
      extractionSuccess: null,
    });
    expect(sumActivity([day({ extraction_ok: 3, extraction_failed: 1 })]).extractionSuccess).toBe(
      0.75,
    );
  });
});

describe("the recognition cache figures", () => {
  it("hits are vision calls avoided; the rate is over scans that looked", () => {
    expect(summarizeRecognitionCache({ hits: 3, misses: 9 })).toEqual({
      hits: 3,
      misses: 9,
      visionCallsAvoided: 3,
      hitRate: 0.25,
    });
    expect(summarizeRecognitionCache({ hits: 0, misses: 0 }).hitRate).toBeNull();
  });
});

describe("the shared wine profile figures", () => {
  it("hits are research calls avoided; the rate is over shareable wines that looked", () => {
    expect(summarizeSharedProfiles({ hits: 3, misses: 1, profiles: 4, review_due: 0 }, 5)).toEqual({
      hits: 3,
      misses: 1,
      researchCallsAvoided: 3,
      hitRate: 0.75,
      sharedProfiles: 4,
      reviewDue: 0,
      researchCalls: 5,
    });
    expect(
      summarizeSharedProfiles({ hits: 0, misses: 0, profiles: 0, review_due: 0 }, null).hitRate,
    ).toBeNull();
  });
});

describe("the catalogue figures", () => {
  it("the share of new bottles that are catalogue wines", () => {
    const base = { producers: 1, wines: 2, vintages: 3, aliases: 0, private_wines_created: 0 };
    expect(catalogShare({ ...base, bottles_catalog: 1, bottles_private: 3 })).toBe(0.25);
    expect(catalogShare({ ...base, bottles_catalog: 0, bottles_private: 0 })).toBeNull();
  });
});

describe("database-first recognition paths", () => {
  const paths = AdminRecognitionPathsSchema.parse({
    scans: 20,
    cacheHits: 2,
    textAttempts: 12,
    textHits: 6,
    textMisses: 6,
    noText: 4,
    textHitsWithYear: 5,
    ocrMs: { hit: "1820", miss: 2400, cacheHit: 700, p50: 2000, p90: 2900 },
    lookupMs: { avg: 35, p90: 60 },
    vision: { calls: 9, avgMs: 6100, p90Ms: 9000, costedCalls: 9, avgCostUsdMicro: 1500 },
    outcomes: { accepted: 3, yearChanged: 1, yearFilled: 1, differentWine: 0, unsaved: 1 },
  });

  it("reports only measured figures: calls avoided, the read-by-model share, and the saving at the measured cost", () => {
    const s = summarizeRecognitionPaths(paths);
    expect(s.visionCallsAvoided).toBe(8);
    expect(s.readByModel).toBe(12);
    expect(s.fallbackRate).toBeCloseTo(0.6);
    expect(s.textHitRate).toBeCloseTo(0.5);
    expect(s.estimatedSavingsUsdMicro).toBe(12_000);
    expect(s.savedMatches).toBe(5);
    expect(s.rejectionRate).toBe(0);
    expect(s.yearCorrectionRate).toBeCloseTo(0.2);
    expect(s.ocrMs.hit).toBe(1820);
  });

  it("no measured cost, no saving; no scans, no rates", () => {
    const none = summarizeRecognitionPaths(
      AdminRecognitionPathsSchema.parse({
        ...paths,
        scans: 0,
        cacheHits: 0,
        textAttempts: 0,
        textHits: 0,
        vision: { ...paths.vision, avgCostUsdMicro: null, avgMs: null },
        ocrMs: { hit: null, miss: null, p50: null, p90: null },
        outcomes: { accepted: 0, yearChanged: 0, yearFilled: 0, differentWine: 0, unsaved: 0 },
      }),
    );
    expect(none.estimatedSavingsUsdMicro).toBeNull();
    expect(none.fallbackRate).toBeNull();
    expect(none.textHitRate).toBeNull();
    expect(none.rejectionRate).toBeNull();
    expect(none.ocrMs.hit).toBeNull();
  });

  it("before 20261213000063 the record figures are zero and the photo-to-proposal times absent", () => {
    const s = summarizeRecognitionPaths(paths);
    expect(s.recordHits).toBe(0);
    expect(s.recordSaved).toBe(0);
    expect(s.recordRejectionRate).toBeNull();
    expect(s.endToEnd).toBeNull();
  });

  it("record hits are vision calls avoided; the measured cost is kept apart from the estimated saving", () => {
    const s = summarizeRecognitionPaths(
      AdminRecognitionPathsSchema.parse({
        ...paths,
        textAttempts: 16,
        recordHits: 4,
        recordHitsWithYear: 3,
        recordOutcomes: {
          accepted: 2,
          yearChanged: 1,
          yearFilled: 0,
          differentWine: 1,
          unsaved: 0,
        },
        endToEnd: {
          readings: 10,
          timed: 10,
          avgMs: "2600",
          p50Ms: 2100,
          p90Ms: 7000,
          p95Ms: 8000,
          ocrAvgMs: 900,
          requestAvgMs: 1500,
          byPath: {
            label_record: { n: 4, p50Ms: 1900, p90Ms: 2400 },
            vision: { n: 6, p50Ms: 6800, p90Ms: 8000 },
          },
        },
      }),
    );
    expect(s.visionCallsAvoided).toBe(12);
    expect(s.recordHitRate).toBeCloseTo(0.25);
    expect(s.estimatedSavingsUsdMicro).toBe(18_000);
    expect(s.measuredVisionCostUsdMicro).toBe(13_500);
    expect(s.recordSaved).toBe(4);
    expect(s.recordRejectionRate).toBeCloseTo(0.25);
    expect(s.endToEnd?.avgMs).toBe(2600);
    expect(
      AdminRecognitionPathsSchema.safeParse({
        ...paths,
        endToEnd: { ...s.endToEnd, byPath: { "<b>": { n: 1 } } },
      }).success,
    ).toBe(false);
  });

  it("compares a period with the one before it; nothing to compare without a before", () => {
    const now = summarizeRecognitionPaths(paths);
    const before = summarizeRecognitionPaths(
      AdminRecognitionPathsSchema.parse({ ...paths, cacheHits: 0, textHits: 0 }),
    );
    const c = compareRecognitionPeriods(now, before);
    expect(c?.fallbackRate.delta).toBeCloseTo(0.6 - 1);
    expect(c?.p50Ms.delta).toBeNull();
    expect(compareRecognitionPeriods(now, null)).toBeNull();
  });
});

describe("per-person rate limits", () => {
  const settings = [
    { bucket: "scans", limit: 200, windowSeconds: 3600, source: "CELLR_SCAN_ALLOWANCE_FREE" },
    { bucket: "uploads", limit: 500, windowSeconds: 3600, source: "code" },
    { bucket: "events", limit: 120, windowSeconds: 60, source: "code" },
  ];

  it("reads the database's counts, numbers as text included", () => {
    const usage = AdminRateLimitUsageSchema.parse([
      { bucket: "app:scans", calls: "30", people: 2, busiest: 23 },
    ]);
    expect(usage[0]).toEqual({ bucket: "app:scans", calls: 30, people: 2, busiest: 23 });
  });

  it("puts each limit next to its use, and a limit nobody touched at zero", () => {
    const rows = summarizeRateLimits(
      settings,
      [{ bucket: "app:scans", calls: 30, people: 2, busiest: 50 }],
      3600,
    );
    expect(rows[0]).toMatchObject({ calls: 30, people: 2, busiest: 50, busiestShare: 0.25 });
    expect(rows[1]).toMatchObject({ calls: 0, people: 0, busiest: 0, busiestShare: 0 });
    expect(rows[0]?.source).toBe("CELLR_SCAN_ALLOWANCE_FREE");
    expect(rows[1]?.source).toBe("code");
  });

  it("shows no use for a limit measured over another window, or when usage could not be read", () => {
    const rows = summarizeRateLimits(settings, [], 3600);
    expect(rows[2]).toMatchObject({ calls: null, busiestShare: null });
    expect(summarizeRateLimits(settings, null, 3600).every((r) => r.calls === null)).toBe(true);
  });
});

describe("watching an open sign-up", () => {
  const quiet: AdminSignUpWatch = {
    accounts_1h: 0,
    accounts_24h: 0,
    accounts_week_before: 0,
    unfinished: 0,
    codes_1h: 0,
    codes_24h: 0,
    refused_24h: 0,
    code_address_hour: 0,
    ai_person_day: 0,
    ai_deleted_month: 0,
    counting: true,
    holds_unsettled: 0,
    ai_no_hold: 0,
    ai_no_hold_usd: 0,
  };
  const budget = (day: number, limit: number | null = 100) => ({
    day: { recorded: day, held: 0, total: day, limit, share: limit === null ? null : day / limit },
    month: { recorded: day, held: 0, total: day, limit: null, share: null },
    openHolds: 0,
  });
  const kinds = (watch: Partial<AdminSignUpWatch>, b = budget(0), ai = true) =>
    watchWarnings({ ...quiet, ...watch }, b, ai).map((w) => w.kind);

  it("says nothing on a quiet day, nor on a good one", () => {
    expect(kinds({})).toEqual([]);
    // a launch with a few friends of friends: under every threshold
    expect(kinds({ accounts_1h: 5, accounts_24h: 19, codes_1h: 10, codes_24h: 40 })).toEqual([]);
    // busy, and as busy as the week before: growth, not a wave
    expect(kinds({ accounts_24h: 30, accounts_week_before: 140 })).toEqual([]);
  });
  it("warns when codes are not counted: then no number of codes is not good news", () => {
    expect(kinds({ counting: false })).toEqual(["not-counting"]);
  });
  it("warns from each threshold on", () => {
    expect(kinds({ codes_1h: WATCH.codesHour })).toEqual(["codes"]);
    expect(kinds({ codes_24h: WATCH.codesDay })).toEqual(["codes"]);
    expect(kinds({ accounts_1h: WATCH.accountsHour })).toEqual(["accounts"]);
    expect(kinds({ accounts_24h: WATCH.accountsDay, accounts_week_before: 7 })).toEqual([
      "accounts",
    ]);
    expect(kinds({ refused_24h: WATCH.refusedDay })).toEqual(["refused"]);
    expect(kinds({ code_address_hour: WATCH.codesAddressHour })).toEqual(["address"]);
    expect(kinds({ code_address_hour: WATCH.codesAddressHour - 1 })).toEqual([]);
  });
  it("the AI: close to a limit, or no limit at all; not when there is no AI, or its budget is unknown", () => {
    expect(kinds({}, budget(79))).toEqual([]);
    expect(kinds({}, budget(80))).toEqual(["budget"]);
    expect(kinds({}, budget(5, null))).toEqual(["budget-unset"]);
    expect(kinds({}, budget(5, null), false)).toEqual([]);
    expect(watchWarnings(quiet, null, true)).toEqual([]);
  });
  it("as two health measurements: activity (monitor E) and the month's budget (monitor F)", () => {
    const of = (watch: Partial<AdminSignUpWatch>, part: "activity" | "budget", b = budget(0)) =>
      classifyWatch(watchWarnings({ ...quiet, ...watch }, b, true), part, "read");
    expect(of({}, "activity")).toEqual({ status: "healthy", reason: "ok" });
    expect(of({}, "budget")).toEqual({ status: "healthy", reason: "ok" });
    expect(of({ counting: false }, "activity")).toEqual({
      status: "degraded",
      reason: "not_counting",
    });
    expect(of({ counting: false }, "budget")).toEqual({ status: "healthy", reason: "ok" });
    expect(of({ accounts_1h: WATCH.accountsHour }, "activity")).toEqual({
      status: "failed",
      reason: "accounts_burst",
    });
    expect(of({ codes_24h: WATCH.codesDay }, "activity").reason).toBe("codes_burst");
    expect(of({ code_address_hour: WATCH.codesAddressHour }, "activity").reason).toBe(
      "codes_one_address",
    );
    expect(of({ refused_24h: WATCH.refusedDay }, "activity").reason).toBe("refusals");
    // all spending, the day's too, and no budget at all are the budget part's: they never keep E failing
    expect(of({}, "budget", budget(80))).toEqual({ status: "failed", reason: "budget_day" });
    expect(of({}, "activity", budget(80))).toEqual({ status: "healthy", reason: "ok" });
    expect(of({}, "budget", budget(5, null))).toEqual({ status: "failed", reason: "budget_unset" });
    expect(of({}, "activity", budget(5, null))).toEqual({ status: "healthy", reason: "ok" });
    // "not counting" never hides a real warning
    expect(of({ counting: false, codes_1h: WATCH.codesHour }, "activity").reason).toBe(
      "codes_burst",
    );
  });
  it("the month's spending is the budget part's", () => {
    const month = {
      day: { recorded: 1, held: 0, total: 1, limit: 100, share: 0.01 },
      month: { recorded: 90, held: 0, total: 90, limit: 100, share: 0.9 },
      openHolds: 0,
    };
    const w = watchWarnings(quiet, month, true);
    expect(classifyWatch(w, "budget", "read")).toEqual({
      status: "failed",
      reason: "budget_month",
    });
    expect(classifyWatch(w, "activity", "read")).toEqual({ status: "healthy", reason: "ok" });
  });
  it("spending that could not be read makes the budget part unknown, never quiet; activity does not judge it", () => {
    const w = (watch: Partial<AdminSignUpWatch>) =>
      watchWarnings({ ...quiet, ...watch }, null, true);
    expect(classifyWatch(w({}), "budget", "unread")).toEqual({
      status: "unknown",
      reason: "budget_unreadable",
    });
    expect(classifyWatch(w({}), "activity", "unread")).toEqual({ status: "healthy", reason: "ok" });
    expect(classifyWatch(w({ counting: false }), "activity", "unread").status).toBe("degraded");
    expect(classifyWatch(w({ accounts_1h: WATCH.accountsHour }), "activity", "unread")).toEqual({
      status: "failed",
      reason: "accounts_burst",
    });
    // no AI configured: nothing to spend, so nothing unknown
    expect(classifyWatch(watchWarnings(quiet, null, false), "budget", "no-ai")).toEqual({
      status: "healthy",
      reason: "ok",
    });
  });
});
