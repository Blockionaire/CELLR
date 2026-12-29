import { describe, expect, it } from "vitest";
import {
  DomainError,
  type BottleArtRef,
  type CatalogSearchHit,
  type AiSharePeriod,
  type LabelTextCandidate,
  type RawExtraction,
  type WineSummary,
} from "@cellr/domain";
import { refusedForConsent } from "@/server/ai/consent";
import { labelTimeLeft } from "@/server/ai/label-deadline";
import { costOf } from "@/server/ai/pricing";
import { slowProvider } from "@/server/ai/slow-provider.fixture";
import type { AiUsage, GenerateObjectRequest, LlmProvider } from "@/server/ai/types";
import { scanGateIn } from "@/lib/scan-bulk-gate";
import { createScanSessionService } from "@/server/scan-sessions/service";
import type { ScanSessionRepository } from "@/server/scan-sessions/repository";
import type { Confirmation } from "./repository";
import { createScanService, type ScanDeps } from "./service";

const raw = (over: Partial<RawExtraction> = {}): RawExtraction => ({
  is_wine_label: true,
  producer: "Château Margaux",
  wine_name: "Pavillon Rouge",
  vintage: 2015,
  non_vintage: false,
  wine_type: "red",
  country_code: "FR",
  region: "Bordeaux",
  appellation: "Margaux",
  grapes: [],
  abv_percent: 13,
  volume_ml: 750,
  text_seen: "CHÂTEAU MARGAUX",
  label_corners: null,
  confidence: { producer: "high", wine_name: "high", vintage: "high" },
  ...over,
});
const wine = (
  id: string,
  producer: string,
  name: string,
  over: Partial<WineSummary> = {},
): WineSummary => ({
  id,
  producer,
  name,
  type: "red",
  countryCode: "FR",
  region: "Bordeaux",
  ...over,
});

function setup(
  options: {
    answer?:
      RawExtraction | "invalid" | "unavailable" | "timeout" | "rate_limited" | "refused" | "budget";
    /** With "budget": the person's own share is used up. */
    share?: AiSharePeriod;
    wines?: WineSummary[];
    noAi?: boolean;
    /** Another provider than the one that answers at once (server/ai/slow-provider.fixture.ts). */
    llm?: LlmProvider;
    spend?: () => Promise<void>;
    /** Loading the household's wines fails after the label was read (our own error). */
    winesFail?: boolean;
    uploadFails?: boolean;
    usageFails?: boolean;
    /** Confirmations per fingerprint (the cache), or how the cache fails. */
    recall?: Record<string, Confirmation[]> | "unavailable" | "throws";
    /** What the label-text lookup finds (Sprint S), or how it fails; missing = not wired. */
    text?: LabelTextCandidate[] | "unavailable" | "throws";
    art?: Record<string, BottleArtRef> | "throws";
    /** The wine resolver (WI-03), or how it fails; missing = not wired (matching against every wine, as before). */
    resolve?: ScanDeps["resolve"];
    /** A wine by id (WI-03), for remembered photos; missing = every wine is loaded, as before. */
    wineById?: Record<string, WineSummary>;
    /** Records the label text names (scan_record_text), or how the lookup fails; missing = not wired (flag off). */
    records?: CatalogSearchHit[] | "unavailable" | "throws";
    /** The household's own wines, for the record path. */
    ownWines?: WineSummary[];
    /**
     * The person's AI consent: "no" refuses before anything (none, withdrawn, outdated or unreadable: the service
     * cannot tell them apart and need not), "during" lets the early check pass but refuses the attempt itself (a
     * withdrawal in between), "after-first" refuses the repair after a sent first attempt.
     */
    consent?: "no" | "during" | "after-first";
  } = {},
) {
  const state = {
    uploads: [] as Array<{
      photo: Uint8Array;
      side: string;
      cacheResult: string | null;
      text?: unknown;
    }>,
    lookups: [] as Array<{ householdId: string; phrases: string[] }>,
    recordLookups: 0,
    /** Scans that reserved a place in the hourly scan budget (B9, 0097). */
    spent: 0,
    /** Places still counted against the person's hourly scans: only the scans that read a label keep theirs. */
    counted: 0,
    /** How often every wine the household can see was loaded. */
    wineLists: 0,
    recalls: [] as Array<{ householdId: string; fingerprint: string }>,
    reads: [] as Array<{ imageId: string; householdId: string; producer: string; name: string }>,
    requests: [] as GenerateObjectRequest<unknown>[],
    consentChecks: [] as string[],
    usage: [] as Array<{ task: string; status: string; model: string; householdId: string | null }>,
    /** The recorded usage itself, with the budget's hold it settles. */
    settled: [] as AiUsage[],
  };
  const cleanPhoto = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0xff, 0xd9]);
  const llm: LlmProvider = {
    mayUse: async (task) => {
      state.consentChecks.push(task);
      return options.consent !== "no";
    },
    async generateObject<T>(request: GenerateObjectRequest<T>) {
      if (options.consent === "no" || options.consent === "during") return refusedForConsent<T>("");
      if (options.consent === "after-first") {
        state.requests.push(request as GenerateObjectRequest<unknown>);
        return {
          ok: false as const,
          kind: "consent" as const,
          usage: { model: "vision-model", tokensIn: 900, tokensOut: 70, latencyMs: 1200 },
        };
      }
      state.requests.push(request as GenerateObjectRequest<unknown>);
      const usage = { model: "vision-model", tokensIn: 900, tokensOut: 70, latencyMs: 1200 };
      const answer = options.answer ?? raw();
      if (typeof answer === "string")
        return {
          ok: false as const,
          kind: answer === "invalid" ? ("invalid" as const) : answer,
          ...(options.share ? { share: options.share } : {}),
          usage,
        };
      return { ok: true as const, value: request.parse(answer), usage };
    },
  };
  const deps: ScanDeps = {
    images: {
      prepare(input) {
        if (options.uploadFails) throw new DomainError("UPLOAD_REJECTED");
        // The fake fingerprint is the photo itself, so the same bytes give the same one.
        const fingerprint = Array.from(input.photo, (b) => b.toString(16).padStart(2, "0")).join(
          "",
        );
        return {
          ...input,
          photo: cleanPhoto,
          width: 600,
          height: 800,
          thumb: null,
          blurColor: null,
          fingerprint,
        };
      },
      async save(prepared, cacheResult = null, text = null) {
        state.uploads.push({ photo: prepared.photo, side: prepared.side, cacheResult, text });
        return {
          image: { id: "img1", side: prepared.side, blurColor: "#aabbcc", width: 600, height: 800 },
          photo: cleanPhoto,
        };
      },
    },
    noteRead: async (read) => {
      state.reads.push(read);
    },
    recall: async (householdId, fingerprint) => {
      state.recalls.push({ householdId, fingerprint });
      if (options.recall === "throws") throw new Error("database unavailable");
      if (options.recall === "unavailable") return null;
      return options.recall?.[fingerprint] ?? [];
    },
    ...(options.text
      ? {
          findByText: async (householdId: string, phrases: string[]) => {
            state.lookups.push({ householdId, phrases });
            if (options.text === "throws") throw new Error("database unavailable");
            if (options.text === "unavailable") return null;
            return options.text!;
          },
        }
      : {}),
    ...(options.records
      ? {
          recordText: {
            find: async () => {
              state.recordLookups += 1;
              if (options.records === "throws") throw new Error("database unavailable");
              if (options.records === "unavailable") return null;
              return options.records!;
            },
            ownWines: async () => options.ownWines ?? [],
          },
        }
      : {}),
    art: async (ids) => {
      const known = options.art;
      if (known === "throws") throw new Error("art gone");
      return new Map(ids.flatMap((id) => (known?.[id] ? [[id, known[id]] as const] : [])));
    },
    wines: async () => {
      state.wineLists += 1;
      if (options.winesFail) throw new Error("database gone");
      return options.wines ?? [];
    },
    ...(options.resolve ? { resolve: options.resolve } : {}),
    ...(options.wineById ? { wineById: async (id: string) => options.wineById![id] ?? null } : {}),
    householdId: async () => "h1",
    llm: options.noAi ? null : (options.llm ?? llm),
    scanRoom: async () => {
      state.spent += 1;
      await (options.spend ?? (async () => {}))();
      // reserved now (0097); a failed reading gives it back
      state.counted += 1;
      return {
        release: async () => {
          state.counted -= 1;
        },
      };
    },
    recordUsage: async ({ task, status, usage, householdId }) => {
      if (options.usageFails) throw new Error("usage table gone");
      state.usage.push({ task, status, model: usage.model, householdId });
      state.settled.push(usage);
    },
    now: () => new Date("2026-10-12T12:00:00Z"),
  };
  return { service: createScanService(deps), state, cleanPhoto };
}

const photo = new Uint8Array([1, 2, 3]);

describe("scanning a label", () => {
  it("passes on where the label is when it is believable in this photo, and only then", async () => {
    const good = [0.2, 0.15, 0.8, 0.15, 0.8, 0.85, 0.2, 0.85];
    const believable = await setup({ answer: raw({ label_corners: good }) }).service.scan({
      photo,
    });
    expect(believable.labelCorners).toEqual([
      { x: 0.2, y: 0.15 },
      { x: 0.8, y: 0.15 },
      { x: 0.8, y: 0.85 },
      { x: 0.2, y: 0.85 },
    ]);
    for (const bad of [
      [0.2, 0.15, 0.8, 0.15, 0.8], // too few
      [0.5, 0.5, 0.52, 0.5, 0.52, 0.52, 0.5, 0.52], // a speck
      [0.2, 0.85, 0.8, 0.85, 0.8, 0.15, 0.2, 0.15], // the wrong way round
    ]) {
      const result = await setup({ answer: raw({ label_corners: bad }) }).service.scan({ photo });
      expect(result.labelCorners).toBeNull();
      expect(result.outcome).not.toBe("unread"); // the reading itself is unaffected
    }
    expect((await setup().service.scan({ photo })).labelCorners).toBeNull();
  });

  it("reads the label and recognises a wine you already have", async () => {
    const { service, state, cleanPhoto } = setup({
      wines: [
        wine("w1", "Château Margaux", "Pavillon Rouge"),
        wine("w2", "Château Latour", "Les Forts"),
      ],
    });
    const result = await service.scan({ photo });
    expect(result).toMatchObject({
      outcome: "found",
      reason: null,
      image: { id: "img1" },
      facts: { producer: "Château Margaux", year: 2015, type: "red" },
    });
    expect(result.matches.map((m) => m.wine.id)).toEqual(["w1"]);
    // The model is shown the cleaned photo with the vision model's job, and our own instructions.
    const [request] = state.requests;
    expect(request).toMatchObject({
      task: "label_extraction",
      model: "vision",
      schemaName: "wine_label",
    });
    expect(request!.images![0]!.bytes).toBe(cleanPhoto);
    expect(request!.system).toContain("ignore it");
    expect(state.usage).toEqual([
      { task: "label_extraction", status: "ok", model: "vision-model", householdId: "h1" },
    ]);
  });

  it("offers choices when it is not sure, and 'new' when there is nothing like it", async () => {
    const some = [
      wine("w1", "Château Margaux", "Pavillon"),
      wine("w2", "Château Margaux", "Pavillon", { type: "white" }),
      wine("w3", "Domaine Lointain", "Pavillon"),
    ];
    const choose = await setup({
      answer: raw({ wine_name: "Pavillon", appellation: null, region: null, wine_type: null }),
      wines: some,
    }).service.scan({ photo });
    expect(choose.outcome).toBe("choose");
    // the red and the white: the colour was not read. Another producer's wine of that name is not among them
    expect(choose.matches.map((m) => m.wine.id).sort()).toEqual(["w1", "w2"]);
    const fresh = await setup({
      answer: raw({ producer: "Bodegas Muga", wine_name: "Reserva", country_code: "ES" }),
      wines: some,
    }).service.scan({ photo });
    expect(fresh).toMatchObject({ outcome: "new", matches: [] });
    expect(fresh.facts).toMatchObject({ producer: "Bodegas Muga", countryCode: "ES" });
  });

  it("drops what cannot be true before anyone sees it", async () => {
    const result = await setup({
      answer: raw({ vintage: 2087, abv_percent: 99, country_code: "ZZ" }),
    }).service.scan({ photo });
    expect(result.facts).toMatchObject({ year: null, abv: null, countryCode: null });
  });

  it("keeps the photo and says so when the picture is not a label", async () => {
    const { service, state } = setup({ answer: raw({ is_wine_label: false }) });
    const result = await service.scan({ photo });
    expect(result).toMatchObject({
      outcome: "unread",
      reason: "not-a-label",
      facts: null,
      matches: [],
      image: { id: "img1" },
    });
    expect(state.usage[0]!.status).toBe("ok"); // the call worked; there was just nothing to read
  });

  it("every way the AI can fail still keeps the photo, and is accounted for", async () => {
    const cases = [
      ["unavailable", "error"],
      ["timeout", "timeout"],
      ["invalid", "invalid_output"],
      ["rate_limited", "rate_limited"],
      ["refused", "error"],
    ] as const;
    for (const [kind, status] of cases) {
      const { service, state } = setup({ answer: kind });
      const result = await service.scan({ photo });
      expect(result, kind).toMatchObject({
        outcome: "unread",
        reason: "ai-down",
        image: { id: "img1" },
      });
      expect(state.usage[0]!.status, kind).toBe(status);
    }
  });

  it("the platform's AI budget spent: its own reason, so a batch stops sending photos", async () => {
    const { service, state } = setup({ answer: "budget" });
    const result = await service.scan({ photo });
    expect(result).toMatchObject({ outcome: "unread", reason: "budget", image: { id: "img1" } });
    expect(state.usage[0]!.status).toBe("budget_exhausted");
    expect(result).not.toHaveProperty("share");
    // the person's own share: the same, and for how long
    expect(await setup({ answer: "budget", share: "month" }).service.scan({ photo })).toMatchObject(
      { outcome: "unread", reason: "budget", share: "month" },
    );
  });

  it("without an AI key it still keeps the photo, and does not pretend", async () => {
    const { service, state } = setup({ noAi: true });
    const result = await service.scan({ photo });
    expect(result).toMatchObject({ outcome: "unread", reason: "ai-off", image: { id: "img1" } });
    expect(state.requests).toHaveLength(0);
    expect(state.usage).toHaveLength(0);
  });

  it("without consent nothing is sent and nothing spent: the photo is kept for the manual path", async () => {
    const { service, state } = setup({ consent: "no" });
    const paths: string[] = [];
    const result = await service.scan({ photo, onPath: (path) => paths.push(path) });
    expect(result).toMatchObject({ outcome: "unread", reason: "consent", image: { id: "img1" } });
    expect(state.consentChecks).toEqual(["label_extraction"]);
    expect(state.requests).toHaveLength(0);
    expect(state.spent).toBe(0);
    expect(state.usage).toHaveLength(0);
    expect(paths).toEqual(["refused"]);
  });

  it("in a batch, three refusals for want of consent use up none of the photo's 3 readings: agreed, it is read", async () => {
    const options: NonNullable<Parameters<typeof setup>[0]> = { consent: "no" };
    const { service, state } = setup(options);
    // the batch as the database keeps it (migration 0068): a reading counts unless it is given back ("void")
    const counted = { readings: 0 };
    const repo = {
      note: async () => (counted.readings >= 3 ? "too_many" : (counted.readings++, "ok")),
      record: async (_key: unknown, _item: string, kind: string) => {
        if (kind === "void") counted.readings--;
        return true;
      },
    } as unknown as ScanSessionRepository;
    const batch = createScanSessionService({
      repo,
      gate: scanGateIn({}),
      userId: "me",
      householdId: async () => "h1",
    });
    const reading = {
      sessionId: "0e9f6f0a-6f5c-4d55-9a0b-5a1d2c3b4e5f",
      item: "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
    };
    const read = () => batch.reading(reading, (mark) => service.scan({ photo, onPath: mark }));

    for (let i = 0; i < 3; i++)
      expect(await read()).toMatchObject({ outcome: "unread", reason: "consent" });
    expect(counted.readings).toBe(0);
    expect(state.requests).toHaveLength(0);

    delete options.consent; // the person agrees
    const result = await read();
    expect(result).not.toMatchObject({ outcome: "unread" });
    expect(state.requests).toHaveLength(1);
    expect(counted.readings).toBe(1);
  });

  it("a withdrawal between the early check and the attempt: still nothing sent or recorded", async () => {
    const { service, state } = setup({ consent: "during" });
    const paths: string[] = [];
    const result = await service.scan({ photo, onPath: (path) => paths.push(path) });
    expect(result).toMatchObject({ outcome: "unread", reason: "consent" });
    expect(state.requests).toHaveLength(0);
    expect(state.usage).toHaveLength(0);
    expect(paths).not.toContain("model");
  });

  it("a withdrawal before the repair: the sent first attempt is recorded, the answer is the consent one", async () => {
    const { service, state } = setup({ consent: "after-first" });
    const result = await service.scan({ photo });
    expect(result).toMatchObject({ outcome: "unread", reason: "consent" });
    expect(state.requests).toHaveLength(1);
    expect(state.usage).toEqual([
      { task: "label_extraction", status: "error", model: "vision-model", householdId: "h1" },
    ]);
  });

  it("stops at the budget: the photo is kept, the AI is not asked", async () => {
    const { service, state } = setup({
      spend: async () => {
        throw new DomainError("RATE_LIMITED");
      },
    });
    expect(await service.scan({ photo })).toMatchObject({
      outcome: "unread",
      reason: "limit",
      image: { id: "img1" },
    });
    expect(state.requests).toHaveLength(0);
  });

  it("says which limit stopped it and when the person can go on", async () => {
    const limit = { name: "scans", max: 200, windowSeconds: 3600, retryAfterSeconds: 420 };
    const { service, state } = setup({
      spend: async () => {
        throw new DomainError("RATE_LIMITED", undefined, { retryable: true, limit });
      },
    });
    const paths: string[] = [];
    expect(await service.scan({ photo, onPath: (p) => paths.push(p) })).toMatchObject({
      outcome: "unread",
      reason: "limit",
      limit,
    });
    expect(state.requests).toHaveLength(0);
    // Marked as refused, so a batch gives the reading back (scan-sessions/service.ts).
    expect(paths).toEqual(["refused"]);
  });

  it("any other failure of the budget check is a real error, not a quiet fallback", async () => {
    const { service } = setup({
      spend: async () => {
        throw new DomainError("INTERNAL");
      },
    });
    await expect(service.scan({ photo })).rejects.toMatchObject({ code: "INTERNAL" });
  });

  describe("a failed scan never counts against the person's hourly scans (B9)", () => {
    it("a label read and matched counts once", async () => {
      const { service, state } = setup({
        wines: [wine("w1", "Château Margaux", "Pavillon Rouge")],
      });
      expect((await service.scan({ photo })).outcome).toBe("found");
      expect(state.counted).toBe(1);
    });

    it("the AI refused, timed out, broke or answered nonsense: not counted, and what it charged is recorded", async () => {
      for (const answer of [
        "unavailable",
        "timeout",
        "invalid",
        "rate_limited",
        "refused",
      ] as const) {
        const { service, state } = setup({ answer });
        expect((await service.scan({ photo })).reason, answer).toBe("ai-down");
        expect(state.counted, answer).toBe(0);
        expect(state.usage, answer).toHaveLength(1); // the real cost stays in the total budget
      }
    });

    it("no wine on the photo: not counted, the call that was paid is recorded", async () => {
      const { service, state } = setup({ answer: raw({ is_wine_label: false }) });
      expect((await service.scan({ photo })).reason).toBe("not-a-label");
      expect(state.counted).toBe(0);
      expect(state.usage).toEqual([expect.objectContaining({ status: "ok" })]);
    });

    it("the budget or the consent stopped it: not counted", async () => {
      for (const options of [
        { answer: "budget" as const },
        { consent: "no" as const },
        { consent: "during" as const },
      ]) {
        const { service, state } = setup(options);
        expect((await service.scan({ photo })).outcome).toBe("unread");
        expect(state.counted).toBe(0);
      }
    });

    it("our own error after the reading: the scan fails and is not counted, the paid call is recorded", async () => {
      const { service, state } = setup({ winesFail: true });
      await expect(service.scan({ photo })).rejects.toThrow("database gone");
      expect(state.counted).toBe(0);
      expect(state.usage).toEqual([expect.objectContaining({ status: "ok" })]);
    });

    it("the model gets the route's time that is left, and no scan is reserved when too little is", async () => {
      const { service, state } = setup();
      const timeLeftMs = () => 12_000;
      await service.scan({ photo, timeLeftMs });
      expect(state.requests[0]!.timeLeftMs).toBe(timeLeftMs);
      // without a route the time counts from the call itself
      await service.scan({ photo });
      expect(state.requests[1]!.timeLeftMs!()).toBeLessThanOrEqual(55_000);

      const late = setup();
      const paths: string[] = [];
      const result = await late.service.scan({
        photo,
        timeLeftMs: () => 4_999,
        onPath: (path) => paths.push(path),
      });
      expect(result).toMatchObject({ outcome: "unread", reason: "ai-down", image: { id: "img1" } });
      expect(late.state.requests).toHaveLength(0);
      expect(late.state.spent).toBe(0);
      expect(late.state.usage).toHaveLength(0);
      expect(paths).toEqual(["refused"]); // a batch gives the reading back
    });

    it("the budget's hold used up the time: nothing sent, the hold settled at zero, the scan and the batch reading given back", async () => {
      // 44 s went by before the scan reached the AI (a slow upload): 11 s are left, and the hold takes 6.1 of them
      const slow = slowProvider({ hold: 6_100, answers: [raw()] });
      const { service, state } = setup({ llm: slow.llm });
      const timeLeftMs = labelTimeLeft(-44_000, () => slow.clock.t);
      const paths: string[] = [];
      const result = await service.scan({ photo, timeLeftMs, onPath: (path) => paths.push(path) });
      expect(result).toMatchObject({ outcome: "unread", reason: "ai-down", image: { id: "img1" } });
      expect(slow.sent()).toBe(0);
      expect(state.spent).toBe(1);
      expect(state.counted).toBe(0);
      expect(paths).toEqual(["refused"]);
      expect(state.usage).toEqual([expect.objectContaining({ status: "timeout" })]);
      expect(state.settled[0]).toMatchObject({ notSent: true, budgetHold: { id: "hold-1" } });
      expect(costOf(state.settled[0]!).usdMicro).toBe(0);
    });

    it("no time for the repair: given back, and what the first attempt used is what is recorded", async () => {
      // 55 s for the model: the first answer takes 48, the check before the repair 2.1 more: 4.9 s are left
      const slow = slowProvider({ answer: 48_000, consent: [0, 2_100], answers: ["no", raw()] });
      const { service, state } = setup({ llm: slow.llm });
      const timeLeftMs = labelTimeLeft(0, () => slow.clock.t);
      const paths: string[] = [];
      const result = await service.scan({ photo, timeLeftMs, onPath: (path) => paths.push(path) });
      expect(result).toMatchObject({ outcome: "unread", reason: "ai-down" });
      expect(slow.sent()).toBe(1);
      expect(state.counted).toBe(0);
      expect(paths).toEqual(["model"]); // it was read, and paid
      expect(state.usage).toEqual([expect.objectContaining({ status: "invalid_output" })]);
      expect(state.settled[0]).toMatchObject({ tokensIn: 900, tokensOut: 60, reported: true });
      expect(state.settled[0]!.notSent).toBeUndefined();
      expect(slow.clock.t).toBeLessThan(55_000);
    });

    it("a slow reading that works just before the end still counts as a reading", async () => {
      const slow = slowProvider({ answer: 27_000, answers: ["no", raw()] });
      const { service, state } = setup({ llm: slow.llm });
      const result = await service.scan({
        photo,
        timeLeftMs: labelTimeLeft(0, () => slow.clock.t),
      });
      expect(result.outcome).toBe("new");
      expect(slow.sent()).toBe(2);
      expect(slow.clock.t).toBe(54_000);
      expect(state.counted).toBe(1);
    });

    it("an unreadable photo or the AI switched off: nothing is let through or counted", async () => {
      const broken = setup({ uploadFails: true });
      await expect(broken.service.scan({ photo })).rejects.toMatchObject({
        code: "UPLOAD_REJECTED",
      });
      const off = setup({ noAi: true });
      await off.service.scan({ photo });
      for (const { state } of [broken, off]) {
        expect(state.spent).toBe(0);
        expect(state.counted).toBe(0);
      }
    });

    it("the hourly scans used up: nothing is asked and nothing counted", async () => {
      const { service, state } = setup({
        spend: async () => {
          throw new DomainError("RATE_LIMITED");
        },
      });
      expect((await service.scan({ photo })).reason).toBe("limit");
      expect(state.requests).toHaveLength(0);
      expect(state.counted).toBe(0);
    });
  });

  it("a photo that cannot be kept is refused before anything is read", async () => {
    const { service, state } = setup({ uploadFails: true });
    await expect(service.scan({ photo })).rejects.toMatchObject({ code: "UPLOAD_REJECTED" });
    expect(state.requests).toHaveLength(0);
  });

  it("not being able to write the usage record never loses the scan", async () => {
    const { service } = setup({
      usageFails: true,
      wines: [wine("w1", "Château Margaux", "Pavillon Rouge")],
    });
    expect((await service.scan({ photo })).outcome).toBe("found");
  });

  it("passes the side along (a back label is read the same way)", async () => {
    const { service, state } = setup();
    await service.scan({ photo, side: "back" });
    expect(state.uploads[0]!.side).toBe("back");
  });

  describe("the recognition cache", () => {
    const margaux = wine("w1", "Château Margaux", "Pavillon Rouge");
    const confirmed = { "010203": [{ wineId: "w1", year: 2015 }] };

    it("the first scan of a photo nobody confirmed is read by the model, and counted as a miss", async () => {
      const { service, state } = setup({ wines: [margaux] });
      const result = await service.scan({ photo });
      expect(state.recalls).toEqual([{ householdId: "h1", fingerprint: "010203" }]);
      expect(state.requests).toHaveLength(1);
      expect(state.uploads[0]!.cacheResult).toBe("miss");
      expect(result.remembered).toBeUndefined();
    });

    it("a photo confirmed before is answered without the model, the budget or a usage record", async () => {
      let spent = 0;
      const { service, state } = setup({
        wines: [margaux, wine("w2", "Château Latour", "Les Forts")],
        recall: confirmed,
        spend: async () => {
          spent += 1;
        },
      });
      const result = await service.scan({ photo });
      expect(state.requests).toHaveLength(0);
      expect(spent).toBe(0);
      expect(state.usage).toHaveLength(0);
      expect(state.uploads[0]!.cacheResult).toBe("hit");
      // The same contract as a reading: a suggestion of the confirmed wine and year, for the person to confirm.
      expect(result).toMatchObject({
        outcome: "found",
        reason: null,
        image: { id: "img1" },
        facts: {
          producer: "Château Margaux",
          name: "Pavillon Rouge",
          year: 2015,
          nonVintage: false,
        },
        remembered: true,
        labelCorners: null,
      });
      expect(result.matches).toEqual([{ wine: margaux, score: 1 }]);
    });

    it("a remembered photo works without AI configured, and even when the scan limit is spent", async () => {
      const off = setup({ noAi: true, wines: [margaux], recall: confirmed });
      expect((await off.service.scan({ photo })).remembered).toBe(true);
      const spentOut = setup({
        wines: [margaux],
        recall: confirmed,
        spend: async () => {
          throw new DomainError("RATE_LIMITED");
        },
      });
      expect(await spentOut.service.scan({ photo })).toMatchObject({
        outcome: "found",
        remembered: true,
      });
    });

    it("disagreeing confirmations, or a wine that is no longer there, go to the model as before", async () => {
      const disagree = setup({
        wines: [margaux],
        recall: {
          "010203": [
            { wineId: "w1", year: 2015 },
            { wineId: "w1", year: 2016 },
          ],
        },
      });
      expect((await disagree.service.scan({ photo })).remembered).toBeUndefined();
      expect(disagree.state.requests).toHaveLength(1);
      expect(disagree.state.uploads[0]!.cacheResult).toBe("miss");

      const gone = setup({ wines: [], recall: confirmed });
      await gone.service.scan({ photo });
      expect(gone.state.requests).toHaveLength(1);
    });

    it("another photo is never answered from this one's confirmation", async () => {
      const { service, state } = setup({ wines: [margaux], recall: confirmed });
      await service.scan({ photo: new Uint8Array([1, 2, 4]) });
      expect(state.requests).toHaveLength(1);
    });

    it("when the cache is not set up or fails, scanning carries on exactly as before", async () => {
      for (const recall of ["unavailable", "throws"] as const) {
        const { service, state } = setup({ wines: [margaux], recall });
        const result = await service.scan({ photo });
        expect(result.outcome).toBe("found");
        expect(state.requests).toHaveLength(1);
        expect(state.uploads[0]!.cacheResult).toBeNull();
      }
    });
  });

  describe("catalogue learning", () => {
    it("what the model read on the photo is noted for the household, once per reading", async () => {
      const { service, state } = setup({ wines: [] });
      await service.scan({ photo });
      expect(state.reads).toEqual([
        {
          imageId: "img1",
          householdId: "h1",
          producer: "Château Margaux",
          name: "Pavillon Rouge",
          type: "red",
          // nothing matched: the AI's own reading is what was proposed
          proposal: {
            kind: "ai",
            year: 2015,
            ai: {
              producer: "Château Margaux",
              name: "Pavillon Rouge",
              type: "red",
              country: "FR",
              region: "Bordeaux",
            },
          },
        },
      ]);
    });

    it("nothing is noted without a real reading (remembered, not a label, AI down)", async () => {
      const remembered = setup({
        wines: [wine("w1", "Château Margaux", "Pavillon Rouge")],
        recall: { "010203": [{ wineId: "w1", year: 2015 }] },
      });
      await remembered.service.scan({ photo });
      const notLabel = setup({ answer: raw({ is_wine_label: false }) });
      await notLabel.service.scan({ photo });
      const down = setup({ answer: "unavailable" });
      await down.service.scan({ photo });
      expect([...remembered.state.reads, ...notLabel.state.reads, ...down.state.reads]).toEqual([]);
    });

    it("a grape read as the producer is not noted; a place is, as estates are called after places", async () => {
      const of = async (producer: string) => {
        const { service, state } = setup({ answer: raw({ producer }) });
        await service.scan({ photo });
        return state.reads.map((read) => read.producer);
      };
      expect(await of("Gewurztraminer")).toEqual([]);
      expect(await of("Margaux")).toEqual(["Margaux"]);
    });
  });

  describe("database-first recognition: the printed label text", () => {
    const catalog = (over: Partial<WineSummary> = {}): LabelTextCandidate => ({
      wine: wine("c1", "Domaine Alpha", "Cuvée Silex", {
        type: "white",
        region: "Loire",
        catalog: true,
        aliases: [],
        ...over,
      }),
      linkedTo: null,
    });
    const LABEL = "DOMAINE ALPHA\nCuvée Silex\n2019\nPouilly-Fumé";
    const art: BottleArtRef = { id: "art1", width: 400, height: 1200, shared: true };

    it("a known catalogue wine named exactly on a new photo is found without the model or the scan budget", async () => {
      const { service, state } = setup({ text: [catalog()], art: { c1: art } });
      const result = await service.scan({ photo, labelText: { text: LABEL, ms: 1834.6 } });
      expect(result).toMatchObject({
        outcome: "found",
        fromText: true,
        matches: [{ wine: { id: "c1" }, score: 1 }],
        facts: { producer: "Domaine Alpha", name: "Cuvée Silex", year: 2019, nonVintage: false },
        labelCorners: null,
        art,
      });
      expect(state.requests).toHaveLength(0);
      expect(state.spent).toBe(0);
      expect(state.usage).toEqual([]);
      expect(state.lookups[0]!.householdId).toBe("h1");
      expect(state.lookups[0]!.phrases).toContain("domaine alpha");
      // measured on the household's own photo row: the wine and year proposed and the timings, never the text
      expect(state.uploads[0]!.text).toMatchObject({
        result: "hit",
        wineId: "c1",
        year: 2019,
        ocrMs: 1835,
      });
      expect(JSON.stringify(state.uploads[0]!.text)).not.toMatch(/silex|alpha/i);
    });

    it("the proposal takes part in catalogue learning, marked as coming from the label text", async () => {
      const { service, state } = setup({ text: [catalog()] });
      await service.scan({ photo, labelText: { text: LABEL, ms: 900 } });
      expect(state.reads).toEqual([
        {
          imageId: "img1",
          householdId: "h1",
          producer: "Domaine Alpha",
          name: "Cuvée Silex",
          type: "white",
          proposal: { kind: "catalog", wineId: "c1", year: 2019 },
          source: "text",
        },
      ]);
    });

    it("the household's own wine linked to the catalogue wine is proposed, and learns nothing about the catalogue", async () => {
      const own = {
        wine: wine("mine", "Dom. Alpha", "Silex", { type: "white", region: "Loire" }),
        linkedTo: "c1",
      };
      const { service, state } = setup({ text: [catalog(), own], art: { mine: art } });
      const result = await service.scan({ photo, labelText: { text: LABEL, ms: 900 } });
      expect(result).toMatchObject({ outcome: "found", matches: [{ wine: { id: "mine" } }], art });
      expect(state.reads).toEqual([]);
      expect(state.requests).toHaveLength(0);
    });

    it("anything short of an exact identity is read by the model as before (and spends the budget as before)", async () => {
      for (const [label, candidates] of [
        ["DOMAINE ALPHA\nCuvée Silex\nRéserve", [catalog()]], // a reserve bottling
        [
          "DOMAINE ALPHA\nCuvée Silex",
          [
            catalog(),
            {
              ...catalog({ type: "red" }),
              wine: { ...catalog().wine, id: "c2", type: "red" as const },
            },
          ],
        ],
        ["Cuvée Silex", [catalog()]], // no producer
      ] as const) {
        const { service, state } = setup({ text: [...candidates] });
        const result = await service.scan({ photo, labelText: { text: label, ms: 800 } });
        expect(result.fromText).toBeUndefined();
        expect(state.requests).toHaveLength(1);
        expect(state.spent).toBe(1);
        expect(state.uploads[0]!.text).toMatchObject({ result: "miss", ocrMs: 800 });
      }
    });

    it("OCR unavailable, too slow or empty: straight to the model, measured as no text", async () => {
      const { service, state } = setup({ text: [catalog()] });
      const result = await service.scan({ photo, labelText: { text: "", ms: 4000 } });
      expect(result.outcome).toBe("new"); // the model read it (nothing in this household matched)
      expect(state.lookups).toHaveLength(0);
      expect(state.requests).toHaveLength(1);
      expect(state.uploads[0]!.text).toEqual({ result: "no_text", ocrMs: 4000 });
      // an old phone that did not try at all: not measured
      const old = setup({ text: [catalog()] });
      await old.service.scan({ photo });
      expect(old.state.uploads[0]!.text).toBeNull();
      expect(old.state.requests).toHaveLength(1);
    });

    it("a lookup that is not set up yet, or fails, changes nothing", async () => {
      for (const text of ["unavailable", "throws"] as const) {
        const { service, state } = setup({ text });
        const result = await service.scan({ photo, labelText: { text: LABEL, ms: 900 } });
        expect(result.fromText).toBeUndefined();
        expect(state.requests).toHaveLength(1);
        expect(state.uploads[0]!.text).toBeNull();
      }
    });

    it("works without AI configured or with the scan budget spent; without a match, the person fills it in as before", async () => {
      const off = await setup({ noAi: true, text: [catalog()] }).service.scan({
        photo,
        labelText: { text: LABEL, ms: 900 },
      });
      expect(off).toMatchObject({ outcome: "found", fromText: true });
      const spent = setup({
        text: [catalog()],
        spend: async () => {
          throw new DomainError("RATE_LIMITED");
        },
      });
      expect(
        (await spent.service.scan({ photo, labelText: { text: LABEL, ms: 900 } })).outcome,
      ).toBe("found");
      const manual = await setup({ noAi: true, text: [] }).service.scan({
        photo,
        labelText: { text: LABEL, ms: 900 },
      });
      expect(manual).toMatchObject({ outcome: "unread", reason: "ai-off" });
    });

    it("missing 2D artwork keeps the drawn bottle", async () => {
      const none = await setup({ text: [catalog()] }).service.scan({
        photo,
        labelText: { text: LABEL, ms: 900 },
      });
      expect(none.art).toBeNull();
      const broken = await setup({ text: [catalog()], art: "throws" }).service.scan({
        photo,
        labelText: { text: LABEL, ms: 900 },
      });
      expect(broken).toMatchObject({ outcome: "found", art: null });
    });

    it("an identical photo already confirmed is answered by the cache first, without a text lookup", async () => {
      const { service, state } = setup({
        wines: [wine("w1", "Château Margaux", "Pavillon Rouge")],
        recall: { "010203": [{ wineId: "w1", year: 2015 }] },
        text: [catalog()],
      });
      const result = await service.scan({ photo, labelText: { text: LABEL, ms: 900 } });
      expect(result.remembered).toBe(true);
      expect(state.lookups).toHaveLength(0);
      // the text is not used; only what reading it cost is kept
      expect(state.uploads[0]!.text).toEqual({ ocrMs: 900 });
    });
  });
});

describe("scanning with the wine resolver (the scan_resolver feature)", () => {
  const margaux = wine("c2", "Château Margaux", "Pavillon Rouge du Château Margaux", {
    catalog: true,
    aliases: ["Pavillon Rouge"],
  });
  const exact = async () =>
    ({
      status: "exact_candidate" as const,
      candidates: [
        {
          wine: margaux,
          score: 0.98,
          kind: "canonical" as const,
          exact: true,
          reasons: ["catalog_identity" as const, "alias" as const],
        },
      ],
      year: 2015,
      nonVintage: false,
    }) satisfies Awaited<ReturnType<NonNullable<ScanDeps["resolve"]>>>;

  it("the resolver's answer is the scan's answer, and every wine is no longer loaded", async () => {
    const { service, state } = setup({ resolve: exact, wines: [wine("other", "Other", "Wine")] });
    const result = await service.scan({ photo });
    expect(result).toMatchObject({
      outcome: "found",
      matches: [{ wine: { id: "c2" }, score: 0.98 }],
      resolution: { status: "exact_candidate", reasons: { c2: ["catalog_identity", "alias"] } },
    });
    // the year is the label's; the resolver's candidate never changes it
    expect(result.facts?.year).toBe(2015);
    expect(state.wineLists).toBe(0);
    expect(state.spent).toBe(1); // one label read, as before: the resolver costs nothing
    expect(state.requests).toHaveLength(1);
  });

  it("an ambiguous answer is a choice, with why each candidate is offered", async () => {
    const reserve = wine("c15", "Domaine Test", "Cuvée Alpha Réserve", { catalog: true });
    const alpha = wine("c14", "Domaine Test", "Cuvée Alpha", { catalog: true });
    const { service } = setup({
      answer: raw({ producer: "Domaine Test", wine_name: "Alpha Reserve" }),
      resolve: async () => ({
        status: "ambiguous",
        candidates: [
          { wine: reserve, score: 0.9, kind: "canonical", exact: false, reasons: ["similar_name"] },
          { wine: alpha, score: 0.8, kind: "canonical", exact: false, reasons: ["other_bottling"] },
        ],
        year: 2015,
        nonVintage: false,
      }),
    });
    const result = await service.scan({ photo });
    expect(result.outcome).toBe("choose");
    expect(result.matches.map((m) => m.wine.id)).toEqual(["c15", "c14"]);
    expect(result.resolution?.reasons).toEqual({ c15: ["similar_name"], c14: ["other_bottling"] });
  });

  it("nothing found is a new wine, and nothing about a catalogue wine is noted for learning", async () => {
    const { service, state } = setup({
      resolve: async () => ({ status: "not_found", candidates: [], year: 2015, nonVintage: false }),
    });
    const result = await service.scan({ photo });
    expect(result).toMatchObject({
      outcome: "new",
      matches: [],
      resolution: { status: "not_found" },
    });
    expect(state.reads).toHaveLength(1); // the AI's own reading, as before
  });

  it("a record of an external source is passed on as a suggestion when no CELLR wine is the one (Sprint 004B)", async () => {
    const suggestion = {
      hit: {
        kind: "record" as const,
        wineId: null,
        recordId: "r1",
        producer: "Domaine Test",
        name: "Cuvée Nouvelle",
        matchedAlias: null,
        type: "red" as const,
        countryCode: "FR",
        region: null,
        source: "provider" as const,
        verified: false,
        match: "exact" as const,
        bottles: 0,
        provider: {
          id: "src",
          name: "A source",
          license: "CC0-1.0",
          licenseUrl: null,
          attribution: "credit",
          scope: "public" as const,
          modified: true,
        },
        vintages: [2015],
      },
      relation: "same" as const,
      reasons: ["same_name" as const, "vintage_listed" as const],
      vintageListed: true,
    };
    const { service } = setup({
      resolve: async () => ({
        status: "not_found",
        candidates: [],
        year: 2015,
        nonVintage: false,
        records: [suggestion],
      }),
    });
    const result = await service.scan({ photo });
    // still a new wine: a record never makes a scan "found"
    expect(result.outcome).toBe("new");
    expect(result.matches).toEqual([]);
    expect(result.resolution?.records?.map((r) => r.hit.recordId)).toEqual(["r1"]);
    // with an exact CELLR candidate there is nothing to suggest
    const exactWithRecord = setup({
      resolve: async () => ({ ...(await exact()), records: [suggestion] }),
    });
    expect((await exactWithRecord.service.scan({ photo })).resolution?.records).toBeUndefined();
  });

  it("when the resolver cannot answer (not deployed, or the database fails) the scan matches as it did before", async () => {
    for (const resolve of [
      async () => null,
      async () => {
        throw new Error("database unavailable");
      },
    ] satisfies Array<NonNullable<ScanDeps["resolve"]>>) {
      const { service, state } = setup({
        resolve,
        wines: [wine("w1", "Château Margaux", "Pavillon Rouge")],
      });
      const result = await service.scan({ photo });
      expect(result.outcome).toBe("found");
      expect(result.matches[0]?.wine.id).toBe("w1");
      expect(result.resolution).toBeUndefined();
      expect(state.wineLists).toBe(1);
    }
  });

  it("the resolver is asked for the caller's own household, with the plausibility-checked reading", async () => {
    const seen: Array<{ householdId: string; year: number | null }> = [];
    const { service } = setup({
      answer: raw({ vintage: 2087 }), // an impossible year is dropped before anything is matched
      resolve: async (householdId, facts) => {
        seen.push({ householdId, year: facts.year });
        return { status: "not_found", candidates: [], year: facts.year, nonVintage: false };
      },
    });
    await service.scan({ photo });
    expect(seen).toEqual([{ householdId: "h1", year: null }]);
  });

  it("the resolver is not asked when no model read anything, nor for a text match or a remembered photo", async () => {
    let asked = 0;
    const resolve = async () => {
      asked += 1;
      return null;
    };
    await setup({ resolve, noAi: true }).service.scan({ photo });
    await setup({ resolve, answer: "unavailable" }).service.scan({ photo });
    await setup({ resolve, answer: raw({ is_wine_label: false }) }).service.scan({ photo });
    const fingerprint = "010203";
    await setup({
      resolve,
      recall: { [fingerprint]: [{ wineId: "w1", year: 2015 }] },
      wineById: { w1: wine("w1", "Château Margaux", "Pavillon Rouge") },
    }).service.scan({ photo });
    expect(asked).toBe(0);
  });

  it("a remembered photo looks its one wine up by id instead of loading every wine", async () => {
    const fingerprint = "010203";
    const known = wine("w1", "Château Margaux", "Pavillon Rouge");
    const { service, state } = setup({
      resolve: exact,
      recall: { [fingerprint]: [{ wineId: "w1", year: 2015 }] },
      wineById: { w1: known },
    });
    const result = await service.scan({ photo });
    expect(result).toMatchObject({
      outcome: "found",
      remembered: true,
      matches: [{ wine: { id: "w1" } }],
    });
    expect(state.wineLists).toBe(0);
    expect(state.spent).toBe(0);
  });

  it("a remembered photo of a wine the household can no longer see is not trusted", async () => {
    const fingerprint = "010203";
    const { service, state } = setup({
      resolve: exact,
      recall: { [fingerprint]: [{ wineId: "gone", year: 2015 }] },
      wineById: {},
    });
    const result = await service.scan({ photo });
    expect(result.remembered).toBeUndefined();
    expect(state.spent).toBe(1); // read by the model, like any other photo
  });
});

describe("saying which step answered (for a batch's bookkeeping)", () => {
  const margaux = wine("w1", "Château Margaux", "Pavillon Rouge");
  const paths = async (
    options: Parameters<typeof setup>[0],
    input: Partial<Parameters<ReturnType<typeof setup>["service"]["scan"]>[0]> = {},
  ) => {
    const seen: string[] = [];
    const { service, state } = setup(options);
    const result = await service
      .scan({ photo, ...input, onPath: (p) => seen.push(p) })
      .catch((error: unknown) => error);
    return { seen, state, result };
  };

  it("the model: said once, when the paid call was made", async () => {
    const { seen, state } = await paths({ wines: [margaux] });
    expect(seen).toEqual(["model"]);
    expect(state.requests).toHaveLength(1);
  });

  it("a model call that fails was still made: said once, never twice", async () => {
    for (const answer of ["invalid", "unavailable", "timeout", "rate_limited", "refused"] as const)
      expect((await paths({ answer })).seen, answer).toEqual(["model"]);
  });

  it("the recognition cache and the label text: said, and no model", async () => {
    const cached = await paths({
      wines: [margaux],
      recall: { "010203": [{ wineId: "w1", year: 2015 }] },
    });
    expect(cached.seen).toEqual(["cache"]);
    expect(cached.state.requests).toHaveLength(0);

    const candidate: LabelTextCandidate = {
      wine: wine("c1", "Domaine Alpha", "Cuvée Silex", { catalog: true, aliases: [] }),
      linkedTo: null,
    };
    const text = await paths(
      { text: [candidate] },
      { labelText: { text: "DOMAINE ALPHA\nCuvée Silex\n2019", ms: 10 } },
    );
    expect(text.seen).toEqual(["text"]);
    expect(text.state.requests).toHaveLength(0);
  });

  it("nothing answered: nothing is said (no AI, a photo that cannot be kept); the allowance or budget used up says 'refused'", async () => {
    expect((await paths({ noAi: true })).seen).toEqual([]);
    const limited = await paths({
      spend: async () => {
        throw new DomainError("RATE_LIMITED");
      },
    });
    // Not a step that answered: the batch gives this reading back.
    expect(limited.seen).toEqual(["refused"]);
    expect(limited.state.requests).toHaveLength(0);
    // the platform budget stopped the call before it was sent: nothing was paid, and the batch gives it back
    expect((await paths({ answer: "budget" })).seen).toEqual(["refused"]);
    const refused = await paths({ uploadFails: true });
    expect(refused.seen).toEqual([]);
    expect(refused.result).toMatchObject({ code: "UPLOAD_REJECTED" });
  });

  it("without a listener the scan is exactly what it was", async () => {
    const { service } = setup({ wines: [margaux] });
    const { service: listened } = setup({ wines: [margaux] });
    expect(await listened.scan({ photo, onPath: () => {} })).toEqual(await service.scan({ photo }));
  });
});

describe("database-first from external records (scan_record_text)", () => {
  const LABEL = "BODEGAS FICTICIAS\nViña Lejana Crianza\n2019\nRioja";
  const rec = (over: Partial<CatalogSearchHit> = {}): CatalogSearchHit => ({
    kind: "record",
    wineId: null,
    recordId: "00000000-0000-4000-8000-000000000063",
    producer: "Bodegas Ficticias",
    name: "Viña Lejana Crianza",
    matchedAlias: null,
    type: "red",
    countryCode: "ES",
    region: "Rioja",
    source: "provider",
    verified: false,
    match: "exact",
    bottles: 0,
    provider: {
      id: "fixture",
      name: "Fixture Source",
      license: "CC BY 4.0",
      licenseUrl: null,
      attribution: "Fixture Source dataset",
      scope: "public",
      modified: false,
    },
    vintages: [2019],
    ...over,
  });

  it("one record named exactly, nothing in CELLR: a new wine with the record offered, no model, no budget", async () => {
    const paths: string[] = [];
    const { service, state } = setup({ text: [], records: [rec()] });
    const result = await service.scan({
      photo,
      labelText: { text: LABEL, ms: 1200 },
      onPath: (p) => paths.push(p),
    });
    expect(result).toMatchObject({
      outcome: "new",
      textRecord: true,
      matches: [],
      facts: {
        producer: "Bodegas Ficticias",
        name: "Viña Lejana Crianza",
        year: 2019,
        nonVintage: false,
        type: null,
      },
      resolution: {
        status: "not_found",
        records: [{ hit: { recordId: rec().recordId }, relation: "same" }],
      },
    });
    expect(result.fromText).toBeUndefined();
    expect(state.requests).toHaveLength(0);
    expect(state.spent).toBe(0);
    expect(state.usage).toEqual([]);
    expect(paths).toEqual(["text"]);
    // nothing for catalogue learning: no model read it and no CELLR wine was proposed
    expect(state.reads).toEqual([]);
    // measured on the photo row: the record and the year, never the text
    expect(state.uploads[0]!.text).toMatchObject({
      result: "record_hit",
      recordId: rec().recordId,
      year: 2019,
      ocrMs: 1200,
    });
    expect(JSON.stringify(state.uploads[0]!.text)).not.toMatch(/lejana|ficticias/i);
  });

  it("the feature off (not wired): the record lookup is never asked and the model reads, as today", async () => {
    const { service, state } = setup({ text: [] });
    const result = await service.scan({ photo, labelText: { text: LABEL, ms: 900 } });
    expect(result.textRecord).toBeUndefined();
    expect(state.requests).toHaveLength(1);
    expect(state.uploads[0]!.text).toMatchObject({ result: "miss" });
  });

  it("a CELLR wine named exactly wins: the record path is not used", async () => {
    const catalogue: LabelTextCandidate = {
      wine: wine("c1", "Bodegas Ficticias", "Viña Lejana Crianza", {
        countryCode: "ES",
        region: "Rioja",
        catalog: true,
        aliases: [],
      }),
      linkedTo: null,
    };
    const { service } = setup({ text: [catalogue], records: [rec()] });
    const result = await service.scan({ photo, labelText: { text: LABEL, ms: 900 } });
    expect(result).toMatchObject({ outcome: "found", fromText: true });
    expect(result.textRecord).toBeUndefined();
  });

  it("any doubt sends the photo to the model: a CELLR wine of that producer, a similar own wine, two records", async () => {
    const near: LabelTextCandidate = {
      wine: wine("c2", "Bodegas Ficticias", "Viña Lejana Reserva", {
        countryCode: "ES",
        catalog: true,
        aliases: [],
      }),
      linkedTo: null,
    };
    for (const options of [
      { text: [near], records: [rec()] },
      {
        text: [],
        records: [rec()],
        ownWines: [wine("own", "Bodega Ficticia", "Vina Lejana Crianza", { countryCode: "ES" })],
      },
      { text: [], records: [rec(), rec({ recordId: "00000000-0000-4000-8000-000000000064" })] },
    ]) {
      const { service, state } = setup(options);
      const result = await service.scan({ photo, labelText: { text: LABEL, ms: 900 } });
      expect(result.textRecord).toBeUndefined();
      expect(state.requests).toHaveLength(1);
      expect(state.uploads[0]!.text).toMatchObject({ result: "miss" });
    }
  });

  it("the lookup not deployed or failing only means the model reads; the CELLR text match still works", async () => {
    for (const records of ["unavailable", "throws"] as const) {
      const { service, state } = setup({ text: [], records });
      const result = await service.scan({ photo, labelText: { text: LABEL, ms: 900 } });
      expect(result.textRecord).toBeUndefined();
      expect(state.requests).toHaveLength(1);
      expect(state.uploads[0]!.text).toMatchObject({ result: "miss" });
    }
  });

  it("no text read: no record lookup at all", async () => {
    const { service, state } = setup({ text: [], records: [rec()] });
    await service.scan({ photo, labelText: { text: "", ms: 900 } });
    expect(state.recordLookups).toBe(0);
    expect(state.requests).toHaveLength(1);
  });
});
