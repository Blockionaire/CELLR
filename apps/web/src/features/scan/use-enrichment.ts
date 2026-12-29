"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { knownMessage, type VintageInsightView } from "@cellr/domain";
import {
  generateInsight,
  insightKey,
  insightPendingKey,
  reuseInsight,
} from "@/features/insights/hooks";
import { ApiError } from "@/lib/api";
import {
  BatchEnrichment,
  type AddedWine,
  type EnrichmentDeps,
  type EnrichmentView,
  type Outcome,
} from "./enrichment";
import { enrichmentKey, openEnrichmentStore } from "./enrichment-store";

/**
 * THE PROFILE QUEUE OF A BATCH, IN THE APP: `BatchEnrichment` (enrichment.ts) wired to the real endpoints, the
 * device store and the screen.
 *
 * - The free check is `PATCH /cellar/:vintageId/insight` (no AI, no allowance); the paid call is the same
 *   `POST /cellar/:vintageId/insight` the wine page uses. No other paid path exists.
 * - One queue per scope (`<userId>:<householdId>`) for as long as the app is open: it is kept outside the screen, so
 *   going from the completion screen to the cellar does not stop a profile half-way, and coming back shows where it
 *   stands. After a reload it is read back from the device (enrichment-store.ts) and every wine is checked for free
 *   again before anything is paid for.
 * - Two tabs of one browser: only one works through the queue at a time (a Web Lock per scope, where the browser has
 *   them); the other says so and takes over the states through the `storage` event.
 * - While a profile is being written, the wine's own page says so (`insightPendingKey`), and what was written is put
 *   where that page reads it. The flag is always taken down again.
 */

/** What a server answer means for the queue. */
export const outcomeOfView = (view: VintageInsightView): Outcome =>
  !view.ready ? { kind: "off" } : view.insight ? { kind: "available" } : { kind: "missing" };

/**
 * What a failed call means for the queue. The platform's AI budget being used up answers like any moment the AI is
 * away (503, retryable), so both are `unavailable`; the queue stops after two of them in a row. "This is already being
 * looked up" has the same code and is told apart by its sentence: the AI is at work on it, for another request. So is the
 * person's own share being used up: the queue stops at once, since every other wine would hear the same.
 */
export function outcomeOfError(error: unknown): Outcome {
  if (!(error instanceof ApiError)) return { kind: "failed", reason: "error" };
  switch (error.code) {
    case "NETWORK":
      return { kind: "failed", reason: "offline" };
    case "RATE_LIMITED":
      return { kind: "failed", reason: "limit" };
    case "NOT_FOUND":
      return { kind: "gone" };
    case "AI_UNAVAILABLE": {
      const known = knownMessage(error.serverMessage);
      if (known === "beingAsked") return { kind: "running" };
      if (known === "aiShareDay") return { kind: "share-used", share: "day" };
      if (known === "aiShareMonth") return { kind: "share-used", share: "month" };
      return error.retryable ? { kind: "failed", reason: "unavailable" } : { kind: "off" };
    }
    case "CONSENT_REQUIRED":
      return { kind: "consent" };
    default:
      return { kind: "failed", reason: "error" };
  }
}

/** The queue's two calls against the API, with what the rest of the app must hear about them. */
export function enrichmentCalls(
  queryClient: Pick<QueryClient, "setQueryData" | "invalidateQueries">,
  calls: {
    reuse: (vintageId: string) => Promise<VintageInsightView>;
    generate: (vintageId: string) => Promise<VintageInsightView>;
  } = { reuse: reuseInsight, generate: generateInsight },
): Pick<EnrichmentDeps, "reuse" | "generate"> {
  const keep = (vintageId: string, view: VintageInsightView): Outcome => {
    const outcome = outcomeOfView(view);
    if (outcome.kind === "available") {
      queryClient.setQueryData(insightKey(vintageId), view);
      // the profile also sets the drinking window, which the wine page keeps in its own copy
      void queryClient.invalidateQueries({ queryKey: ["vintage", vintageId] });
    }
    return outcome;
  };
  return {
    reuse: (vintageId) =>
      calls.reuse(vintageId).then((view) => keep(vintageId, view), outcomeOfError),
    generate: async (vintageId) => {
      queryClient.setQueryData(insightPendingKey(vintageId), true);
      try {
        return keep(vintageId, await calls.generate(vintageId));
      } catch (error) {
        return outcomeOfError(error);
      } finally {
        queryClient.setQueryData(insightPendingKey(vintageId), false);
      }
    },
  };
}

/** One tab at a time per scope, where the browser has Web Locks; everywhere else every run goes ahead. */
function exclusiveFor(scope: string): NonNullable<EnrichmentDeps["exclusive"]> {
  return async (body) => {
    const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
    if (!locks) {
      await body();
      return "ran";
    }
    return locks.request(enrichmentKey(scope), { ifAvailable: true }, async (lock) => {
      if (!lock) return "busy" as const;
      await body();
      return "ran" as const;
    });
  };
}

/** The queues of this page, by scope: they outlive the screen that shows them. */
interface Kept {
  queue: BatchEnrichment;
  /** Who wants to hear that profiles were written (the screen that is showing the queue, if any). */
  written: Set<() => void>;
  stale: () => boolean;
}
const queues = new Map<string, Kept>();

function queueFor(scope: string, queryClient: QueryClient): Kept {
  let found = queues.get(scope);
  // Signed out and in again without a reload: the old queue's store no longer writes; begin a new one.
  if (found?.stale()) found = undefined;
  if (!found) {
    const store = openEnrichmentStore(scope);
    const written = new Set<() => void>();
    found = {
      written,
      stale: store.stale,
      queue: new BatchEnrichment({
        ...enrichmentCalls(queryClient),
        load: store.load,
        save: store.save,
        exclusive: exclusiveFor(scope),
        onSettled: () => written.forEach((listener) => listener()),
        // A wine the server profiles itself (CELLR_AUTO_PROFILE) is never paid for here unasked: each added wine
        // carries that (`serverProfiles`, enrichment.ts), also after a reload.
      }),
    };
    queues.set(scope, found);
  }
  return found;
}

/** Hears when a run of the queue wrote or reused at least one profile. Returns how to stop listening. */
function onWritten(kept: Kept, listener: () => void): () => void {
  kept.written.add(listener);
  return () => void kept.written.delete(listener);
}

export interface BatchEnrichmentApi extends EnrichmentView {
  /** "Write N profiles": the paid calls, asked for by the person. */
  start: () => void;
  /** "Stop" / "Not now". */
  stop: () => void;
  /** "Try again". */
  retry: () => void;
}

const NOTHING: EnrichmentView = new BatchEnrichment({
  reuse: async () => ({ kind: "missing" }),
  generate: async () => ({ kind: "missing" }),
}).getView();

/**
 * The profile queue of the batch that added `added`, for one person in one household on this device. Mounting it
 * starts the free checks and, within the start policy (`AUTO_ENRICH_MAX`), the paid calls.
 */
export function useBatchEnrichment({
  scope,
  added,
}: {
  scope: string;
  added: readonly AddedWine[];
}): BatchEnrichmentApi {
  const queryClient = useQueryClient();
  const router = useRouter();
  const kept = queueFor(scope, queryClient);
  const { queue } = kept;
  const view = useSyncExternalStore(queue.subscribe, queue.getView, () => NOTHING);

  // Drinking windows on the cellar, home and stats come from the server's render: ask for it again.
  useEffect(() => onWritten(kept, () => router.refresh()), [kept, router]);

  // The batch as far as the queue cares: which vintages, under which names, and whether the server profiles them.
  const signature = added
    .map(
      (a) =>
        `${a.vintageId}\u0000${a.wine}\u0000${a.year ?? ""}\u0000${a.serverProfiles ?? ""}\u0000${a.serverWriting ?? ""}`,
    )
    .join("\n");
  useEffect(() => {
    void queue.sync(added);
    // `signature` stands for `added`: a new array with the same wines is not a new batch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, signature]);

  useEffect(() => {
    const online = () => void queue.online();
    const stored = (event: StorageEvent) => {
      if (event.key === null || event.key === enrichmentKey(scope)) queue.adopt();
    };
    window.addEventListener("online", online);
    window.addEventListener("storage", stored);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("storage", stored);
    };
  }, [queue, scope]);

  // While the server writes profiles of this batch itself: read them again for free on the shared schedule
  // (@cellr/domain serverProfileWaitMs), only while this screen is open. Once its wait is over, what it did not write
  // can be asked for.
  const waiting = view.serverWriting > 0;
  useEffect(() => {
    if (!waiting) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const next = () => {
      const wait = queue.nextRecheckMs();
      if (!live || wait === null) return;
      // the next read is planned whether or not this one has answered: a read that hangs never keeps the wait open
      timer = setTimeout(() => {
        void queue.recheck();
        next();
      }, wait);
    };
    next();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [queue, waiting]);

  return useMemo(
    () => ({
      ...view,
      start: () => void queue.start(),
      stop: () => queue.stop(),
      retry: () => void queue.retry(),
    }),
    [view, queue],
  );
}
