import "server-only";
import type {
  ScanAnswerPath,
  ScanPlan,
  ScanResult,
  ScanSessionItems,
  ScanSessionStart,
  ScanSessionSummary,
  ScanSessionTotals,
} from "@cellr/domain";

/** Why a batch was not started. */
export type StartRefusal = "premium_required" | "not_member";
/** What taking a reading in a batch answered (the database's own words; migration 20261210000060). */
export type NoteStatus = "ok" | "not_found" | "closed" | "expired" | "full" | "too_many";
/** How a reading is settled: which step answered it, or `void` when the photo never got as far as being kept. */
export type SettleKind = ScanAnswerPath | "void";

export interface SessionKey {
  sessionId: string;
  householdId: string;
  userId: string;
}

/** The answer of a reading, to keep with its photo: the stored photo it is about and what the scan answered. */
export interface KeptAnswer {
  imageId: string;
  result: ScanResult;
}

/**
 * Every answer is NULL when sessions do not exist in this deployment (no service key, or the migration has not been
 * run); the service decides what that means under the deployment's policy. A real failure is thrown.
 */
export interface ScanSessionRepository {
  planOf(householdId: string): Promise<{ plan: ScanPlan; batchesStarted: number } | null>;
  start(input: {
    householdId: string;
    userId: string;
    policy: "open" | "premium";
    introAllowance: number;
  }): Promise<{ ok: true; session: ScanSessionStart } | { ok: false; reason: StartRefusal } | null>;
  note(key: SessionKey, item: string): Promise<NoteStatus | null>;
  /** Settles a reading; with `answer`, keeps it with the photo in the same transaction. */
  record(
    key: SessionKey,
    item: string,
    kind: SettleKind,
    answer?: KeptAnswer | null,
  ): Promise<boolean | null>;
  /** The photos of a batch with the answers kept for them; `not_found` for anyone but its starter. */
  items(
    key: SessionKey,
  ): Promise<{ ok: true; session: ScanSessionItems } | { ok: false; reason: "not_found" } | null>;
  complete(
    key: SessionKey,
    summary: ScanSessionSummary,
  ): Promise<
    { ok: true; totals: ScanSessionTotals } | { ok: false; reason: "not_found" | "closed" } | null
  >;
}

/** The service-role calls behind the repository (server/privileged/scan-sessions.ts): raw answers, null = absent. */
export interface ScanSessionCalls {
  scanPlanOf(householdId: string): Promise<unknown | null>;
  startScanSession(input: {
    householdId: string;
    userId: string;
    policy: "open" | "premium";
    introAllowance: number;
  }): Promise<unknown | null>;
  noteScanSession(key: SessionKey, item: string): Promise<unknown | null>;
  recordScanSession(
    key: SessionKey,
    item: string,
    kind: string,
    answer?: { imageId: string; result: unknown } | null,
  ): Promise<unknown | null>;
  itemsOfScanSession(key: SessionKey): Promise<unknown | null>;
  completeScanSession(key: SessionKey, summary: Record<string, number>): Promise<unknown | null>;
}

const NOTE_STATUSES: readonly NoteStatus[] = [
  "ok",
  "not_found",
  "closed",
  "expired",
  "full",
  "too_many",
];

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
const count = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;

const SESSION_STATUSES = ["open", "completed", "expired"] as const;
const OUTCOMES: readonly unknown[] = ["found", "choose", "new", "unread"];

/**
 * A kept answer, as it was stored: it is what this server answered itself, so only its outline is checked (a
 * photo, an outcome, the lists). One that does not have it is treated as "no answer kept", never guessed at.
 */
export function keptResultOf(value: unknown): ScanResult | null {
  const r = record(value);
  const image = record(r?.image);
  if (!r || !image || typeof image.id !== "string") return null;
  if (!OUTCOMES.includes(r.outcome) || !Array.isArray(r.matches)) return null;
  if (r.facts !== null && !record(r.facts)) return null;
  return r as unknown as ScanResult;
}

/** An answer this code does not understand is a failure, never a quiet "yes". */
const unreadable = (what: string) => new Error(`scan sessions: unreadable answer from ${what}`);

/**
 * Reads the database's answers into typed ones. It decides nothing: who may start a batch and how many photos it
 * takes is decided in the database functions, under their locks.
 */
export function createScanSessionRepository(calls: ScanSessionCalls): ScanSessionRepository {
  return {
    async planOf(householdId) {
      const row = record(await calls.scanPlanOf(householdId));
      if (!row) return null;
      // anything but an explicit "premium" is free: a plan this code does not know never unlocks anything
      return {
        plan: row.plan === "premium" ? "premium" : "free",
        batchesStarted: count(row.batchesStarted),
      };
    },

    async start(input) {
      const raw = await calls.startScanSession(input);
      if (raw === null) return null;
      const row = record(raw);
      if (!row) throw unreadable("scan_session_start");
      if (row.ok === true) {
        if (typeof row.id !== "string" || typeof row.expiresAt !== "string")
          throw unreadable("scan_session_start");
        return {
          ok: true,
          session: {
            id: row.id,
            limit: count(row.limit),
            expiresAt: new Date(row.expiresAt).toISOString(),
          },
        };
      }
      return { ok: false, reason: row.reason === "not_member" ? "not_member" : "premium_required" };
    },

    async note(key, item) {
      const raw = await calls.noteScanSession(key, item);
      if (raw === null) return null;
      if (!NOTE_STATUSES.includes(raw as NoteStatus)) throw unreadable("scan_session_note");
      return raw as NoteStatus;
    },

    async record(key, item, kind, answer = null) {
      const raw = await calls.recordScanSession(key, item, kind, answer);
      return raw === null ? null : raw === true;
    },

    async items(key) {
      const raw = await calls.itemsOfScanSession(key);
      if (raw === null) return null;
      const row = record(raw);
      if (!row) throw unreadable("scan_session_items");
      if (row.ok !== true) return { ok: false, reason: "not_found" };
      const status = SESSION_STATUSES.find((s) => s === row.status);
      if (!status || !Array.isArray(row.items)) throw unreadable("scan_session_items");
      return {
        ok: true,
        session: {
          status,
          pending: count(row.pending),
          items: row.items.flatMap((entry) => {
            const item = record(entry);
            return item && typeof item.item === "string"
              ? [
                  {
                    item: item.item,
                    readings: count(item.readings),
                    result: keptResultOf(item.result),
                  },
                ]
              : [];
          }),
        },
      };
    },

    async complete(key, summary) {
      const raw = await calls.completeScanSession(key, { ...summary });
      if (raw === null) return null;
      const row = record(raw);
      if (!row) throw unreadable("scan_session_complete");
      if (row.ok !== true)
        return { ok: false, reason: row.reason === "closed" ? "closed" : "not_found" };
      return {
        ok: true,
        totals: {
          status: "completed",
          photoCount: count(row.photoCount),
          readings: count(row.readings),
          modelCalls: count(row.modelCalls),
          cacheHits: count(row.cacheHits),
          textHits: count(row.textHits),
        },
      };
    },
  };
}
