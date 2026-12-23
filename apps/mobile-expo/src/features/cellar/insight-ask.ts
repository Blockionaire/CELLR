import type { VintageInsightView } from "@cellr/domain";
import { fetchInsight } from "../../api/cellar";
import { ApiError, type ApiClient } from "../../api/client";
import { askProfile, askValue } from "../../api/insight";
import { createWrite, mayHaveHappened, sessionGone } from "../../api/write-runner";
import { SignedOutError } from "../../auth/tokens";
import type { AiConsentGate } from "../../scan/consent-gate";

/**
 * ASKING THE AI ABOUT ONE WINE: its profile, or what a bottle sells for today. Each ask can cost money and sends the
 * wine's facts to the AI, so:
 *
 * - Only `ask()` sends anything, and only a tap calls it. Nothing here asks by itself, and nothing is sent twice.
 * - The app's one consent gate (scan/consent-gate.ts, the purpose `wine`) is asked right before, every time, with the
 *   consent as it is now. "needed", or the server's own CONSENT_REQUIRED: `consent`, and the page asks the person.
 *   A withdrawal tapped after the gate said yes stops it too, right before every send (as scan/flow.ts does).
 * - An AI call can take longer than the app waits for one answer (REQUEST_TIMEOUT_MS). The server goes on and keeps
 *   what it writes, so after an answer that did not come the STORED one is read (`GET`, never an AI call) for a while
 *   (`waiting`) before the person is offered to ask again.
 * - It belongs to the session, person and household it began in; when one of them changed nothing is sent, kept or
 *   shown. Leaving the page before it was sent sends nothing; leaving after it stops the waiting, and the page
 *   reads the stored answer when it opens again.
 */
export type AskKind = "profile" | "value";

export type AskState =
  | { step: "idle" }
  /** The consent is read, or the ask is on its way. */
  | { step: "asking" }
  /** No answer came in time: reading whether the server kept one. */
  | { step: "waiting" }
  /** The person has not allowed this (any more): nothing was sent. */
  | { step: "consent" }
  /** `before`: what was stored when it was asked (`markOf`), so that a later answer settles an uncertain failure. */
  | { step: "failed"; error: unknown; uncertain: boolean; before: string | null }
  | { step: "done" };

export interface InsightAsk {
  state(): AskState;
  /** The page shows it (again). */
  enter(): void;
  leave(): void;
  /** One ask. Nothing while one is on its way. */
  ask(): Promise<AskState>;
  /** Back to the start: the person chose not to go on. */
  dismiss(): void;
}

/**
 * How long, and how often, the stored answer is read after an ask without an answer: as long as the server may still
 * be working on it (server/insights/service.ts: a profile waits up to 60 s for another household's research, then
 * researches for up to 60 s and may write one without search in 40 s; a value takes up to 60 s).
 */
export const ASK_WAIT = { everyMs: 6_000, forMs: { profile: 150_000, value: 60_000 } } as const;

/** Changes when a new answer of this kind was stored. */
export const markOf = (kind: AskKind, view: VintageInsightView | undefined): string | null =>
  (kind === "profile" ? view?.insight?.generatedAt : view?.valuation?.valuedAt) ?? null;

/** What to show of an ask: an uncertain failure is over once an answer stored since is on the page. */
export const settledAsk = (
  state: AskState,
  kind: AskKind,
  view: VintageInsightView | undefined,
): AskState =>
  state.step === "failed" && state.uncertain && markOf(kind, view) !== state.before
    ? { step: "done" }
    : state;

/** A withdrawal was tapped after the gate said yes: nothing was sent. */
class WithdrawnMeanwhileError extends Error {}

export function createInsightAsk(options: {
  kind: AskKind;
  api: ApiClient;
  gate: AiConsentGate;
  userId: string;
  vintageId: string;
  /** Whether the person and household it was opened for are still the active ones. */
  stillHere: () => boolean;
  /** What the page shows now. */
  shown: () => VintageInsightView | undefined;
  /** Shows a newer answer (the query cache). */
  keep: (view: VintageInsightView) => void;
  /** Every other answer it makes out of date: the profile sets the drinking window (refreshAfterChange). */
  refresh: () => Promise<void>;
  onChange?: (state: AskState) => void;
  sleep?: (ms: number) => Promise<void>;
}): InsightAsk {
  const { kind, api, gate, userId, vintageId, stillHere, shown, keep, refresh } = options;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const send = kind === "profile" ? askProfile : askValue;
  let state: AskState = { step: "idle" };
  let left = false;
  let inflight: Promise<AskState> | null = null;
  const write = createWrite<VintageInsightView>({ current: stillHere });
  const set = (next: AskState): AskState => {
    state = next;
    if (!left) options.onChange?.(next);
    return next;
  };

  async function run(): Promise<AskState> {
    const generation = api.generation();
    const mine = () => api.generation() === generation && stillHere();
    const before = markOf(kind, shown());

    async function finish(view: VintageInsightView): Promise<AskState> {
      write.reset();
      if (!mine()) return set({ step: "idle" });
      keep(view);
      await refresh().catch(() => undefined);
      return set({ step: "done" });
    }

    /** The answer the server kept after all, or null. Two reads in a row that fail end it. */
    async function stored(forMs: number): Promise<VintageInsightView | null> {
      let failures = 0;
      for (let waited = 0; mine() && !left; waited += ASK_WAIT.everyMs) {
        try {
          const view = await fetchInsight(api, vintageId);
          failures = 0;
          const mark = markOf(kind, view);
          if (mark !== null && mark !== before) return view;
        } catch (error) {
          failures += 1;
          if (sessionGone(error) || failures === 2) return null;
        }
        if (waited + ASK_WAIT.everyMs > forMs) return null;
        await sleep(ASK_WAIT.everyMs);
      }
      return null;
    }

    set({ step: "asking" });
    const since = gate.withdrawals?.(userId);
    let consent;
    try {
      consent = await gate.beforeSendingPhoto(userId);
    } catch (error) {
      return set(
        sessionGone(error) || !mine()
          ? { step: "idle" }
          : { step: "failed", error, uncertain: false, before },
      );
    }
    if (!mine() || left) return set({ step: "idle" });
    if (consent === "needed") return set({ step: "consent" });

    const outcome = await write.run(() =>
      send(api, vintageId, {
        generation,
        beforeSend: () => {
          if (!stillHere()) throw new SignedOutError();
          if (gate.withdrawals?.(userId) !== since) throw new WithdrawnMeanwhileError();
        },
      }),
    );
    if (outcome.status === "dropped") return set({ step: "idle" });
    if (outcome.status === "done") return finish(outcome.result);

    const { error, uncertain } = outcome;
    const code = error instanceof ApiError ? error.code : null;
    // Another account's session: the client has dropped this person's answers already (api/client.ts).
    if (code === "PERSON_CHANGED") return set({ step: "idle" });
    if (code === "CONSENT_REQUIRED" || error instanceof WithdrawnMeanwhileError)
      return set({ step: "consent" });
    // A value refused with a CONFLICT was looked up less than a month ago: by a first try, or by someone else.
    if (mayHaveHappened(error) || (kind === "value" && code === "CONFLICT")) {
      const cutOff = code === "NETWORK";
      if (cutOff) set({ step: "waiting" });
      const view = await stored(cutOff ? ASK_WAIT.forMs[kind] : 0);
      if (view) return finish(view);
      if (!mine() || left) return set({ step: "idle" });
    }
    return set({ step: "failed", error, uncertain, before });
  }

  return {
    state: () => state,
    enter() {
      left = false;
    },
    leave() {
      left = true;
    },
    ask() {
      if (inflight) return inflight;
      const work = run().finally(() => {
        if (inflight === work) inflight = null;
      });
      inflight = work;
      return work;
    },
    dismiss() {
      if (!inflight) set({ step: "idle" });
    },
  };
}
