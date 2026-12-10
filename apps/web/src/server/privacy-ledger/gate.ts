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
 *  - the database is held (the restore procedure holds it before the app starts, and only `certify` releases it), or
 *  - the ledger shows commits the database has no ack for: a sealed day with more commits in its seal than the
 *    database acknowledged for that day, or an unsealed day with a commit the database does not know. Every commit is
 *    acknowledged in the database BEFORE it is written to the ledger, so on the live database this never happens.
 * A ledger that cannot be read does not close the gate (availability); a hold always does. Only aggregates leave.
 */

export interface GateDb {
  read(
    from: string,
    ids: readonly string[],
  ): Promise<{ held: boolean; days: Record<string, number>; acked: readonly string[] }>;
}

export type GateState =
  | { open: true; reason: "ok" | "off" | "ledger_unreadable" }
  | { open: false; reason: "held" | "gap"; gapDays: number };

const sealCache = new Map<string, Seal | null>();

export async function checkGate(deps: {
  keyring: Keyring | null;
  store: LedgerStore | null;
  db: GateDb;
  now: () => Date;
}): Promise<GateState> {
  const today = dayOf(deps.now());
  const from = addDays(today, -(PRL_RETENTION_DAYS - 2));
  if (!deps.store || !deps.keyring) {
    const { held } = await deps.db.read(from, []);
    return held ? { open: false, reason: "held", gapDays: 0 } : { open: true, reason: "off" };
  }
  let sealed: Seal[] = [];
  let unsealedCommits: { id: string; day: string }[] = [];
  let readable = true;
  try {
    const { objects } = await deps.store.list("v1/seal/");
    const days = objects
      .map((o) => parseKey(o.key))
      .flatMap((k) => (k?.type === "seal" && k.day >= from ? [k.day] : []))
      .sort();
    sealed = (
      await Promise.all(
        days.map(async (d) => {
          if (!sealCache.has(d)) {
            const body = await deps.store!.get(`v1/seal/${d}`);
            sealCache.set(d, body ? verifySeal(deps.keyring!, body) : null);
          }
          return sealCache.get(d) ?? null;
        }),
      )
    ).filter((s): s is Seal => s !== null);
    const lastSealed = days.at(-1) ?? addDays(from, -1);
    const open: string[] = [];
    for (let d = addDays(lastSealed, 1); d <= today; d = addDays(d, 1)) open.push(d);
    const lists = await Promise.all(open.slice(-5).map((d) => deps.store!.list(`v1/${d}/`)));
    unsealedCommits = lists.flatMap(({ objects }) =>
      objects.flatMap((o) => {
        const k = parseKey(o.key);
        return k?.type === "record" && k.phase === "commit" ? [{ id: k.id, day: k.day }] : [];
      }),
    );
  } catch {
    readable = false;
  }
  const row = await deps.db.read(
    from,
    unsealedCommits.map((c) => c.id),
  );
  if (row.held) return { open: false, reason: "held", gapDays: 0 };
  if (!readable) return { open: true, reason: "ledger_unreadable" };
  const gap = new Set<string>();
  for (const s of sealed) if (s.commits > (row.days[s.day] ?? 0)) gap.add(s.day);
  const acked = new Set(row.acked);
  for (const c of unsealedCommits) if (!acked.has(c.id)) gap.add(c.day);
  return gap.size > 0
    ? { open: false, reason: "gap", gapDays: gap.size }
    : { open: true, reason: "ok" };
}

/** The gate, cached per server process for ten minutes (a restore is held from before the app starts). */
export function cachedGate(check: () => Promise<GateState>, now: () => number = Date.now) {
  let state: { value: GateState; at: number } | null = null;
  let inflight: Promise<GateState> | null = null;
  const TTL = 10 * 60_000;
  return async (): Promise<GateState> => {
    if (state && now() - state.at < TTL) return state.value;
    inflight ??= check()
      .then((value) => {
        state = { value, at: now() };
        return value;
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  };
}
