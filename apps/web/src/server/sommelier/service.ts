import "server-only";
import {
  CHECK_CODES,
  type CheckCode,
  MENU_WHY_MAX,
  prepareAnswerCheck,
  checkMenuAnswer,
  comparedCards,
  compareRequest,
  hasSommelierPart,
  menuMaxOutputTokens,
  annotationEmphasis,
  guestsBlock,
  guestsIn,
  interactiveFor,
  withInteractiveIfKept,
  quantityFor,
  reconcileServingClaims,
  servingCheckOf,
  smallPour,
  type InsightOutput,
  cellarDigest,
  cellarFacts,
  cellarFactsText,
  cellarQuestionKind,
  doesNotChoose,
  isCellarQuestion,
  meansWholeCellar,
  peopleOutOfRange,
  pourNeed,
  readStockQuestion,
  resolveStockWine,
  stockAdvice,
  type StockAdvice,
  type StockTarget,
  type CellarFacts,
  type RackView,
  type StorageUnitView,
  checkSommelierAnswer,
  DomainError,
  detectIntent,
  tasteContextFrom,
  tasteContextText,
  toSommelierBottle,
  wantsSomethingDifferent,
  worthOpening,
  type TasteContext,
  type TasteProfileView,
  type AskSommelier,
  type CellarItem,
  type CellarView,
  type SommelierAnswer,
  type SommelierParts,
  type TonightRequest,
  type TonightView,
  BUDGET_EUROS,
} from "@cellr/domain";
import { annotateBottles, menuContext, servingFactsBlock } from "@cellr/domain/intelligence";
import type { SommelierIntelligence } from "@/server/sommelier/intelligence";
import {
  FALLBACK_DEADLINE_MS,
  isFactQuestion,
  type SommelierFallback,
} from "@/server/sommelier/parts/fallback";
import { seeCardWords } from "@/server/sommelier/parts/serving-words";
import { cardOnlyWords } from "@/server/sommelier/parts/check-words";
import { sommelierAnswerLog } from "@/server/sommelier/parts/answer-log";
import { logInfo } from "@/server/log";
import type { AiErrorKind, AiUsage, LlmProvider } from "@/server/ai";
import { sentNothing } from "@/server/ai/consent";
import {
  parseSommelier,
  SOMMELIER_SCHEMA,
  SOMMELIER_SYSTEM,
  sommelierUserMessage,
} from "@/server/ai/prompts/sommelier";
import {
  compareBlock,
  menuBlock,
  parseMenuCourses,
  withMenuSchema,
} from "@/server/ai/prompts/sommelier-menu";

/**
 * One sommelier request's time, from its start to its answer: the reads, the model (its repair included) and the
 * answer without it. Below the route's `maxDuration` (60 s, api/v1/sommelier/route.ts; a test holds the two
 * apart), leaving room for the kept conversation's own reads and writes around it: a slow model ends in the
 * fallback's or the plain answer, never in a function stopped at the limit with an error and no usage record.
 */
export const SOMMELIER_REQUEST_BUDGET_MS = 50_000;
/** The model's own limit per attempt, as before the request had a deadline. */
export const SOMMELIER_MODEL_TIMEOUT_MS = 30_000;
/** What the answer without the model is given of the deadline after the fallback: the plain answer's reads. */
export const PLAIN_RESERVE_MS = 3_000;
/**
 * Kept back from the model for the answer without it: the fallback's own limit on the engines, then the plain
 * answer. The usage record is written in this time as well.
 */
export const NO_MODEL_RESERVE_MS = FALLBACK_DEADLINE_MS + PLAIN_RESERVE_MS;
/** With less than this left for the model it is not asked: the answer without it comes at once. */
export const MIN_MODEL_MS = 5_000;

export interface SommelierDeps {
  cellar: () => Promise<CellarView>;
  /** Places with their room, and every bottle's spot: read only for a question about the cellar itself. */
  storage: () => Promise<StorageUnitView[]>;
  racks: () => Promise<RackView>;
  /** The plain pairing engine, for when there is no AI to ask (with the person's taste as a small nudge). */
  tonight: (request: TonightRequest, taste?: TasteContext | null) => Promise<TonightView>;
  /**
   * The signed-in person's own taste profile in the active household (their answers and their ratings only).
   * Read only for advice, never for a question of fact; left out, the sommelier is the general one.
   */
  taste?: () => Promise<TasteProfileView | null>;
  /**
   * Sommelier 3.0's engines, when the deployment has them switched on. They answer what they can decide (a dish
   * to pair, something to buy); everything else is answered as before. Absent: nothing changes.
   */
  intelligence?: SommelierIntelligence | null;
  /** Counts an answer of the engines against its own, generous limit; throws RATE_LIMITED when it is gone. */
  spendEngine?: () => Promise<void>;
  /**
   * Sommelier V1+ parts switched on in this deployment (CELLR_SOMMELIER, D-52). Each is built in its own pull
   * request (docs/sprints/sommelier-3-mega/SOMMELIER_CLOSEOUT.md §6). Absent or empty, V1 answers exactly as before.
   */
  parts?: SommelierParts;
  /**
   * Switch `sommelier_interactive` (CELLR_FEATURES): an answer in the general chat carries the app's own counted
   * facts for its wines (`answer.interactive`), for the interactive screen. Independent of every V1+ part: it reads
   * nothing more, asks no model and changes no request to one. Absent or false: answers exactly as before.
   */
  interactive?: boolean;
  /**
   * V1+ part `annotate`: the household's own researched profiles of these vintages (what is known about the exact
   * wine: its serving temperature, its decanting time). Read only when the part is on, and only for the few wines
   * an answer shows. Absent, or failing: the rules of thumb for the wine's style, worded as such.
   */
  profiles?: (vintageIds: readonly string[]) => Promise<ReadonlyMap<string, InsightOutput>>;
  /** The clock (a wine's age decides how it is decanted). Absent: now. */
  now?: () => Date;
  /** Tests only: a monotonic clock in milliseconds, for the request's deadline. Absent: `performance.now()`. */
  clockMs?: () => number;
  /**
   * V1+ part `fallback` (P7): the engines' plan for a question V1 cannot put to its model, instead of the plain
   * answer. Only asked when the part is on, and never when a model answered. Absent: the plain answer, as before.
   */
  fallback?: SommelierFallback | null;
  /** Null = no AI configured. */
  llm: LlmProvider | null;
  /** Spends from the chat budget; throws RATE_LIMITED when it is gone. */
  spend: () => Promise<void>;
  householdId: () => Promise<string>;
  /** The person's chosen app language ("en" | "nl"); the answer is written in it. */
  locale: () => Promise<string>;
  recordUsage: (entry: {
    householdId: string | null;
    task: string;
    status: "ok" | "error" | "timeout" | "invalid_output" | "rate_limited" | "budget_exhausted";
    usage: AiUsage;
  }) => Promise<void>;
}

const STATUS: Record<
  AiErrorKind,
  "error" | "timeout" | "invalid_output" | "rate_limited" | "budget_exhausted"
> = {
  unavailable: "error",
  refused: "error",
  timeout: "timeout",
  invalid: "invalid_output",
  rate_limited: "rate_limited",
  budget: "budget_exhausted",
  // only a refusal before the repair is recorded (the first attempt was sent); one that sent nothing is not
  consent: "error",
};

/**
 * Asks the sommelier. The model sees a compact list of the wines that exist and may only point at those; what
 * it says is checked in code. If there is no AI, the budget is spent, or the model fails, the same question is
 * answered by the plain pairing engine on the same cellar: never an error where an answer can be given.
 */
/** What one question's answer was made from, for the V1+ parts that add their facts after it. */
interface Seen {
  /** The cellar as read for this question (it is not read twice). */
  items: readonly CellarItem[];
  /** A question about the cellar itself: answered from counted facts, and left as it is. */
  facts: boolean;
  /** The engines (`sommelier_engine`) answered: their plan is left as it is. */
  engines: boolean;
  /** Profiles read so far for this question, and the wines already asked for (each is asked for once). */
  profiles: Map<string, InsightOutput>;
  asked: Set<string>;
  /** The milliseconds left of this request's deadline (`SOMMELIER_REQUEST_BUDGET_MS` from its start). */
  timeLeft: () => number;
}

/**
 * What the caller knows of the conversation beyond its words: the kept conversation's wines (server side, read as the
 * person), asked for only by a question that points back at a wine ("hoeveel heb ik hiervan?").
 */
export interface SommelierAskContext {
  shown?: () => Promise<{ cards: string[]; asked: boolean } | null>;
}

/** A stock question about one wine (sommelier-stock.ts), with the wine it is about. */
interface Stock {
  target: Extract<StockTarget, { kind: "wine" }>;
  advice: StockAdvice;
}

export function createSommelierService(deps: SommelierDeps) {
  const on = (part: Parameters<typeof hasSommelierPart>[1]) =>
    deps.parts !== undefined && hasSommelierPart(deps.parts, part);
  const clock = () => deps.now?.() ?? new Date();

  /** The household's profiles of these wines; a read that fails leaves the rules of thumb, never an error. */
  async function profilesOf(seen: Seen, vintageIds: readonly string[]) {
    const missing = vintageIds.filter((id) => !seen.asked.has(id));
    if (missing.length > 0 && deps.profiles) {
      for (const id of missing) seen.asked.add(id);
      const read = await deps.profiles(missing).catch(() => null);
      if (read) for (const [id, profile] of read) seen.profiles.set(id, profile);
    }
    return seen.profiles;
  }

  /**
   * The V1+ parts that add the app's own facts to an answer that has been given (`annotate`, `quantities`). The
   * wines, the words and the verdict are V1's and are not touched. Not for a question about the cellar itself, and
   * not for the engines' own plan. A part that fails adds nothing: the answer is never lost to it.
   */
  async function finish(
    answer: SommelierAnswer,
    request: AskSommelier,
    seen: Seen,
  ): Promise<SommelierAnswer> {
    return withInteractive(await withParts(answer, request, seen), request, seen);
  }

  /**
   * Switch `sommelier_interactive`: the app's own counted facts for the answer's wines, for the interactive screen
   * (sommelier-interactive.ts). After the V1+ parts and outside their early return, because a stock answer is an
   * answer of fact and gets it too. For the general chat only (never Tonight), and only for:
   *  - a stock answer about one clear wine (`stock.wine`): that wine;
   *  - an answer with cards that is not an answer of fact or the engines' plan: its cards (at most eight).
   * A question asked back, any other answer of fact and a plan get none. The serving facts are those of the
   * annotations the answer already carries (part `annotate`), never computed again; without them, none. Nothing is
   * read, asked or logged for it, and when it cannot be built the answer goes without it.
   */
  function withInteractive(
    answer: SommelierAnswer,
    request: AskSommelier,
    seen: Seen,
  ): SommelierAnswer {
    if (deps.interactive !== true || request.mode === "tonight") return answer;
    if (seen.engines || answer.plan) return answer;
    try {
      const byId = new Map(seen.items.map((i) => [i.vintageId, i]));
      const about = answer.stock?.wine
        ? [answer.stock.wine.vintageId]
        : seen.facts || answer.stock
          ? []
          : answer.bottles.map((b) => b.vintageId);
      const interactive = interactiveFor(
        about.flatMap((id) => byId.get(id) ?? []),
        { annotations: on("annotate") ? (answer.annotations ?? null) : null, now: clock() },
      );
      // Never at the cost of the answer being kept: a part that would make it too large to keep is left off.
      return withInteractiveIfKept(answer, interactive);
    } catch {
      return answer;
    }
  }

  async function withParts(
    answer: SommelierAnswer,
    request: AskSommelier,
    seen: Seen,
  ): Promise<SommelierAnswer> {
    const annotate = on("annotate");
    const quantities = on("quantities");
    if ((!annotate && !quantities) || seen.facts || seen.engines) return answer;
    const byId = new Map(seen.items.map((i) => [i.vintageId, i]));
    const cards = answer.bottles.flatMap((b) => byId.get(b.vintageId) ?? []);
    let out = answer;
    if (annotate && cards.length > 0) {
      try {
        const annotations = annotateBottles(cards, {
          profiles: await profilesOf(
            seen,
            cards.map((c) => c.vintageId),
          ),
          now: clock(),
        });
        if (annotations.length > 0) out = { ...out, annotations };
        // The app's facts lead: a sentence of the model's that states another serving temperature, decanting
        // time or drinking years for a wine on the cards is left out (the card shows the facts). No second
        // call to the model: the words are compared in code.
        if (out.source === "ai" && out.text !== null && annotations.length > 0) {
          const said = reconcileServingClaims(
            out.text,
            annotations.flatMap((annotation) => {
              const item = byId.get(annotation.vintageId);
              return item ? [{ item, annotation }] : [];
            }),
          );
          if (said.codes.length > 0)
            out = {
              ...out,
              text: said.text ?? seeCardWords(await deps.locale().catch(() => "en")),
              servingCheck: servingCheckOf(said),
            };
        }
      } catch {
        // The cards stay as V1 gave them.
      }
    }
    // Bottles for the people named: with cards, against what is free to open of each; with advice and no card
    // (nothing suits, something to buy), the number needed alone.
    if (quantities && (cards.length > 0 || answer.source === "ai")) {
      try {
        const guests = guestsIn(request.messages);
        // A menu's wines are poured one after another (a small glass of a dessert wine or a port); any other
        // answer's cards are alternatives, of which one is opened.
        const courses = (answer.menu?.courses ?? []).flatMap((c) =>
          c.vintageId !== null && byId.has(c.vintageId) ? [byId.get(c.vintageId)!] : [],
        );
        const pours = courses.length > 0 ? courses : cards;
        if (guests)
          out = {
            ...out,
            quantity: quantityFor(
              guests,
              pours.map((c) => ({
                vintageId: c.vintageId,
                count: c.count,
                reserved: c.reserved?.count ?? 0,
                formats: c.formats,
                ...(courses.length > 0 ? { small: smallPour(c.type) } : {}),
              })),
              courses.length > 0 ? "sequence" : "alternatives",
            ),
          };
      } catch {
        // No count is better than a wrong one.
      }
    }
    return out;
  }

  async function plain(
    items: readonly CellarItem[],
    question: string,
    reason: NonNullable<SommelierAnswer["reason"]>,
    taste: TasteContext | null = null,
  ): Promise<SommelierAnswer> {
    const { dish, occasion } = detectIntent(question);
    const byVintage = new Map(items.map((i) => [i.vintageId, i]));
    if (
      dish !== null ||
      occasion === "guests" ||
      occasion === "celebration" ||
      occasion === "weeknight"
    ) {
      const view = await deps.tonight({ dish, occasion }, taste);
      const shown = view.picks.filter((p) => byVintage.has(p.vintageId));
      const bottles = shown.map((p) => toSommelierBottle(byVintage.get(p.vintageId)!));
      if (bottles.length > 0)
        return {
          source: "basic",
          text: null,
          basic: "pairing",
          bottles,
          reason,
          // Said only when the taste changed which bottles were picked, or their order.
          personal: taste !== null && view.personal === true,
        };
    }
    const worth = worthOpening(items);
    return {
      source: "basic",
      text: null,
      basic: worth.kind,
      bottles: worth.items.map(toSommelierBottle),
      reason,
    };
  }

  /** The plain answer to a question about the cellar: the counts, and the wines it named (when few). */
  function plainFacts(facts: CellarFacts, reason: SommelierAnswer["reason"]): SommelierAnswer {
    const { kind, matches } = facts;
    const name = (m: CellarFacts["matches"][number]) =>
      `${m.item.producer} ${m.item.wineName}${m.item.year === null ? "" : ` ${m.item.year}`}`;
    // Cards: the wines a "which" question asks for (a few more of them), else the few that fit.
    const cards = matches.length <= (kind === "selection" ? 6 : 3) ? matches : [];
    return {
      source: "basic",
      text: null,
      basic: "facts",
      facts: {
        bottles: facts.bottles,
        wines: facts.wines,
        free: facts.free,
        matches: facts.asked ? matches.length : null,
        kind,
        // "How many": every matching vintage counts, so an unspecific name is summed, never one picked.
        matchedBottles: matches.reduce((s, m) => s + m.item.count, 0),
        names: kind === "selection" ? matches.slice(0, 12).map(name) : [],
        // "Where": the exact spots, but only for one wine; several make the answer ask which one is meant.
        located:
          kind === "location" && matches.length === 1
            ? matches.map((m) => ({
                vintageId: m.item.vintageId,
                wine: `${m.item.producer} ${m.item.wineName}`,
                year: m.item.year,
                count: m.item.count,
                spots: m.spots,
                unplaced: m.unplaced,
              }))
            : [],
      },
      bottles: cards.map((m) => toSommelierBottle(m.item)),
      reason,
    };
  }

  /**
   * A question about one wine's bottles that may only point back at it ("hoeveel heb ik hiervan?", "heb ik genoeg
   * voor zes?"): which wine, from a name in the question or the conversation's cards (the kept conversation first,
   * else the screen's hint; every id checked against this household's cellar), and its numbers, counted in code.
   * Also the reply to "which one do you mean?" when it makes one wine clear. Null: not such a question; it is
   * answered as before.
   */
  async function stockFor(
    request: AskSommelier,
    question: string,
    items: readonly CellarItem[],
    context: SommelierAskContext | undefined,
  ): Promise<StockAdvice | Stock | "advice" | "whole" | null> {
    const previous = request.messages.slice(0, -1).findLast((m) => m.role === "user")?.text ?? null;
    let read = readStockQuestion(question, items);
    // The reply to the question asked back ("De 2018"): only after a stock question, and only when the kept
    // conversation says that answer asked which wine was meant.
    const replying = !read && previous !== null && readStockQuestion(previous, items) !== null;
    if (!read && !replying) return null;
    const kept = context?.shown ? await context.shown().catch(() => null) : null;
    if (replying) {
      if (!kept?.asked) return null;
      // "Mijn hele kelder" to "that wine, or the whole cellar?": the cellar's counted facts, for that question.
      if (meansWholeCellar(question)) return "whole";
      // "Ja", "beide": no choice made; the same question is asked again (never a guess).
      read =
        doesNotChoose(question) && readStockQuestion(previous!, items)?.bare
          ? { pointsBack: false, need: false, counts: true, bare: true }
          : { pointsBack: true, need: false, counts: true };
    }
    const target = resolveStockWine(question, read!, previous, items, {
      kept: kept?.cards ?? null,
      hint: replying ? null : (request.shown ?? null),
    });
    if (
      target.kind === "v1" ||
      (replying && target.kind !== "wine" && !(target.kind === "which" && target.orWholeCellar))
    )
      return null;
    // A meal to pour for with no wine discussed: V1's advice, never the cellar's totals.
    if (target.kind === "advice") return "advice";
    // A number of people out of range is said to be so; an older number never takes its place.
    const advice = stockAdvice(
      target,
      pourNeed(request.messages),
      peopleOutOfRange(request.messages),
    );
    return target.kind === "wine" ? { target, advice } : advice;
  }

  const v1 = {
    async ask(
      request: AskSommelier,
      observe: { model?: (id: string) => void } | undefined,
      seen: Seen,
      context?: SommelierAskContext,
    ): Promise<SommelierAnswer> {
      const question = request.messages.at(-1)!.text;
      const { items } = await deps.cellar();
      seen.items = items;
      const tonight = request.mode === "tonight";
      const nothing: SommelierAnswer = {
        source: "basic",
        text: null,
        basic: "nothing",
        bottles: [],
        reason: null,
      };
      // A question about one wine's bottles that points back at it, or asks what is needed: that wine only (never
      // the cellar's totals), counted in code. Not clear which wine: the person is asked, naming the candidates, and
      // nothing is counted, spent or asked of a model. Not for Tonight, nor for an empty cellar.
      const resolved =
        !tonight && items.length > 0 ? await stockFor(request, question, items, context) : null;
      // The wine is clear: its counted lines are the answer (decision on #181: the model writes no prose about this
      // wine's quantity; a wording list could never prove its conclusions agree with the count). No model call, so no
      // cost; the answer is kept in the conversation and logged like any other.
      if (resolved && resolved !== "advice" && resolved !== "whole" && "target" in resolved) {
        seen.facts = true;
        return {
          source: "basic",
          text: null,
          basic: "facts",
          facts: null,
          bottles: [toSommelierBottle(resolved.target.item)],
          reason: null,
          stock: resolved.advice,
        };
      }
      if (resolved && resolved !== "advice" && resolved !== "whole") {
        seen.facts = true;
        const candidates = new Map(items.map((i) => [i.vintageId, i]));
        return {
          source: "basic",
          text: null,
          basic: "facts",
          facts: null,
          bottles: resolved.candidates.flatMap((id) =>
            candidates.has(id) ? [toSommelierBottle(candidates.get(id)!)] : [],
          ),
          reason: null,
          stock: resolved,
        };
      }
      /** The reply "the whole cellar": the facts of the question it answers ("hoeveel heb ik nog?"). */
      const wholeOf =
        resolved === "whole"
          ? (request.messages.slice(0, -1).findLast((m) => m.role === "user")?.text ?? question)
          : null;
      /** A question this path accepted is never answered with the cellar's totals. */
      const noCellarFacts = resolved !== null && resolved !== "whole";
      // A question about the cellar itself is answered from counted facts: the places and spots are only read
      // for such a question, never for wine advice.
      // "Which wine do I have for the oysters?" asks what to open, not for an inventory: with the engines on, a
      // "which" question that names a dish is theirs. "How many" and "where" stay questions of fact.
      const pairingInDisguise =
        deps.intelligence !== undefined &&
        deps.intelligence !== null &&
        cellarQuestionKind(question) === "selection" &&
        // "...for the oysters", "...bij de vis": the dish is what the wine is for, not part of a producer's name.
        /\b(for|with|voor|bij|met)\b/i.test(question) &&
        deps.intelligence.readsDish(question);
      const facts =
        wholeOf !== null ||
        (!noCellarFacts && !tonight && isCellarQuestion(question) && !pairingInDisguise)
          ? cellarFacts(
              items,
              ...(await Promise.all([deps.storage(), deps.racks()])),
              wholeOf ?? question,
            )
          : null;
      /** A question of fact about the cellar itself. */
      const factual = facts !== null;
      seen.facts = factual;
      // The person's taste: only for advice (never for a question of fact, an empty cellar, or when they asked
      // for general advice), read at most once per question, and simply left out if it cannot be read.
      const explore = wantsSomethingDifferent(question);
      let tasteRead: Promise<TasteContext | null> | null = null;
      const taste = () =>
        (tasteRead ??=
          request.personal !== false && !factual && items.length > 0 && deps.taste
            ? deps
                .taste()
                .then(tasteContextFrom)
                .catch(() => null)
            : Promise.resolve(null));
      /** For the plain engine: asked for something different, the usual taste is not what to steer by. */
      const plainTaste = async () => (explore ? null : taste());
      /**
       * The answer when V1 has no model to ask (no key, the limit, the model down, an answer that failed its check).
       * With the `fallback` part on, the engines' plan comes first for anything that is not a question of fact; they
       * decline what they cannot decide, and the plain answer is then given exactly as before. Never with
       * `sommelier_engine` on: those engines were asked before the model already.
       */
      const fallback =
        deps.parts && hasSommelierPart(deps.parts, "fallback") && !deps.intelligence
          ? (deps.fallback ?? null)
          : null;
      const withoutModel = async (
        reason: NonNullable<SommelierAnswer["reason"]>,
      ): Promise<SommelierAnswer> => {
        // "Which wine do I have for the oysters?" asks what to open: with the fallback on it is the engines'
        // question, as it is with the engines on. "How many" and "where" stay questions of fact.
        if (fallback && (!facts || !isFactQuestion(question))) {
          const planned = await fallback({
            request,
            items,
            reason,
            personal: request.personal !== false && !explore,
            locale: await deps.locale().catch(() => "en"),
            // What the deadline leaves once the plain answer's own time is set aside.
            timeLeftMs: seen.timeLeft() - PLAIN_RESERVE_MS,
          });
          if (planned) return planned;
        }
        return facts
          ? plainFacts(facts, reason)
          : plain(items, question, reason, await plainTaste());
      };
      // The engines first, for what they decide themselves: no model is asked and nothing is spent. A question
      // of fact never goes to them; a failure of theirs is not the person's problem (the old path answers).
      if (deps.intelligence && !factual) {
        // Free of model cost, not free of limits: a script must not turn the engines into a CPU tap.
        await deps.spendEngine?.();
        const planned = await deps.intelligence
          .plan({
            question,
            state: request.state,
            budgetEuros:
              request.budgetEuros ?? (request.budget ? BUDGET_EUROS[request.budget][1] : null),
            personal: request.personal !== false && !explore,
            locale: await deps.locale().catch(() => "en"),
            cellar: { items, bottleCount: items.reduce((sum, i) => sum + i.count, 0) },
          })
          .catch(() => null);
        if (planned) seen.engines = true;
        if (planned)
          return {
            source: "basic",
            text: null,
            basic: planned.plan.picks.length > 0 ? "pairing" : "nothing",
            bottles: planned.bottles,
            ...(planned.otherBottles.length > 0 ? { otherBottles: planned.otherBottles } : {}),
            reason: null,
            personal: planned.personal,
            plan: planned.plan,
          };
      }
      // An empty cellar has nothing for the model to word: the counted facts say it all (and cost nothing).
      if (items.length === 0 && facts) return plainFacts(facts, null);
      // Nothing to talk about yet: no point paying for an answer that can only say so. (For tonight there is:
      // what to buy.)
      if (items.length === 0 && (!tonight || !deps.llm)) return nothing;
      if (!deps.llm) return withoutModel("ai-off");
      // No consent to send the question and the cellar to the AI: the answer without it, nothing sent or spent.
      if (deps.llm.mayUse && !(await deps.llm.mayUse("sommelier_chat")))
        return items.length === 0 ? { ...nothing, reason: "consent" } : withoutModel("consent");
      try {
        await deps.spend();
      } catch (error) {
        if (error instanceof DomainError && error.code === "RATE_LIMITED")
          return items.length === 0 ? nothing : withoutModel("limit");
        throw error;
      }

      // Unknown language (the profile could not be read): English, as the app itself falls back.
      const [locale, personal] = await Promise.all([deps.locale().catch(() => "en"), taste()]);
      // V1+ `menu`: a menu of several courses is put to the model as numbered courses, in this one call, and it
      // answers with one wine per course; a follow-up about that menu gets it again as context. "The Barolo or the
      // Chablis?" names two wines of the cellar: both are kept on the list and the model is asked to choose.
      const menuOn = deps.parts !== undefined && hasSommelierPart(deps.parts, "menu") && !factual;
      const menu = menuOn ? menuContext(request.messages) : null;
      /** A menu said in this question is planned course by course; one from earlier is only context. */
      const planning = menu !== null && !menu.fromHistory ? menu.menu : null;
      const compare = menuOn && !planning ? compareRequest(question, items) : null;
      // V1+ `annotate`: a question about how to serve a wine or how long to keep it gets the app's own facts for
      // the wines it names, for the model to state as written (never its own temperature, time or years). First
      // which wines it is about, so they are on the list the model is shown; then their facts, with their profiles.
      const servingAbout =
        on("annotate") && !factual && annotationEmphasis(question) !== null
          ? servingFactsBlock(request.messages, items, () => null, {
              profiles: new Map(),
              now: clock(),
            })
          : null;
      // V1+ `quantities`: how many people are drinking, when the person said so. The app counts the bottles.
      const guests = on("quantities") && !factual ? guestsIn(request.messages) : null;
      const digest = cellarDigest(
        items,
        question,
        facts
          ? new Set(facts.matches.map((m) => m.item.vintageId))
          : servingAbout || compare
            ? new Set([...(servingAbout?.vintageIds ?? []), ...(compare?.vintageIds ?? [])])
            : undefined,
      );
      const refOf = new Map([...digest.refs].map(([ref, item]) => [item.vintageId, ref]));
      const shown = digest.refs.size;
      const serving = servingAbout
        ? servingFactsBlock(
            request.messages,
            items.filter((i) => servingAbout.vintageIds.includes(i.vintageId)),
            (id) => refOf.get(id) ?? null,
            { profiles: await profilesOf(seen, servingAbout.vintageIds), now: clock() },
          )
        : null;
      const compareRefs = compare
        ? ([refOf.get(compare.vintageIds[0]), refOf.get(compare.vintageIds[1])] as const)
        : null;
      // What the app worked out for this question, for the model: the structure of the question first (a menu, a
      // choice between two wines), then the facts (how to serve, who is coming).
      const blocks = [
        menu ? menuBlock(menu.menu, menu.fromHistory) : null,
        compareRefs?.[0] && compareRefs[1] ? compareBlock([compareRefs[0], compareRefs[1]]) : null,
        serving?.text,
        guests ? guestsBlock(guests) : null,
      ].filter((block): block is string => typeof block === "string");
      const factsText = facts ? cellarFactsText(facts, (id) => refOf.get(id) ?? null) : null;
      // V1+ `check` changes nothing about what the model is asked: the request is V1's own (prompt v6, its schema
      // and its room), so the wines chosen are V1's. Only V1's words are checked afterwards, by the names, vintages
      // and counts they say. (Prompt v7, with refs in the words and no price field, chose worse wines in the P8
      // evaluation; it stays in prompts/sommelier-v7.ts for that tooling and is not sent from here.)

      // The request's deadline: the model has what is left of it, less the time kept for the answer without it. Too
      // little left (slow reads) and it is not asked: the answer without it, as for a model that is down.
      const forModel = () => seen.timeLeft() - NO_MODEL_RESERVE_MS;
      if (forModel() < MIN_MODEL_MS)
        return items.length === 0 ? { ...nothing, reason: "ai-down" } : withoutModel("ai-down");
      const result = await deps.llm.generateObject({
        task: "sommelier_chat",
        model: "chat",
        system: SOMMELIER_SYSTEM,
        user: sommelierUserMessage(digest.text, shown, digest.total, request.messages, {
          mode: request.mode ?? "chat",
          budget: request.budget ?? null,
          locale,
          facts: factsText,
          taste: personal ? tasteContextText(personal, { explore }) : null,
          ...(blocks.length > 0 ? { blocks } : {}),
        }),
        schemaName: "sommelier_answer",
        // Only a new menu extends the answer's shape (and its room): every other call sends V1's own schema.
        jsonSchema: planning
          ? (withMenuSchema(SOMMELIER_SCHEMA) as Record<string, unknown>)
          : SOMMELIER_SCHEMA,
        parse: (value: unknown) => ({
          raw: parseSommelier(value),
          courses: planning ? parseMenuCourses(value) : null,
        }),
        maxOutputTokens: planning ? menuMaxOutputTokens(900, planning.courses.length) : 900,
        // Each attempt (the repair too) waits at most this, and at most what the deadline leaves the model.
        timeoutMs: Math.floor(Math.min(SOMMELIER_MODEL_TIMEOUT_MS, forModel())),
        timeLeftMs: forModel,
      });
      // The model call is paid for: the household is looked up inside the guarded promise, so neither reading it
      // nor writing the record can lose the answer.
      if (!sentNothing(result))
        await (async () =>
          deps.recordUsage({
            householdId: await deps.householdId(),
            task: "sommelier_chat",
            status: result.ok ? "ok" : STATUS[result.kind],
            usage: result.usage,
          }))().catch(() => {});
      // The platform budget being used up reads to the person like any other limit; a consent withdrawn meanwhile
      // says so.
      const why =
        !result.ok && result.kind === "budget"
          ? ("limit" as const)
          : !result.ok && result.kind === "consent"
            ? ("consent" as const)
            : ("ai-down" as const);
      const share = result.ok ? undefined : result.share;
      const unanswered = async (): Promise<SommelierAnswer> => {
        const plain = items.length === 0 ? { ...nothing, reason: why } : await withoutModel(why);
        // the person's own share: the answer says when the AI works again for them
        return share && plain.reason === "limit" ? { ...plain, share } : plain;
      };
      if (!result.ok) return unanswered();

      const checked = checkSommelierAnswer(result.value.raw, digest);
      if (!checked) return unanswered();
      observe?.model?.(result.usage.servedModel ?? result.usage.model);
      // For a question about the cellar the wines it named get their cards (and links) whatever the model pointed
      // at, as long as there are few enough to be the answer; more means the model asks which one is meant.
      const named =
        facts && facts.matches.length > 0 && facts.matches.length <= 3
          ? facts.matches.map((m) => toSommelierBottle(m.item))
          : null;
      // Asked how to serve or keep a wine: the wines the app's facts are about get their cards (with those facts)
      // when the model pointed at none.
      const about = serving
        ? items.filter((i) => serving.vintageIds.includes(i.vintageId)).map(toSommelierBottle)
        : null;
      // The model's wine per course, each checked against the list it was shown. A plan that says nothing at all
      // (no wine and no reason for any course) is not shown as one: the answer is then V1's ordinary one.
      const planned = planning
        ? checkMenuAnswer(result.value.courses ?? [], planning.courses, planning.cut, digest)
        : null;
      const coursed =
        planned && planned.menu.courses.some((c) => c.vintageId !== null || c.why !== null)
          ? planned
          : null;
      // The two wines asked about are the cards, the one the model would open first: but only when it pointed at
      // one of them. A model that chose another wine altogether keeps its own cards (its choice is never replaced
      // by the pair).
      const compared =
        compare && compareRefs?.[0] && compareRefs[1]
          ? comparedCards(result.value.raw.bottle_refs, compare.vintageIds, items, digest)
          : null;
      const bottles = coursed
        ? coursed.bottles
        : compared && compared.length > 0
          ? compared
          : checked.bottles.length > 0
            ? checked.bottles
            : (named ?? about ?? []);
      // With the engines on, a verdict and buying advice only ever come from them: the model's own are dropped.
      // (Also with buying advice switched off: a model-made product and price is never shown beside the
      // engines. Buying advice then comes with `sommelier_buying`, as styles.)
      const buy = factual || deps.intelligence ? [] : checked.buy;
      // V1+ `check`: a claim about the cellar that is not true (a wine named as owned that is not there, a vintage or
      // a number of bottles it does not hold), a price, a shop or an action is not shown; a ref the model wrote
      // anyway becomes the cellar's own name. V1's price for something to buy is dropped (the budget band is
      // shown). The wines V1 chose (the cards) are never changed by it. The cellar is indexed once for the
      // question, however many texts are checked against it.
      // The same check reads a menu's course reasons whenever there is a menu, with `check` off too: a reason is
      // shown on its own under a course's wine, so a vintage, a count or a wine "you have" in it must be true, and a
      // shop or an action is not shown. With `check` off, V1's answer text and buy list are left exactly as they are.
      const claim =
        on("check") || coursed
          ? prepareAnswerCheck({
              digest,
              items,
              budget: request.budget ?? null,
              facts: factsText,
              now: clock(),
            })
          : null;
      const words = claim && on("check") ? claim({ text: checked.text, bottles, buy }) : null;
      // A menu's reasons are the model's words too: each is checked the same way, by the names it says and as words
      // about that course's wine ("you have twelve of it"), and one that cannot be shown is left out (the course
      // keeps its wine, which was checked against the list already). A reason never gets longer than a kept menu
      // allows. With `check` off what was found is not reported (the answer has no `check` then).
      const reasons =
        claim && coursed
          ? coursed.menu.courses.map((course) => {
              if (course.why === null) return { course, codes: [] as CheckCode[] };
              const said = claim({
                text: course.why,
                bottles,
                buy: [],
                previous: items.find((i) => i.vintageId === course.vintageId) ?? null,
              });
              const why = said.text === null ? null : said.text.slice(0, MENU_WHY_MAX).trim();
              return { course: { ...course, why: why || null }, codes: said.check.codes };
            })
          : null;
      const menuAdvice = coursed
        ? reasons
          ? { ...coursed.menu, courses: reasons.map((r) => r.course) }
          : coursed.menu
        : null;
      const found = new Set(reasons?.flatMap((r) => r.codes) ?? []);
      const claims =
        words && found.size > 0
          ? {
              ...words,
              check: {
                ...words.check,
                text: words.check.text === "kept" ? ("trimmed" as const) : words.check.text,
                codes: CHECK_CODES.filter((c) => words.check.codes.includes(c) || found.has(c)),
              },
            }
          : words;
      // A question about the cellar itself whose words could not be shown: the counted facts say it, in the
      // app's own sentence (never "the one to look at" for a question of how many or where).
      if (claims?.check.text === "replaced" && facts)
        return { ...plainFacts(facts, null), check: claims.check };
      const verdict = factual || deps.intelligence ? null : checked.verdict;
      return {
        source: "ai",
        // Words the check took away are replaced by one sentence made from the cards (`check.text` says so, and
        // the screen words it more fully): an answer is never without words.
        text: claims ? (claims.text ?? cardOnlyWords(locale, bottles, verdict)) : checked.text,
        basic: null,
        bottles,
        ...(menuAdvice ? { menu: menuAdvice } : {}),
        verdict,
        buy: claims ? claims.buy : buy,
        ...(claims ? { check: claims.check } : {}),
        reason: null,
        // Only when a taste was shown and the model says it shaped the answer.
        personal: personal !== null && checked.usedTaste,
      };
    },
  };

  return {
    /**
     * `observe.model` hears which model wrote the answer, for an answer that is the AI's (never for a plain one):
     * the kept conversation notes it with the answer. It changes nothing about how the question is answered.
     */
    async ask(
      request: AskSommelier,
      observe?: { model?: (id: string) => void },
      context?: SommelierAskContext,
    ): Promise<SommelierAnswer> {
      // The request's deadline starts here, and every step after it takes from what is left.
      const tick = deps.clockMs ?? (() => performance.now());
      const deadline = tick() + SOMMELIER_REQUEST_BUDGET_MS;
      const seen: Seen = {
        items: [],
        facts: false,
        engines: false,
        profiles: new Map(),
        asked: new Set(),
        timeLeft: () => deadline - tick(),
      };
      const started = performance.now();
      const answer = await finish(await v1.ask(request, observe, seen, context), request, seen);
      // With a V1+ part on, one line of codes and counts for the owner to watch it by (parts/answer-log.ts).
      // Nothing with no part on: V1 is unchanged, and so is its log.
      if (deps.parts && deps.parts.on.size > 0)
        logInfo("sommelier_answer", {
          ...sommelierAnswerLog(
            deps.parts,
            request.mode === "tonight" ? "tonight" : "chat",
            answer,
            seen.engines,
            performance.now() - started,
          ),
        });
      return answer;
    },
  };
}

export type SommelierService = ReturnType<typeof createSommelierService>;
