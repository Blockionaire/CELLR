import "server-only";
import {
  PRL_FIELDS,
  PRL_KINDS,
  addDays,
  buildSeal,
  canonicalJson,
  dayOf,
  recordKey,
  sealKey,
  serializeRecord,
  signRecord,
  subjectOf,
  verifySeal,
  type Keyring,
  type PrlKind,
  type PrlOrigin,
  type Seal,
  type UnsignedRecord,
} from "@cellr/domain";
import type { LedgerStore } from "./s3";

/**
 * THE RELAY: turns the database's own record of each deletion (the outbox, written by triggers in the deleting
 * transaction) into ledger records, and seals finished days. Run after every guarded action, by the cron route, and
 * safe to run twice at once (the database assigns each outbox row once; records are write-once with deterministic
 * content, so a second write of the same record is a no-op).
 *
 * Per outbox row:
 *  - it matches an open intent of the app (same kind and subject): the intent's COMMIT;
 *  - otherwise it is an action of its own, with an intent and a commit: `scope` (a file under an account or household
 *    the app is deleting), `system` (a push endpoint the push service reported gone, an upload undone within minutes,
 *    a catalogue consent withdrawn or given again) or `backstop` (a path that bypassed the app: counted `unledgered`
 *    on Health).
 * An intent whose deletion never reaches the database is closed as a FAILURE after 15 minutes.
 * The database writes the ack BEFORE the record is sent, so every commit in the ledger has an ack (the release gate).
 */

export interface OutboxRow {
  id: number;
  kind: string;
  ref: string[];
  actor: "user" | "service" | "system";
  young: boolean;
}
export interface AckRow {
  actionId: string;
  phase: "intent" | "commit" | "failure";
  day: string;
  kind: string | null;
  ref: string[] | null;
  origin: PrlOrigin | null;
}
export interface RelayWork {
  outbox: OutboxRow[];
  pending: { actionId: string; kind: string; subject: string }[];
  /** Intents of accounts and households from the last two hours, whatever their state (for files that went with them). */
  recent: { kind: string; subject: string }[];
  unshipped: AckRow[];
}
export interface RelayDb {
  work(limit: number): Promise<RelayWork>;
  assign(rows: { id: number; actionId: string | null; origin: PrlOrigin }[]): Promise<AckRow[]>;
  timeouts(minutes: number): Promise<AckRow[]>;
  shipped(items: { actionId: string; phase: string }[]): Promise<void>;
  sealReady(day: string): Promise<boolean>;
}

export interface RelayResult {
  relayed: number;
  matched: number;
  own: number;
  shipped: number;
  failedToShip: number;
  sealed: number;
}

const isKind = (k: string): k is PrlKind => (PRL_KINDS as readonly string[]).includes(k);

/** The subject of an outbox row under every key we hold (a rotation between intent and relay must still match). */
function subjectsOf(keyring: Keyring, kind: PrlKind, ref: readonly string[]): string[] {
  return [...keyring.keys.values()].map((k) => subjectOf(k, kind, ref));
}

export async function relayOnce(deps: {
  keyring: Keyring;
  store: LedgerStore;
  db: RelayDb;
  now: () => Date;
  limit?: number;
  log?: (event: string, error: unknown) => void;
}): Promise<RelayResult> {
  const { keyring, store, db } = deps;
  const key = keyring.keys.get(keyring.active)!;
  const work = await db.work(deps.limit ?? 200);
  const pendingBySubject = new Map(work.pending.map((p) => [`${p.kind}:${p.subject}`, p.actionId]));
  const recent = new Set(work.recent.map((p) => `${p.kind}:${p.subject}`));
  const usedPending = new Set<string>();
  const assignments: { id: number; actionId: string | null; origin: PrlOrigin }[] = [];
  let matched = 0;

  for (const row of work.outbox) {
    if (!isKind(row.kind) || row.ref.length !== PRL_FIELDS[row.kind].length) continue;
    let subjects: string[];
    try {
      subjects = subjectsOf(keyring, row.kind, row.ref);
    } catch (e) {
      deps.log?.("privacy_ledger_bad_outbox_row", e);
      continue; // left in the backlog: Health shows it
    }
    const hit = subjects
      .map((s) => pendingBySubject.get(`${row.kind}:${s}`))
      .find((id) => id && !usedPending.has(id));
    if (hit) {
      usedPending.add(hit);
      matched++;
      assignments.push({ id: row.id, actionId: hit, origin: "app" });
      continue;
    }
    let origin: PrlOrigin = "backstop";
    if (row.kind === "file") {
      const top = row.ref[1]!.split("/")[0] ?? "";
      const scopes: [PrlKind, readonly string[]][] =
        row.ref[0] === "bottle-images" || row.ref[0] === "tasting-images"
          ? [["household", [top]]]
          : [["account", [top]]];
      const inScope = scopes.some(([k, f]) => {
        try {
          return subjectsOf(keyring, k, f).some((s) => recent.has(`${k}:${s}`));
        } catch {
          return false;
        }
      });
      if (inScope) origin = "scope";
      else if (row.young) origin = "system";
    } else if (row.kind === "push" && row.actor === "service") origin = "system";
    // a consent change is the person's own setting, not a deletion that bypassed the app
    else if (row.kind === "consent_off" || row.kind === "consent_on") origin = "system";
    assignments.push({ id: row.id, actionId: null, origin });
  }

  const acks = [
    ...work.unshipped,
    ...(assignments.length ? await db.assign(assignments) : []),
    ...(await db.timeouts(15)),
  ];
  const unique = new Map(acks.map((a) => [`${a.actionId}:${a.phase}`, a]));
  const shipped: { actionId: string; phase: string }[] = [];
  let failedToShip = 0;
  // an action's own intent is sent before its commit, and a commit whose intent could not be sent waits for the next
  // pass: the ledger never holds a commit without its intent (which a restore refuses as invalid)
  const order = { intent: 0, commit: 1, failure: 1 } as const;
  const intentMissing = new Set<string>();
  for (const a of [...unique.values()].sort((x, y) => order[x.phase] - order[y.phase])) {
    if (a.phase === "commit" && intentMissing.has(a.actionId)) {
      failedToShip++;
      continue;
    }
    const base = { v: 1, kid: key.kid, id: a.actionId, day: a.day } as const;
    let unsigned: UnsignedRecord | null = null;
    if (a.phase === "commit") unsigned = { ...base, phase: "commit" };
    else if (a.phase === "failure")
      unsigned = { ...base, phase: "failure", reason: "not_executed" };
    else if (a.kind && isKind(a.kind) && a.ref && a.origin) {
      try {
        unsigned = {
          ...base,
          phase: "intent",
          kind: a.kind,
          subject: subjectOf(key, a.kind, a.ref),
          origin: a.origin,
        };
      } catch (e) {
        deps.log?.("privacy_ledger_bad_ack", e);
      }
    }
    if (!unsigned) {
      if (a.phase === "intent") intentMissing.add(a.actionId);
      failedToShip++;
      continue;
    }
    const record = signRecord(key, unsigned);
    try {
      await store.putIfAbsent(recordKey(record), serializeRecord(record));
      shipped.push({ actionId: a.actionId, phase: a.phase });
    } catch (e) {
      if (a.phase === "intent") intentMissing.add(a.actionId);
      failedToShip++;
      deps.log?.("privacy_ledger_ship_failed", e);
    }
  }
  if (shipped.length) await db.shipped(shipped);
  const sealed = await sealDays({
    keyring,
    store,
    db,
    now: deps.now,
    ...(deps.log ? { log: deps.log } : {}),
  });
  return {
    relayed: assignments.length,
    matched,
    own: assignments.length - matched,
    shipped: shipped.length,
    failedToShip,
    sealed,
  };
}

const DAY_PREFIX = /^v1\/(\d{4}-\d{2}-\d{2})\/$/;

/** Days that have records (from the bucket's top-level listing). */
export async function recordDays(store: LedgerStore): Promise<string[]> {
  const { prefixes } = await store.list("v1/", { delimiter: "/" });
  return prefixes.flatMap((p) => DAY_PREFIX.exec(p)?.[1] ?? []).sort();
}

/**
 * Seals every finished day after the newest seal, in order, once nothing of it is still to be sent. A day is finished
 * ten minutes after midnight UTC (no request still writing under it). The first seal is the genesis: the first day
 * with a record (the ledger's go-live day).
 */
export async function sealDays(deps: {
  keyring: Keyring;
  store: LedgerStore;
  db: Pick<RelayDb, "sealReady">;
  now: () => Date;
  log?: (event: string, error: unknown) => void;
}): Promise<number> {
  const { keyring, store, db } = deps;
  const key = keyring.keys.get(keyring.active)!;
  const now = deps.now();
  const today = dayOf(now);
  const lastSealable = addDays(today, now.getUTCHours() * 60 + now.getUTCMinutes() >= 10 ? -1 : -2);
  const { objects } = await store.list("v1/seal/");
  const sealed = objects.map((o) => o.key.slice("v1/seal/".length)).sort();
  let prev: Seal | null = null;
  let start: string;
  if (sealed.length) {
    const last = sealed.at(-1)!;
    const body = await store.get(sealKey(last));
    prev = body ? verifySeal(keyring, body) : null;
    if (!prev) {
      deps.log?.("privacy_ledger_seal_unreadable", new Error("the newest seal does not verify"));
      return 0;
    }
    start = addDays(last, 1);
  } else {
    // the genesis is the first day with a record: an empty ledger has no seal yet
    const first = (await recordDays(store))[0];
    if (!first) return 0;
    start = first;
  }
  let n = 0;
  for (let d = start; d <= lastSealable && n < 60; d = addDays(d, 1)) {
    if (!(await db.sealReady(d))) break;
    const day = await store.list(`v1/${d}/`);
    const seal = buildSeal(key, d, day.objects, prev);
    await store.putIfAbsent(sealKey(d), canonicalJson(seal));
    prev = seal;
    n++;
  }
  return n;
}
