import { z } from "zod";

/**
 * THE PRIVACY RECOVERY LEDGER (PRL): the pure part. docs/sprints/privacy-recovery-ledger/ADR-001-privacy-recovery-ledger.md.
 *
 * A restore brings the database back as it was at the restore point. Everything people did after that point is lost,
 * including what removed their data: an account deleted, a photo removed, a review taken down. The ledger is a
 * write-once record of those removals, kept outside Supabase for 42 days, so a restore can remove them again even
 * when the old database is gone.
 *
 * What a record holds, and nothing else (the schema below is strict, so nothing else can creep in):
 *   v, kid, id (a random action id), phase, day (UTC date), and per phase: kind + subject (HMAC) + origin + outcome
 *   (intent), auth + exp (authorization), reason (failure, cancellation), and the record's own MAC.
 * Never a name, an e-mail address, a path, content, an IP address or who did it. The subject is an HMAC-SHA256 under
 * a key the ledger store never sees: without the key a record identifies no one; with the key it can only confirm
 * whether a KNOWN id was removed. That is pseudonymous personal data (GDPR Art. 4(5)), never anonymous.
 *
 * Everything here is pure and synchronous: SHA-256, HMAC and HKDF are implemented below (checked against the
 * published test vectors in privacy-ledger.test.ts, and against node:crypto in the app's tests).
 */

// ---- Constants ---------------------------------------------------------------------------------------------------

export const PRL_VERSION = 1 as const;
/** Days a record is kept (35-day dumps + 7 days margin). The bucket's Object Lock and lifecycle use the same number. */
export const PRL_RETENTION_DAYS = 42;
/** An authorization without a commit, failure or cancellation is no longer acted on this many days after its day. */
export const PRL_AUTH_TTL_DAYS = 1;
/** The relay closes an intent whose deletion never reached the database after this long (a failure). */
export const PRL_INTENT_TIMEOUT_MINUTES = 15;

/**
 * What the ledger records. Each kind's subject is the HMAC of exactly these fields (in this order), so the same entity
 * always has the same subject and a re-created one (a new id, a new joined_at) never matches.
 *  - account: user id (a re-registration with the same e-mail gets a new id, and e-mail is never hashed)
 *  - household: household id
 *  - household_stay: household id, user id, joined_at (leaving, or being removed; a rejoin has a new joined_at)
 *  - file: bucket, object name (names are random: a re-upload has a new name)
 *  - tasting, review, friendship, push (subscription), conversation, submission (bottle-library photo): their id
 *  - rack_stay, request: reserved for the Shared Racks follow-up (migration 0066), not written on main.
 *  - consent_off, consent_on: user id. Not deletions: a person's catalogue consent withdrawn (catalog_contribute became
 *    false, which forgets their signals) and that withdrawal undone. A restore applies each person's LATEST one
 *    (consentDecision below), so an executed withdrawal is not undone by a restore and a later change of mind is not
 *    overruled by an older withdrawal.
 */
export const PRL_KINDS = [
  "account",
  "household",
  "household_stay",
  "file",
  "tasting",
  "review",
  "friendship",
  "push",
  "conversation",
  "submission",
  "rack_stay",
  "request",
  "consent_off",
  "consent_on",
] as const;
export type PrlKind = (typeof PRL_KINDS)[number];

export const PRL_FIELDS: Record<PrlKind, readonly string[]> = {
  account: ["user_id"],
  household: ["household_id"],
  household_stay: ["household_id", "user_id", "joined_at"],
  file: ["bucket", "name"],
  tasting: ["tasting_id"],
  review: ["review_id"],
  friendship: ["friendship_id"],
  push: ["subscription_id"],
  conversation: ["conversation_id"],
  submission: ["submission_id"],
  rack_stay: ["rack_id", "user_id", "joined_at"],
  request: ["request_id"],
  consent_off: ["user_id"],
  consent_on: ["user_id"],
};

/** Buckets that hold people's own files. Deletions in other buckets (catalogue pictures) are not privacy actions. */
export const PRL_PERSONAL_BUCKETS = [
  "bottle-images",
  "bottle-submissions",
  "tasting-images",
  "user-avatars",
] as const;

export const PRL_PHASES = ["intent", "authorization", "commit", "cancellation", "failure"] as const;
export type PrlPhase = (typeof PRL_PHASES)[number];

/**
 * Who authorized it, and how definitively. Only these three exist; a dialog that was merely opened authorizes nothing
 * and is never recorded.
 *  - user_confirmed: the confirmed final step of a flow that asks for confirmation again (account deletion: the person
 *    typed their e-mail address in the signed-in session; household deletion: the owner confirmed in the dialog)
 *  - user: the person's own explicit, confirmed delete of one thing (a photo, a review, a friend, a subscription)
 *  - admin: an admin's decision (moderation). Never applied without a commit; a person resolves it (CLI).
 */
export const PRL_AUTHS = ["user_confirmed", "user", "admin"] as const;
export type PrlAuth = (typeof PRL_AUTHS)[number];

/**
 * Where an intent came from: the app's own path (app), the deletion request registered while the ledger was down and
 * carried out later (deferred), or the relay, for a deletion the database recorded without an intent: a path that
 * bypassed the app (backstop), a file that went with an account, household or submission (scope), or an expected
 * system clean-up (system: a push endpoint the push service reported gone, an upload undone within minutes).
 */
export const PRL_ORIGINS = ["app", "deferred", "backstop", "scope", "system"] as const;
export type PrlOrigin = (typeof PRL_ORIGINS)[number];

/** What the action did, where a kind has more than one way: a review deleted by its author or removed by a moderator. */
export const PRL_OUTCOMES = ["author", "moderator"] as const;
export const PRL_REASONS = ["not_executed", "error", "withdrawn", "precondition"] as const;

// ---- Days ----------------------------------------------------------------------------------------------------------

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const dayOf = (d: Date): string => d.toISOString().slice(0, 10);
export function addDays(day: string, n: number): string {
  const t = Date.parse(`${day}T00:00:00Z`);
  if (!DAY.test(day) || Number.isNaN(t)) throw new Error("bad day");
  return dayOf(new Date(t + n * 86_400_000));
}
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

// ---- SHA-256, HMAC, HKDF (FIPS 180-4, RFC 2104, RFC 5869) ------------------------------------------------------------

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256(data: Uint8Array): Uint8Array {
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bits = data.length * 8;
  const padded = new Uint8Array(Math.ceil((data.length + 9) / 64) * 64);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bits / 0x1_0000_0000));
  view.setUint32(padded.length - 4, bits >>> 0);
  const w = new Uint32Array(64);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!;
      const b = w[i - 2]!;
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = [h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7]!];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[i]! + w[i]!) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0]! + a) >>> 0;
    h[1] = (h[1]! + b) >>> 0;
    h[2] = (h[2]! + c) >>> 0;
    h[3] = (h[3]! + d) >>> 0;
    h[4] = (h[4]! + e) >>> 0;
    h[5] = (h[5]! + f) >>> 0;
    h[6] = (h[6]! + g) >>> 0;
    h[7] = (h[7]! + hh) >>> 0;
  }
  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) ov.setUint32(i * 4, h[i]!);
  return out;
}

export function hmacSha256(key: Uint8Array, data: Uint8Array): Uint8Array {
  const block = new Uint8Array(64);
  block.set(key.length > 64 ? sha256(key) : key);
  const inner = new Uint8Array(64 + data.length);
  const outer = new Uint8Array(64 + 32);
  for (let i = 0; i < 64; i++) {
    inner[i] = block[i]! ^ 0x36;
    outer[i] = block[i]! ^ 0x5c;
  }
  inner.set(data, 64);
  outer.set(sha256(inner), 64);
  return sha256(outer);
}

/** HKDF-SHA256 (RFC 5869), up to 255 blocks. */
export function hkdfSha256(
  ikm: Uint8Array,
  salt: Uint8Array,
  info: Uint8Array,
  length: number,
): Uint8Array {
  const prk = hmacSha256(salt.length ? salt : new Uint8Array(32), ikm);
  const out = new Uint8Array(length);
  let prev: Uint8Array = new Uint8Array(0);
  for (let i = 1, pos = 0; pos < length; i++) {
    const msg = new Uint8Array(prev.length + info.length + 1);
    msg.set(prev);
    msg.set(info, prev.length);
    msg[msg.length - 1] = i;
    prev = hmacSha256(prk, msg);
    out.set(prev.subarray(0, Math.min(32, length - pos)), pos);
    pos += 32;
  }
  return out;
}

const utf8 = (s: string) => new TextEncoder().encode(s);
export const toHex = (b: Uint8Array): string =>
  Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export const sha256Hex = (s: string | Uint8Array): string =>
  toHex(sha256(typeof s === "string" ? utf8(s) : s));

/** Equal-length strings compared without an early exit. */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ---- Keys --------------------------------------------------------------------------------------------------------

/** One key per kid: its two derived subkeys. The master key itself is never used directly. */
export interface LedgerKey {
  kid: string;
  subject: Uint8Array;
  mac: Uint8Array;
}
export interface Keyring {
  /** The kid new records are written with. */
  active: string;
  keys: ReadonlyMap<string, LedgerKey>;
}

const KID = /^[a-z0-9][a-z0-9-]{0,15}$/;
const SALT = utf8("cellr-privacy-recovery-ledger-v1");

function fromBase64(s: string): Uint8Array | null {
  const std = s.replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(std)) return null;
  const clean = std.replace(/=+$/, "");
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const out: number[] = [];
  let buf = 0;
  let n = 0;
  for (const ch of clean) {
    buf = (buf << 6) | alphabet.indexOf(ch);
    n += 6;
    if (n >= 8) {
      n -= 8;
      out.push((buf >> n) & 0xff);
    }
  }
  return new Uint8Array(out);
}

export function deriveLedgerKey(kid: string, master: Uint8Array): LedgerKey {
  return {
    kid,
    subject: hkdfSha256(master, SALT, utf8(`subject:${kid}`), 32),
    mac: hkdfSha256(master, SALT, utf8(`mac:${kid}`), 32),
  };
}

export class KeyringError extends Error {
  constructor(readonly reason: "missing" | "malformed" | "short" | "duplicate") {
    super(`privacy ledger keyring ${reason}`);
    this.name = "KeyringError";
  }
}

/**
 * The key environment variable: `kid:base64(32+ random bytes)`, several separated by commas, the FIRST being the one
 * new records are written with (rotation: put the new kid first, keep the old ones until their records have expired).
 * The value is never logged; errors say only what is wrong with it.
 */
export function parseKeyring(value: string | undefined | null): Keyring {
  const parts = (value ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) throw new KeyringError("missing");
  const keys = new Map<string, LedgerKey>();
  for (const p of parts) {
    const i = p.indexOf(":");
    const kid = i > 0 ? p.slice(0, i) : "";
    const raw = i > 0 ? fromBase64(p.slice(i + 1)) : null;
    if (!KID.test(kid) || !raw) throw new KeyringError("malformed");
    if (raw.length < 32) throw new KeyringError("short");
    if (keys.has(kid)) throw new KeyringError("duplicate");
    keys.set(kid, deriveLedgerKey(kid, raw));
  }
  return { active: parts[0]!.slice(0, parts[0]!.indexOf(":")), keys };
}

// ---- Subjects ----------------------------------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * A timestamp as the database stores it, always written the same way: `YYYY-MM-DDTHH:MM:SS.ffffffZ` in UTC with six
 * fractional digits (Postgres keeps microseconds). Accepts what PostgREST and psql print (`+00:00`, `+00`, a space for
 * `T`, 0 to 6 fractional digits, any offset).
 */
export function canonicalTimestamp(value: string): string {
  const m =
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}(?::?\d{2})?)$/.exec(
      value.trim(),
    );
  if (!m) throw new Error("bad timestamp");
  const [, y, mo, d, h, mi, s, frac = "", zone] = m;
  let offsetMin = 0;
  if (zone !== "Z") {
    const sign = zone!.startsWith("-") ? -1 : 1;
    const digits = zone!.slice(1).replace(":", "");
    offsetMin = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4) || "0"));
  }
  const ms = Date.UTC(+y!, +mo! - 1, +d!, +h!, +mi!, +s!) - offsetMin * 60_000;
  return `${new Date(ms).toISOString().slice(0, 19)}.${frac.padEnd(6, "0")}Z`;
}

/** The fields of one subject, checked and written canonically. Throws on anything unexpected. */
export function subjectFields(kind: PrlKind, fields: readonly string[]): string[] {
  const names = PRL_FIELDS[kind];
  if (fields.length !== names.length) throw new Error("bad subject fields");
  return fields.map((value, i) => {
    const name = names[i]!;
    if (name === "joined_at") return canonicalTimestamp(value);
    if (name === "bucket") {
      if (!(PRL_PERSONAL_BUCKETS as readonly string[]).includes(value))
        throw new Error("bad bucket");
      return value;
    }
    if (name === "name") {
      if (!value || value.length > 1024 || value.startsWith("/")) throw new Error("bad name");
      return value;
    }
    const v = value.toLowerCase();
    if (!UUID.test(v)) throw new Error("bad id");
    return v;
  });
}

/** HMAC-SHA256(K_subject, kind ␟ field ␟ field …), hex. */
export function subjectOf(key: LedgerKey, kind: PrlKind, fields: readonly string[]): string {
  const canon = subjectFields(kind, fields);
  return toHex(hmacSha256(key.subject, utf8([kind, ...canon].join("\u001f"))));
}

// ---- Records -----------------------------------------------------------------------------------------------------

const hex64 = z.string().regex(/^[0-9a-f]{64}$/);
const base = {
  v: z.literal(PRL_VERSION),
  kid: z.string().regex(KID),
  id: z.string().regex(UUID),
  day: z.string().regex(DAY),
  mac: hex64,
};

export const LedgerRecordSchema = z.discriminatedUnion("phase", [
  z
    .object({
      ...base,
      phase: z.literal("intent"),
      kind: z.enum(PRL_KINDS),
      subject: hex64,
      origin: z.enum(PRL_ORIGINS),
      outcome: z.enum(PRL_OUTCOMES).optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      phase: z.literal("authorization"),
      auth: z.enum(PRL_AUTHS),
      exp: z.string().regex(DAY),
    })
    .strict(),
  z.object({ ...base, phase: z.literal("commit") }).strict(),
  z.object({ ...base, phase: z.literal("cancellation"), reason: z.enum(PRL_REASONS) }).strict(),
  z.object({ ...base, phase: z.literal("failure"), reason: z.enum(PRL_REASONS) }).strict(),
]);
export type LedgerRecord = z.infer<typeof LedgerRecordSchema>;
export type UnsignedRecord = LedgerRecord extends infer R
  ? R extends LedgerRecord
    ? Omit<R, "mac">
    : never
  : never;

/** JSON with sorted keys and no whitespace: the bytes the MAC and the hashes are taken over. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const o = value as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
    .join(",")}}`;
}

const macOf = (key: LedgerKey, unsigned: object) =>
  toHex(hmacSha256(key.mac, utf8(canonicalJson(unsigned))));

export function signRecord(key: LedgerKey, unsigned: UnsignedRecord): LedgerRecord {
  if (unsigned.kid !== key.kid) throw new Error("kid mismatch");
  const record = { ...unsigned, mac: macOf(key, unsigned) };
  return LedgerRecordSchema.parse(record);
}

export type VerifyResult =
  | { ok: true; record: LedgerRecord }
  | { ok: false; reason: "malformed" | "unknown_kid" | "bad_mac" };

/** Parses and checks one stored record: its shape, a kid we hold, and its MAC. */
export function verifyRecord(keyring: Keyring, body: string): VerifyResult {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return { ok: false, reason: "malformed" };
  }
  const parsed = LedgerRecordSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: "malformed" };
  const key = keyring.keys.get(parsed.data.kid);
  if (!key) return { ok: false, reason: "unknown_kid" };
  const { mac, ...unsigned } = parsed.data;
  if (!constantTimeEqual(mac, macOf(key, unsigned))) return { ok: false, reason: "bad_mac" };
  return { ok: true, record: parsed.data };
}

export const serializeRecord = (r: LedgerRecord): string => canonicalJson(r);

/** Where a record is stored. The subject is never part of a key. */
export const recordKey = (r: Pick<LedgerRecord, "day" | "id" | "phase">): string =>
  `v1/${r.day}/${r.id}.${r.phase}`;
export const sealKey = (day: string): string => `v1/seal/${day}`;
export const resolutionKey = (actionId: string): string => `v1/resolution/${actionId}`;

export type ParsedKey =
  | { type: "record"; day: string; id: string; phase: PrlPhase }
  | { type: "seal"; day: string }
  | { type: "resolution"; id: string };

export function parseKey(key: string): ParsedKey | null {
  let m = /^v1\/(\d{4}-\d{2}-\d{2})\/([0-9a-f-]{36})\.([a-z]+)$/.exec(key);
  if (m && UUID.test(m[2]!) && (PRL_PHASES as readonly string[]).includes(m[3]!))
    return { type: "record", day: m[1]!, id: m[2]!, phase: m[3] as PrlPhase };
  m = /^v1\/seal\/(\d{4}-\d{2}-\d{2})$/.exec(key);
  if (m) return { type: "seal", day: m[1]! };
  m = /^v1\/resolution\/([0-9a-f-]{36})$/.exec(key);
  if (m && UUID.test(m[1]!)) return { type: "resolution", id: m[1]! };
  return null;
}

// ---- Seals -------------------------------------------------------------------------------------------------------

/**
 * A day's seal, written once the day is over and every record of it is in: how many records, how many commits, a
 * SHA-256 over the day's keys and their ETags (sorted), and the SHA-256 of the previous seal. The first one is the
 * genesis (the ledger's go-live day). A seal is write-once like the records, so the chain shows a record that was
 * removed, added late or changed.
 */
export const SealSchema = z
  .object({
    v: z.literal(PRL_VERSION),
    kid: z.string().regex(KID),
    day: z.string().regex(DAY),
    records: z.number().int().min(0),
    commits: z.number().int().min(0),
    hash: hex64,
    prev: hex64.nullable(),
    genesis: z.boolean(),
    mac: hex64,
  })
  .strict();
export type Seal = z.infer<typeof SealSchema>;

/**
 * The text of an S3 XML element: the five named entities and numeric ones. AWS writes an ETag's quotes as `&quot;`,
 * MinIO as `&#34;`; both must come out as the same ETag.
 */
export function decodeXmlText(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|quot|apos|lt|gt|amp);/g, (_, e: string) => {
    if (e[0] === "#") {
      const code =
        e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return ({ quot: '"', apos: "'", lt: "<", gt: ">", amp: "&" } as Record<string, string>)[e]!;
  });
}

export interface ListedObject {
  key: string;
  etag: string;
}

/** The hash a seal holds over one day's records (keys under `v1/<day>/`). */
export function dayHash(objects: readonly ListedObject[]): string {
  const lines = objects
    .map((o) => `${o.key} ${o.etag.replace(/"/g, "")}`)
    .sort()
    .join("\n");
  return sha256Hex(lines);
}

export const sealDigest = (seal: Seal): string => sha256Hex(canonicalJson(seal));

export function buildSeal(
  key: LedgerKey,
  day: string,
  objects: readonly ListedObject[],
  previous: Seal | null,
): Seal {
  const records = objects.filter((o) => parseKey(o.key)?.type === "record");
  const unsigned = {
    v: PRL_VERSION,
    kid: key.kid,
    day,
    records: records.length,
    commits: records.filter((o) => o.key.endsWith(".commit")).length,
    hash: dayHash(records),
    prev: previous ? sealDigest(previous) : null,
    genesis: previous === null,
  };
  return SealSchema.parse({ ...unsigned, mac: macOf(key, unsigned) });
}

export function verifySeal(keyring: Keyring, body: string): Seal | null {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return null;
  }
  const parsed = SealSchema.safeParse(raw);
  if (!parsed.success) return null;
  const key = keyring.keys.get(parsed.data.kid);
  if (!key) return null;
  const { mac, ...unsigned } = parsed.data;
  return constantTimeEqual(mac, macOf(key, unsigned)) ? parsed.data : null;
}

// ---- Resolutions (the manual procedure for what cannot be decided automatically) -----------------------------------

/**
 * An operator's decision on one held action, written by the restore CLI under the owner's read role: apply or skip,
 * when (to the minute), and by whom as an HMAC of the operator's label under the subject key (so the entry names no
 * one in clear). Write-once like everything else; a later restore honours it.
 */
export const ResolutionSchema = z
  .object({
    v: z.literal(PRL_VERSION),
    kid: z.string().regex(KID),
    id: z.string().regex(UUID),
    decision: z.enum(["apply", "skip"]),
    at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/),
    by: hex64,
    mac: hex64,
  })
  .strict();
export type Resolution = z.infer<typeof ResolutionSchema>;

export function signResolution(
  key: LedgerKey,
  actionId: string,
  decision: "apply" | "skip",
  at: Date,
  operatorLabel: string,
): Resolution {
  if (!operatorLabel.trim()) throw new Error("an operator label is required");
  const unsigned = {
    v: PRL_VERSION,
    kid: key.kid,
    id: actionId,
    decision,
    at: `${at.toISOString().slice(0, 16)}Z`,
    by: toHex(hmacSha256(key.subject, utf8(`operator\u001f${operatorLabel.trim()}`))),
  };
  return ResolutionSchema.parse({ ...unsigned, mac: macOf(key, unsigned) });
}

export function verifyResolution(keyring: Keyring, body: string): Resolution | null {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return null;
  }
  const parsed = ResolutionSchema.safeParse(raw);
  if (!parsed.success) return null;
  const key = keyring.keys.get(parsed.data.kid);
  if (!key) return null;
  const { mac, ...unsigned } = parsed.data;
  return constantTimeEqual(mac, macOf(key, unsigned)) ? parsed.data : null;
}

// ---- The phase state machine ---------------------------------------------------------------------------------------

/**
 * What a restore does with one action, from all its records:
 *  - apply: committed. The relay writes a commit only from the database's own record of the deletion, so a commit is
 *    proof that it happened (it also outweighs a failure the app wrote when it saw an error on a delete that did go
 *    through).
 *  - apply_unconfirmed: intent + a definitive user authorization (user_confirmed or user), no commit, not cancelled,
 *    not failed, not expired: the person asked for it and the disaster may have come before the relay. Applied.
 *  - skip: cancelled, failed, or an intent nobody authorized. Never applied. Also every action without an intent
 *    and without a commit ("orphan"): the write path puts every intent before anything else, so such an action never
 *    started (its intent put failed; what landed is the cancellation the app wrote for it). It names no subject: there
 *    is nothing a restore could apply.
 *  - hold: an admin decision without a commit, or an authorization that expired without a commit (the relay should
 *    have closed it; it did not, so the ledger cannot say). Never applied automatically: the restore stays closed
 *    until an operator resolves it (apply or skip), unless a resolution is already in the ledger.
 *  - invalid: records that contradict each other, or a commit without its intent (a deletion the ledger cannot
 *    name). The ledger is not sound: fail closed.
 */
export type ActionState = "apply" | "apply_unconfirmed" | "skip" | "hold" | "invalid";
export type ActionReason =
  | "committed"
  | "authorized_unconfirmed"
  | "cancelled"
  | "failed"
  | "unauthorized"
  | "admin_unconfirmed"
  | "expired_unconfirmed"
  | "resolved_apply"
  | "resolved_skip"
  | "orphan"
  | "no_intent"
  | "conflicting_intents"
  | "conflicting_authorizations";

export interface ActionView {
  id: string;
  state: ActionState;
  reason: ActionReason;
  kind: PrlKind | null;
  subject: string | null;
  outcome: (typeof PRL_OUTCOMES)[number] | null;
  origin: PrlOrigin | null;
  auth: PrlAuth | null;
  /** The newest day any of its records has. */
  lastDay: string;
}

/**
 * `asOfDay`: today (the day of the restore or the audit), never the newest day in the ledger: an authorization is
 * expired when its `exp` is before today, so an action left unconfirmed by an outage that lasted days is held for an
 * operator instead of applied.
 */
export function classifyActions(
  records: readonly LedgerRecord[],
  resolutions: ReadonlyMap<string, Resolution["decision"]>,
  asOfDay: string,
): Map<string, ActionView> {
  const byId = new Map<string, LedgerRecord[]>();
  for (const r of records) {
    const list = byId.get(r.id) ?? [];
    list.push(r);
    byId.set(r.id, list);
  }
  const out = new Map<string, ActionView>();
  for (const [id, list] of byId) {
    const intents = list.filter((r) => r.phase === "intent");
    const auths = list.filter((r) => r.phase === "authorization");
    const has = (p: PrlPhase) => list.some((r) => r.phase === p);
    const lastDay = list
      .map((r) => r.day)
      .sort()
      .at(-1)!;
    const intent = intents[0];
    const view = (state: ActionState, reason: ActionReason): ActionView => ({
      id,
      state,
      reason,
      kind: intent?.kind ?? null,
      subject: intent?.subject ?? null,
      outcome: intent?.outcome ?? null,
      origin: intent?.origin ?? null,
      auth: auths[0]?.auth ?? null,
      lastDay,
    });
    if (!intent) {
      out.set(id, has("commit") ? view("invalid", "no_intent") : view("skip", "orphan"));
      continue;
    }
    if (
      intents.some(
        (i) =>
          canonicalJson({ ...i, day: "", mac: "", kid: "" }) !==
          canonicalJson({ ...intent, day: "", mac: "", kid: "" }),
      )
    ) {
      out.set(id, view("invalid", "conflicting_intents"));
      continue;
    }
    if (auths.some((a) => a.auth !== auths[0]!.auth)) {
      out.set(id, view("invalid", "conflicting_authorizations"));
      continue;
    }
    if (has("commit")) out.set(id, view("apply", "committed"));
    else if (has("cancellation")) out.set(id, view("skip", "cancelled"));
    else if (has("failure")) out.set(id, view("skip", "failed"));
    else if (auths.length === 0) out.set(id, view("skip", "unauthorized"));
    else {
      const auth = auths[0]!;
      const expired = auths.every((a) => a.exp < asOfDay);
      const decided = resolutions.get(id);
      if (auth.auth === "admin" || expired) {
        if (decided === "apply") out.set(id, view("apply", "resolved_apply"));
        else if (decided === "skip") out.set(id, view("skip", "resolved_skip"));
        else
          out.set(
            id,
            view("hold", auth.auth === "admin" ? "admin_unconfirmed" : "expired_unconfirmed"),
          );
      } else out.set(id, view("apply_unconfirmed", "authorized_unconfirmed"));
    }
  }
  return out;
}

/**
 * One person's catalogue consent as the ledger last saw it, from their applicable consent_off / consent_on actions:
 * the one on the newest day wins. Two on the same day cannot be ordered (a relay pass ships only the newest change per
 * person, so this takes two passes in one day): the withdrawal wins, the privacy-safe side (the person can say yes
 * again; a withdrawal undone by a restore would bring their signals back). null: none.
 */
export function consentDecision(
  actions: ReadonlyArray<Pick<ActionView, "kind" | "lastDay">>,
): "off" | "on" | null {
  let day: string | null = null;
  let off = false;
  for (const a of actions) {
    if (a.kind !== "consent_off" && a.kind !== "consent_on") continue;
    const isOff = a.kind === "consent_off";
    if (day === null || a.lastDay > day) {
      day = a.lastDay;
      off = isOff;
    } else if (a.lastDay === day && isOff) off = true;
  }
  return day === null ? null : off ? "off" : "on";
}

// ---- Horizon and the backup-validity rule ----------------------------------------------------------------------------

/**
 * The oldest day the ledger can still speak for: the go-live day, or today minus the retention, whichever is later.
 * A restore point must be AFTER it (a day's records expire through that day, so the horizon day itself is partial).
 * Without the old database, a backup whose restore point is not after the horizon is unsafe.
 */
export function horizonDay(today: string, goLiveDay: string | null): string {
  const byRetention = addDays(today, -PRL_RETENTION_DAYS);
  return goLiveDay && goLiveDay > byRetention ? goLiveDay : byRetention;
}

export const restorePointSafe = (restorePointDay: string, horizon: string): boolean =>
  restorePointDay > horizon;

// ---- The ledger audit (restore side) --------------------------------------------------------------------------------

/** One object as the owner's read role lists it: every version, and the body of the newest. */
export interface StoredObject {
  key: string;
  etag: string;
  versions: number;
  deleteMarkers: number;
  body: string | null;
}

/** Every reason a ledger is refused. Each is counted; any count above zero is fail-closed. */
export const AUDIT_PROBLEMS = [
  "unreadable",
  "unknown_key",
  "second_version",
  "delete_marker",
  "malformed_record",
  "unknown_kid",
  "bad_mac",
  "key_mismatch",
  "bad_seal",
  "seal_missing",
  "seal_chain_broken",
  "seal_mismatch",
  "bad_resolution",
  "invalid_action",
  "no_genesis_within_retention",
] as const;
export type AuditProblem = (typeof AUDIT_PROBLEMS)[number];

export interface LedgerAudit {
  problems: Record<AuditProblem, number>;
  records: LedgerRecord[];
  seals: Seal[];
  resolutions: Map<string, Resolution["decision"]>;
  /** The genesis seal's day, when it is still in the ledger. */
  goLiveDay: string | null;
  /** The newest day any record has (null: no records). */
  newestDay: string | null;
  /**
   * Key ids that records, seals or resolutions within the retention were written under and the keyring lacks (a key
   * dropped from the keyring too early: every seal under it is a bad seal, and the release gate stays closed). Key ids
   * are labels, not secrets.
   */
  missingKids: string[];
  ok: boolean;
}

const kidIn = (body: string): string | null => {
  try {
    const kid = (JSON.parse(body) as { kid?: unknown }).kid;
    return typeof kid === "string" && KID.test(kid) ? kid : null;
  } catch {
    return null;
  }
};

/**
 * Checks a whole ledger: every object has one version and no delete marker, is a known key and a valid record, seal
 * or resolution with a good MAC; a record's key matches its content; every day from the oldest seal up to the day
 * before the newest record is sealed; each seal's hash and counts match that day's objects; and the chain links.
 *
 * `today` bounds the retention: the oldest seal may point at one that has expired (prev not found) only when it is at
 * the retention boundary. Pure: the CLI lists and fetches, this judges.
 */
export function auditLedger(
  keyring: Keyring,
  objects: readonly StoredObject[],
  today: string,
): LedgerAudit {
  const problems = Object.fromEntries(AUDIT_PROBLEMS.map((p) => [p, 0])) as Record<
    AuditProblem,
    number
  >;
  const records: LedgerRecord[] = [];
  const sealsByDay = new Map<string, Seal>();
  const resolutions = new Map<string, Resolution["decision"]>();
  const byDay = new Map<string, ListedObject[]>();
  const missingKids = new Set<string>();
  // the bucket's lifecycle expires a day's objects once their retention has run out (a delete marker, then the
  // version goes): those days are behind every horizon and are not judged
  const expiredThrough = addDays(today, -PRL_RETENTION_DAYS);
  for (const o of objects) {
    const parsed = parseKey(o.key);
    if (parsed && parsed.type !== "resolution" && parsed.day <= expiredThrough) continue;
    // an expired resolution: only its delete marker is left (its action has expired with it)
    if (parsed?.type === "resolution" && o.versions === 0) continue;
    if (o.versions > 1) problems.second_version++;
    if (o.deleteMarkers > 0) problems.delete_marker++;
    if (!parsed) {
      problems.unknown_key++;
      continue;
    }
    if (o.body === null) {
      problems.unreadable++;
      continue;
    }
    const kid = kidIn(o.body);
    if (kid && !keyring.keys.has(kid)) missingKids.add(kid);
    if (parsed.type === "record") {
      const list = byDay.get(parsed.day) ?? [];
      list.push({ key: o.key, etag: o.etag });
      byDay.set(parsed.day, list);
      const v = verifyRecord(keyring, o.body);
      if (!v.ok) {
        problems[v.reason === "malformed" ? "malformed_record" : v.reason]++;
        continue;
      }
      if (recordKey(v.record) !== o.key) {
        problems.key_mismatch++;
        continue;
      }
      records.push(v.record);
    } else if (parsed.type === "seal") {
      const s = verifySeal(keyring, o.body);
      if (!s || s.day !== parsed.day) problems.bad_seal++;
      else sealsByDay.set(s.day, s);
    } else {
      const r = verifyResolution(keyring, o.body);
      if (!r || r.id !== parsed.id) problems.bad_resolution++;
      else resolutions.set(r.id, r.decision);
    }
  }

  const seals = [...sealsByDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
  const recordDays = [...byDay.keys()].sort();
  const newestDay = recordDays.at(-1) ?? null;
  const genesis = seals.find((s) => s.genesis) ?? null;
  const oldestSeal = seals[0] ?? null;
  // a ledger with records must have a seal chain that starts at a genesis, or at the retention boundary
  if (recordDays.length > 0 && !oldestSeal && newestDay && recordDays[0]! < addDays(today, -1))
    problems.seal_missing++;
  if (oldestSeal && !oldestSeal.genesis && oldestSeal.day > addDays(today, -PRL_RETENTION_DAYS + 2))
    problems.no_genesis_within_retention++;
  if (oldestSeal) {
    // no record may predate the chain
    for (const d of recordDays) if (d < oldestSeal.day) problems.seal_missing++;
    // every day from the oldest seal to the day before the newest record (or the newest seal) is sealed and chained
    const lastToSeal = [newestDay ? addDays(newestDay, -1) : oldestSeal.day, seals.at(-1)!.day]
      .sort()
      .at(-1)!;
    let prev: Seal | null = null;
    for (let d = oldestSeal.day; d <= lastToSeal; d = addDays(d, 1)) {
      const s = sealsByDay.get(d);
      if (!s) {
        problems.seal_missing++;
        prev = null;
        continue;
      }
      if (d !== oldestSeal.day) {
        if (!prev || s.genesis || s.prev !== sealDigest(prev)) problems.seal_chain_broken++;
      }
      const dayObjects = byDay.get(d) ?? [];
      const commits = dayObjects.filter((o) => o.key.endsWith(".commit")).length;
      if (
        s.records !== dayObjects.length ||
        s.commits !== commits ||
        s.hash !== dayHash(dayObjects)
      )
        problems.seal_mismatch++;
      prev = s;
    }
  }

  for (const v of classifyActions(records, resolutions, today).values())
    if (v.state === "invalid") problems.invalid_action++;

  const ok = AUDIT_PROBLEMS.every((p) => problems[p] === 0);
  return {
    problems,
    records,
    seals,
    resolutions,
    goLiveDay: genesis?.day ?? null,
    newestDay,
    missingKids: [...missingKids].sort(),
    ok,
  };
}
