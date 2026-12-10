import "server-only";
import {
  PRL_RETENTION_DAYS,
  addDays,
  dayOf,
  parseKey,
  verifySeal,
  type Keyring,
  type Seal,
} from "@cellr/domain";
import type { LedgerStore } from "./s3";

/**
 * THE RELEASE GATE. A database restored from a backup knows nothing of what was deleted after its restore point; the
 * ledger does. Until the restore's replay is certified, the app must not serve it (it would bring deleted people,
 * photos and words back). The gate is closed when:
 *  - the database is held (the restore procedure holds it before the app starts, and only `certify` releases it);
 *  - a seal within the retention does not verify (changed, unreadable, or under a key this deployment lacks);
 *  - the ledger shows commits the database has no ack for: a sealed day with more commits in its seal than the
 *    database acknowledged for that day, or a commit on ANY unsealed day within the retention the database does not
 *    know. Every commit is acknowledged in the database BEFORE it is written to the ledger, so on the live database
 *    this never happens;
 *  - the ledger cannot be read (or is not configured) AND the database holds no recent proof that it was verified
 *    open: the heartbeat a successful check leaves in the database (privacy_ledger_gate_verified, at most hourly).
 *    A database restored from a backup carries the heartbeat of its restore point, so one older than
 *    HEARTBEAT_WINDOW_HOURS stays closed while the ledger is down. Within the window the live database keeps
 *    serving through a ledger outage (availability). Residual: a restore younger than the window, made while the
 *    ledger is down, without the hold (ADR §3.1).
 * Open in degraded mode, so people keep their non-destructive rights (reading, export, a deletion request) while
 * destructive actions are refused anyway (authorize needs the ledger, and the pend needs the database):
 *  - `override`: the ledger cannot be read or is not configured, and the owner's override is active
 *    (private.privacy_ledger_override, at most 7 days, audited, shown on Health). Never for held, gap or bad_seal.
 *  - `db_unreadable`: the database's side of the gate cannot be read (an RPC error, a service key problem) AND the
 *    publishable-key fallback (privacy_ledger_held) says the database is not held. Logged, rechecked after
 *    GATE_ERROR_TTL_MS. Held, or the fallback unanswered too: closed (a restore into a project whose service key is
 *    missing or stale is held, and stays closed).
 * Only aggregates leave.
 */

export interface GateDb {
  read(
    from: string,
    ids: readonly string[],
  ): Promise<{
    held: boolean;
    days: Record<string, number>;
    acked: readonly string[];
    /** Seconds since the database last saw the gate verified open (null: never). Measured by the database. */
    verifiedAgeSec: number | null;
    /** The owner's override is active (private.privacy_ledger_override). */
    overrideActive: boolean;
  }>;
  /** Leaves the heartbeat (the database keeps at most one an hour). */
  verified(): Promise<void>;
  /** The fallback when `read` fails: is the database held? Asked with the publishable key. Throws when unanswered. */
  held(): Promise<boolean>;
}

export type GateState =
  | { open: true; reason: "ok" | "off" | "ledger_unreadable" | "override" | "db_unreadable" }
  | { open: false; reason: "held" | "gap" | "bad_seal" | "unverified"; gapDays: number };

/**
 * How long a heartbeat lets the live database serve while the ledger cannot be read. A day: long enough to ride out
 * an object-storage incident of ordinary length without taking the app down, and short enough that a database
 * restored from any daily backup (a day old or older) never opens without the ledger.
 */
export const HEARTBEAT_WINDOW_HOURS = 24;
/** The gate's cache, per process, and how long a seal read for it may be reused. */
export const GATE_TTL_MS = 10 * 60_000;
/** A check that failed (the database could not be asked) is asked again after this. */
export const GATE_ERROR_TTL_MS = 30_000;

const sealCache = new Map<string, { seal: Seal | null; at: number }>();

export async function checkGate(deps: {
  keyring: Keyring | null;
  store: LedgerStore | null;
  db: GateDb;
  now: () => Date;
  log?: (event: string, error: unknown) => void;
}): Promise<GateState> {
  const nowMs = deps.now().getTime();
  const today = dayOf(deps.now());
  const from = addDays(today, -(PRL_RETENTION_DAYS - 2));
  // a seal read for an earlier check is reused only within the gate's TTL, and nothing older than the window is kept
  for (const [d, c] of sealCache) if (d < from || nowMs - c.at >= GATE_TTL_MS) sealCache.delete(d);

  let badSeal = false;
  let sealed: Seal[] = [];
  let unsealedCommits: { id: string; day: string }[] = [];
  let readable = Boolean(deps.store && deps.keyring);
  if (readable) {
    const store = deps.store!;
    const keyring = deps.keyring!;
    try {
      const { objects } = await store.list("v1/seal/");
      const sealDays = [
        ...new Set(
          objects
            .map((o) => parseKey(o.key))
            .flatMap((k) => (k?.type === "seal" && k.day >= from && k.day <= today ? [k.day] : [])),
        ),
      ].sort();
      const seals = await Promise.all(
        sealDays.map(async (d) => {
          const cached = sealCache.get(d);
          if (cached) return cached.seal;
          const body = await store.get(`v1/seal/${d}`);
          const verified = body ? verifySeal(keyring, body) : null;
          if (body && !verified && unknownKid(keyring, body))
            deps.log?.(
              "privacy_ledger_seal_unknown_kid",
              new Error("a seal within the retention is under a key the keyring lacks"),
            );
          const seal = verified && verified.day === d ? verified : null;
          sealCache.set(d, { seal, at: nowMs });
          return seal;
        }),
      );
      badSeal = seals.some((s) => s === null);
      sealed = seals.filter((s): s is Seal => s !== null);
      // every day within the retention that has records and no seal (not just the newest ones)
      const isSealed = new Set(sealDays);
      const { prefixes } = await store.list("v1/", { delimiter: "/" });
      const open = prefixes
        .flatMap((p) => /^v1\/(\d{4}-\d{2}-\d{2})\/$/.exec(p)?.[1] ?? [])
        .filter((d) => d >= from && d <= today && !isSealed.has(d));
      const lists = await Promise.all(open.map((d) => store.list(`v1/${d}/`)));
      unsealedCommits = lists.flatMap(({ objects: day }) =>
        day.flatMap((o) => {
          const k = parseKey(o.key);
          return k?.type === "record" && k.phase === "commit" ? [{ id: k.id, day: k.day }] : [];
        }),
      );
    } catch (e) {
      deps.log?.("privacy_ledger_gate_ledger_unreadable", e);
      readable = false;
    }
  }
  let row: Awaited<ReturnType<GateDb["read"]>>;
  try {
    row = await deps.db.read(
      from,
      unsealedCommits.map((c) => c.id),
    );
  } catch (e) {
    deps.log?.("privacy_ledger_gate_db_unreadable", e);
    // only the hold decides here: open (degraded) when the database says it is not held, closed otherwise
    const held = await deps.db.held().catch((err: unknown) => {
      deps.log?.("privacy_ledger_gate_held_unreadable", err);
      return null;
    });
    if (held === false) return { open: true, reason: "db_unreadable" };
    return held
      ? { open: false, reason: "held", gapDays: 0 }
      : { open: false, reason: "unverified", gapDays: 0 };
  }
  if (row.held) return { open: false, reason: "held", gapDays: 0 };
  if (!readable) {
    if (row.overrideActive) return { open: true, reason: "override" };
    const recent =
      row.verifiedAgeSec !== null && row.verifiedAgeSec < HEARTBEAT_WINDOW_HOURS * 3600;
    return recent
      ? { open: true, reason: "ledger_unreadable" }
      : { open: false, reason: "unverified", gapDays: 0 };
  }
  if (badSeal) return { open: false, reason: "bad_seal", gapDays: 0 };
  const gap = new Set<string>();
  for (const s of sealed) if (s.commits > (row.days[s.day] ?? 0)) gap.add(s.day);
  const acked = new Set(row.acked);
  for (const c of unsealedCommits) if (!acked.has(c.id)) gap.add(c.day);
  if (gap.size > 0) return { open: false, reason: "gap", gapDays: gap.size };
  await deps.db.verified().catch((e) => deps.log?.("privacy_ledger_gate_heartbeat_failed", e));
  return { open: true, reason: "ok" };
}

/** Does this seal name a key id the keyring lacks (a key dropped too early)? */
function unknownKid(keyring: Keyring, body: string): boolean {
  try {
    const kid = (JSON.parse(body) as { kid?: unknown }).kid;
    return typeof kid === "string" && !keyring.keys.has(kid);
  } catch {
    return false;
  }
}

/**
 * The gate, cached per server process for GATE_TTL_MS (a restore is held from before the app starts). A check that
 * throws anyway (checkGate catches what it expects) is closed, and that answer is kept only GATE_ERROR_TTL_MS.
 */
export function cachedGate(
  check: () => Promise<GateState>,
  now: () => number = Date.now,
  log?: (event: string, error: unknown) => void,
) {
  let state: { value: GateState; until: number } | null = null;
  let inflight: Promise<GateState> | null = null;
  return async (): Promise<GateState> => {
    if (state && now() < state.until) return state.value;
    inflight ??= check()
      .then((value) => {
        state = { value, until: now() + GATE_TTL_MS };
        return value;
      })
      .catch((error: unknown): GateState => {
        log?.("privacy_ledger_gate_unchecked", error);
        const value: GateState = { open: false, reason: "unverified", gapDays: 0 };
        state = { value, until: now() + GATE_ERROR_TTL_MS };
        return value;
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  };
}

/** Tests only: forget the seals read so far. */
export const resetSealCache = () => sealCache.clear();
