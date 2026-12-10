/**
 * The independent review of the Privacy Recovery Ledger (run 14), made permanent: partial failures of the write path
 * (C1–C11), the release gate under tampering and outage (G1–G8), the relay's order, and resolving a client-supplied id
 * as the person before anything is written (M-4). The cases keep the review's numbering.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DomainError,
  addDays,
  auditLedger,
  buildSeal,
  classifyActions,
  dayOf,
  parseKeyring,
  recordKey,
  serializeRecord,
  signRecord,
  verifyRecord,
  type FriendEntry,
  type LedgerRecord,
  type ListedObject,
  type StoredObject,
} from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import { ledgerConfigIn } from "./config";
import {
  GATE_ERROR_TTL_MS,
  GATE_TTL_MS,
  HEARTBEAT_WINDOW_HOURS,
  cachedGate,
  checkGate,
  resetSealCache,
  type GateDb,
  type GateState,
} from "./gate";
import { createPrivacyLedger, guarded, type ActionSpec, type LedgerDb } from "./ledger";
import { relayOnce, type AckRow, type RelayDb } from "./relay";
import type { LedgerStore } from "./s3";
import { createPrivacySubjects, declinedRequest } from "./subjects";

const RING = `k1:${randomBytes(32).toString("base64")}`;
const keyring = parseKeyring(RING);
const key = keyring.keys.get(keyring.active)!;
const NOW = new Date("2026-12-10T12:00:00Z");
const TODAY = dayOf(NOW);
const etagOf = (b: string) => `"${createHash("md5").update(b).digest("hex")}"`;
const config = ledgerConfigIn({
  CELLR_PRIVACY_LEDGER: "on",
  CELLR_PRIVACY_LEDGER_KEYS: RING,
  CELLR_PRIVACY_LEDGER_BUCKET: "b",
  CELLR_PRIVACY_LEDGER_REGION: "eu-central-1",
  CELLR_PRIVACY_LEDGER_ROLE_ARN: "arn:aws:iam::000000000000:role/t",
});

/**
 * A write-once bucket. `failPut`: the n-th put (1-based) fails; `failPutsFrom`: every put from the n-th on fails;
 * `failAll`: every call fails; `failKey`: puts of matching keys fail.
 */
function store(
  opts: { failPut?: number; failPutsFrom?: number; failAll?: boolean; failKey?: RegExp } = {},
) {
  const objects = new Map<string, string>();
  let puts = 0;
  const s: LedgerStore & { objects: Map<string, string>; gets: string[] } = {
    objects,
    gets: [],
    async putIfAbsent(k, body) {
      puts++;
      if (
        opts.failAll ||
        puts === opts.failPut ||
        (opts.failPutsFrom !== undefined && puts >= opts.failPutsFrom) ||
        opts.failKey?.test(k)
      )
        throw new Error("ledger down");
      if (objects.has(k)) return "existed";
      objects.set(k, body);
      return "created";
    },
    async list(prefix, o = {}) {
      if (opts.failAll) throw new Error("ledger down");
      const keys = [...objects.keys()].filter((k) => k.startsWith(prefix));
      if (o.delimiter) {
        const prefixes = [
          ...new Set(
            keys
              .map((k) => k.slice(prefix.length))
              .filter((rest) => rest.includes(o.delimiter!))
              .map((rest) => prefix + rest.slice(0, rest.indexOf(o.delimiter!) + 1)),
          ),
        ];
        return { objects: [], prefixes };
      }
      const listed: ListedObject[] = keys.map((k) => ({ key: k, etag: etagOf(objects.get(k)!) }));
      return { objects: listed, prefixes: [] };
    },
    async get(k) {
      if (opts.failAll) throw new Error("ledger down");
      s.gets.push(k);
      return objects.get(k) ?? null;
    },
  };
  return s;
}
const records = (s: { objects: Map<string, string> }): LedgerRecord[] =>
  [...s.objects.values()].flatMap((b) => {
    const v = verifyRecord(keyring, b);
    return v.ok ? [v.record] : [];
  });
const stored = (s: { objects: Map<string, string> }): StoredObject[] =>
  [...s.objects].map(([k, body]) => ({
    key: k,
    etag: etagOf(body),
    versions: 1,
    deleteMarkers: 0,
    body,
  }));
const states = (s: { objects: Map<string, string> }) =>
  [...classifyActions(records(s), new Map(), TODAY).values()]
    .map((v) => `${v.state}:${v.reason}`)
    .sort();

const okDb = (): LedgerDb & { pended: string[]; closed: string[] } => {
  const pended: string[] = [];
  const closed: string[] = [];
  return {
    pended,
    closed,
    pend: async (id) => void pended.push(id),
    close: async (id) => void closed.push(id),
  };
};
const spec = (n: number): ActionSpec[] =>
  Array.from({ length: n }, () => ({ kind: "review", fields: [randomUUID()], auth: "user" }));
const ledgerOn = (s: LedgerStore, db: LedgerDb) =>
  createPrivacyLedger({ config, store: s, db, now: () => NOW });

describe("review run 14 (B-1): a refused request is never applied by a restore", () => {
  it("C1 ledger down before the intent: TRY_LATER, nothing runs, nothing in the ledger", async () => {
    const s = store({ failAll: true });
    const ran = vi.fn(async () => {});
    await expect(guarded(ledgerOn(s, okDb()), spec(1), ran)).rejects.toMatchObject({
      code: "TRY_LATER",
    });
    expect(ran).not.toHaveBeenCalled();
    expect(s.objects.size).toBe(0);
  });

  it("C2 the authorization put fails after the intent landed: cancelled, never applied", async () => {
    const s = store({ failPut: 2 });
    const db = okDb();
    await expect(guarded(ledgerOn(s, db), spec(1), async () => {})).rejects.toMatchObject({
      code: "TRY_LATER",
    });
    expect(states(s)).toEqual(["skip:cancelled"]);
    expect(db.closed).toHaveLength(1);
  });

  it("C3 the intent put fails: no authorization is ever written, the audit stays sound", async () => {
    const s = store({ failPut: 1 });
    await expect(guarded(ledgerOn(s, okDb()), spec(1), async () => {})).rejects.toMatchObject({
      code: "TRY_LATER",
    });
    expect([...s.objects.keys()].some((k) => k.endsWith(".authorization"))).toBe(false);
    expect(states(s)).toEqual(["skip:orphan"]);
    expect(auditLedger(keyring, stored(s), TODAY).ok).toBe(true);
  });

  it("C4 the database is down at pend: TRY_LATER, nothing runs, never applied", async () => {
    const s = store();
    const db: LedgerDb = {
      pend: async () => Promise.reject(new Error("db down")),
      close: async () => {},
    };
    const ran = vi.fn(async () => {});
    await expect(guarded(ledgerOn(s, db), spec(1), ran)).rejects.toMatchObject({
      code: "TRY_LATER",
    });
    expect(ran).not.toHaveBeenCalled();
    expect(states(s)).toEqual(["skip:cancelled"]);
  });

  it("C4b the app deployed before 0067 with the flag on (no pend function): the same", async () => {
    const s = store();
    const db: LedgerDb = {
      pend: async () =>
        Promise.reject(
          Object.assign(new Error("privacy ledger pend failed"), { code: "PGRST202" }),
        ),
      close: async () =>
        Promise.reject(
          Object.assign(new Error("privacy ledger close failed"), { code: "PGRST202" }),
        ),
    };
    const ran = vi.fn(async () => {});
    await expect(guarded(ledgerOn(s, db), spec(2), ran)).rejects.toMatchObject({
      code: "TRY_LATER",
    });
    expect(ran).not.toHaveBeenCalled();
    expect(states(s)).toEqual(["skip:cancelled", "skip:cancelled"]);
    expect([...s.objects.keys()].some((k) => k.endsWith(".authorization"))).toBe(false);
  });

  it("C5 several actions (an account deletion), the third intent fails: none is ever applied", async () => {
    const s = store({ failPut: 3 });
    await expect(guarded(ledgerOn(s, okDb()), spec(3), async () => {})).rejects.toMatchObject({
      code: "TRY_LATER",
    });
    expect(states(s)).toEqual(["skip:cancelled", "skip:cancelled", "skip:orphan"]);
  });

  it("C6 pend fails on the second of three: every action cancelled (the pended one closed)", async () => {
    const s = store();
    let n = 0;
    const closed: string[] = [];
    const db: LedgerDb = {
      pend: async () => {
        if (++n === 2) throw new Error("db down");
      },
      close: async (id) => void closed.push(id),
    };
    await expect(guarded(ledgerOn(s, db), spec(3), async () => {})).rejects.toMatchObject({
      code: "TRY_LATER",
    });
    expect(states(s)).toEqual(["skip:cancelled", "skip:cancelled", "skip:cancelled"]);
    expect(closed).toHaveLength(3);
  });

  it("C6b the second of three authorizations fails: the ones that landed are cancelled too", async () => {
    // puts 1-3: intents; 4-6: authorizations (the 5th fails); then the cancellations
    const s = store({ failPut: 5 });
    await expect(guarded(ledgerOn(s, okDb()), spec(3), async () => {})).rejects.toMatchObject({
      code: "TRY_LATER",
    });
    expect(states(s)).toEqual(["skip:cancelled", "skip:cancelled", "skip:cancelled"]);
  });

  it("C6c the ledger refuses the cancellation too: the intent stays open for the relay's failure", async () => {
    // intent lands, authorization and cancellation fail: an intent without an authorization is never applied, and
    // its database intent is not closed, so the relay writes its failure after the timeout
    const s = store({ failPutsFrom: 2 });
    const db = okDb();
    await expect(guarded(ledgerOn(s, db), spec(1), async () => {})).rejects.toMatchObject({
      code: "TRY_LATER",
    });
    expect(states(s)).toEqual(["skip:unauthorized"]);
    expect(db.pended).toHaveLength(1);
    expect(db.closed).toHaveLength(0);
  });

  it("C7 a crash between authorize and run: the ADR's admitted window (applied unless the relay closes it)", async () => {
    const s = store();
    await ledgerOn(s, okDb()).authorize(spec(1));
    expect(states(s)).toEqual(["apply_unconfirmed:authorized_unconfirmed"]);
  });

  it("C8 refused before deleting, the cancellation cannot be written: its intent stays open for the relay", async () => {
    const s = store({ failPut: 3 });
    const db = okDb();
    await expect(
      guarded(ledgerOn(s, db), spec(1), async () => {
        throw new DomainError("NOT_FOUND");
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(states(s)).toEqual(["apply_unconfirmed:authorized_unconfirmed"]);
    // not closed: the relay's timeout writes the failure, which makes it skip
    expect(db.closed).toHaveLength(0);
  });

  it("C9 refused before deleting, ledger up: cancelled, never applied", async () => {
    const s = store();
    await expect(
      guarded(ledgerOn(s, okDb()), spec(1), async () => {
        throw new DomainError("FORBIDDEN");
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(states(s)).toEqual(["skip:cancelled"]);
  });

  it("C10 an unexpected error from the deletion: left to the relay (commit if it happened, else failure)", async () => {
    const s = store();
    const db = okDb();
    await expect(
      guarded(ledgerOn(s, db), spec(1), async () => {
        throw new Error("db down mid-run");
      }),
    ).rejects.toThrow("db down mid-run");
    expect(states(s)).toEqual(["apply_unconfirmed:authorized_unconfirmed"]);
    expect(db.closed).toHaveLength(0);
  });

  it("C11 the same request twice: two independent actions", async () => {
    const s = store();
    const one = spec(1);
    await guarded(ledgerOn(s, okDb()), one, async () => {});
    await guarded(ledgerOn(s, okDb()), one, async () => {
      throw new DomainError("NOT_FOUND");
    }).catch(() => {});
    expect(states(s)).toEqual(["apply_unconfirmed:authorized_unconfirmed", "skip:cancelled"]);
  });
});

describe("review run 14: the relay never leaves a commit without its intent", () => {
  it("an own action's intent that cannot be sent holds back its commit until the next pass", async () => {
    const id = randomUUID();
    const acks: AckRow[] = [
      {
        actionId: id,
        phase: "commit",
        day: TODAY,
        kind: "tasting",
        ref: [randomUUID()],
        origin: "backstop",
      },
      {
        actionId: id,
        phase: "intent",
        day: TODAY,
        kind: "tasting",
        ref: [randomUUID()],
        origin: "backstop",
      },
    ];
    acks[0]!.ref = acks[1]!.ref;
    const db: RelayDb = {
      work: async () => ({ outbox: [], pending: [], recent: [], unshipped: acks }),
      assign: async () => [],
      timeouts: async () => [],
      shipped: vi.fn(async () => {}),
      sealReady: async () => false,
    };
    const failing = store({ failKey: /\.intent$/ });
    const r = await relayOnce({ keyring, store: failing, db, now: () => NOW });
    expect(r.shipped).toBe(0);
    expect(r.failedToShip).toBe(2);
    expect(failing.objects.size).toBe(0);
    const ok = store();
    const r2 = await relayOnce({ keyring, store: ok, db, now: () => NOW });
    expect(r2.shipped).toBe(2);
    expect(states(ok)).toEqual(["apply:committed"]);
  });
});

describe("relay frequency (ADR §2.10): a confirmed action survives a total database loss between relay runs", () => {
  /**
   * The person got success: guarded() returned. The database then fails completely, before or during the next relay
   * run (here: the relay matched the deletion and wrote the ack, but its commit PUT failed). What a restore without
   * the old database has is the ledger alone.
   */
  async function confirmedThenLost(failCommit: boolean) {
    // the ledger fails only the commit PUT (the action itself is confirmed before any commit is written)
    const s = store(failCommit ? { failKey: /\.commit$/ } : {});
    const db = okDb();
    const [one] = spec(1);
    const ran = vi.fn(async () => "deleted");
    expect(await guarded(ledgerOn(s, db), [one!], ran)).toBe("deleted");
    const actionId = db.pended[0]!;
    const work = {
      outbox: [
        { id: 1, kind: "review", ref: [...one!.fields], actor: "user" as const, young: false },
      ],
      pending: [...s.objects.values()].flatMap((b) => {
        const v = verifyRecord(keyring, b);
        return v.ok && v.record.phase === "intent"
          ? [{ actionId, kind: v.record.kind, subject: v.record.subject }]
          : [];
      }),
      recent: [],
      unshipped: [],
    };
    const relayDb: RelayDb = {
      work: async () => work,
      assign: async (rows) =>
        rows.map((r) => ({
          actionId: r.actionId!,
          phase: "commit" as const,
          day: TODAY,
          kind: null,
          ref: null,
          origin: null,
        })),
      timeouts: async () => [],
      shipped: async () => {},
      sealReady: async () => false,
    };
    const r = await relayOnce({ keyring, store: s, db: relayDb, now: () => NOW });
    return { s, r };
  }

  it("the commit PUT failed after the action: the ledger still names it, authorized, and a restore applies it", async () => {
    const { s, r } = await confirmedThenLost(true);
    expect(r.failedToShip).toBe(1);
    // the database is gone: only the ledger is left. Restored the same day (or the next): applied
    expect(states(s)).toEqual(["apply_unconfirmed:authorized_unconfirmed"]);
    // restored after the authorization expired: held for an operator, never skipped (the restore refuses until a
    // person resolves it)
    const later = [...classifyActions(records(s), new Map(), addDays(TODAY, 3)).values()];
    expect(later.map((v) => `${v.state}:${v.reason}`)).toEqual(["hold:expired_unconfirmed"]);
    const resolved = [
      ...classifyActions(
        records(s),
        new Map([[later[0]!.id, "apply"]]),
        addDays(TODAY, 3),
      ).values(),
    ];
    expect(resolved[0]!.state).toBe("apply");
  });

  it("the relay ran in time: committed, applied whenever the restore happens within the retention", async () => {
    const { s, r } = await confirmedThenLost(false);
    expect(r.shipped).toBe(1);
    expect(
      [...classifyActions(records(s), new Map(), addDays(TODAY, 30)).values()].map((v) => v.state),
    ).toEqual(["apply"]);
  });
});

describe("review run 14 (M-2): the release gate fails closed", () => {
  beforeEach(() => resetSealCache());
  const gateDb = (
    row: Partial<Awaited<ReturnType<GateDb["read"]>>> = {},
  ): GateDb & { beats: number } => {
    const db = {
      beats: 0,
      read: async () => ({
        held: false,
        days: {},
        acked: [],
        verifiedAgeSec: null,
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
  const commit = (day: string) => {
    const r = signRecord(key, { v: 1, kid: key.kid, id: randomUUID(), day, phase: "commit" });
    return { key: recordKey(r), body: serializeRecord(r) };
  };

  it("G1 a tampered seal closes it (an honest one over unacknowledged commits closes it too)", async () => {
    const s = store();
    const day = "2026-12-08";
    const objs = [1, 2, 3].map((i) => ({
      key: `v1/${day}/${randomUUID()}.commit`,
      etag: `"${i}"`,
    }));
    const seal = buildSeal(key, day, objs, null);
    s.objects.set(`v1/seal/${day}`, JSON.stringify(seal));
    expect(await checkGate({ keyring, store: s, db: gateDb(), now: () => NOW })).toMatchObject({
      open: false,
      reason: "gap",
    });
    resetSealCache();
    s.objects.set(`v1/seal/${day}`, JSON.stringify({ ...seal, commits: 0 }));
    expect(await checkGate({ keyring, store: s, db: gateDb(), now: () => NOW })).toEqual({
      open: false,
      reason: "bad_seal",
      gapDays: 0,
    });
  });

  it("G2 the ledger unreachable: open only with a heartbeat younger than the window", async () => {
    const down = store({ failAll: true });
    const at = (verifiedAgeSec: number | null) =>
      checkGate({ keyring, store: down, db: gateDb({ verifiedAgeSec }), now: () => NOW });
    // a restored database: its heartbeat is its restore point's, a day or more old
    expect(await at(null)).toMatchObject({ open: false, reason: "unverified" });
    expect(await at(HEARTBEAT_WINDOW_HOURS * 3600 + 1)).toMatchObject({ open: false });
    expect(await at(2 * 3600)).toEqual({ open: true, reason: "ledger_unreadable" });
    expect(HEARTBEAT_WINDOW_HOURS).toBe(24);
  });

  it("G2b not configured (no store or key): the same rule as unreachable", async () => {
    expect(await checkGate({ keyring: null, store: null, db: gateDb(), now: () => NOW })).toEqual({
      open: false,
      reason: "unverified",
      gapDays: 0,
    });
    expect(
      await checkGate({
        keyring: null,
        store: null,
        db: gateDb({ verifiedAgeSec: 60 }),
        now: () => NOW,
      }),
    ).toMatchObject({ open: true });
  });

  it("G3 an unacknowledged commit on ANY unsealed day within the retention closes it", async () => {
    const s = store();
    const c = commit(addDays(TODAY, -8));
    s.objects.set(c.key, c.body);
    expect(await checkGate({ keyring, store: s, db: gateDb(), now: () => NOW })).toMatchObject({
      open: false,
      reason: "gap",
      gapDays: 1,
    });
    const old = commit(addDays(TODAY, -39));
    s.objects.set(old.key, old.body);
    expect(await checkGate({ keyring, store: s, db: gateDb(), now: () => NOW })).toMatchObject({
      gapDays: 2,
    });
  });

  it("G4 an unverifiable seal over commits closes it, on a fresh day with nothing cached", async () => {
    const s = store();
    const day = "2026-12-07";
    const objs = [1, 2, 3].map((i) => ({
      key: `v1/${day}/${randomUUID()}.commit`,
      etag: `"${i}"`,
    }));
    const seal = buildSeal(key, day, objs, null);
    s.objects.set(`v1/seal/${day}`, JSON.stringify({ ...seal, commits: 0 }));
    for (const o of objs) s.objects.set(o.key, "{}");
    expect(await checkGate({ keyring, store: s, db: gateDb(), now: () => NOW })).toMatchObject({
      open: false,
    });
  });

  it("G5 a seal is reused only within the gate's TTL", async () => {
    const s = store();
    const day = addDays(TODAY, -2);
    s.objects.set(`v1/seal/${day}`, JSON.stringify(buildSeal(key, day, [], null)));
    let t = NOW.getTime();
    const now = () => new Date(t);
    await checkGate({ keyring, store: s, db: gateDb(), now });
    await checkGate({ keyring, store: s, db: gateDb(), now });
    expect(s.gets).toHaveLength(1);
    t += GATE_TTL_MS;
    await checkGate({ keyring, store: s, db: gateDb(), now });
    expect(s.gets).toHaveLength(2);
  });

  it("G6 the heartbeat is left only when the gate is verified open", async () => {
    const open = gateDb();
    expect(await checkGate({ keyring, store: store(), db: open, now: () => NOW })).toEqual({
      open: true,
      reason: "ok",
    });
    expect(open.beats).toBe(1);
    const held = gateDb({ held: true });
    await checkGate({ keyring, store: store(), db: held, now: () => NOW });
    const unreadable = gateDb({ verifiedAgeSec: 60 });
    await checkGate({ keyring, store: store({ failAll: true }), db: unreadable, now: () => NOW });
    expect(held.beats + unreadable.beats).toBe(0);
  });

  // a check that throws despite checkGate's own handling (review runs 15 and 16: G10 in review-run-15.test.ts)
  it("G7 a check that throws is closed, and asked again after a short while", async () => {
    let t = 0;
    let fail = true;
    const check = vi.fn(async (): Promise<GateState> => {
      if (fail) throw new Error("db down");
      return { open: true, reason: "ok" };
    });
    const gate = cachedGate(check, () => t);
    expect(await gate()).toEqual({ open: false, reason: "unverified", gapDays: 0 });
    t = GATE_ERROR_TTL_MS - 1;
    await gate();
    expect(check).toHaveBeenCalledTimes(1);
    fail = false;
    t = GATE_ERROR_TTL_MS;
    expect(await gate()).toEqual({ open: true, reason: "ok" });
    expect(check).toHaveBeenCalledTimes(2);
  });
});

describe("review run 14 (M-4): a client-supplied id is resolved as the person first", () => {
  const fakeDb = (rpc: (fn: string, args: unknown) => { data: unknown; error: unknown }) =>
    ({
      rpc: async (fn: string, args: unknown) => rpc(fn, args),
      from: () => {
        const q = {
          select: () => q,
          eq: () => q,
          then: (ok: (v: { data: { id: string }[]; error: null }) => unknown) =>
            Promise.resolve({ data: [], error: null }).then(ok),
        };
        return q;
      },
    }) as unknown as Db;

  it("someone else's review: no ledger record; the removal then refuses on its own", async () => {
    const s = store();
    const subjects = createPrivacySubjects(
      fakeDb(() => ({ data: false, error: null })),
      randomUUID(),
    );
    await expect(
      guarded(
        ledgerOn(s, okDb()),
        () => subjects.review(randomUUID()),
        async () => {
          throw new DomainError("NOT_FOUND");
        },
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(s.objects.size).toBe(0);
  });

  it("my own review: written first, as the author's", async () => {
    const id = randomUUID();
    const subjects = createPrivacySubjects(
      fakeDb((fn, args) => ({
        data: fn === "privacy_ledger_my_review" && (args as { p_review: string }).p_review === id,
        error: null,
      })),
      randomUUID(),
    );
    expect(await subjects.review(id)).toEqual([
      { kind: "review", fields: [id], auth: "user", outcome: "author" },
    ]);
  });

  it("a review that cannot be checked: the removal is not attempted (fail closed)", async () => {
    const subjects = createPrivacySubjects(
      fakeDb(() => ({ data: null, error: { code: "PGRST202" } })),
      randomUUID(),
    );
    await expect(subjects.review(randomUUID())).rejects.toThrow();
  });

  it("a declined friend request: only a pending request to me", () => {
    const entry = (over: Partial<FriendEntry>) =>
      ({
        friendshipId: "f1",
        userId: "u",
        status: "pending",
        direction: "incoming",
        ...over,
      }) as FriendEntry;
    expect(declinedRequest([entry({})], "f1")).toEqual([
      { kind: "friendship", fields: ["f1"], auth: "user" },
    ]);
    expect(declinedRequest([entry({})], "someone-elses")).toEqual([]);
    expect(declinedRequest([entry({ direction: "outgoing" })], "f1")).toEqual([]);
    expect(declinedRequest([entry({ status: "accepted" })], "f1")).toEqual([]);
    expect(declinedRequest(null, "f1")).toEqual([]);
  });
});
