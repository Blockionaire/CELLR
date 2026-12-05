import { describe, expect, it, vi } from "vitest";
import { DomainError, type ScanSessionSummary } from "@cellr/domain";
import { scanGateIn, type ScanGate } from "@/lib/scan-bulk-gate";
import type { KeptAnswer, NoteStatus, ScanSessionRepository, SettleKind } from "./repository";
import { answerToKeep, createScanSessionService } from "./service";

const SESSION = "0e9f6f0a-6f5c-4d55-9a0b-5a1d2c3b4e5f";
const ITEM = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const SUMMARY: ScanSessionSummary = {
  winesAdded: 3,
  bottlesAdded: 5,
  skipped: 1,
  failed: 0,
  photosContributed: 2,
};
const OPEN = scanGateIn({});
const PREMIUM = scanGateIn({ CELLR_BULK_SCAN: "premium" });

/** The database's answers, scripted. `absent`: no service key, or the migration has not been run. */
function setup(
  gate: ScanGate,
  options: {
    absent?: boolean;
    broken?: boolean;
    plan?: { plan: "free" | "premium"; batchesStarted: number };
    start?: Awaited<ReturnType<ScanSessionRepository["start"]>>;
    note?: NoteStatus;
    recordFails?: boolean;
    complete?: Awaited<ReturnType<ScanSessionRepository["complete"]>>;
    items?: Awaited<ReturnType<ScanSessionRepository["items"]>>;
    noHousehold?: boolean;
  } = {},
) {
  const state = {
    planReads: 0,
    starts: [] as unknown[],
    notes: [] as Array<{ sessionId: string; householdId: string; userId: string; item: string }>,
    records: [] as Array<{ item: string; kind: SettleKind }>,
    answers: [] as Array<KeptAnswer | null>,
    itemReads: [] as unknown[],
    completes: [] as unknown[],
  };
  const fail = () => {
    if (options.broken) throw new Error("database unavailable");
  };
  const repo: ScanSessionRepository = {
    async planOf() {
      state.planReads += 1;
      fail();
      return options.absent ? null : (options.plan ?? { plan: "free", batchesStarted: 0 });
    },
    async start(input) {
      state.starts.push(input);
      fail();
      if (options.absent) return null;
      return (
        options.start ?? {
          ok: true,
          session: { id: SESSION, limit: 20, expiresAt: "2026-12-08T10:00:00.000Z" },
        }
      );
    },
    async note(key, item) {
      state.notes.push({ ...key, item });
      fail();
      return options.absent ? null : (options.note ?? "ok");
    },
    async record(_key, item, kind, answer = null) {
      state.records.push({ item, kind });
      state.answers.push(answer);
      if (options.recordFails) throw new Error("database unavailable");
      return true;
    },
    async items(key) {
      state.itemReads.push(key);
      fail();
      if (options.absent) return null;
      return options.items ?? { ok: true, session: { status: "open", pending: 0, items: [] } };
    },
    async complete(key, summary) {
      state.completes.push({ key, summary });
      fail();
      if (options.absent) return null;
      return (
        options.complete ?? {
          ok: true,
          totals: {
            status: "completed",
            photoCount: 6,
            readings: 7,
            modelCalls: 4,
            cacheHits: 2,
            textHits: 1,
          },
        }
      );
    },
  };
  const service = createScanSessionService({
    repo,
    gate,
    userId: "me",
    householdId: async () => {
      if (options.noHousehold) throw new DomainError("NOT_FOUND");
      return "h1";
    },
  });
  return { service, state };
}

describe("what the household may do with the scanner", () => {
  it("policy open: a batch for everyone, whatever the plan says or whether it can be read", async () => {
    for (const options of [{}, { absent: true }, { broken: true }]) {
      const access = await setup(OPEN, options).service.access();
      expect(access.bulk, JSON.stringify(options)).toEqual({
        allowed: true,
        reason: null,
        introLeft: null,
      });
      expect(access.smart).toEqual({ allowed: false, reason: "not_available" });
      expect(access.batchLimit).toBe(20);
    }
  });

  it("policy premium: Premium may, free may not, and the intro allowance is counted down", async () => {
    const premium = await setup(PREMIUM, {
      plan: { plan: "premium", batchesStarted: 9 },
    }).service.access();
    expect(premium).toMatchObject({ plan: "premium", bulk: { allowed: true, introLeft: null } });

    expect((await setup(PREMIUM).service.access()).bulk).toEqual({
      allowed: false,
      reason: "premium_required",
      introLeft: 0,
    });

    const intro = scanGateIn({ CELLR_BULK_SCAN: "premium", CELLR_BULK_SCAN_INTRO_BATCHES: "2" });
    expect(
      (await setup(intro, { plan: { plan: "free", batchesStarted: 1 } }).service.access()).bulk,
    ).toEqual({ allowed: true, reason: null, introLeft: 1 });
    expect(
      (await setup(intro, { plan: { plan: "free", batchesStarted: 2 } }).service.access()).bulk,
    ).toEqual({ allowed: false, reason: "premium_required", introLeft: 0 });
  });

  it("policy premium never fails open: no sessions here, or a database that cannot answer, is 'unavailable'", async () => {
    for (const options of [{ absent: true }, { broken: true }])
      expect(
        (await setup(PREMIUM, options).service.access()).bulk,
        JSON.stringify(options),
      ).toEqual({ allowed: false, reason: "unavailable", introLeft: null });
  });

  it("someone without a household is told so, not given an answer", async () => {
    await expect(setup(OPEN, { noHousehold: true }).service.access()).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("starting a batch", () => {
  it("starts it for this request's person in their household, under the deployment's policy", async () => {
    const gate = scanGateIn({ CELLR_BULK_SCAN: "premium", CELLR_BULK_SCAN_INTRO_BATCHES: "3" });
    const { service, state } = setup(gate);
    expect(await service.start()).toEqual({
      id: SESSION,
      limit: 20,
      expiresAt: "2026-12-08T10:00:00.000Z",
    });
    expect(state.starts).toEqual([
      { householdId: "h1", userId: "me", policy: "premium", introAllowance: 3 },
    ]);
  });

  it("a household that needs Premium is refused", async () => {
    const { service } = setup(PREMIUM, { start: { ok: false, reason: "premium_required" } });
    await expect(service.start()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("policy open without sessions (migration not run, or the database down): null, the batch runs as before", async () => {
    expect(await setup(OPEN, { absent: true }).service.start()).toBeNull();
    expect(await setup(OPEN, { broken: true }).service.start()).toBeNull();
  });

  it("policy premium without sessions: refused, never a free batch", async () => {
    await expect(setup(PREMIUM, { absent: true }).service.start()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(setup(PREMIUM, { broken: true }).service.start()).rejects.toThrow();
  });
});

describe("a reading inside a batch", () => {
  const reading = { sessionId: SESSION, item: ITEM };

  it("takes its place before anything runs, and is settled once with the step that answered", async () => {
    const { service, state } = setup(OPEN);
    const order: string[] = [];
    const result = await service.reading(reading, async (mark) => {
      order.push(`run after ${state.notes.length} note`);
      mark("model");
      return "scanned";
    });
    expect(result).toBe("scanned");
    expect(order).toEqual(["run after 1 note"]);
    expect(state.notes).toEqual([
      { sessionId: SESSION, householdId: "h1", userId: "me", item: ITEM },
    ]);
    expect(state.records).toEqual([{ item: ITEM, kind: "model" }]);
  });

  it("cache and text answers are recorded as such; nothing answered is 'none'", async () => {
    for (const kind of ["cache", "text"] as const) {
      const { service, state } = setup(OPEN);
      await service.reading(reading, async (mark) => mark(kind));
      expect(state.records).toEqual([{ item: ITEM, kind }]);
    }
    const { service, state } = setup(OPEN);
    await service.reading(reading, async () => "unread");
    expect(state.records).toEqual([{ item: ITEM, kind: "none" }]);
  });

  it("a reading the hourly scan limit refused is given back: it is not one of the photo's 3", async () => {
    const { service, state } = setup(OPEN);
    const result = await service.reading(reading, async (mark) => {
      mark("refused");
      return "unread (limit)";
    });
    expect(result).toBe("unread (limit)");
    expect(state.records).toEqual([{ item: ITEM, kind: "void" }]);
    expect(state.answers).toEqual([null]); // nothing is kept as the photo's answer
  });

  it.each([
    ["not_found", "NOT_FOUND"],
    ["closed", "NOT_FOUND"],
    ["expired", "NOT_FOUND"],
    ["full", "CONFLICT"],
    ["too_many", "RATE_LIMITED"],
  ] as const)(
    "a batch that answers %s refuses with %s, and nothing runs or is recorded",
    async (note, code) => {
      for (const gate of [OPEN, PREMIUM]) {
        const { service, state } = setup(gate, { note });
        const run = vi.fn(async () => "scanned");
        await expect(service.reading(reading, run)).rejects.toMatchObject({
          code,
          retryable: false,
        });
        expect(run).not.toHaveBeenCalled();
        expect(state.records).toEqual([]);
      }
    },
  );

  it("a scan that fails before a model was called gives its place back", async () => {
    const { service, state } = setup(OPEN);
    await expect(
      service.reading(reading, async () => {
        throw new DomainError("UPLOAD_REJECTED");
      }),
    ).rejects.toMatchObject({ code: "UPLOAD_REJECTED" });
    expect(state.records).toEqual([{ item: ITEM, kind: "void" }]);
  });

  it("a scan that fails after the model was called is still counted, once", async () => {
    const { service, state } = setup(OPEN);
    await expect(
      service.reading(reading, async (mark) => {
        mark("model");
        throw new Error("the answer could not be saved");
      }),
    ).rejects.toThrow("the answer could not be saved");
    expect(state.records).toEqual([{ item: ITEM, kind: "model" }]);
  });

  it("bookkeeping that fails afterwards never changes the scan's answer", async () => {
    const { service } = setup(OPEN, { recordFails: true });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await service.reading(reading, async (mark) => (mark("model"), "scanned"))).toBe(
      "scanned",
    );
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it("without an id for the photo every call is a photo of its own", async () => {
    const { service, state } = setup(OPEN);
    await service.reading({ sessionId: SESSION }, async () => "a");
    await service.reading({ sessionId: SESSION, item: null }, async () => "b");
    const [first, second] = state.notes.map((n) => n.item);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).not.toBe(first);
    expect(state.records.map((r) => r.item)).toEqual([first, second]);
  });

  it("policy open without sessions: the scan runs untracked, as before", async () => {
    const { service, state } = setup(OPEN, { absent: true });
    expect(await service.reading(reading, async () => "scanned")).toBe("scanned");
    expect(state.records).toEqual([]);
  });

  it("policy open with a database that fails: the scan is refused rather than run uncounted", async () => {
    const run = vi.fn(async () => "scanned");
    await expect(setup(OPEN, { broken: true }).service.reading(reading, run)).rejects.toThrow();
    expect(run).not.toHaveBeenCalled();
  });

  it("policy premium without sessions: a scan that names a batch is refused before it runs", async () => {
    const run = vi.fn(async () => "scanned");
    await expect(
      setup(PREMIUM, { absent: true }).service.reading(reading, run),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(run).not.toHaveBeenCalled();
  });

  it("without a session nothing is asked of the database at all", async () => {
    for (const gate of [OPEN, PREMIUM]) {
      const { service, state } = setup(gate, { broken: true });
      expect(await service.reading(null, async () => "scanned")).toBe("scanned");
      expect(state.notes).toEqual([]);
      expect(state.records).toEqual([]);
    }
  });
});

describe("the answer of a reading is kept, so it can be asked again instead of paid again", () => {
  const reading = { sessionId: SESSION, item: ITEM };
  const RESULT = {
    image: { id: "img-1", blurColor: null, width: 600, height: 800 },
    outcome: "found",
    facts: { producer: "Domaine Lot", name: "Vingt", confidence: { producer: "high" } },
    matches: [{ wine: { id: "w1", producer: "Domaine Lot", name: "Vingt" }, score: 0.97 }],
    reason: null,
    labelCorners: null,
  };

  it("is handed to the same call that settles the reading, for every step that answered", async () => {
    for (const path of ["model", "cache", "text"] as const) {
      const { service, state } = setup(OPEN);
      const result = await service.reading(reading, async (mark) => {
        mark(path);
        return RESULT;
      });
      expect(result).toBe(RESULT);
      expect(state.records).toEqual([{ item: ITEM, kind: path }]);
      expect(state.answers).toEqual([{ imageId: "img-1", result: RESULT }]);
    }
  });

  it("nothing is kept when nothing answered, when the scan failed, or when it is no scan answer", async () => {
    const none = setup(OPEN);
    await none.service.reading(reading, async () => ({ ...RESULT, outcome: "unread" }));
    expect(none.state.records).toEqual([{ item: ITEM, kind: "none" }]);
    expect(none.state.answers).toEqual([null]);

    const failed = setup(OPEN);
    await expect(
      failed.service.reading(reading, async (mark) => {
        mark("model");
        throw new Error("timeout");
      }),
    ).rejects.toThrow("timeout");
    expect(failed.state.records).toEqual([{ item: ITEM, kind: "model" }]);
    expect(failed.state.answers).toEqual([null]);

    const other = setup(OPEN);
    await other.service.reading(reading, async (mark) => {
      mark("model");
      return "label read";
    });
    expect(other.state.answers).toEqual([null]);
  });

  it("an answer larger than the bound is not kept; the scan still answers", async () => {
    const big = { ...RESULT, facts: { ...RESULT.facts, name: "é".repeat(9000) } }; // 18 000 bytes
    expect(answerToKeep(big)).toBeNull();
    expect(answerToKeep(RESULT)).toEqual({ imageId: "img-1", result: RESULT });
    const { service, state } = setup(OPEN);
    const result = await service.reading(reading, async (mark) => {
      mark("model");
      return big;
    });
    expect(result).toBe(big);
    expect(state.records).toEqual([{ item: ITEM, kind: "model" }]);
    expect(state.answers).toEqual([null]);
  });

  it("keeping it never changes the scan's answer, also when the database fails", async () => {
    const { service } = setup(OPEN, { recordFails: true });
    expect(
      await service.reading(reading, async (mark) => {
        mark("model");
        return RESULT;
      }),
    ).toBe(RESULT);
  });

  it("the starter asks for the photos of their batch, under this request's person and household", async () => {
    const session = {
      status: "open" as const,
      pending: 1,
      items: [{ item: ITEM, readings: 1, result: RESULT as never }],
    };
    const { service, state } = setup(OPEN, { items: { ok: true, session } });
    expect(await service.items(SESSION)).toEqual(session);
    expect(state.itemReads).toEqual([{ sessionId: SESSION, householdId: "h1", userId: "me" }]);
  });

  it("someone else's batch, or no batches here, is not found, under either policy", async () => {
    for (const gate of [OPEN, PREMIUM]) {
      await expect(
        setup(gate, { items: { ok: false, reason: "not_found" } }).service.items(SESSION),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(setup(gate, { absent: true }).service.items(SESSION)).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
    }
  });
});

describe("completing a batch", () => {
  it("answers the server's own counts and logs numbers only", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const { service, state } = setup(OPEN);
    expect(await service.complete(SESSION, SUMMARY)).toEqual({
      status: "completed",
      photoCount: 6,
      readings: 7,
      modelCalls: 4,
      cacheHits: 2,
      textHits: 1,
    });
    expect(state.completes).toEqual([
      { key: { sessionId: SESSION, householdId: "h1", userId: "me" }, summary: SUMMARY },
    ]);
    const line = JSON.parse(String(info.mock.calls[0]![0])) as Record<string, unknown>;
    info.mockRestore();
    expect(line).toMatchObject({ event: "scan_session_completed", photos: 6, modelCalls: 4 });
    // no id of a session, a household, a person or a photo, and no text
    for (const value of Object.values(line))
      if (typeof value === "string") expect(["info", "scan_session_completed"]).toContain(value);
  });

  it("someone else's batch, or none here, is not found; a replaced or expired one is a conflict", async () => {
    await expect(
      setup(OPEN, { complete: { ok: false, reason: "not_found" } }).service.complete(
        SESSION,
        SUMMARY,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      setup(OPEN, { absent: true }).service.complete(SESSION, SUMMARY),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      setup(OPEN, { complete: { ok: false, reason: "closed" } }).service.complete(SESSION, SUMMARY),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("the scan allowance by plan", () => {
  it("by default it is 200 an hour and no plan is read", async () => {
    const { service, state } = setup(OPEN, { broken: true });
    expect(await service.allowance()).toEqual({ limit: 200, windowSeconds: 3600 });
    expect(state.planReads).toBe(0);
  });

  it("with different allowances the household's plan decides", async () => {
    const gate = scanGateIn({
      CELLR_SCAN_ALLOWANCE_FREE: "10",
      CELLR_SCAN_ALLOWANCE_PREMIUM: "120",
    });
    expect((await setup(gate).service.allowance()).limit).toBe(10);
    expect(
      (await setup(gate, { plan: { plan: "premium", batchesStarted: 0 } }).service.allowance())
        .limit,
    ).toBe(120);
  });

  it("when the plan cannot be read the smaller allowance applies, whichever plan it belongs to", async () => {
    const gate = scanGateIn({
      CELLR_SCAN_ALLOWANCE_FREE: "10",
      CELLR_SCAN_ALLOWANCE_PREMIUM: "120",
    });
    expect((await setup(gate, { absent: true }).service.allowance()).limit).toBe(10);
    expect((await setup(gate, { broken: true }).service.allowance()).limit).toBe(10);
    const upsideDown = scanGateIn({ CELLR_SCAN_ALLOWANCE_FREE: "300" }); // premium keeps 200
    expect((await setup(upsideDown, { broken: true }).service.allowance()).limit).toBe(200);
  });
});
