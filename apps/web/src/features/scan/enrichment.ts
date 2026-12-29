import {
  SERVER_PROFILE_WAIT_MS,
  serverProfileAwaited,
  serverProfileWaitMs,
  type AiSharePeriod,
} from "@cellr/domain";
import type { AddedSummary, QueueItem } from "./queue";

/**
 * PROFILES FOR THE WINES OF A BATCH. A wine added through Bulk Scan gets its AI profile ("wine insight") from a
 * small queue that is visible on the completion screen, instead of twenty paid calls fired at once and forgotten.
 * Plain TypeScript, no React and no network: everything the queue does goes through `EnrichmentDeps`, so every rule
 * below is tested on its own (enrichment.test.ts).
 *
 * - ONE ENTRY PER VINTAGE. Two photos of one wine, photos merged into another, the same wine added twice: one entry,
 *   one profile. Only what the batch really added is ever listed (`AddedSummary` exists only after the server
 *   answered the add), so skipped, failed and merged photos never get here.
 * - FREE FIRST. Every entry without a profile is first asked for free (`deps.reuse`: the household's own profile, or the shared
 *   profile of that exact wine and vintage; no model, no allowance). Only then is anything paid for.
 * - PAID, ONE AT A TIME, with a pause in between, and only for an entry whose free check just said "nothing to
 *   reuse". An entry whose paid call ended without a clear answer (no connection, an error) is checked for free
 *   again before it can be paid for again: an answer that was lost on the way back is found, not bought twice.
 * - THE START POLICY (`AUTO_ENRICH_MAX`). Up to that many profiles per batch are written without being asked;
 *   beyond it the queue waits for the person ("Write N profiles").
 * - NEVER UNASKED FOR A WINE THE SERVER PROFILES ITSELF (CELLR_AUTO_PROFILE). Each added wine carries what its add's
 *   answer said (`serverProfiles`), also across a reload; a wine for which that is not known (a recovered add, a
 *   batch kept before this was stored) counts as one the server profiles. Such a wine is only paid for when the
 *   person asks, also when the server's own attempt failed.
 * - WHILE THE SERVER WRITES IT, NOT EVEN THEN. A wine for which the server really started a run (its add answered
 *   `profileWriting`; at most five per person and ten minutes) is "being written" for `SERVER_PROFILE_WAIT_MS` after
 *   it joined the queue (kept across a reload): it is not in "Write N profiles", nothing is paid for it, and only it
 *   is checked again for free on the shared schedule (`recheck`, `nextRecheckMs`) while the screen is open. After
 *   that it is like any other wine without a profile. Every other wine the server decides about is offered in
 *   "Write N profiles" at once.
 * - IT STOPS BY ITSELF when the hourly allowance says no (`limit`), when the AI does not answer twice in a row
 *   (`unavailable`: also what a used-up platform budget looks like from here), when profiles are switched off
 *   (`ai-off`), when the person has not allowed the AI to write them (`consent`: nothing was sent, the wines wait,
 *   and nothing is tried again until the person allows it and asks) and without a connection (`offline`). Nothing is
 *   retried by itself, except that after `offline` the queue goes on when the connection is back, under the same
 *   policy as before.
 * - A profile that ANOTHER REQUEST is writing at that moment (the wine's page, another member) is no failure and no
 *   sign that the AI is away: the wine waits, the queue goes on, and its next free check finds that profile.
 * - NOTHING HERE THROWS. A dependency that fails is an entry that failed.
 *
 * What is kept on the device (enrichment-store.ts) is vintage ids and states only; names come from the batch.
 */

/**
 * THE START POLICY, one number. After the free checks, at most this many profiles of a batch are written without
 * the person asking; with more missing, nothing is paid for until they tap "Write N profiles".
 *
 * - `0`: never by itself (always ask).
 * - `5` (the default, a proposal for the owner): a handful of wines just gets its profiles, a whole case asks first.
 * - `20` (the batch limit) or more: always by itself, as a single add does.
 *
 * It bounds the unasked paid calls of ONE batch, also across a reload: what was already started by itself counts.
 */
export const AUTO_ENRICH_MAX = 5;

/** The pause between two paid calls: one at a time and unhurried, never a burst. */
export const PAUSE_MS = 800;

/** This many paid calls in a row that the AI did not answer stop the queue (each would spend allowance for nothing). */
export const UNANSWERED_STOP = 2;

/**
 * Why a profile was not written, or why the queue stopped.
 * - `limit`: the person's hourly allowance for profiles is used up (HTTP 429).
 * - `unavailable`: the AI did not answer (HTTP 503, retryable). The platform's AI budget being used up answers
 *   exactly the same, so it cannot be told apart here; hence the queue stops after `UNANSWERED_STOP` of them.
 * - `offline`: the request never reached the server.
 * - `ai-off`: profiles are not switched on for this deployment (no AI configured, or the database step not taken).
 * - `consent`: the person has not allowed the AI to write wine information (HTTP 403 CONSENT_REQUIRED). Only ever
 *   a reason the queue stopped, never one of an entry: the wine simply waits.
 * - `error`: anything else.
 */
export type FailReason = "limit" | "unavailable" | "offline" | "ai-off" | "consent" | "error";

/** Why the queue stopped: as above, or the person's own share of the AI is used up, for the day or the month. */
export type HaltReason = FailReason | `share-${AiSharePeriod}`;

export type EnrichState =
  /** A profile exists: it was there already, was reused for free, or was just written. */
  | "available"
  /** No profile yet; waiting for its free check or for its turn. */
  | "pending"
  /** Its profile is being written right now (the one paid call in flight). */
  | "working"
  /** Not written; see `reason`. Tried again only when the person asks. */
  | "failed"
  /** The person said "not now" (or stopped the queue) before its turn. */
  | "skipped";

/** What one call (free or paid) came to. Dependencies answer with this and never throw. */
export type Outcome =
  | { kind: "available" }
  /** The server answered: no profile, and nothing to reuse. */
  | { kind: "missing" }
  /** Profiles are switched off here. */
  | { kind: "off" }
  /** The person has not allowed the AI for this (nothing was sent). */
  | { kind: "consent" }
  /** Another request is writing this very profile now: nothing was paid for here, and it may be there in a minute. */
  | { kind: "running" }
  /** The vintage is no longer in this cellar (removed meanwhile). */
  | { kind: "gone" }
  /** The person's own share of the AI is used up: no other wine gets one either until then. Nothing was sent. */
  | { kind: "share-used"; share: AiSharePeriod }
  | { kind: "failed"; reason: Exclude<FailReason, "ai-off" | "consent"> };

/** What the batch added, as far as this queue needs it. */
export type AddedWine = Pick<
  AddedSummary,
  "vintageId" | "wine" | "year" | "serverProfiles" | "serverWriting"
>;

export interface EnrichmentEntry {
  vintageId: string;
  wine: string;
  year: number | null;
  state: EnrichState;
  /** Only while `failed`. */
  reason: FailReason | null;
  /** The server is writing its profile now (see `SERVER_PROFILE_WAIT_MS`): it waits for that, not for the person. */
  server?: true;
}

/** What is kept on the device between visits: ids and states, never a name or a photo. */
export interface PersistedEnrichment {
  /** The person said "not now": nothing is written by itself any more for this batch. */
  declined: boolean;
  /** What stopped the queue, when that outlives a reload. */
  halt: "limit" | "unavailable" | null;
  /** How many paid calls of this batch were started without the person asking (the start policy's count). */
  autoPaid: number;
  entries: Array<{
    vintageId: string;
    state: Exclude<EnrichState, "working">;
    reason: FailReason | null;
    /** When a wine the server profiles joined the queue (ms since 1970): its wait goes on across a reload. */
    serverSince?: number;
  }>;
}

export interface EnrichmentDeps {
  /** The free check: what already exists for this vintage. No model, no allowance. */
  reuse: (vintageId: string) => Promise<Outcome>;
  /** The paid call: has the profile written (the server still reuses what it can first). */
  generate: (vintageId: string) => Promise<Outcome>;
  sleep?: (ms: number) => Promise<void>;
  load?: () => PersistedEnrichment | null;
  save?: (state: PersistedEnrichment) => void;
  /**
   * Runs `body` unless another tab of this browser is already working through the same queue; answers "busy" then,
   * without running it. Without it, every run goes ahead.
   */
  exclusive?: (body: () => Promise<void>) => Promise<"ran" | "busy">;
  /** After a run in which at least one profile was written or reused (to refresh what shows them). */
  onSettled?: () => void;
  /** See `AUTO_ENRICH_MAX`; asked at every run when a function. */
  autoMax?: number | (() => number);
  pauseMs?: number;
  /** The clock, for the wait on a profile the server writes. */
  now?: () => number;
}

export interface EnrichmentView {
  entries: readonly EnrichmentEntry[];
  /** What the queue is doing now: the free checks, the paid calls, or nothing. */
  phase: "checking" | "writing" | null;
  /** Why it stopped by itself, while that still holds. */
  halt: HaltReason | null;
  total: number;
  available: number;
  /** Without a profile and not failed: waiting, or left for later by the person. Never one the server is writing. */
  missing: number;
  /** Being written by the server itself right now (`EnrichmentEntry.server`): not the person's to ask for yet. */
  serverWriting: number;
  failed: number;
  /** Another tab of this browser is writing these profiles right now. */
  elsewhere: boolean;
}

interface Entry extends EnrichmentEntry {
  /** The free check answered "nothing to reuse" and no paid call was made since: only then may one be paid for. */
  checked: boolean;
  /** The server profiles this wine itself, or may (not known): never paid for here unless the person asks. */
  byServer: boolean;
  /** When it joined as one the server profiles, if that is known; from then on its profile is waited for a while. */
  serverSince: number | null;
}

/** Only an add whose answer said the server does NOT profile it may be paid for unasked; unknown is "it does". */
const serverProfiles = (a: AddedWine): boolean => a.serverProfiles !== false;

const EMPTY: EnrichmentView = {
  entries: [],
  phase: null,
  halt: null,
  total: 0,
  available: 0,
  missing: 0,
  serverWriting: 0,
  failed: 0,
  elsewhere: false,
};

/** One entry per vintage, in the order the batch added them; the first name seen is the one shown. */
export function distinctWines(added: readonly AddedWine[]): AddedWine[] {
  const seen = new Map<string, AddedWine>();
  for (const a of added) {
    const first = seen.get(a.vintageId);
    // the server profiles the vintage if any of its adds says so (or does not say)
    const byServer = serverProfiles(a) || (first !== undefined && serverProfiles(first));
    const writing = a.serverWriting === true || first?.serverWriting === true;
    seen.set(a.vintageId, {
      vintageId: a.vintageId,
      wine: first?.wine ?? a.wine,
      year: first ? first.year : a.year,
      serverProfiles: byServer,
      ...(writing ? { serverWriting: true } : {}),
    });
  }
  return [...seen.values()];
}

/**
 * The wines a batch really added, from its photos: only a photo that is done AND has what the server answered for
 * its add. A skipped, failed or merged photo, a wish and a photo not yet added never count.
 */
export const addedWines = (items: readonly Pick<QueueItem, "status" | "added">[]): AddedWine[] =>
  distinctWines(items.flatMap((i) => (i.status === "done" && i.added ? [i.added] : [])));

export class BatchEnrichment {
  private entries: Entry[] = [];
  private declined = false;
  private halt: HaltReason | null = null;
  private autoPaid = 0;
  /** The person asked for the paid calls (in this visit): they go on without the start policy's bound. */
  private consent = false;
  /** When the person last asked: a wine whose wait on the server ended after that was not in what they asked for. */
  private askedAt = Number.NEGATIVE_INFINITY;
  private restored = false;
  private running = false;
  private again = false;
  private stopping = false;
  private phase: EnrichmentView["phase"] = null;
  private elsewhere = false;
  private gained = 0;
  private view: EnrichmentView = EMPTY;
  private readonly listeners = new Set<() => void>();
  private readonly deps: EnrichmentDeps;

  constructor(deps: EnrichmentDeps) {
    this.deps = deps;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getView = (): EnrichmentView => this.view;

  /**
   * What the batch has added so far. New wines join the queue, wines no longer in the batch leave it, and the free
   * checks (and, within the start policy, the paid calls) start. An empty list changes nothing: a screen that has
   * not got its batch back yet must not wipe what was kept. Resolves when the queue is idle again.
   */
  sync(added: readonly AddedWine[]): Promise<void> {
    const wanted = distinctWines(added);
    if (wanted.length === 0) return Promise.resolve();
    const kept = this.restored ? null : this.read();
    this.restored = true;
    const now = this.now();
    const before = new Map(this.entries.map((e) => [e.vintageId, e]));
    const stored = new Map((kept?.entries ?? []).map((e) => [e.vintageId, e]));
    const continued = wanted.some((w) => before.has(w.vintageId) || stored.has(w.vintageId));
    if (!continued) {
      // None of these wines was in the queue: this is another batch, with its own count and its own "not now".
      this.declined = false;
      this.halt = null;
      this.autoPaid = 0;
      this.consent = false;
    } else if (kept) {
      this.declined = kept.declined;
      this.halt = kept.halt;
      this.autoPaid = kept.autoPaid;
    }
    this.entries = wanted.map((w) => {
      const have = before.get(w.vintageId);
      if (have)
        return Object.assign(have, {
          wine: w.wine,
          year: w.year,
          byServer: have.byServer || serverProfiles(w),
          serverSince: have.serverSince ?? (w.serverWriting === true ? now : null),
        });
      const was = stored.get(w.vintageId);
      // A wine that joins after the person said "not now" is left for later too.
      const state = was?.state ?? (continued && this.declined ? "skipped" : "pending");
      return {
        vintageId: w.vintageId,
        wine: w.wine,
        year: w.year,
        state,
        reason: state === "failed" ? (was?.reason ?? "error") : null,
        checked: false,
        byServer: serverProfiles(w),
        // a run really started: its profile is being written from now; one kept from before keeps its own time
        serverSince: was ? (was.serverSince ?? null) : w.serverWriting === true ? now : null,
      };
    });
    this.changed();
    return this.run();
  }

  /** "Write N profiles": the person asks for the paid calls. Wines left for later are taken up again. */
  start(): Promise<void> {
    for (const e of this.entries) if (e.state === "skipped") e.state = "pending";
    return this.ask();
  }

  /** "Try again": what failed is tried once more (after a fresh free check), and the queue goes on. */
  retry(): Promise<void> {
    for (const e of this.entries)
      if (e.state === "failed")
        Object.assign(e, { state: "pending", reason: null, checked: false });
    return this.ask();
  }

  /**
   * "Stop" / "Not now": nothing more is started. A call already on its way cannot be called back (it may already
   * have been paid for), so its answer is still kept. What was waiting is left for later.
   */
  stop(): void {
    this.stopping = true;
    this.again = false;
    this.declined = true;
    this.consent = false;
    for (const e of this.entries) if (e.state === "pending") e.state = "skipped";
    this.changed();
  }

  /** The connection is back: a queue that stopped for it goes on, under the policy it was running with. */
  online(): Promise<void> {
    if (this.halt !== "offline") return Promise.resolve();
    this.halt = null;
    this.changed();
    return this.run();
  }

  /**
   * The free checks once more for the wines the server profiles, to find what it wrote meanwhile (and, once its wait
   * is over, to offer what it did not). Free; never a reason to pay for anything that was not already allowed.
   */
  recheck(): Promise<void> {
    const now = this.now();
    const shown = new Set(this.view.entries.filter((e) => e.server).map((e) => e.vintageId));
    let any = false;
    // only the wines waited for (at most five), never the whole batch
    for (const e of this.entries)
      if (this.awaited(e, now) || (shown.has(e.vintageId) && e.state !== "available")) {
        e.checked = false;
        any = true;
      }
    // what the clock changed is shown at once, also when a check that is still on its way never answers
    this.publish();
    if (!any) return Promise.resolve();
    return this.run();
  }

  /**
   * When to `recheck` next (ms from now), while a profile the server writes is waited for or still shown as such;
   * null when none is. The last one falls just after the wait is over, so what was not written is offered then.
   */
  nextRecheckMs(): number | null {
    const now = this.now();
    const shown = new Set(this.view.entries.filter((e) => e.server).map((e) => e.vintageId));
    let next: number | null = null;
    for (const e of this.entries) {
      if (e.serverSince === null || !(this.awaited(e, now) || shown.has(e.vintageId))) continue;
      const wait = serverProfileWaitMs(now - e.serverSince) ?? 0;
      next = next === null ? wait : Math.min(next, wait);
    }
    return next;
  }

  /**
   * Another tab changed what is kept: take its states over (a profile it wrote is a profile here too). Never while
   * this one is working, and never a reason to start anything.
   */
  adopt(): void {
    if (this.running || !this.restored) return;
    const kept = this.read();
    if (!kept) return;
    const stored = new Map(kept.entries.map((e) => [e.vintageId, e]));
    let touched = false;
    for (const e of this.entries) {
      const was = stored.get(e.vintageId);
      if (!was) continue;
      touched = true;
      Object.assign(e, {
        state: was.state,
        reason: was.state === "failed" ? (was.reason ?? "error") : null,
        checked: false,
      });
    }
    if (!touched) return;
    this.declined = kept.declined;
    // what this tab learned and the other cannot have kept (a consent halt is never kept) still holds
    this.halt =
      kept.halt ??
      (this.halt === "offline" || this.halt === "ai-off" || this.halt === "consent"
        ? this.halt
        : null);
    this.autoPaid = Math.max(this.autoPaid, kept.autoPaid);
    this.elsewhere = false;
    this.publish();
  }

  private ask(): Promise<void> {
    this.declined = false;
    this.halt = null;
    this.consent = true;
    this.askedAt = this.now();
    this.changed();
    return this.run();
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  /** A wine whose profile the server is writing right now: not the person's to ask for yet, and never paid for. */
  private awaited(e: Entry, now: number = this.now()): boolean {
    return (
      e.byServer &&
      e.serverSince !== null &&
      (e.state === "pending" || e.state === "skipped") &&
      serverProfileAwaited(now - e.serverSince)
    );
  }

  /**
   * Whether the person's last ask covered this wine: always, unless the server was writing it then ("Write N"
   * did not count it). Once its wait is over it needs an ask of its own.
   */
  private wasAskedFor(e: Entry): boolean {
    return e.serverSince === null || this.askedAt >= e.serverSince + SERVER_PROFILE_WAIT_MS;
  }

  private read(): PersistedEnrichment | null {
    try {
      return this.deps.load?.() ?? null;
    } catch {
      return null;
    }
  }

  /** Keeps the state on the device and tells the screen. */
  private changed(): void {
    try {
      this.deps.save?.({
        declined: this.declined,
        halt: this.halt === "limit" || this.halt === "unavailable" ? this.halt : null,
        autoPaid: this.autoPaid,
        entries: this.entries.map((e) => ({
          vintageId: e.vintageId,
          // A call in flight is not an answer: after a reload it is checked (for free) like any other.
          state: e.state === "working" ? "pending" : e.state,
          reason: e.reason,
          ...(e.serverSince !== null ? { serverSince: e.serverSince } : {}),
        })),
      });
    } catch {
      // not kept: the queue still works for this visit
    }
    this.publish();
  }

  private publish(): void {
    const now = this.now();
    const entries: EnrichmentEntry[] = this.entries.map((e) => ({
      vintageId: e.vintageId,
      wine: e.wine,
      year: e.year,
      state: e.state,
      reason: e.reason,
      ...(this.awaited(e, now) ? { server: true as const } : {}),
    }));
    const count = (...states: EnrichState[]) =>
      entries.filter((e) => states.includes(e.state) && !e.server).length;
    this.view = {
      entries,
      phase: this.phase,
      halt: this.halt,
      total: entries.length,
      available: count("available"),
      missing: count("pending", "skipped"),
      serverWriting: entries.filter((e) => e.server).length,
      failed: count("failed"),
      elsewhere: this.elsewhere,
    };
    for (const listener of this.listeners) listener();
  }

  /** One run at a time. A request that arrives during a run makes the run go round once more. */
  private async run(): Promise<void> {
    this.stopping = false;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    const body = async () => {
      do {
        this.again = false;
        // A connection or a switch may have changed since the last run; a limit only the person lifts.
        if (this.halt === "offline" || this.halt === "ai-off") this.halt = null;
        await this.pass();
      } while (this.again && !this.stopping);
    };
    try {
      const answer = this.deps.exclusive ? await this.deps.exclusive(body) : (await body(), "ran");
      this.elsewhere = answer === "busy";
    } catch {
      // a dependency broke its promise not to throw: the queue is simply idle again
    } finally {
      this.running = false;
      this.again = false;
      this.phase = null;
      this.changed();
      if (this.gained > 0) {
        this.gained = 0;
        try {
          this.deps.onSettled?.();
        } catch {
          // a refresh that fails is not this queue's problem
        }
      }
    }
  }

  private async call(what: (vintageId: string) => Promise<Outcome>, id: string): Promise<Outcome> {
    try {
      return await what(id);
    } catch {
      return { kind: "failed", reason: "error" };
    }
  }

  private drop(entry: Entry): void {
    this.entries = this.entries.filter((e) => e !== entry);
  }

  private async pass(): Promise<void> {
    // 1. The free checks, before anything is paid for: every wine without a profile, also one that failed or was
    // left for later (a profile written meanwhile, on the wine's page or by an answer that got lost, is found).
    this.phase = "checking";
    for (const e of [...this.entries]) {
      if (this.stopping) return;
      if (!this.entries.includes(e) || e.state === "available" || e.checked) continue;
      this.publish();
      const out = await this.call(this.deps.reuse, e.vintageId);
      if (!this.entries.includes(e)) continue;
      if (out.kind === "available") {
        Object.assign(e, { state: "available", reason: null });
        this.gained += 1;
      } else if (out.kind === "missing") {
        e.checked = true;
      } else if (out.kind === "gone") {
        this.drop(e);
      } else if (out.kind === "off") {
        this.halt = "ai-off";
        return;
      } else if (out.kind === "consent") {
        this.halt = "consent";
        return;
      } else if (out.kind === "running") {
        // The free check pays for nothing, so it never answers this; if it did, the wine would simply wait.
        continue;
      } else if (out.kind === "share-used") {
        // Nor this, for the same reason; if it did, asking on would get the same answer for every wine.
        this.halt = `share-${out.share}`;
        return;
      } else if (out.reason === "offline") {
        this.halt = "offline";
        return;
      } else if (e.state === "pending") {
        // Not checked, so never paid for: it is said so and tried again when the person asks.
        Object.assign(e, { state: "failed", reason: out.reason });
      }
      this.changed();
    }

    // 2. The paid calls: only what the free check just found missing, and only within the start policy. Unasked,
    // never a wine the server profiles itself; asked, not while the server is still writing it.
    const byItself = !this.consent;
    const now = this.now();
    const missing = this.entries.filter(
      (e) =>
        e.state === "pending" &&
        e.checked &&
        !(byItself && e.byServer) &&
        !this.awaited(e, now) &&
        this.wasAskedFor(e),
    );
    if (missing.length === 0 || this.halt !== null) return;
    const autoMax =
      typeof this.deps.autoMax === "function"
        ? this.deps.autoMax()
        : (this.deps.autoMax ?? AUTO_ENRICH_MAX);
    if (byItself && (this.declined || this.autoPaid + missing.length > autoMax)) return;

    this.phase = "writing";
    const sleep = this.deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    let unanswered = 0;
    let first = true;
    for (const e of missing) {
      if (!first) await sleep(this.deps.pauseMs ?? PAUSE_MS);
      first = false;
      if (this.stopping) return;
      if (
        !this.entries.includes(e) ||
        e.state !== "pending" ||
        !e.checked ||
        this.awaited(e) ||
        !this.wasAskedFor(e)
      )
        continue;
      e.state = "working";
      if (byItself) this.autoPaid += 1;
      this.changed();
      const out = await this.call(this.deps.generate, e.vintageId);
      // Whatever came back, the next paid call for this wine needs a fresh free check first.
      e.checked = false;
      if (!this.entries.includes(e)) continue;
      if (out.kind === "available") {
        Object.assign(e, { state: "available", reason: null });
        this.gained += 1;
        unanswered = 0;
      } else if (out.kind === "gone") {
        this.drop(e);
      } else if (out.kind === "off") {
        e.state = this.declined ? "skipped" : "pending";
        this.halt = "ai-off";
      } else if (out.kind === "consent") {
        // Not a failure of this wine and nothing was sent: it waits; no other wine is sent until the person allows it.
        e.state = this.declined ? "skipped" : "pending";
        this.halt = "consent";
      } else if (out.kind === "running") {
        // Says nothing about the AI: not counted as unanswered, and no reason to stop. It is checked for free first
        // whenever the queue goes round again.
        e.state = this.declined ? "skipped" : "pending";
      } else if (out.kind === "failed" && out.reason === "offline") {
        // Not a failure of this wine: nothing is known. It waits, and is checked for free before anything else.
        e.state = this.declined ? "skipped" : "pending";
        this.halt = "offline";
      } else if (out.kind === "share-used") {
        Object.assign(e, { state: "failed", reason: "limit" });
        this.halt = `share-${out.share}`;
      } else if (out.kind === "failed" && out.reason === "limit") {
        Object.assign(e, { state: "failed", reason: "limit" });
        this.halt = "limit";
      } else {
        // "missing" from the paid call cannot happen (it answers with a profile or an error); treated as an error.
        const reason = out.kind === "failed" ? out.reason : "error";
        Object.assign(e, { state: "failed", reason });
        unanswered += 1;
        if (unanswered >= UNANSWERED_STOP) this.halt = "unavailable";
      }
      this.changed();
      if (this.halt !== null) return;
    }
  }
}
