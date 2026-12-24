import type {
  CellarView,
  ImportOutcome,
  ImportReport,
  ScoreScale,
  WijnkelderBackup,
} from "@cellr/domain";
import { ApiError, householdChanged } from "../../api/client";
import { mayHaveHappened, sessionGone } from "../../api/write-runner";
import type { BackupChoice, BackupProblem, ReadBackup } from "./backup";
import type { ImportMark, ImportMarks, MarkOwner } from "./marks";
import { cellarBottles, plannedBottles, present, total, type Tally } from "./overlap";

/**
 * THE MOVE FROM THE OLD WIJNKELDER APP, step by step: choose the file, a dry run on the server, a review, and only
 * after "Bring it all over" the one request that writes. Plain TypeScript: the screen (import-screen.tsx) shows
 * `state()`, the tests drive it directly.
 *
 * NEVER TWICE WITHOUT ASKING. The server adds new bottles for every import it gets and cannot tell a repeat
 * (api/import.ts), so:
 * 1. One request at a time, sent once, never resent by the app.
 * 2. Before the review and again right before sending, the backup is compared with the cellar (overlap.ts) and with the
 *    files this phone sent before (marks.ts). Anything found is a `caution`: nothing is sent until the person ticks
 *    that it may be there twice; when it is worse than what they saw, they are asked again.
 * 3. When no answer came, the import may have gone through: the step `unsure` offers no second try, only a look in
 *    the cellar. All bottles there: done. Some: said so. None: only once the server can no longer be working on it
 *    (SETTLE_MS) may it be tried again. A backup without bottles in the cellar cannot be looked up: said so.
 * 4. The mark is kept before the request goes, so an app closed meanwhile still knows.
 *
 * It belongs to the person and household it was started for: `current()` false drops whatever comes back.
 */

/** From sending until the server has certainly stopped (its route may run for 60 seconds), and a little more. */
export const SETTLE_MS = 75_000;

/** Why this backup may be in the cellar already. */
export interface Caution {
  /** How many of the bottles it would add are in the cellar now, of how many. */
  already: number;
  of: number;
  /** This phone sent this very file before. */
  earlier: Pick<ImportMark, "at" | "state"> | null;
}

/** Something to say on the step on screen. */
export type Problem =
  | { kind: "file"; problem: BackupProblem }
  | { kind: "failed"; error: unknown }
  /** The caution changed between the review and the send: nothing was sent. */
  | { kind: "changed" }
  /** An import into this household was sent less than SETTLE_MS ago, and no answer came. */
  | { kind: "underWay" }
  /** Looked after a lost answer: nothing had arrived, so it can be tried again. */
  | { kind: "nothingArrived" };

/** What the last look in the cellar came to, after a lost answer. */
export type Look =
  | { kind: "wait" }
  | { kind: "partly"; got: number; of: number }
  | { kind: "cannotTell" }
  | { kind: "failed"; error: unknown };

export interface Reviewed extends ReadBackup {
  report: ImportReport;
  caution: Caution | null;
  /** The person ticked that it may be there twice. */
  accepted: boolean;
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
  choose(onReading: () => void): Promise<BackupChoice>;
  /** The dry run (`dryRun: true`): writes nothing. */
  plan(backup: WijnkelderBackup, scoreScale: ScoreScale | null): Promise<ImportOutcome>;
  /** The import itself. */
  write(backup: WijnkelderBackup, scoreScale: ScoreScale | null): Promise<ImportOutcome>;
  /** The cellar as it is now, never an older answer. */
  cellar(): Promise<CellarView>;
  marks: Pick<ImportMarks, "of" | "put" | "remove">;
  owner: MarkOwner;
  /** After bottles came in: everything they make out of date is fetched again. Its failure is not the import's. */
  refresh(): Promise<void>;
  /** Whether the person and household it was started for are still there. */
  current(): boolean;
  /** The server refused because another household is active now (409): nothing was written. */
  householdChanged(): void;
  now?: () => number;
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

/** Whether `next` says more than the caution the person saw. */
const worse = (next: Caution | null, seen: Caution | null): boolean =>
  next !== null &&
  (seen === null || next.already > seen.already || (next.earlier !== null && !seen.earlier));

export function createImportFlow(deps: ImportFlowDeps): ImportFlow {
  const { marks, owner, now = Date.now } = deps;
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
  /** What the lost answer's check compares with: the cellar right before the send, and when it went. */
  let sent: { before: Tally; settledAt: number; earlier: ImportMark | null } | null = null;

  /** Runs one step. What fails because the person or household is gone says nothing and changes nothing. */
  async function step(work: () => Promise<void>, failed: (error: unknown) => void): Promise<void> {
    if (working) return;
    working = true;
    try {
      await work();
    } catch (error) {
      if (householdChanged(error)) deps.householdChanged();
      if (current() && !sessionGone(error)) failed(error);
    } finally {
      working = false;
    }
  }

  /** What is known now of this file being here already, and of an import that may still be on its way. */
  async function look(planned: Tally, file: string) {
    const here = cellarBottles((await deps.cellar()).items);
    const known = await marks.of(owner);
    const earlier = known.find((m) => m.file === file) ?? null;
    const already = present(planned, here);
    const caution: Caution | null =
      already > 0 || earlier
        ? {
            already,
            of: total(planned),
            earlier: earlier && { at: earlier.at, state: earlier.state },
          }
        : null;
    const underWay = known.some((m) => m.state === "sent" && now() - m.at < SETTLE_MS);
    return { here, caution, earlier, underWay };
  }

  /** This file was certainly not brought over: what was known of it before the send holds again. */
  const unsent = (file: string, earlier: ImportMark | null) =>
    earlier ? marks.put(earlier) : marks.remove(owner, file);

  async function arrived(outcome: ImportOutcome | null, file: string, bottles: number) {
    await marks.put({ ...owner, file, at: now(), state: "done" });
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
      return () => {
        attached = false;
      };
    },

    choose: () =>
      step(
        async () => {
          if (state.step !== "pick") return;
          set({ step: "pick", busy: "choosing", problem: null });
          const choice = await deps.choose(() => {
            if (current()) set({ step: "pick", busy: "reading", problem: null });
          });
          if (!current()) return;
          if (choice.status === "cancelled") return set(START);
          if (choice.status === "refused")
            return set({ ...START, problem: { kind: "file", problem: choice.problem } });
          const { value } = choice;
          const { report } = await deps.plan(value.backup, null);
          const { caution } = await look(plannedBottles(value.backup), value.file);
          if (!current()) return;
          const review: Reviewed = { ...value, report, caution, accepted: false };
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
      const { backup, file, report, caution } = review;
      if (caution && !review.accepted) return;
      const back = (problem: Problem, changes: Partial<Reviewed> = {}) =>
        set({ step: "review", review: { ...review, ...changes }, busy: null, problem });
      await step(
        async () => {
          set({ step: "review", review, busy: "sending", problem: null });
          const planned = plannedBottles(backup);
          const seen = await look(planned, file);
          if (!current()) return;
          if (seen.underWay) return back({ kind: "underWay" });
          if (worse(seen.caution, caution))
            return back({ kind: "changed" }, { caution: seen.caution, accepted: false });

          const at = now();
          await marks.put({ ...owner, file, at, state: "sent" });
          let outcome: ImportOutcome;
          try {
            if (!current()) throw new ApiError("HOUSEHOLD_CHANGED", "", false);
            outcome = await deps.write(backup, report.scoreScale);
          } catch (error) {
            // Signed out or switched while it was on its way: the mark stays (or was wiped), nothing is shown.
            if (sessionGone(error)) return;
            if (!mayHaveHappened(error)) {
              // A definite no: this file is where it was before.
              await unsent(file, seen.earlier);
              throw error;
            }
            // An answer with an error means the server has stopped; without one it may go on until its time is up.
            const answered = error instanceof ApiError && error.status !== null;
            sent = {
              before: seen.here,
              settledAt: answered ? now() : at + SETTLE_MS,
              earlier: seen.earlier,
            };
            if (current()) set({ step: "unsure", review, busy: false, look: null });
            return;
          }
          await arrived(outcome, file, outcome.written?.bottles ?? 0);
        },
        (error) => back({ kind: "failed", error }),
      );
    },

    async check() {
      if (state.step !== "unsure" || !sent) return;
      const { review } = state;
      const { before, settledAt, earlier } = sent;
      const stay = (result: Look) => set({ step: "unsure", review, busy: false, look: result });
      await step(
        async () => {
          set({ step: "unsure", review, busy: true, look: null });
          const over = now() >= settledAt; // before the look: what lands during it is seen the next time
          const planned = plannedBottles(review.backup);
          const of = total(planned);
          const here = cellarBottles((await deps.cellar()).items);
          if (!current()) return;
          const got = present(planned, here, before);
          if (of > 0 && got === of) {
            sent = null;
            return arrived(null, review.file, of);
          }
          if (!over) return stay({ kind: "wait" });
          if (of === 0) return stay({ kind: "cannotTell" });
          if (got > 0) return stay({ kind: "partly", got, of });
          await unsent(review.file, earlier);
          sent = null;
          if (current())
            set({ step: "review", review, busy: null, problem: { kind: "nothingArrived" } });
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
