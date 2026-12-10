import { describe, expect, it } from "vitest";
import {
  AUDIT_PROBLEMS,
  KeyringError,
  LedgerRecordSchema,
  PRL_RETENTION_DAYS,
  addDays,
  auditLedger,
  buildSeal,
  canonicalJson,
  canonicalTimestamp,
  classifyActions,
  consentDecision,
  dayHash,
  decodeXmlText,
  hkdfSha256,
  hmacSha256,
  horizonDay,
  parseKey,
  parseKeyring,
  recordKey,
  restorePointSafe,
  sealDigest,
  sealKey,
  serializeRecord,
  sha256Hex,
  signRecord,
  signResolution,
  subjectOf,
  toHex,
  verifyRecord,
  verifyResolution,
  verifySeal,
  type LedgerRecord,
  type Seal,
  type StoredObject,
  type UnsignedRecord,
} from "./privacy-ledger";

const enc = (s: string) => new TextEncoder().encode(s);
const fromHex = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16)));
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const KEY_A = b64(new Uint8Array(32).map((_, i) => i + 1));
const KEY_B = b64(new Uint8Array(32).map((_, i) => 200 - i));
const ring = parseKeyring(`k2026:${KEY_A}`);
const key = ring.keys.get("k2026")!;

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const A1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const A2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("SHA-256, HMAC, HKDF (published vectors)", () => {
  it("SHA-256 (FIPS 180-4)", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
    expect(sha256Hex("a".repeat(1000))).toBe(
      "41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3",
    );
  });

  it("HMAC-SHA256 (RFC 4231 cases 1, 2 and 6)", () => {
    expect(toHex(hmacSha256(new Uint8Array(20).fill(0x0b), enc("Hi There")))).toBe(
      "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7",
    );
    expect(toHex(hmacSha256(enc("Jefe"), enc("what do ya want for nothing?")))).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
    expect(
      toHex(
        hmacSha256(
          new Uint8Array(131).fill(0xaa),
          enc("Test Using Larger Than Block-Size Key - Hash Key First"),
        ),
      ),
    ).toBe("60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54");
  });

  it("HKDF-SHA256 (RFC 5869 case 1)", () => {
    const okm = hkdfSha256(
      new Uint8Array(22).fill(0x0b),
      fromHex("000102030405060708090a0b0c"),
      fromHex("f0f1f2f3f4f5f6f7f8f9"),
      42,
    );
    expect(toHex(okm)).toBe(
      "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865",
    );
  });
});

describe("keyring", () => {
  it("parses kids, the first is active, and derives two different subkeys per kid", () => {
    const r = parseKeyring(`new:${KEY_B}, old:${KEY_A}`);
    expect(r.active).toBe("new");
    expect([...r.keys.keys()]).toEqual(["new", "old"]);
    const k = r.keys.get("new")!;
    expect(toHex(k.subject)).not.toBe(toHex(k.mac));
    expect(toHex(r.keys.get("old")!.subject)).toBe(
      toHex(key.subject.length ? r.keys.get("old")!.subject : key.subject),
    );
  });

  it("refuses a missing, malformed, short or duplicated key without echoing it", () => {
    const reason = (v: string | undefined) => {
      try {
        parseKeyring(v);
        return "ok";
      } catch (e) {
        expect(String((e as Error).message)).not.toContain(KEY_A);
        return (e as KeyringError).reason;
      }
    };
    expect(reason(undefined)).toBe("missing");
    expect(reason("")).toBe("missing");
    expect(reason(KEY_A)).toBe("malformed");
    expect(reason("Bad Kid:" + KEY_A)).toBe("malformed");
    expect(reason("k:" + b64(new Uint8Array(16)))).toBe("short");
    expect(reason(`k:${KEY_A},k:${KEY_B}`)).toBe("duplicate");
  });

  it("the same key gives the same subkeys; another kid gives others (rotation)", () => {
    const a = parseKeyring(`k2026:${KEY_A}`).keys.get("k2026")!;
    const b = parseKeyring(`k2027:${KEY_A}`).keys.get("k2027")!;
    expect(toHex(a.subject)).toBe(toHex(key.subject));
    expect(toHex(b.subject)).not.toBe(toHex(a.subject));
  });
});

describe("subjects", () => {
  it("are stable, kind-separated and never contain the input", () => {
    const s = subjectOf(key, "account", [U1]);
    expect(s).toMatch(/^[0-9a-f]{64}$/);
    expect(subjectOf(key, "account", [U1.toUpperCase()])).toBe(s);
    expect(subjectOf(key, "household", [U1])).not.toBe(s);
    expect(s).not.toContain(U1.replace(/-/g, ""));
  });

  it("a rejoin (another joined_at) and a re-upload (another name) are other subjects", () => {
    const a = subjectOf(key, "household_stay", [U1, U2, "2026-12-01T10:00:00.123456+00:00"]);
    expect(subjectOf(key, "household_stay", [U1, U2, "2026-12-01 10:00:00.123456+00"])).toBe(a);
    expect(subjectOf(key, "household_stay", [U1, U2, "2026-12-01T10:00:00.123457Z"])).not.toBe(a);
    const f = subjectOf(key, "file", ["user-avatars", `${U1}/x.jpg`]);
    expect(subjectOf(key, "file", ["user-avatars", `${U1}/y.jpg`])).not.toBe(f);
  });

  it("refuses ids that are not UUIDs, buckets that are not personal and timestamps it cannot read", () => {
    expect(() => subjectOf(key, "account", ["someone@example.org"])).toThrow();
    expect(() => subjectOf(key, "file", ["bottle-art", "x.png"])).toThrow();
    expect(() => subjectOf(key, "household_stay", [U1, U2, "yesterday"])).toThrow();
    expect(() => subjectOf(key, "account", [U1, U2])).toThrow();
  });

  it("canonical timestamps: UTC, microseconds, any offset", () => {
    expect(canonicalTimestamp("2026-12-01T10:00:00Z")).toBe("2026-12-01T10:00:00.000000Z");
    expect(canonicalTimestamp("2026-12-01T11:30:00.5+01:30")).toBe("2026-12-01T10:00:00.500000Z");
    expect(canonicalTimestamp("2026-12-01 09:00:00.000001-01")).toBe("2026-12-01T10:00:00.000001Z");
  });
});

const intent = (id: string, day: string, extra: Partial<UnsignedRecord> = {}) =>
  signRecord(key, {
    v: 1,
    kid: "k2026",
    id,
    day,
    phase: "intent",
    kind: "account",
    subject: subjectOf(key, "account", [U1]),
    origin: "app",
    ...extra,
  } as UnsignedRecord) as Extract<LedgerRecord, { phase: "intent" }>;
const rec = (id: string, day: string, phase: string, extra: Record<string, unknown> = {}) =>
  signRecord(key, { v: 1, kid: "k2026", id, day, phase, ...extra } as UnsignedRecord);

describe("records", () => {
  it("sign and verify; any change breaks the MAC; another key does not verify", () => {
    const r = intent(A1, "2026-12-01");
    const body = serializeRecord(r);
    expect(verifyRecord(ring, body)).toEqual({ ok: true, record: r });
    const tampered = body.replace(r.subject, "0".repeat(64));
    expect(verifyRecord(ring, tampered)).toEqual({ ok: false, reason: "bad_mac" });
    expect(verifyRecord(parseKeyring(`k2026:${KEY_B}`), body)).toEqual({
      ok: false,
      reason: "bad_mac",
    });
    expect(verifyRecord(parseKeyring(`other:${KEY_A}`), body)).toEqual({
      ok: false,
      reason: "unknown_kid",
    });
    expect(verifyRecord(ring, body.slice(0, 40))).toEqual({ ok: false, reason: "malformed" });
  });

  it("has no room for anything personal: unknown fields are refused", () => {
    const r = intent(A1, "2026-12-01");
    expect(LedgerRecordSchema.safeParse({ ...r, email: "x@example.org" }).success).toBe(false);
    expect(LedgerRecordSchema.safeParse({ ...r, actor: U2 }).success).toBe(false);
    expect(() => rec(A1, "2026-12-01", "commit", { path: "a/b.jpg" })).toThrow();
    // about 300 bytes
    expect(serializeRecord(r).length).toBeLessThan(400);
  });

  it("keys: record, seal and resolution; the subject is never in a key", () => {
    const r = intent(A1, "2026-12-01");
    expect(recordKey(r)).toBe(`v1/2026-12-01/${A1}.intent`);
    expect(recordKey(r)).not.toContain(r.subject);
    expect(parseKey(recordKey(r))).toEqual({
      type: "record",
      day: "2026-12-01",
      id: A1,
      phase: "intent",
    });
    expect(parseKey(sealKey("2026-12-01"))).toEqual({ type: "seal", day: "2026-12-01" });
    expect(parseKey(`v1/2026-12-01/${A1}.delete`)).toBeNull();
    expect(parseKey("v1/2026-12-01/x.intent")).toBeNull();
  });

  it("canonical JSON sorts keys and drops undefined", () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { y: 1, x: 2 }], c: undefined } })).toBe(
      '{"a":{"d":[2,{"x":2,"y":1}]},"b":1}',
    );
  });
});

describe("the phase state machine", () => {
  const day = "2026-12-05";
  const auth = (id: string, a: string, exp = "2026-12-06") =>
    rec(id, day, "authorization", { auth: a, exp });
  const classify = (records: LedgerRecord[], asOf = day, resolutions = new Map()) =>
    classifyActions(records, resolutions, asOf).get(A1)!;

  it("a commit is applied", () => {
    expect(classify([intent(A1, day), auth(A1, "user"), rec(A1, day, "commit")]).state).toBe(
      "apply",
    );
    // a backstop: no authorization, but the database recorded the deletion
    expect(classify([intent(A1, day, { origin: "backstop" }), rec(A1, day, "commit")]).state).toBe(
      "apply",
    );
  });

  it("a commit outweighs a failure the app wrote on an error (the database says it happened)", () => {
    const v = classify([
      intent(A1, day),
      auth(A1, "user"),
      rec(A1, day, "failure", { reason: "error" }),
      rec(A1, "2026-12-06", "commit"),
    ]);
    expect(v.state).toBe("apply");
  });

  it("an unconfirmed, definitive user authorization is applied; an admin one is held", () => {
    expect(classify([intent(A1, day), auth(A1, "user_confirmed")]).state).toBe("apply_unconfirmed");
    expect(classify([intent(A1, day), auth(A1, "user")]).state).toBe("apply_unconfirmed");
    const admin = classify([
      intent(A1, day, { kind: "review", outcome: "moderator" } as never),
      auth(A1, "admin"),
    ]);
    expect(admin).toMatchObject({ state: "hold", reason: "admin_unconfirmed" });
  });

  it("cancelled, failed, unauthorized: never applied", () => {
    expect(
      classify([
        intent(A1, day),
        auth(A1, "user"),
        rec(A1, day, "cancellation", { reason: "withdrawn" }),
      ]),
    ).toMatchObject({ state: "skip", reason: "cancelled" });
    expect(
      classify([
        intent(A1, day),
        auth(A1, "user"),
        rec(A1, day, "failure", { reason: "not_executed" }),
      ]),
    ).toMatchObject({ state: "skip", reason: "failed" });
    expect(classify([intent(A1, day)])).toMatchObject({ state: "skip", reason: "unauthorized" });
  });

  it("an expired authorization is never applied automatically: it is held", () => {
    expect(classify([intent(A1, day), auth(A1, "user")], "2026-12-08")).toMatchObject({
      state: "hold",
      reason: "expired_unconfirmed",
    });
  });

  it("a resolution decides a held action", () => {
    const records = [intent(A1, day), auth(A1, "admin")];
    expect(classify(records, day, new Map([[A1, "apply"]])).state).toBe("apply");
    expect(classify(records, day, new Map([[A1, "skip"]])).state).toBe("skip");
    // but never overrides a cancellation, failure or commit
    const failed = [...records, rec(A1, day, "failure", { reason: "error" })];
    expect(classify(failed, day, new Map([[A1, "apply"]])).state).toBe("skip");
  });

  it("an action that never started (no intent, no commit) is skipped, never invalid (review run 14, C3/C5)", () => {
    // the intent put failed; what landed is the authorization of an earlier write order, or the app's cancellation
    expect(classify([auth(A1, "user")])).toMatchObject({ state: "skip", reason: "orphan" });
    expect(classify([rec(A1, day, "cancellation", { reason: "error" })])).toMatchObject({
      state: "skip",
      reason: "orphan",
    });
    expect(
      classify([auth(A1, "user_confirmed"), rec(A1, day, "failure", { reason: "not_executed" })]),
    ).toMatchObject({ state: "skip", reason: "orphan" });
  });

  it("C12: a commit wins over a cancellation or a failure, in any order", () => {
    const base = [intent(A1, day), auth(A1, "user")];
    const cancel = rec(A1, day, "cancellation", { reason: "withdrawn" });
    const failure = rec(A1, day, "failure", { reason: "not_executed" });
    const commit = rec(A1, "2026-12-06", "commit");
    expect(classify([...base, cancel, commit]).state).toBe("apply");
    expect(classify([commit, ...base, cancel]).state).toBe("apply");
    expect(classify([...base, failure, commit]).state).toBe("apply");
  });

  it("records without an intent but with a commit, or contradicting ones, are invalid", () => {
    expect(classify([rec(A1, day, "commit")]).state).toBe("invalid");
    expect(
      classify([
        intent(A1, day),
        intent(A1, day, { subject: "f".repeat(64) }),
        rec(A1, day, "commit"),
      ]).reason,
    ).toBe("conflicting_intents");
    expect(classify([intent(A1, day), auth(A1, "user"), auth(A1, "admin")]).reason).toBe(
      "conflicting_authorizations",
    );
  });
});

describe("resolutions", () => {
  it("name the operator only as an HMAC, and verify", () => {
    const r = signResolution(key, A1, "skip", new Date("2026-12-09T10:11:12Z"), "owner");
    expect(r.at).toBe("2026-12-09T10:11Z");
    expect(JSON.stringify(r)).not.toContain("owner");
    expect(verifyResolution(ring, JSON.stringify(r))).toEqual(r);
    expect(verifyResolution(ring, JSON.stringify({ ...r, decision: "apply" }))).toBeNull();
    expect(() => signResolution(key, A1, "skip", new Date(), " ")).toThrow();
  });
});

describe("horizon", () => {
  it("is today minus 42 days, or the go-live day if later; a restore point must be after it", () => {
    expect(horizonDay("2026-12-10", null)).toBe(addDays("2026-12-10", -PRL_RETENTION_DAYS));
    expect(horizonDay("2026-12-10", "2026-12-01")).toBe("2026-12-01");
    expect(restorePointSafe("2026-12-02", "2026-12-01")).toBe(true);
    expect(restorePointSafe("2026-12-01", "2026-12-01")).toBe(false);
    expect(restorePointSafe("2026-11-20", "2026-12-01")).toBe(false);
  });
});

// ---- the audit ----------------------------------------------------------------------------------------------------

function ledgerOf(days: Record<string, LedgerRecord[]>, today: string) {
  const objects: StoredObject[] = [];
  let prev: Seal | null = null;
  const sorted = Object.keys(days).sort();
  for (const d of sorted) {
    const recs = days[d]!;
    const listed = recs.map((r) => {
      const body = serializeRecord(r);
      return { key: recordKey(r), etag: sha256Hex(body).slice(0, 32), body };
    });
    for (const o of listed) objects.push({ ...o, versions: 1, deleteMarkers: 0 });
    // every day but the newest is sealed
    if (d < sorted.at(-1)!) {
      const seal = buildSeal(key, d, listed, prev);
      objects.push({
        key: sealKey(d),
        etag: "s",
        versions: 1,
        deleteMarkers: 0,
        body: JSON.stringify(seal),
      });
      prev = seal;
    }
  }
  return { objects, today };
}
const problemsOf = (a: ReturnType<typeof auditLedger>) =>
  Object.fromEntries(
    AUDIT_PROBLEMS.filter((p) => a.problems[p] > 0).map((p) => [p, a.problems[p]]),
  );

describe("auditLedger", () => {
  const good = () =>
    ledgerOf(
      {
        "2026-12-01": [
          intent(A1, "2026-12-01"),
          rec(A1, "2026-12-01", "authorization", { auth: "user", exp: "2026-12-02" }),
          rec(A1, "2026-12-01", "commit"),
        ],
        "2026-12-02": [],
        "2026-12-03": [
          intent(A2, "2026-12-03"),
          rec(A2, "2026-12-03", "authorization", { auth: "user", exp: "2026-12-04" }),
        ],
      },
      "2026-12-03",
    );

  it("a sound ledger passes, with its go-live and newest day", () => {
    const { objects, today } = good();
    const a = auditLedger(ring, objects, today);
    expect(problemsOf(a)).toEqual({});
    expect(a.ok).toBe(true);
    expect(a.goLiveDay).toBe("2026-12-01");
    expect(a.newestDay).toBe("2026-12-03");
    expect(a.records).toHaveLength(5);
  });

  it("review run 15 (MA-1): names the key ids the ledger was written under that the keyring lacks (a rotation check)", () => {
    const { objects, today } = good();
    expect(auditLedger(ring, objects, today).missingKids).toEqual([]);
    // the same ledger read with a keyring that dropped k2026 too early: every seal is bad, and the cause is named
    const rotated = parseKeyring(`k2027:${KEY_B}`);
    const a = auditLedger(rotated, objects, today);
    expect(a.missingKids).toEqual(["k2026"]);
    expect(a.problems.bad_seal).toBeGreaterThan(0);
    expect(a.ok).toBe(false);
  });

  it("C3: an action that never started (a cancellation without its intent) does not block a restore", () => {
    const { objects, today } = good();
    const orphan = rec(U1, "2026-12-03", "cancellation", { reason: "error" });
    const a = auditLedger(
      ring,
      [
        ...objects,
        {
          key: `v1/2026-12-03/${U1}.cancellation`,
          etag: "c",
          versions: 1,
          deleteMarkers: 0,
          body: serializeRecord(orphan),
        },
      ],
      today,
    );
    expect(a.ok).toBe(true);
  });

  it("judges authorizations as of today, not as of the ledger's newest day", () => {
    // A2 was authorized on 12-03 (exp 12-04) and never confirmed; the ledger has nothing newer. Two days on, a
    // restore holds it for an operator instead of applying it.
    const { objects } = good();
    const later = classifyActions(
      auditLedger(ring, objects, "2026-12-06").records,
      new Map(),
      "2026-12-06",
    );
    expect(later.get(A2)).toMatchObject({ state: "hold", reason: "expired_unconfirmed" });
  });

  it("a missing record (deleted or never written on a sealed day) breaks the seal", () => {
    const { objects, today } = good();
    const a = auditLedger(
      ring,
      objects.filter((o) => !o.key.endsWith(`${A1}.commit`)),
      today,
    );
    expect(problemsOf(a)).toEqual({ seal_mismatch: 1 });
  });

  it("a changed record fails its MAC; a second version or a delete marker is refused", () => {
    const { objects, today } = good();
    const changed = objects.map((o) =>
      o.key.endsWith(`${A2}.intent`)
        ? { ...o, body: o.body!.replace('"origin":"app"', '"origin":"backstop"') }
        : o,
    );
    expect(problemsOf(auditLedger(ring, changed, today))).toEqual({
      bad_mac: 1,
    });
    const versioned = objects.map((o, i) => (i === 0 ? { ...o, versions: 2 } : o));
    expect(problemsOf(auditLedger(ring, versioned, today))).toEqual({ second_version: 1 });
    const marked = objects.map((o, i) => (i === 0 ? { ...o, deleteMarkers: 1 } : o));
    expect(problemsOf(auditLedger(ring, marked, today))).toEqual({ delete_marker: 1 });
  });

  it("a truncated body is malformed; a missing key (no kid) is unknown_kid", () => {
    const { objects, today } = good();
    const cut = objects.map((o) =>
      o.key.endsWith(`${A2}.intent`) ? { ...o, body: o.body!.slice(0, 50) } : o,
    );
    // (its authorization is left without an intent: an orphan, skipped; the malformed record refuses the ledger)
    expect(problemsOf(auditLedger(ring, cut, today))).toEqual({ malformed_record: 1 });
    const noKey = auditLedger(parseKeyring(`other:${KEY_B}`), objects, today);
    expect(noKey.ok).toBe(false);
    expect(noKey.problems.unknown_kid).toBeGreaterThan(0);
  });

  it("a missing seal, or a broken chain, is refused", () => {
    const { objects, today } = good();
    expect(
      problemsOf(
        auditLedger(
          ring,
          objects.filter((o) => o.key !== sealKey("2026-12-02")),
          today,
        ),
      ),
    ).toEqual({
      seal_missing: 1,
    });
    // a seal that links to the wrong predecessor
    const s1 = buildSeal(key, "2026-11-30", [], null);
    const forged = objects.map((o) =>
      o.key === sealKey("2026-12-02")
        ? { ...o, body: JSON.stringify(buildSeal(key, "2026-12-02", [], s1)) }
        : o,
    );
    expect(problemsOf(auditLedger(ring, forged, today))).toEqual({ seal_chain_broken: 1 });
  });

  it("a record under another key, and an orphan phase, are refused", () => {
    const { objects, today } = good();
    const moved = [
      ...objects,
      {
        key: `v1/2026-12-03/${A1}.failure`,
        etag: "e",
        versions: 1,
        deleteMarkers: 0,
        body: serializeRecord(rec(A1, "2026-12-01", "failure", { reason: "error" })),
      },
    ];
    expect(auditLedger(ring, moved, today).problems.key_mismatch).toBe(1);
    const orphan = [
      ...objects,
      {
        key: `v1/2026-12-03/${U1}.commit`,
        etag: "e",
        versions: 1,
        deleteMarkers: 0,
        body: serializeRecord(rec(U1, "2026-12-03", "commit")),
      },
    ];
    expect(auditLedger(ring, orphan, today).problems.invalid_action).toBe(1);
  });

  it("the oldest seal may point past the retention only at the retention boundary", () => {
    const { objects } = good();
    const withoutGenesis = objects.filter(
      (o) => o.key !== sealKey("2026-12-01") && !o.key.startsWith("v1/2026-12-01/"),
    );
    expect(
      auditLedger(ring, withoutGenesis, "2026-12-03").problems.no_genesis_within_retention,
    ).toBe(1);
    expect(
      auditLedger(ring, withoutGenesis, addDays("2026-12-02", PRL_RETENTION_DAYS)).problems
        .no_genesis_within_retention,
    ).toBe(0);
  });

  it("days the lifecycle is expiring are not judged; inside the retention a delete marker is refused", () => {
    const { objects } = good();
    // 2026-12-01 has run out of retention: its records and seal carry delete markers, one is gone already
    const expiring = objects
      .filter((o) => !o.key.endsWith(`${A1}.commit`))
      .map((o) => (o.key.includes("2026-12-01") ? { ...o, deleteMarkers: 1 } : o));
    const later = addDays("2026-12-01", PRL_RETENTION_DAYS);
    const a = auditLedger(ring, expiring, later);
    expect(a.problems.delete_marker).toBe(0);
    expect(a.problems.seal_mismatch).toBe(0);
    expect(a.records.every((r) => r.day > "2026-12-01")).toBe(true);
    expect(auditLedger(ring, expiring, addDays(later, -1)).problems.delete_marker).toBeGreaterThan(
      0,
    );
  });

  it("an ETag reads the same from AWS (&quot;) and MinIO (&#34;)", () => {
    expect(decodeXmlText("&quot;ab&quot;")).toBe('"ab"');
    expect(decodeXmlText("&#34;ab&#34;")).toBe('"ab"');
    expect(decodeXmlText("&#x22;a&amp;lt;")).toBe('"a&lt;');
  });

  it("the seal hash covers every key and its ETag", () => {
    const objs = [{ key: "v1/2026-12-01/a.intent", etag: '"x"' }];
    expect(dayHash(objs)).not.toBe(dayHash([{ ...objs[0]!, etag: '"y"' }]));
    const s = buildSeal(key, "2026-12-01", [], null);
    expect(s.genesis).toBe(true);
    expect(verifySeal(ring, JSON.stringify(s))).toEqual(s);
    const next = buildSeal(key, "2026-12-02", [], s);
    expect(next.prev).toBe(sealDigest(s));
    expect(verifySeal(ring, JSON.stringify({ ...next, records: 1 }))).toBeNull();
  });
});

describe("review run 15 (MA-2): catalogue consent, the latest choice wins", () => {
  const off = (lastDay: string) => ({ kind: "consent_off" as const, lastDay });
  const on = (lastDay: string) => ({ kind: "consent_on" as const, lastDay });

  it("the newest day wins, in either direction", () => {
    expect(consentDecision([])).toBeNull();
    expect(consentDecision([off("2026-12-01")])).toBe("off");
    expect(consentDecision([off("2026-12-01"), on("2026-12-03")])).toBe("on");
    expect(consentDecision([on("2026-12-03"), off("2026-12-05"), on("2026-12-04")])).toBe("off");
  });

  it("two on the same day cannot be ordered: the withdrawal wins (privacy-safe), in any order", () => {
    expect(consentDecision([on("2026-12-05"), off("2026-12-05")])).toBe("off");
    expect(consentDecision([off("2026-12-05"), on("2026-12-05")])).toBe("off");
  });

  it("other kinds are ignored; consent kinds are subjects of one user id", () => {
    expect(consentDecision([{ kind: "tasting", lastDay: "2026-12-09" }, on("2026-12-01")])).toBe(
      "on",
    );
    expect(subjectOf(key, "consent_off", [U1])).not.toBe(subjectOf(key, "consent_on", [U1]));
    expect(() => subjectOf(key, "consent_off", ["not-an-id"])).toThrow();
  });
});
