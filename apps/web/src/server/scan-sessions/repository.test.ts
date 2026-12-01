import { describe, expect, it } from "vitest";
import { createScanSessionRepository, type ScanSessionCalls } from "./repository";

const KEY = { sessionId: "s1", householdId: "h1", userId: "u1" };
const SUMMARY = { winesAdded: 1, bottlesAdded: 2, skipped: 0, failed: 0, photosContributed: 0 };

/** A repository over scripted database answers; every call it makes is kept. */
function over(answers: Partial<Record<keyof ScanSessionCalls, unknown>>) {
  const sent: unknown[][] = [];
  const answer =
    (name: keyof ScanSessionCalls) =>
    async (...args: unknown[]) => {
      sent.push([name, ...args]);
      return name in answers ? answers[name] : null;
    };
  const repo = createScanSessionRepository({
    scanPlanOf: answer("scanPlanOf"),
    startScanSession: answer("startScanSession"),
    noteScanSession: answer("noteScanSession"),
    recordScanSession: answer("recordScanSession"),
    completeScanSession: answer("completeScanSession"),
  });
  return { repo, sent };
}

describe("reading the database's answers about plans and batches", () => {
  it("null everywhere when there are no sessions here", async () => {
    const { repo } = over({});
    expect(await repo.planOf("h1")).toBeNull();
    expect(
      await repo.start({ householdId: "h1", userId: "u1", policy: "open", introAllowance: 0 }),
    ).toBeNull();
    expect(await repo.note(KEY, "i1")).toBeNull();
    expect(await repo.record(KEY, "i1", "model")).toBeNull();
    expect(await repo.complete(KEY, SUMMARY)).toBeNull();
  });

  it("only an explicit 'premium' is Premium; anything else is free", async () => {
    expect(
      await over({ scanPlanOf: { plan: "premium", batchesStarted: 2 } }).repo.planOf("h1"),
    ).toEqual({ plan: "premium", batchesStarted: 2 });
    for (const plan of ["free", "gold", "PREMIUM", null, 1, undefined])
      expect((await over({ scanPlanOf: { plan, batchesStarted: -4 } }).repo.planOf("h1"))!).toEqual(
        {
          plan: "free",
          batchesStarted: 0,
        },
      );
  });

  it("a started batch, with its end as an ISO moment", async () => {
    const { repo } = over({
      startScanSession: {
        ok: true,
        id: "s1",
        limit: 20,
        expiresAt: "2026-12-08T10:00:00+00:00",
        reused: false,
      },
    });
    expect(
      await repo.start({ householdId: "h1", userId: "u1", policy: "open", introAllowance: 0 }),
    ).toEqual({
      ok: true,
      session: { id: "s1", limit: 20, expiresAt: "2026-12-08T10:00:00.000Z" },
    });
  });

  it("a refusal keeps its reason; one it does not know counts as 'premium required'", async () => {
    const start = (answer: unknown) =>
      over({ startScanSession: answer }).repo.start({
        householdId: "h1",
        userId: "u1",
        policy: "premium",
        introAllowance: 0,
      });
    expect(await start({ ok: false, reason: "not_member" })).toEqual({
      ok: false,
      reason: "not_member",
    });
    expect(await start({ ok: false, reason: "premium_required" })).toEqual({
      ok: false,
      reason: "premium_required",
    });
    expect(await start({ ok: false, reason: "something new" })).toEqual({
      ok: false,
      reason: "premium_required",
    });
  });

  it("an answer it cannot read is a failure, never a quiet yes", async () => {
    const input = { householdId: "h1", userId: "u1", policy: "open", introAllowance: 0 } as const;
    await expect(over({ startScanSession: "ok" }).repo.start(input)).rejects.toThrow();
    await expect(over({ startScanSession: { ok: true } }).repo.start(input)).rejects.toThrow();
    await expect(over({ noteScanSession: "fine" }).repo.note(KEY, "i1")).rejects.toThrow();
    await expect(over({ noteScanSession: true }).repo.note(KEY, "i1")).rejects.toThrow();
    await expect(over({ completeScanSession: [] }).repo.complete(KEY, SUMMARY)).rejects.toThrow();
  });

  it("passes on what taking a reading answered, word for word", async () => {
    for (const status of ["ok", "not_found", "closed", "expired", "full", "too_many"] as const)
      expect(await over({ noteScanSession: status }).repo.note(KEY, "i1")).toBe(status);
  });

  it("a reading is recorded for its batch, its photo and the step that answered", async () => {
    const { repo, sent } = over({ recordScanSession: true });
    expect(await repo.record(KEY, "i1", "void")).toBe(true);
    expect(sent).toEqual([["recordScanSession", KEY, "i1", "void"]]);
    expect(await over({ recordScanSession: false }).repo.record(KEY, "i1", "model")).toBe(false);
  });

  it("a completed batch gives the server's counts; a refusal its reason", async () => {
    expect(
      await over({
        completeScanSession: {
          ok: true,
          status: "completed",
          photoCount: 20,
          readings: 23,
          modelCalls: 4,
          cacheHits: 1,
          textHits: 1,
        },
      }).repo.complete(KEY, SUMMARY),
    ).toEqual({
      ok: true,
      totals: {
        status: "completed",
        photoCount: 20,
        readings: 23,
        modelCalls: 4,
        cacheHits: 1,
        textHits: 1,
      },
    });
    expect(
      await over({ completeScanSession: { ok: false, reason: "closed" } }).repo.complete(
        KEY,
        SUMMARY,
      ),
    ).toEqual({ ok: false, reason: "closed" });
    expect(
      await over({ completeScanSession: { ok: false, reason: "not_found" } }).repo.complete(
        KEY,
        SUMMARY,
      ),
    ).toEqual({ ok: false, reason: "not_found" });
  });
});
