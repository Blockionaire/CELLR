import "server-only";
import { randomUUID } from "node:crypto";
import {
  DomainError,
  scanAccessOf,
  scanAccessUnknown,
  scanAllowanceOf,
  SCAN_ANSWER_MAX_BYTES,
  type ScanAccess,
  type ScanAllowance,
  type ScanAnswerPath,
  type ScanSessionItems,
  type ScanSessionStart,
  type ScanSessionSummary,
  type ScanSessionTotals,
} from "@cellr/domain";
import type { ScanGate } from "@/lib/scan-bulk-gate";
import { logError, logInfo } from "@/server/log";
import {
  keptResultOf,
  type KeptAnswer,
  type ScanSessionRepository,
  type SettleKind,
} from "./repository";

/**
 * What to keep of a reading's answer, so the device can get it back without a second paid reading: the scan's own
 * answer, as it is sent to the device, with the stored photo it is about. It holds ids, the label facts read, the
 * wines it may be (the household's own or the shared catalogue's) and public source suggestions; no URL, no file
 * path, nothing signed. Null (keep nothing) when `result` is not a scan's answer or is larger than the bound.
 */
export function answerToKeep(result: unknown): KeptAnswer | null {
  const kept = keptResultOf(result);
  if (!kept) return null;
  try {
    if (Buffer.byteLength(JSON.stringify(kept), "utf8") > SCAN_ANSWER_MAX_BYTES) return null;
  } catch {
    return null;
  }
  return { imageId: kept.image.id, result: kept };
}

export interface ScanSessionDeps {
  repo: ScanSessionRepository;
  /** The deployment's policy, intro allowance and allowances (server/env.ts `getScanGate`). */
  gate: ScanGate;
  /** This request's verified person; never an id the client sent. */
  userId: string;
  /** Their active household. */
  householdId: () => Promise<string>;
}

/** A photo of a batch, as the client names it on POST /scans. */
export interface SessionReading {
  sessionId: string;
  /** The client's id for this photo; absent = every call is a new photo. */
  item?: string | null;
}

/**
 * Batches on the server (Scanner 2.0): who may start one, the cap of 30 different photos per session, what each reading cost,
 * and the plan-aware scan allowance. The rules are `scanAccessOf` / `scanAllowanceOf` (packages/domain) and the
 * database functions of migration 20261210000060; this decides only what an ABSENT database step means:
 *
 *   policy open     sessions are bookkeeping. Without them (no service key, migration not run) batch scanning works
 *                   exactly as it did before: `start()` answers null and a `sessionId` on a scan is ignored.
 *   policy premium  sessions are the boundary. Without them nobody starts a batch (`unavailable`) and a scan that
 *                   names a session is refused. It never fails open.
 */
export function createScanSessionService(deps: ScanSessionDeps) {
  const { repo, gate } = deps;
  const open = gate.policy === "open";

  const key = async (sessionId: string) => ({
    sessionId,
    householdId: await deps.householdId(),
    userId: deps.userId,
  });

  return {
    /** What this person's household may do with the scanner. Never throws for a database that cannot answer. */
    async access(): Promise<ScanAccess> {
      try {
        const plan = await repo.planOf(await deps.householdId());
        if (!plan) return scanAccessUnknown(gate.policy);
        return scanAccessOf({
          plan: plan.plan,
          policy: gate.policy,
          introAllowance: gate.introAllowance,
          batchesStarted: plan.batchesStarted,
        });
      } catch (error) {
        if (error instanceof DomainError) throw error; // no household yet: say so
        return scanAccessUnknown(gate.policy);
      }
    },

    /**
     * Starts a batch. Null = there are no sessions here and the policy is open: the client runs the batch on its
     * own, as before. Refused (FORBIDDEN) when the household needs Premium, or under the premium policy when the
     * server cannot check.
     */
    async start(): Promise<ScanSessionStart | null> {
      const householdId = await deps.householdId();
      let started: Awaited<ReturnType<ScanSessionRepository["start"]>>;
      try {
        started = await repo.start({
          householdId,
          userId: deps.userId,
          policy: gate.policy,
          introAllowance: gate.introAllowance,
        });
      } catch (error) {
        // Under the open policy a broken step must not take batch scanning away from everyone.
        if (open) return null;
        throw error;
      }
      if (started === null) {
        if (open) return null;
        throw new DomainError("FORBIDDEN");
      }
      if (!started.ok) throw new DomainError("FORBIDDEN");
      return started.session;
    },

    /**
     * Runs one reading of a photo inside its batch. The batch must take the photo BEFORE `run` starts: a refusal
     * throws here, and nothing was uploaded, spent or asked of a model. `run` gets `mark` to say which step answered;
     * afterwards the reading is settled once: counted as that step, or given back (`void`) when `run` failed before
     * a model was called, or when the hourly scan limit or the platform budget refused it (`mark("refused")`). A model
     * call that failed after it was made stays counted.
     *
     *   NOT_FOUND     no such open batch for this person (someone else's, completed, replaced, expired): start a
     *                 new one
     *   CONFLICT      the session already took 30 different photos (20 on the screen and 10 retakes)
     *   RATE_LIMITED  this photo was already read 3 times (not retryable)
     *   FORBIDDEN     premium policy and the server cannot check
     *
     * Without a session (`reading` null) `run` simply runs, as before Scanner 2.0.
     */
    async reading<T>(
      reading: SessionReading | null,
      run: (mark: (path: ScanAnswerPath | "refused") => void) => Promise<T>,
    ): Promise<T> {
      if (!reading) return run(() => {});
      const ref = await key(reading.sessionId);
      // No id for the photo: this call is a photo of its own.
      const item = reading.item ?? randomUUID();
      const status = await repo.note(ref, item);
      if (status === null) {
        if (!open) throw new DomainError("FORBIDDEN");
        return run(() => {});
      }
      if (status === "full") throw new DomainError("CONFLICT");
      if (status === "too_many") throw new DomainError("RATE_LIMITED");
      if (status !== "ok") throw new DomainError("NOT_FOUND");

      let path: ScanAnswerPath | "refused" | null = null;
      const settle = async (kind: SettleKind, answer: KeptAnswer | null = null) => {
        try {
          await repo.record(ref, item, kind, answer);
        } catch (error) {
          // The scan itself is done (or failed on its own): bookkeeping never changes its answer.
          logError("scan_session_not_recorded", error, { kind });
        }
      };
      try {
        const result = await run((p) => {
          path = p;
        });
        // Refused by the hourly scan limit or the budget: no step ran and nothing was charged, so the reading is
        // given back ("void") instead of using up one of the photo's 3. Abuse stays bounded: nothing was asked of a
        // model, a refusal records nothing in the limiter, and every new attempt is a new upload under the upload
        // limit.
        if (path === "refused") {
          await settle("void");
          return result;
        }
        const kind: SettleKind = path ?? "none";
        // The answer is kept with the reading it settles, before it is sent: if it never arrives (the tab was
        // closed, the connection dropped), the device asks for it again (`items`) instead of reading again. Only
        // for a reading a step answered; "nothing answered" is free to ask again and is not kept.
        await settle(kind, kind === "none" ? null : answerToKeep(result));
        return result;
      } catch (error) {
        await settle(path === "model" ? "model" : "void");
        throw error;
      }
    },

    /**
     * The photos of this person's batch and the answer kept for each: what a device asks when it picks a batch up
     * again, before it would pay for a reading a second time. It costs nothing and changes nothing. NOT_FOUND: no
     * such batch for this person in this household (or no batches are kept here): the device drops the id and goes
     * on by itself. A batch that is no longer open still answers (`status` says so) with what was not cleared yet.
     */
    async items(sessionId: string): Promise<ScanSessionItems> {
      const found = await repo.items(await key(sessionId));
      if (found === null || !found.ok) throw new DomainError("NOT_FOUND");
      return found.session;
    },

    /**
     * Closes a batch with what it came to. Answers the server's own counts. NOT_FOUND: no such batch for this
     * person (or no sessions here); CONFLICT: it was replaced or expired before it was completed.
     */
    async complete(sessionId: string, summary: ScanSessionSummary): Promise<ScanSessionTotals> {
      const done = await repo.complete(await key(sessionId), summary);
      if (done === null) throw new DomainError("NOT_FOUND");
      if (!done.ok) throw new DomainError(done.reason === "closed" ? "CONFLICT" : "NOT_FOUND");
      // One line per finished batch, numbers only: what a batch really costs, without a wine or a photo in it.
      logInfo("scan_session_completed", {
        photos: done.totals.photoCount,
        readings: done.totals.readings,
        modelCalls: done.totals.modelCalls,
        cacheHits: done.totals.cacheHits,
        textHits: done.totals.textHits,
        winesAdded: summary.winesAdded,
        bottlesAdded: summary.bottlesAdded,
        skipped: summary.skipped,
        failed: summary.failed,
      });
      return done.totals;
    },

    /**
     * The paid readings this person gets per hour. While both plans have the same allowance (the default) no plan is
     * read at all. When they differ and the plan cannot be read, the smaller one applies.
     */
    async allowance(): Promise<ScanAllowance> {
      const free = scanAllowanceOf("free", gate.allowances);
      const premium = scanAllowanceOf("premium", gate.allowances);
      if (free.limit === premium.limit) return free;
      const lower = free.limit < premium.limit ? free : premium;
      try {
        const plan = await repo.planOf(await deps.householdId());
        if (!plan) return lower;
        return plan.plan === "premium" ? premium : free;
      } catch {
        return lower;
      }
    },
  };
}

export type ScanSessionService = ReturnType<typeof createScanSessionService>;
