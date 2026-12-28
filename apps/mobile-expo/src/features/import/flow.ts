import {
  IMPORTED_BEFORE,
  type EarlierImport,
  type ImportOutcome,
  type ImportReport,
  type ImportStatus,
  type ScoreScale,
  type WijnkelderBackup,
} from "@cellr/domain";
import { ApiError, householdChanged } from "../../api/client";
import { IMPORT_TIMEOUT_MS, type CellarNow } from "../../api/import";
import { mayHaveHappened, sessionGone } from "../../api/write-runner";
import type { BackupChoice, BackupProblem, ReadBackup } from "./backup";
import { CLOCKS, type Clocks, type ImportMark, type ImportMarks, type MarkOwner } from "./marks";
import { cellarBottles, plannedBottles, present, total, type Tally } from "./overlap";

/**
 * THE MOVE FROM THE OLD WIJNKELDER APP, step by step: choose the file, a dry run on the server, a review, and only
 * after "Bring it all over" the one request that writes. Plain TypeScript: the screen (import-screen.tsx) shows
 * `state()`, the tests drive it directly.
 *
 * NEVER TWICE WITHOUT ASKING. A server with migration 0091 (the dry run says so: `once`) brings an import over once:
 * the review has a key that goes with every try, the server knows this file again whoever brought it over, and after a
 * lost answer it is asked what became of the key. "Not in" may then be tried again at once, with the same key: if the
 * first try gets through after all, the second one gets its answer and adds nothing.
 *
 * A server without it adds new bottles for every import it gets and cannot tell a repeat (api/import.ts), so:
 * 1. One request at a time, sent once, never resent by the app.
 * 2. Before the review and again right before sending, the backup is compared with the cellar (overlap.ts) and with the
 *    files this phone sent before (marks.ts). Anything found is a `caution`: nothing is sent until the person ticks
 *    that it may be there twice; when it is worse than what they saw, they are asked again.
 * 3. When no answer came, the import may have gone through: the step `unsure` offers no second try, only a look in
 *    the cellar, and that look concludes nothing before the server can no longer be working on it (SETTLE_MS). The
 *    server writes places, then bottles (the opened ones too, as if they were full), then marks those opened, then
 *    favourites and ratings; when a later step fails it takes all of it back. So until its time is over, "all bottles
 *    are there" is no more than that, and "nothing is there" is not true yet. After it: all of it is there: done. A
 *    part, or opened bottles that stand there as full: said so, never offered again as if nothing happened. Only
 *    places: said so, and asked first. Nothing at all: it can be tried again. A backup without bottles in the cellar
 *    cannot be looked up: said so.
 * 4. The mark is kept before the request goes, so an app closed meanwhile still knows.
 * 5. Every wait is counted on a clock that cannot be set (marks.ts, two clocks): changing the phone's time neither
 *    shortens it nor makes "nothing had come over" true.
 *
 * It belongs to the person and household it was started for: `current()` false drops whatever comes back, and once
 * the session has ended (`sameSession()` false) nothing is written to the Keychain or said either: the wipe was first.
 */

/**
 * How long the server may still be at work once the request is over for the phone: its route may run for 60 seconds from
 * the moment it has the whole request, and a little more. Counted from the moment the phone gave up or lost the
 * connection, never from the start: waiting for a token, a renewal with a second send, and the upload itself all come
 * before the server begins.
 */
export const SETTLE_MS = 75_000;

/** Why this backup may be in the cellar already. */
export interface Caution {
  /** How many of the bottles it would add are in the cellar now, of how many. */
  already: number;
  of: number;
  /** This phone sent this very file before, as far as this phone knows. */
  earlier: Pick<ImportMark, "at" | "state"> | null;
  /** This very file came into this household before, says the server: then `earlier` has nothing to add. */
  known: EarlierImport | null;
  /** Places an earlier try left behind without any bottle: they would come a second time. */
  places: number;
}

/** Something to say on the step on screen. */
export type Problem =
  | { kind: "file"; problem: BackupProblem }
  | { kind: "failed"; error: unknown }
  /** Bottles of this file came into the cellar between the review and the send: nothing was sent. */
  | { kind: "changed" }
  /** This phone turns out to have sent this file before; the cellar is as it was. Nothing was sent. */
  | { kind: "sentBefore" }
  /** The server may still be working on an import into this household whose answer never came. */
  | { kind: "underWay" }
  /** Looked after a lost answer: no bottle came over, but these new places did (or someone made them meanwhile). */
  | { kind: "onlyPlaces"; count: number }
  /** An earlier launch of the app ended while it was reading a backup: nothing was sent. */
  | { kind: "stoppedReading" }
  /** Looked after a lost answer: nothing had arrived, so it can be tried again. */
  | { kind: "nothingArrived" };

/** What the last look in the cellar came to, after a lost answer. */
export type Look =
  | { kind: "wait" }
  /** The server is writing it right now. */
  | { kind: "running" }
  /** The same as `wait`, for a backup with only opened bottles. */
  | { kind: "waitOpened" }
  /** Every bottle is there, but the server may still be at work, and may still take all of it back. */
  | { kind: "almost" }
  /** All bottles came over, but this many opened ones stand in the cellar as if they were full. */
  | { kind: "unfinished"; count: number }
  | { kind: "partly"; got: number; of: number }
  | { kind: "cannotTell" }
  | { kind: "failed"; error: unknown };

export interface Reviewed extends ReadBackup {
  report: ImportReport;
  caution: Caution | null;
  /** The person ticked that it may be there twice. */
  accepted: boolean;
  /** This import's own key, for every try of it. Null: the server does not keep them. */
  key: string | null;
}

export type ImportState =
  | { step: "pick"; busy: "choosing" | "reading" | null; problem: Problem | null }
  | {
      step: "review";
      review: Reviewed;
      busy: "scale" | "sending" | null;
      problem: Problem | null;
    }
  | { step: "unsure"; review: Reviewed; busy: boolean; look: Look | null }
  /** `outcome` null: the answer was lost, and all `bottles` were found in the cellar. */
  | { step: "done"; outcome: ImportOutcome | null; bottles: number };

export interface ImportFlowDeps {
  choose(onReading: () => Promise<void>): Promise<BackupChoice>;
  /** The dry run (`dryRun: true`): writes nothing. */
  plan(backup: WijnkelderBackup, scoreScale: ScoreScale | null): Promise<ImportOutcome>;
  /**
   * The import itself. `onSend` is told right before each time the request really goes: after a wait for a token, and
   * again when the server refused the token and the client sends it once more with a new one.
   */
  write(
    backup: WijnkelderBackup,
    scoreScale: ScoreScale | null,
    onSend: () => void,
    once: { key: string; again: string | null } | null,
  ): Promise<ImportOutcome>;
  /** What became of the import with this key, in this household. */
  status(key: string): Promise<ImportStatus>;
  newKey(): string;
  /** This household's cellar as it is now: never an older answer, never another household's. */
  look(): Promise<CellarNow>;
  marks: Omit<ImportMarks, "clear">;
  owner: MarkOwner;
  /** After bottles came in: everything they make out of date is fetched again. Its failure is not the import's. */
  refresh(): Promise<void>;
  /** Whether the person and household it was started for are still there. */
  current(): boolean;
  /** Whether the session it was started in still is: false after a sign-out, also when someone signed in again. */
  sameSession(): boolean;
  /** Another household is active now, says the server. */
  householdChanged(): void;
  clocks?: Clocks;
}

export interface ImportFlow {
  state(): ImportState;
  subscribe(listener: () => void): () => void;
  /** The screen shows it, from now until the returned function is called: without one, nothing is sent or shown. */
  attach(): () => void;
  choose(): Promise<void>;
  rescale(scale: ScoreScale): Promise<void>;
  accept(accepted: boolean): void;
  confirm(): Promise<void>;
  /** Looks in the cellar after a lost answer. */
  check(): Promise<void>;
  /** Back to choosing a file: not while something is on its way, nor while an import is unsure. */
  restart(): void;
}

const START: Extract<ImportState, { step: "pick" }> = { step: "pick", busy: null, problem: null };

/** Whether the screen should not be left: the import is on its way. */
export const importLocked = (state: ImportState): boolean =>
  state.step === "review" && state.busy === "sending";

/** What `next` says beyond the caution the person saw; null when that is nothing. */
function worse(next: Caution | null, seen: Caution | null): "changed" | "sentBefore" | null {
  if (!next) return null;
  if (next.already > (seen?.already ?? 0)) return "changed";
  return next.earlier && !seen?.earlier && !seen?.known ? "sentBefore" : null;
}

/**
 * Whether the server itself said that it failed: then it has stopped. A platform that gave up waiting also answers with
 * an error, in our shape too, but the client keeps a sentence only when the answer is our server's own (`ownErrorOf`);
 * without one, the server behind it may still be at work.
 */
const serverStopped = (error: unknown): boolean =>
  error instanceof ApiError && error.status !== null && error.serverMessage !== null;

/** Refused at the door for its size, before it reached our own server: a definite no, whatever its code says. */
const tooLarge = (error: unknown): boolean => error instanceof ApiError && error.status === 413;

export function createImportFlow(deps: ImportFlowDeps): ImportFlow {
  const { marks, owner, sameSession } = deps;
  const { now, running } = deps.clocks ?? CLOCKS;
  let attached = false;
  const current = () => attached && deps.current();
  let state: ImportState = START;
  const listeners = new Set<() => void>();
  const set = (next: ImportState) => {
    state = next;
    for (const listener of [...listeners]) listener();
  };
  /** One step at a time: a second tap does nothing. */
  let working = false;
  /**
   * What the lost answer's check compares with: the cellar right before the send, and when the server is done, on this
   * launch's own clock (`running`).
   */
  let sent: {
    before: Tally;
    places: ReadonlySet<string>;
    settledAt: number;
    earlier: ImportMark | null;
  } | null = null;

  /** Runs one step. What fails because the person or household is gone says nothing and changes nothing. */
  async function step(work: () => Promise<void>, failed: (error: unknown) => void): Promise<void> {
    if (working) return;
    working = true;
    try {
      await work();
    } catch (error) {
      if (householdChanged(error) && sameSession()) deps.householdChanged();
      if (current() && !sessionGone(error)) failed(error);
    } finally {
      working = false;
    }
  }

  /**
   * What is known now of this file being here already, and of an import that may still be on its way. `server`: the
   * import of it that the server told of.
   */
  async function look(planned: Tally, file: string, server: EarlierImport | null) {
    const cellar = await deps.look();
    const here = cellarBottles(cellar.items);
    const known = await marks.of(owner);
    const earlier = known.find((m) => m.file === file) ?? null;
    const already = present(planned, here);
    const caution: Caution | null =
      already > 0 || earlier || server
        ? {
            already,
            of: total(planned),
            earlier: earlier && !server ? { at: earlier.at, state: earlier.state } : null,
            known: server,
            places: 0,
          }
        : null;
    const underWay = await marks.busy(owner);
    return { here, places: new Set(cellar.places.map((p) => p.id)), caution, earlier, underWay };
  }

  /** This file was certainly not brought over: what was known of it before the send holds again. */
  const unsent = async (file: string, earlier: ImportMark | null) => {
    if (sameSession()) await (earlier ? marks.put(earlier) : marks.remove(owner, file));
  };

  async function arrived(
    outcome: ImportOutcome | null,
    { file, key }: Pick<Reviewed, "file" | "key">,
    bottles: number,
  ) {
    if (!sameSession()) return;
    if (!key) await marks.put({ ...owner, file, at: now(), busyFor: 0, state: "done" });
    await deps.refresh().catch(() => undefined);
    if (current()) set({ step: "done", outcome, bottles });
  }

  return {
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    attach() {
      attached = true;
      void marks.interrupted(owner).then((stopped) => {
        if (stopped && current() && state === START)
          set({ ...START, problem: { kind: "stoppedReading" } });
      });
      return () => {
        attached = false;
      };
    },

    choose: () =>
      step(
        async () => {
          if (state.step !== "pick") return;
          set({ step: "pick", busy: "choosing", problem: null });
          const choice = await deps
            .choose(async () => {
              if (current()) set({ step: "pick", busy: "reading", problem: null });
              if (sameSession()) await marks.startReading(owner);
            })
            .finally(() => marks.doneReading(owner));
          if (!current()) return;
          if (choice.status === "cancelled") return set(START);
          if (choice.status === "refused")
            return set({ ...START, problem: { kind: "file", problem: choice.problem } });
          const { value } = choice;
          const { report, once } = await deps.plan(value.backup, null);
          const planned = plannedBottles(value.backup);
          const { caution } = await look(planned, value.file, once?.earlier ?? null);
          if (!current()) return;
          const key = once ? deps.newKey() : null;
          const review: Reviewed = { ...value, report, caution, accepted: false, key };
          set({ step: "review", review, busy: null, problem: null });
        },
        (error) => set({ ...START, problem: { kind: "failed", error } }),
      ),

    async rescale(scale) {
      if (state.step !== "review") return;
      const { review } = state;
      if (review.report.scoreScale === scale) return;
      await step(
        async () => {
          set({ step: "review", review, busy: "scale", problem: null });
          const { report } = await deps.plan(review.backup, scale);
          if (current())
            set({ step: "review", review: { ...review, report }, busy: null, problem: null });
        },
        (error) => set({ step: "review", review, busy: null, problem: { kind: "failed", error } }),
      );
    },

    accept(accepted) {
      if (state.step !== "review" || working) return;
      set({ ...state, review: { ...state.review, accepted } });
    },

    async confirm() {
      if (state.step !== "review") return;
      const { review } = state;
      const { backup, file, report, caution, key } = review;
      if (caution && !review.accepted) return;
      const back = (problem: Problem, changes: Partial<Reviewed> = {}) =>
        set({ step: "review", review: { ...review, ...changes }, busy: null, problem });
      await step(
        async () => {
          set({ step: "review", review, busy: "sending", problem: null });
          const planned = plannedBottles(backup);
          const seen = await look(planned, file, caution?.known ?? null);
          if (!current()) return;
          if (seen.underWay && !key) return back({ kind: "underWay" });
          const more = worse(seen.caution, caution);
          if (more) return back({ kind: more }, { caution: seen.caution, accepted: false });

          // With a key the server remembers it, for every phone and after a sign-out.
          const keep = (busyFor: number) =>
            sameSession() && !key
              ? marks.put({ ...owner, file, at: now(), busyFor, state: "sent" })
              : Promise.resolve();
          // For an app closed from here on: this send may take its own time, and the server's comes after it.
          const longest = IMPORT_TIMEOUT_MS + SETTLE_MS;
          await keep(longest);
          // The screen, person or household went away meanwhile: nothing goes, and there is no one to tell.
          if (!current()) return unsent(file, seen.earlier);
          let went = false;
          let outcome: ImportOutcome;
          try {
            outcome = await deps.write(
              backup,
              report.scoreScale,
              () => {
                went = true;
                void keep(longest);
              },
              key ? { key, again: caution?.known?.key ?? null } : null,
            );
          } catch (error) {
            // Signed out while it was on its way: the marks were wiped, and nothing is said or kept after that.
            if (sessionGone(error) || !sameSession()) return;
            if (!went || !mayHaveHappened(error) || tooLarge(error)) {
              // A definite no, or it never left the phone: this file is where it was before.
              await unsent(file, seen.earlier);
              if (!key || !(error instanceof ApiError) || error.serverMessage !== IMPORTED_BEFORE)
                throw error;
              // Someone brought this file over since the review: that one is shown, and asked about.
              const { once } = await deps.plan(backup, report.scoreScale);
              const { caution: more } = await look(planned, file, once?.earlier ?? null);
              if (current()) back({ kind: "failed", error }, { caution: more, accepted: false });
              return;
            }
            // Counted from now, which is after the last send, however long that took.
            const busyFor = serverStopped(error) ? 0 : SETTLE_MS;
            const settledAt = running() + busyFor;
            sent = { before: seen.here, places: seen.places, settledAt, earlier: seen.earlier };
            await keep(busyFor);
            if (current()) set({ step: "unsure", review, busy: false, look: null });
            return;
          }
          await arrived(outcome, review, outcome.written?.bottles ?? 0);
        },
        (error) => back({ kind: "failed", error }),
      );
    },

    async check() {
      if (state.step !== "unsure" || !sent) return;
      const { review } = state;
      const { before, places, settledAt, earlier } = sent;
      const stay = (result: Look) => set({ step: "unsure", review, busy: false, look: result });
      await step(
        async () => {
          set({ step: "unsure", review, busy: true, look: null });
          const { key } = review;
          const kept: ImportStatus | null = key ? await deps.status(key) : null;
          if (!current()) return;
          // (Unavailable: the server was put back to one that keeps no keys. Then the cellar has to tell.)
          if (kept && kept.state !== "unavailable") {
            if (kept.state === "running") return stay({ kind: "running" });
            sent = null;
            if (kept.import) {
              const { counts } = kept.import;
              const written = { ...counts, tastingsSkipped: false };
              const outcome = { committed: true, report: review.report, written };
              return arrived(outcome, review, counts.bottles);
            }
            return set({
              step: "review",
              review,
              busy: null,
              problem: { kind: "nothingArrived" },
            });
          }
          const over = running() >= settledAt; // before the look: what lands during it is seen the next time
          const planned = plannedBottles(review.backup);
          const of = total(planned);
          const cellar = await deps.look();
          if (!current()) return;
          const here = cellarBottles(cellar.items);
          const all = of > 0 && present(planned, here, before) === of;
          if (!over) return stay({ kind: all ? "almost" : of > 0 ? "wait" : "waitOpened" });

          /** Part of it stands there: the cellar on the other screens shows it too, and nothing is sent again. */
          const part = async (result: Look) => {
            await deps.refresh().catch(() => undefined);
            if (current()) stay(result);
          };
          // The opened bottles go into the cellar as full ones first: any that stand there now were never marked.
          const everything = plannedBottles(review.backup, true);
          const standing = present(everything, here, before);
          if ((all || of === 0) && standing > of)
            return part({ kind: "unfinished", count: standing - of });
          if (all) {
            sent = null;
            return arrived(null, review, of);
          }
          if (standing > 0) return part({ kind: "partly", got: standing, of: total(everything) });
          if (of === 0) return stay({ kind: "cannotTell" });

          const fresh = cellar.places.filter((p) => p.empty && !places.has(p.id)).length;
          const left = Math.min(fresh, review.report.counts.units); // no more than the file has: the rest is someone's
          await unsent(review.file, earlier);
          sent = null;
          if (!current()) return;
          if (left === 0)
            return set({ step: "review", review, busy: null, problem: { kind: "nothingArrived" } });
          await deps.refresh().catch(() => undefined);
          if (!current()) return;
          const caution: Caution = {
            ...(review.caution ?? { already: 0, of, earlier: null, known: null }),
            places: left,
          };
          set({
            step: "review",
            review: { ...review, caution, accepted: false },
            busy: null,
            problem: { kind: "onlyPlaces", count: left },
          });
        },
        (error) => stay({ kind: "failed", error }),
      );
    },

    restart() {
      if (working || state.step === "unsure") return;
      set(START);
    },
  };
}
