import type { VintageInsightView, WriteProfile } from "@cellr/domain";
import { fetchInsight } from "../../api/cellar";
import { ApiError, householdChanged, type ApiClient, type RequestOptions } from "../../api/client";
import { askProfile, askValue } from "../../api/insight";
import { createWrite, mayHaveHappened, sessionGone } from "../../api/write-runner";
import { SignedOutError } from "../../auth/tokens";
import type { AiConsentGate } from "../../scan/consent-gate";
import { knownOf } from "./errors";
import type { AskLinks } from "./insight-asks";

/**
 * ASKING THE AI ABOUT ONE WINE: its profile, or what a bottle sells for today. Each ask can cost money and sends the
 * wine's facts to the AI, so:
 *
 * - Only `ask()` sends anything, and only a tap calls it. Nothing here asks by itself, and nothing is sent twice.
 * - The app's one consent gate (scan/consent-gate.ts, the purpose `wine`) is asked right before, every time, with the
 *   consent as it is now. "needed", or the server's own CONSENT_REQUIRED: `consent`, and the page asks the person.
 *   A withdrawal tapped after the gate said yes stops it too, right before every send (as scan/flow.ts does).
 * - The app waits for the server's own answer for as long as one AI call takes (PAID_ASK_TIMEOUT_MS, api/insight.ts);
 *   when it takes long the page says that it may be left (`waiting`). An ask can still take longer, or be cut off. The
 *   server goes on and keeps what it writes, so after an answer that did not come the STORED one is read (`GET`, never
 *   an AI call) for a while, still `waiting`, before the person is offered to ask again.
 * - The server lets one request at a time pay for an answer (migration 0087). "Already being looked up"
 *   (`stillRunning`) is therefore no refusal like the others: nothing was paid for this tap, and the answer is on its
 *   way for someone else in the household. It is waited for in the same way, and it stays unclear until it is there.
 * - When no answer came in the end, or none could be read, it is UNCLEAR whether it worked. A tap then first reads the
 *   stored answer once more: when it is there it is shown, and when it cannot be read nothing is sent either.
 * - It belongs to the session, person and household it began in; when one of them changed nothing is sent, kept or
 *   shown. The request names that household (api/household-header.ts): when it is no longer the active one, the server
 *   refuses before it spends anything, the page says so, and nothing is sent again. Leaving the page before it was sent sends nothing. After that it goes on without the page: it is held
 *   outside it (insight-asks.ts), so that the page shows it again when it is opened again.
 */
export type AskKind = "profile" | "value";

export type AskState =
  | { step: "idle" }
  /** The consent is read, or the ask is on its way. */
  | { step: "asking" }
  /** It takes long: the server is still on it, or no answer came and the app reads whether the server kept one. */
  | { step: "waiting" }
  /** The person has not allowed this (any more): nothing was sent. */
  | { step: "consent" }
  /** `before`: what was stored when it was asked (`markOf`), so that a later answer settles an uncertain failure. */
  | { step: "failed"; error: unknown; uncertain: boolean; before: string | null }
  | { step: "done" };

/**
 * What a tap asks for. `rewriteIn`: the profile that is in another language, written again in this one; only the button
 * that says so asks for that. "again": what the last tap asked for ("Try again", or after the consent was given).
 */
export type AskFor = WriteProfile | "again";

export interface InsightAsk {
  state(): AskState;
  /** Nothing is on its way, and it is not unclear whether an ask of before worked. */
  settled(): boolean;
  /** One ask. Nothing while one is on its way. */
  ask(what?: AskFor): Promise<AskState>;
  /** Back to the start: the person chose not to go on. */
  dismiss(): void;
}

/**
 * How long, and how often, the stored answer is read after an ask without an answer: as long as the server may still
 * be working on it (server/insights/service.ts: a profile waits up to 50 s for another household's research, then
 * researches for up to 60 s and may write one without search in 40 s, twice when it must be repaired; a value takes up
 * to 60 s). After an answer that did not come in time, PAID_ASK_TIMEOUT_MS of that has passed already.
 */
export const ASK_WAIT = { everyMs: 6_000, forMs: { profile: 150_000, value: 60_000 } } as const;

/** An ask that has no answer after this long shows `waiting`: that it takes a while, and that the page may be left. */
export const ASK_SLOW_MS = 15_000;

/** Changes when a new answer of this kind was stored; that no price was found is one too (it is newer than any value). */
export const markOf = (kind: AskKind, view: VintageInsightView | undefined): string | null =>
  (kind === "profile"
    ? view?.insight?.generatedAt
    : (view?.priceMiss?.lookedUpAt ?? view?.valuation?.valuedAt)) ?? null;

/** What to show of an ask: an uncertain failure is over once an answer stored since is on the page. */
export const settledAsk = (
  state: AskState,
  kind: AskKind,
  view: VintageInsightView | undefined,
): AskState =>
  state.step === "failed" && state.uncertain && markOf(kind, view) !== state.before
    ? { step: "done" }
    : state;

/** What the page says in words of its own instead of the server's: no trustworthy price, or looked up already. */
export function askProblem(kind: AskKind, error: unknown): "noPrice" | "lookedUp" | null {
  if (kind !== "value") return null;
  if (knownOf(error) === "noPrice") return "noPrice";
  return error instanceof ApiError && error.code === "CONFLICT" ? "lookedUp" : null;
}

/** Another request is paying for this very answer now (server/insights/service.ts, `beingAsked`): it may still come. */
const stillRunning = (error: unknown): boolean => knownOf(error) === "beingAsked";
/** After this failure an answer may be stored all the same, by this ask or by the one that is running. */
const mayArrive = (error: unknown): boolean => mayHaveHappened(error) || stillRunning(error);

type Failed = Extract<AskState, { step: "failed" }>;

/**
 * Whether the notice of a failed ask offers to ask again. Not when it may have worked (looking again is free, asking
 * again may not be); not for "no trustworthy price", which was paid for and would most likely be the same answer, nor
 * for a price that was looked up already; and not when the active household changed: the person first looks where they
 * are.
 */
export const offersAgain = (kind: AskKind, { error, uncertain }: Failed): boolean =>
  !uncertain && askProblem(kind, error) === null && !householdChanged(error);

const IDLE: AskState = { step: "idle" };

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
  sleep?: (ms: number) => Promise<void>;
  /** Runs `work` after `ms`, unless the returned function is called first (injectable, as `sleep`). */
  later?: (work: () => void, ms: number) => () => void;
  /** Its place among the asks under way (insight-asks.ts). */
  links: AskLinks;
}): InsightAsk {
  const { kind, api, gate, userId, vintageId, shown, keep, refresh, links } = options;
  const stillHere = () => links.current() && options.stillHere();
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const later =
    options.later ??
    ((work: () => void, ms: number) => {
      const timer = setTimeout(work, ms);
      return () => clearTimeout(timer);
    });
  /** What the last tap asked for. */
  let wanted: WriteProfile = {};
  const send = (options: RequestOptions) =>
    kind === "value"
      ? askValue(api, vintageId, options)
      : askProfile(api, vintageId, options, wanted);
  let state: AskState = IDLE;
  /** The ask of before that may have worked, until an answer is there. */
  let unclear: Failed | null = null;
  let inflight: Promise<AskState> | null = null;
  const write = createWrite<VintageInsightView>({ current: stillHere });
  const set = (next: AskState): AskState => {
    state = next;
    links.onChange(next);
    return next;
  };
  const fail = (failed: Failed): AskState => {
    if (failed.uncertain) unclear = failed;
    return set(failed);
  };

  async function run(): Promise<AskState> {
    const generation = api.generation();
    const mine = () => api.generation() === generation && stillHere();
    if (unclear && settledAsk(unclear, kind, shown()).step === "done") {
      unclear = null;
      write.reset();
    }
    const before = unclear ? unclear.before : markOf(kind, shown());
    /** Nothing was sent this time: back to how it was. */
    const back = () => set(unclear ?? IDLE);

    async function finish(view: VintageInsightView): Promise<AskState> {
      // Answered for a household that is not the active one now: the page reads it when it is open again.
      if (!mine()) return away(null);
      unclear = null;
      write.reset();
      // One the server could not keep (`kept`) is only in this answer: shown after the page was read again, not before,
      // since that reads the profile too and would take it away at once.
      const only = view.insight?.kept === false;
      if (!only) keep(view);
      await refresh().catch(() => undefined);
      if (only && mine()) keep(view);
      return set({ step: "done" });
    }

    /**
     * Sent, and then the household on screen changed. When it may have worked (`error` null: it did), that is kept, so
     * that a tap after switching back does not pay for it twice.
     */
    function away(error: unknown): AskState {
      const mayBe = error === null || mayArrive(error);
      if (!mayBe || api.generation() !== generation || !links.current()) return back();
      return fail({
        step: "failed",
        error: error ?? new ApiError("NETWORK", "", true),
        uncertain: true,
        before,
      });
    }

    /** The answer the server kept after all, or null. Two reads in a row that fail end it. */
    async function stored(forMs: number): Promise<VintageInsightView | null> {
      let failures = 0;
      for (let waited = 0; mine(); waited += ASK_WAIT.everyMs) {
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
    if (unclear) {
      try {
        const view = await fetchInsight(api, vintageId);
        const mark = markOf(kind, view);
        if (mark !== null && mark !== before) return finish(view);
      } catch (error) {
        return sessionGone(error) || !mine() ? back() : fail({ ...unclear, error });
      }
    }
    const since = gate.withdrawals?.(userId);
    let consent;
    try {
      consent = await gate.beforeSendingPhoto(userId);
    } catch (error) {
      return sessionGone(error) || !mine()
        ? back()
        : fail({ step: "failed", error, uncertain: unclear !== null, before });
    }
    if (!mine() || !links.watched()) return back();
    if (consent === "needed") return set({ step: "consent" });

    let failure: unknown = null;
    const inTime = later(() => {
      if (mine() && state.step === "asking") set({ step: "waiting" });
    }, ASK_SLOW_MS);
    const outcome = await write.run(() =>
      send({
        generation,
        beforeSend: () => {
          if (!stillHere()) throw new SignedOutError();
          if (gate.withdrawals?.(userId) !== since) throw new WithdrawnMeanwhileError();
        },
      }).catch((error: unknown) => {
        failure = error;
        throw error;
      }),
    );
    inTime();
    if (outcome.status === "dropped") return away(failure);
    if (outcome.status === "done") return finish(outcome.result);

    const { error, uncertain } = outcome;
    const code = error instanceof ApiError ? error.code : null;
    // Another account's session: the client has dropped this person's answers already (api/client.ts).
    if (code === "PERSON_CHANGED") return set(IDLE);
    if (code === "CONSENT_REQUIRED" || error instanceof WithdrawnMeanwhileError)
      return set({ step: "consent" });
    if (mayArrive(error)) {
      const running = code === "NETWORK" || stillRunning(error);
      if (running) set({ step: "waiting" });
      const view = await stored(running ? ASK_WAIT.forMs[kind] : 0);
      if (view) return finish(view);
      if (!mine()) return away(error);
    }
    // A definite answer of the AI, also after an ask that ended unclear: that one stored nothing either, or this one
    // would have been refused as looked up already. Nothing is left to wait for. The server keeps this answer with its
    // day, and the page then shows that; when it is not kept (or cannot be read) the notice says it.
    if (askProblem(kind, error) === "noPrice") {
      const view = await fetchInsight(api, vintageId).catch(() => null);
      if (view?.priceMiss && view.nextValuationAt) return finish(view);
      if (!mine()) return away(error);
      unclear = null;
      write.reset();
      return set({ step: "failed", error, uncertain: false, before });
    }
    // Looked up already, by a first try or by someone else: that answer, and from when it can be again.
    if (askProblem(kind, error) === "lookedUp") {
      const view = await fetchInsight(api, vintageId).catch(() => null);
      if (view) return finish(view);
      if (!mine()) return back();
    }
    return fail({ step: "failed", error, uncertain: uncertain || stillRunning(error), before });
  }

  return {
    state: () => state,
    settled: () => inflight === null && unclear === null,
    ask(what = {}) {
      if (inflight) return inflight;
      if (what !== "again") wanted = what;
      const work = run().finally(() => {
        if (inflight === work) inflight = null;
      });
      inflight = work;
      return work;
    },
    dismiss() {
      if (!inflight) set(unclear ?? IDLE);
    },
  };
}
