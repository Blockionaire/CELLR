import type { FailReason, PersistedEnrichment } from "./enrichment";

/**
 * WHERE A BATCH'S PROFILE QUEUE IS KEPT ON THE DEVICE, so leaving the completion screen or a reload does not lose
 * which wines have their profile, which failed and whether the person said "not now". Kept apart from the batch
 * itself (session-store.ts, IndexedDB) on purpose: this is a few ids and states, and `localStorage` gives every
 * other tab of the browser a `storage` event when it changes.
 *
 * - One record per scope (`<userId>:<householdId>`), under `cellr-enrich:v1:<scope>`.
 * - ONLY vintage ids, states and counters. No wine name, no photo, no profile text: keep it that way.
 * - A record nobody touched for `ENRICHMENT_RETENTION_MS` (7 days, as the batch itself) is deleted when found.
 * - `clearEnrichment` removes every scope's record (signing out), and makes every store opened before it in this
 *   page stop writing: a call still on its way must not put a record back after the person signed out.
 * - NOTHING HERE THROWS. No `localStorage` (private windows, a server render), a full disk, a damaged record: the
 *   store then holds nothing and the queue works for this visit only.
 */

export const ENRICHMENT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const PREFIX = "cellr-enrich:v1:";

/** The storage key of a scope's record (also what a `storage` event names). */
export const enrichmentKey = (scope: string) => `${PREFIX}${scope}`;

interface StoredRecord extends PersistedEnrichment {
  v: 1;
  updatedAt: number;
}

export interface EnrichmentStore {
  load(): PersistedEnrichment | null;
  save(state: PersistedEnrichment): void;
  clear(): void;
  /** True once `clearEnrichment` ran after this store was opened: it writes nothing any more; open a new one. */
  stale(): boolean;
}

type MinimalStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

/** Counts `clearEnrichment` calls: a store opened before the last one no longer writes. */
let generation = 0;

function browserStorage(): MinimalStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // reading the property itself can throw where storage is blocked
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATES = ["available", "pending", "failed", "skipped"] as const;
const REASONS: readonly FailReason[] = ["limit", "unavailable", "offline", "ai-off", "error"];

/** A stored record read defensively: anything that is not exactly an id with a known state is left out. */
function parse(raw: string | null, now: number): PersistedEnrichment | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  const r = value as Partial<StoredRecord> | null;
  if (!r || typeof r !== "object" || r.v !== 1 || typeof r.updatedAt !== "number") return null;
  if (now - r.updatedAt > ENRICHMENT_RETENTION_MS || !Array.isArray(r.entries)) return null;
  const entries = r.entries.flatMap((e: unknown) => {
    const o = e as { vintageId?: unknown; state?: unknown; reason?: unknown } | null;
    if (!o || typeof o.vintageId !== "string" || !UUID.test(o.vintageId)) return [];
    const state = STATES.find((s) => s === o.state);
    if (!state) return [];
    const reason = REASONS.find((x) => x === o.reason) ?? null;
    return [{ vintageId: o.vintageId, state, reason: state === "failed" ? reason : null }];
  });
  return {
    declined: r.declined === true,
    halt: r.halt === "limit" || r.halt === "unavailable" ? r.halt : null,
    autoPaid:
      typeof r.autoPaid === "number" && Number.isFinite(r.autoPaid) && r.autoPaid > 0
        ? Math.floor(r.autoPaid)
        : 0,
    entries,
  };
}

/** Every key of ours in this storage. */
function ownKeys(storage: MinimalStorage): string[] {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(PREFIX)) keys.push(key);
  }
  return keys;
}

export function openEnrichmentStore(
  scope: string,
  options: { storage?: MinimalStorage | null; now?: () => number } = {},
): EnrichmentStore {
  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const now = options.now ?? Date.now;
  const key = enrichmentKey(scope);
  const opened = generation;
  // Records that are too old go when a store is opened, whichever scope they belong to.
  try {
    if (storage)
      for (const k of ownKeys(storage))
        if (parse(storage.getItem(k), now()) === null) storage.removeItem(k);
  } catch {
    // nothing to tidy
  }
  return {
    load() {
      try {
        return storage ? parse(storage.getItem(key), now()) : null;
      } catch {
        return null;
      }
    },
    save(state) {
      if (!storage || opened !== generation) return;
      try {
        const record: StoredRecord = { v: 1, updatedAt: now(), ...state };
        storage.setItem(key, JSON.stringify(record));
      } catch {
        // full or blocked: not kept
      }
    },
    clear() {
      try {
        storage?.removeItem(key);
      } catch {
        // nothing to remove
      }
    },
    stale: () => opened !== generation,
  };
}

/**
 * Removes every profile queue kept on this device, of every account and household (signing out, deleting the
 * account: next to `deleteAllSessions`). Synchronous and never throws.
 */
export function clearEnrichment(storage: MinimalStorage | null = browserStorage()): void {
  generation += 1;
  try {
    if (storage) for (const key of ownKeys(storage)) storage.removeItem(key);
  } catch {
    // nothing to remove
  }
}
