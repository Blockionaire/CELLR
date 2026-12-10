import { createHash, randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DomainError,
  addDays,
  dayOf,
  parseKey,
  parseKeyring,
  type ListedObject,
} from "@cellr/domain";
import { BACKLOG_FAILED_SEC, classifyLedger, UNLEDGERED_TOLERANCE_24H } from "../health/probes";
import { ledgerConfigIn } from "./config";
import { cachedGate, checkGate, resetSealCache, type GateDb } from "./gate";
import { createPrivacyLedger, guarded, type LedgerDb } from "./ledger";
import { sealDays } from "./relay";
import type { LedgerStore } from "./s3";

const RING = `k1:${randomBytes(32).toString("base64")}`;
const keyring = parseKeyring(RING);
const NOW = new Date("2026-12-10T12:00:00Z");
const TODAY = dayOf(NOW);
const etagOf = (body: string) => `"${createHash("md5").update(body).digest("hex")}"`;

/** An in-memory bucket with the app's view of it: write-once, list, read. */
function memoryStore(fail = false): LedgerStore & { objects: Map<string, string> } {
  const objects = new Map<string, string>();
  const check = () => {
    if (fail) throw new Error("unreachable");
  };
  return {
    objects,
    async putIfAbsent(key, body) {
      check();
      if (objects.has(key)) {
        if (objects.get(key) !== body) throw new Error("conflict");
        return "existed";
      }
      objects.set(key, body);
      return "created";
    },
    async list(prefix) {
      check();
      const listed: ListedObject[] = [...objects]
        .filter(([k]) => k.startsWith(prefix))
        .map(([key, body]) => ({ key, etag: etagOf(body) }));
      const prefixes = [
        ...new Set(
          [...objects.keys()]
            .filter((k) => k.startsWith(prefix))
            .map((k) => prefix + k.slice(prefix.length).split("/")[0] + "/"),
        ),
      ].filter((p) => !objects.has(p.slice(0, -1)));
      return { objects: listed, prefixes };
    },
    async get(key) {
      check();
      return objects.get(key) ?? null;
    },
  };
}

const config = (extra: Record<string, string> = {}) =>
  ledgerConfigIn({
    CELLR_PRIVACY_LEDGER: "on",
    CELLR_PRIVACY_LEDGER_KEYS: RING,
    CELLR_PRIVACY_LEDGER_BUCKET: "b",
    CELLR_PRIVACY_LEDGER_REGION: "eu-central-1",
    CELLR_PRIVACY_LEDGER_ROLE_ARN: "arn:aws:iam::000000000000:role/test",
    ...extra,
  });
const db = (): LedgerDb & { pended: string[] } => {
  const pended: string[] = [];
  return { pended, pend: async (id) => void pended.push(id), close: async () => {} };
};

describe("privacy ledger configuration", () => {
  it("is inert unless switched on, and then names what is missing", () => {
    expect(ledgerConfigIn({}).enabled).toBe(false);
    expect(ledgerConfigIn({}).problem).toBeNull();
    expect(config().problem).toBeNull();
    expect(config({ CELLR_PRIVACY_LEDGER_KEYS: "" }).problem).toBe("keys_missing");
    expect(config({ CELLR_PRIVACY_LEDGER_KEYS: "k1:short" }).problem).toBe("keys_invalid");
    expect(config({ CELLR_PRIVACY_LEDGER_ROLE_ARN: "" }).problem).toBe("credentials_missing");
  });
  it("refuses static keys on Vercel and without a test endpoint", () => {
    const keys = {
      CELLR_PRIVACY_LEDGER_TEST_ACCESS_KEY_ID: "a",
      CELLR_PRIVACY_LEDGER_TEST_SECRET_ACCESS_KEY: "b",
    };
    expect(config(keys).problem).toBe("static_keys_refused");
    expect(
      config({ ...keys, CELLR_PRIVACY_LEDGER_ENDPOINT: "http://127.0.0.1:9000", VERCEL: "1" })
        .problem,
    ).toBe("static_keys_refused");
    expect(
      config({ ...keys, CELLR_PRIVACY_LEDGER_ENDPOINT: "http://127.0.0.1:9000" }).staticCredentials,
    ).not.toBeNull();
  });
});

describe("the write path fails closed", () => {
  const spec = [
    {
      kind: "tasting" as const,
      fields: ["00000000-0000-4000-8000-0000000000a1"],
      auth: "user" as const,
    },
  ];

  it("writes the intent and the authorization before the action runs", async () => {
    const store = memoryStore();
    const d = db();
    const ledger = createPrivacyLedger({ config: config(), store, db: d, now: () => NOW });
    const ran = vi.fn(async () => "ok");
    await expect(guarded(ledger, spec, ran)).resolves.toBe("ok");
    const phases = [...store.objects.keys()]
      .map((k) => (parseKey(k) as { phase: string }).phase)
      .sort();
    expect(phases).toEqual(["authorization", "intent"]);
    expect(d.pended).toHaveLength(1);
    expect(ran).toHaveBeenCalledOnce();
  });

  it("refused before deleting (not theirs): written as a cancellation, never replayed", async () => {
    const store = memoryStore();
    const ledger = createPrivacyLedger({ config: config(), store, db: db(), now: () => NOW });
    await expect(
      guarded(ledger, spec, async () => {
        throw new DomainError("NOT_FOUND");
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const phases = [...store.objects.keys()]
      .map((k) => (parseKey(k) as { phase: string }).phase)
      .sort();
    expect(phases).toEqual(["authorization", "cancellation", "intent"]);
  });

  it("an unexpected error is left to the relay (failure after its timeout, or the commit it finds)", async () => {
    const store = memoryStore();
    const ledger = createPrivacyLedger({ config: config(), store, db: db(), now: () => NOW });
    await expect(
      guarded(ledger, spec, async () => Promise.reject(new Error("network"))),
    ).rejects.toThrow("network");
    expect(store.objects.size).toBe(2);
  });

  it("an unreachable ledger: TRY_LATER and nothing runs", async () => {
    const ledger = createPrivacyLedger({
      config: config(),
      store: memoryStore(true),
      db: db(),
      now: () => NOW,
    });
    const ran = vi.fn(async () => "deleted");
    await expect(guarded(ledger, spec, ran)).rejects.toMatchObject({ code: "TRY_LATER" });
    expect(ran).not.toHaveBeenCalled();
  });

  it("a configuration problem (no key): TRY_LATER and nothing runs", async () => {
    const ledger = createPrivacyLedger({
      config: config({ CELLR_PRIVACY_LEDGER_KEYS: "" }),
      store: memoryStore(),
      db: db(),
    });
    const ran = vi.fn(async () => "deleted");
    await expect(guarded(ledger, spec, ran)).rejects.toMatchObject({ code: "TRY_LATER" });
    expect(ran).not.toHaveBeenCalled();
  });

  it("the database note fails after the intent: TRY_LATER, nothing runs, no authorization, cancelled", async () => {
    const failing: LedgerDb = {
      pend: async () => Promise.reject(new Error("db")),
      close: async () => {},
    };
    const store = memoryStore();
    const ledger = createPrivacyLedger({ config: config(), store, db: failing, now: () => NOW });
    const ran = vi.fn(async () => "deleted");
    await expect(guarded(ledger, spec, ran)).rejects.toMatchObject({ code: "TRY_LATER" });
    expect(ran).not.toHaveBeenCalled();
    const phases = [...store.objects.keys()]
      .map((k) => (parseKey(k) as { phase: string }).phase)
      .sort();
    expect(phases).toEqual(["cancellation", "intent"]);
  });

  it("switched off: runs as before, writes nothing", async () => {
    const store = memoryStore();
    const ledger = createPrivacyLedger({ config: ledgerConfigIn({}), store, db: db() });
    await expect(guarded(ledger, spec, async () => "ok")).resolves.toBe("ok");
    expect(store.objects.size).toBe(0);
  });
});

describe("seals", () => {
  const ready = { sealReady: async () => true };

  it("an empty ledger has no genesis yet", async () => {
    const store = memoryStore();
    expect(await sealDays({ keyring, store, db: ready, now: () => NOW })).toBe(0);
    expect(store.objects.size).toBe(0);
  });

  it("the genesis is the first day with a record; later days follow in order, today waits", async () => {
    const store = memoryStore();
    const ledger = createPrivacyLedger({
      config: config(),
      store,
      db: db(),
      now: () => new Date(`${addDays(TODAY, -3)}T09:00:00Z`),
    });
    await ledger.authorize([
      { kind: "push", fields: ["00000000-0000-4000-8000-0000000000b1"], auth: "user" },
    ]);
    expect(await sealDays({ keyring, store, db: ready, now: () => NOW })).toBe(3);
    const seals = [...store.objects.keys()].filter((k) => k.startsWith("v1/seal/")).sort();
    expect(seals).toEqual([-3, -2, -1].map((n) => `v1/seal/${addDays(TODAY, n)}`));
  });

  it("a day with records still to be sent is not sealed", async () => {
    const store = memoryStore();
    const ledger = createPrivacyLedger({
      config: config(),
      store,
      db: db(),
      now: () => new Date(`${addDays(TODAY, -1)}T09:00:00Z`),
    });
    await ledger.authorize([
      { kind: "push", fields: ["00000000-0000-4000-8000-0000000000b1"], auth: "user" },
    ]);
    expect(
      await sealDays({ keyring, store, db: { sealReady: async () => false }, now: () => NOW }),
    ).toBe(0);
  });
});

describe("the release gate", () => {
  beforeEach(() => resetSealCache());
  const gateDb = (row: Partial<Awaited<ReturnType<GateDb["read"]>>> = {}): GateDb => ({
    read: async () => ({
      held: false,
      days: {},
      acked: [],
      verifiedAgeSec: null,
      overrideActive: false,
      ...row,
    }),
    verified: async () => {},
    held: async () => false,
  });
  const commitIn = async (store: LedgerStore, day: string) => {
    const { signRecord, serializeRecord, recordKey } = await import("@cellr/domain");
    const key = keyring.keys.get("k1")!;
    const r = signRecord(key, {
      v: 1,
      kid: "k1",
      id: "00000000-0000-4000-8000-000000000001",
      day,
      phase: "commit",
    });
    await store.putIfAbsent(recordKey(r), serializeRecord(r));
    return r.id;
  };

  it("a held database is closed, whatever the ledger says", async () => {
    expect(
      await checkGate({
        keyring,
        store: memoryStore(true),
        db: gateDb({ held: true }),
        now: () => NOW,
      }),
    ).toEqual({
      open: false,
      reason: "held",
      gapDays: 0,
    });
    expect(
      await checkGate({ keyring: null, store: null, db: gateDb({ held: true }), now: () => NOW }),
    ).toMatchObject({
      open: false,
    });
  });

  it("an unreadable ledger leaves the live database open only with a recent heartbeat", async () => {
    expect(
      await checkGate({
        keyring,
        store: memoryStore(true),
        db: gateDb({ verifiedAgeSec: 3600 }),
        now: () => NOW,
      }),
    ).toEqual({
      open: true,
      reason: "ledger_unreadable",
    });
    expect(
      await checkGate({ keyring, store: memoryStore(true), db: gateDb(), now: () => NOW }),
    ).toEqual({ open: false, reason: "unverified", gapDays: 0 });
  });

  it("a commit the database does not know closes it; once acknowledged it opens", async () => {
    const store = memoryStore();
    const id = await commitIn(store, TODAY);
    expect(await checkGate({ keyring, store, db: gateDb(), now: () => NOW })).toMatchObject({
      open: false,
      reason: "gap",
    });
    expect(
      await checkGate({ keyring, store, db: gateDb({ acked: [id] }), now: () => NOW }),
    ).toEqual({
      open: true,
      reason: "ok",
    });
  });

  it("a sealed day with more commits than the database acknowledged closes it", async () => {
    const store = memoryStore();
    const day = addDays(TODAY, -5);
    await commitIn(store, day);
    expect(
      await sealDays({ keyring, store, db: { sealReady: async () => true }, now: () => NOW }),
    ).toBe(5);
    expect(await checkGate({ keyring, store, db: gateDb(), now: () => NOW })).toMatchObject({
      open: false,
      gapDays: 1,
    });
    expect(
      await checkGate({ keyring, store, db: gateDb({ days: { [day]: 1 } }), now: () => NOW }),
    ).toEqual({
      open: true,
      reason: "ok",
    });
  });

  it("is cached for ten minutes", async () => {
    let t = 0;
    const check = vi.fn(async () => ({ open: true as const, reason: "ok" as const }));
    const gate = cachedGate(check, () => t);
    await gate();
    t = 9 * 60_000;
    await gate();
    expect(check).toHaveBeenCalledOnce();
    t = 11 * 60_000;
    await gate();
    expect(check).toHaveBeenCalledTimes(2);
  });
});

describe("health: the ledger probe", () => {
  const status = {
    held: false,
    pendingOpen: 0,
    inDoubt: 0,
    outboxBacklog: 0,
    oldestBacklogSec: 0,
    unledgered24h: 0,
    system24h: 0,
    unshipped: 0,
    deferredWaiting: 0,
    deferredBlocked: 0,
    srUncaptured: false,
    overrideActive: false,
  };
  const probe = { enabled: true, configOk: true, reachable: true, lastSealAgeDays: 1, status };

  it("classifies from aggregates only", () => {
    expect(classifyLedger({ ...probe, enabled: false })).toMatchObject({ status: "unknown" });
    expect(classifyLedger(probe)).toEqual({ status: "healthy", reason: "ok" });
    expect(classifyLedger({ ...probe, configOk: false })).toMatchObject({
      status: "failed",
      reason: "not_configured",
    });
    expect(classifyLedger({ ...probe, reachable: false })).toMatchObject({
      status: "failed",
      reason: "unreachable",
    });
    expect(classifyLedger({ ...probe, status: { ...status, held: true } })).toMatchObject({
      reason: "held",
    });
    expect(classifyLedger({ ...probe, lastSealAgeDays: 3 })).toMatchObject({
      reason: "seal_stale",
    });
    expect(classifyLedger({ ...probe, status: { ...status, deferredWaiting: 1 } })).toMatchObject({
      status: "degraded",
      reason: "deletion_requests",
    });
  });

  it("B-3: Shared Racks without the capture trigger fails (no silent gap)", () => {
    expect(classifyLedger({ ...probe, status: { ...status, srUncaptured: true } })).toEqual({
      status: "failed",
      reason: "sr_uncaptured",
    });
  });

  it("M-1: a deletion the relay has not taken for more than 26 hours fails; a younger one degrades", () => {
    const at = (sec: number) =>
      classifyLedger({ ...probe, status: { ...status, outboxBacklog: 1, oldestBacklogSec: sec } });
    expect(at(BACKLOG_FAILED_SEC + 1)).toEqual({ status: "failed", reason: "backlog_stale" });
    expect(at(25 * 3600)).toEqual({ status: "degraded", reason: "backlog" });
    expect(BACKLOG_FAILED_SEC).toBe(26 * 3600);
  });

  it("tolerates the few deletions the backstop is expected to see", () => {
    const at = (n: number) => classifyLedger({ ...probe, status: { ...status, unledgered24h: n } });
    expect(at(UNLEDGERED_TOLERANCE_24H)).toMatchObject({ status: "healthy" });
    expect(at(UNLEDGERED_TOLERANCE_24H + 1)).toMatchObject({
      status: "degraded",
      reason: "unledgered",
    });
  });
});
