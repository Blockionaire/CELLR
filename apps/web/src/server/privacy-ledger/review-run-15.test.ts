/**
 * The independent re-review of the Privacy Recovery Ledger (run 15), made permanent: availability (MA-1: the
 * database's side unreadable, the owner's override, a seal under a key dropped too early) and catalogue consent
 * (MA-2: relayed as the person's own setting, not as a deletion that bypassed the app).
 */
import { randomBytes, randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addDays,
  buildSeal,
  dayOf,
  parseKeyring,
  recordKey,
  serializeRecord,
  signRecord,
} from "@cellr/domain";
import { classifyLedger } from "@/server/health/probes";
import { checkGate, resetSealCache, type GateDb } from "./gate";
import { relayOnce, type RelayDb } from "./relay";
import type { LedgerStore } from "./s3";

const keyring = parseKeyring(`k1:${randomBytes(32).toString("base64")}`);
const key = keyring.keys.get("k1")!;
const NOW = new Date("2026-12-10T12:00:00Z");
const TODAY = dayOf(NOW);

function store(opts: { down?: boolean } = {}) {
  const objects = new Map<string, string>();
  const s: LedgerStore & { objects: Map<string, string> } = {
    objects,
    async putIfAbsent(k, body) {
      if (opts.down) throw new Error("ledger down");
      if (objects.has(k)) return "existed";
      objects.set(k, body);
      return "created";
    },
    async list(prefix, o = {}) {
      if (opts.down) throw new Error("ledger down");
      const keys = [...objects.keys()].filter((k) => k.startsWith(prefix));
      if (o.delimiter)
        return {
          objects: [],
          prefixes: [
            ...new Set(
              keys
                .map((k) => k.slice(prefix.length))
                .filter((rest) => rest.includes(o.delimiter!))
                .map((rest) => prefix + rest.slice(0, rest.indexOf(o.delimiter!) + 1)),
            ),
          ],
        };
      return { objects: keys.map((k) => ({ key: k, etag: '"e"' })), prefixes: [] };
    },
    async get(k) {
      if (opts.down) throw new Error("ledger down");
      return objects.get(k) ?? null;
    },
  };
  return s;
}

const gateDb = (row: Partial<Awaited<ReturnType<GateDb["read"]>>> = {}) => {
  const db = {
    beats: 0,
    read: async () => ({
      held: false,
      days: {},
      acked: [] as string[],
      verifiedAgeSec: null as number | null,
      overrideActive: false,
      ...row,
    }),
    verified: async () => {
      db.beats++;
    },
    held: async () => false,
  };
  return db;
};

describe("review run 15 (MA-1): availability", () => {
  beforeEach(() => resetSealCache());

  it("the database's side unreadable (an RPC error, a service key problem): open in degraded mode, logged, no heartbeat", async () => {
    const log = vi.fn();
    const db = {
      ...gateDb(),
      read: async () => Promise.reject(new Error("service key rejected")),
    };
    expect(await checkGate({ keyring, store: store(), db, now: () => NOW, log })).toEqual({
      open: true,
      reason: "db_unreadable",
    });
    expect(log).toHaveBeenCalledWith("privacy_ledger_gate_db_unreadable", expect.any(Error));
    expect(db.beats).toBe(0);
  });

  it("G10 (review run 16, M-1) the service-role read fails: only the hold, read with the publishable key, decides", async () => {
    const failing = (held: () => Promise<boolean>) => ({
      ...gateDb(),
      read: async () => Promise.reject(new Error("service key missing")),
      held,
    });
    const at = (db: GateDb) => checkGate({ keyring, store: store(), db, now: () => NOW });
    // a restore into a project whose service key is missing or stale: held, so closed
    expect(await at(failing(async () => true))).toEqual({
      open: false,
      reason: "held",
      gapDays: 0,
    });
    // the live database (not held): open in degraded mode, as before
    expect(await at(failing(async () => false))).toEqual({ open: true, reason: "db_unreadable" });
    // the fallback cannot answer either: closed
    const log = vi.fn();
    expect(
      await checkGate({
        keyring,
        store: store(),
        db: failing(async () => Promise.reject(new Error("anon refused"))),
        now: () => NOW,
        log,
      }),
    ).toEqual({ open: false, reason: "unverified", gapDays: 0 });
    expect(log).toHaveBeenCalledWith("privacy_ledger_gate_held_unreadable", expect.any(Error));
  });

  it("the owner's override opens an unreadable or unconfigured ledger in degraded mode", async () => {
    const down = store({ down: true });
    expect(await checkGate({ keyring, store: down, db: gateDb(), now: () => NOW })).toEqual({
      open: false,
      reason: "unverified",
      gapDays: 0,
    });
    expect(
      await checkGate({
        keyring,
        store: down,
        db: gateDb({ overrideActive: true }),
        now: () => NOW,
      }),
    ).toEqual({ open: true, reason: "override" });
    // within the heartbeat window it would be open anyway: the override still names itself
    expect(
      await checkGate({
        keyring,
        store: down,
        db: gateDb({ overrideActive: true, verifiedAgeSec: 60 }),
        now: () => NOW,
      }),
    ).toEqual({ open: true, reason: "override" });
    // not configured (the flag switched on before the keys or the bucket): the same
    expect(
      await checkGate({
        keyring: null,
        store: null,
        db: gateDb({ overrideActive: true }),
        now: () => NOW,
      }),
    ).toEqual({ open: true, reason: "override" });
  });

  it("the override never opens a held database, a gap or a bad seal", async () => {
    const down = store({ down: true });
    expect(
      await checkGate({
        keyring,
        store: down,
        db: gateDb({ held: true, overrideActive: true }),
        now: () => NOW,
      }),
    ).toEqual({ open: false, reason: "held", gapDays: 0 });

    const gap = store();
    const c = signRecord(key, {
      v: 1,
      kid: "k1",
      id: randomUUID(),
      day: addDays(TODAY, -3),
      phase: "commit",
    });
    gap.objects.set(recordKey(c), serializeRecord(c));
    expect(
      await checkGate({
        keyring,
        store: gap,
        db: gateDb({ overrideActive: true }),
        now: () => NOW,
      }),
    ).toMatchObject({ open: false, reason: "gap" });

    const bad = store();
    const day = addDays(TODAY, -2);
    bad.objects.set(
      `v1/seal/${day}`,
      JSON.stringify({ ...buildSeal(key, day, [], null), commits: 7 }),
    );
    expect(
      await checkGate({
        keyring,
        store: bad,
        db: gateDb({ overrideActive: true }),
        now: () => NOW,
      }),
    ).toEqual({ open: false, reason: "bad_seal", gapDays: 0 });
  });

  it("a seal under a key dropped from the keyring too early: bad_seal stays closed, and the cause is logged", async () => {
    const old = parseKeyring(`k0:${randomBytes(32).toString("base64")}`).keys.get("k0")!;
    const s = store();
    const day = addDays(TODAY, -4);
    s.objects.set(`v1/seal/${day}`, JSON.stringify(buildSeal(old, day, [], null)));
    const log = vi.fn();
    expect(await checkGate({ keyring, store: s, db: gateDb(), now: () => NOW, log })).toEqual({
      open: false,
      reason: "bad_seal",
      gapDays: 0,
    });
    expect(log).toHaveBeenCalledWith("privacy_ledger_seal_unknown_kid", expect.any(Error));
  });

  it("Health shows the override as an aggregate (degraded) while it is active; a failure still wins", () => {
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
      overrideActive: true,
    };
    const probe = { enabled: true, configOk: true, reachable: true, lastSealAgeDays: 1, status };
    expect(classifyLedger(probe)).toEqual({ status: "degraded", reason: "override" });
    expect(classifyLedger({ ...probe, reachable: false })).toEqual({
      status: "failed",
      reason: "unreachable",
    });
    expect(classifyLedger({ ...probe, status: { ...status, overrideActive: false } })).toEqual({
      status: "healthy",
      reason: "ok",
    });
  });
});

describe("review run 15 (MA-2): catalogue consent", () => {
  it("a consent change is relayed as the person's own setting (system), not as a deletion that bypassed the app", async () => {
    const assigned: { origin: string }[] = [];
    const user = randomUUID();
    const db: RelayDb = {
      work: async () => ({
        outbox: [
          { id: 1, kind: "consent_off", ref: [user], actor: "user", young: false },
          { id: 2, kind: "consent_on", ref: [randomUUID()], actor: "system", young: false },
        ],
        pending: [],
        recent: [],
        unshipped: [],
      }),
      assign: async (rows) => {
        assigned.push(...rows);
        return [];
      },
      timeouts: async () => [],
      shipped: async () => {},
      sealReady: async () => false,
    };
    await relayOnce({ keyring, store: store(), db, now: () => NOW });
    expect(assigned.map((a) => a.origin)).toEqual(["system", "system"]);
  });
});
