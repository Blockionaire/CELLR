import "server-only";
import {
  checkInsight,
  checkOrigin,
  fillPlace,
  checkValuation,
  mergeInsight,
  nextValuationAt,
  priceGaps as gapsIn,
  profileUpgrade,
  profileLanguage,
  languageOfProfile,
  LANGUAGE_IN_ENGLISH,
  reusableInsight,
  shareableInsight,
  sizeUnsure,
  daysUntil,
  DomainError,
  PRICE_REST_DAYS,
  REMINDER_AHEAD_DAYS,
  REMINDER_BEHIND_DAYS,
  type BottleExtras,
  AI_SHARE_USED,
  type BottleExtrasView,
  type Reservation,
  type RemindersView,
  type VintageDetail,
  type InsightOutput,
  type PriceGapBottle,
  type PriceGapsView,
  type PriceHalt,
  type PriceStep,
  type ProfileLanguage,
  type Valuation,
  type VintageInsightView,
} from "@cellr/domain";
import type { AiErrorKind, AiResult, AiUsage, LlmProvider } from "@/server/ai";
import { sentNothing } from "@/server/ai/consent";
import {
  INSIGHT_SCHEMA,
  INSIGHT_SYSTEM,
  insightUserMessage,
  parseInsight,
} from "@/server/ai/prompts/insight";
import {
  NO_ANSWER,
  VALUATION_LIMITS,
  valuationQuestion,
  valuationRequest,
} from "@/server/ai/prompts/valuation";
import type { ActiveHousehold } from "@/server/cellar/types";
import { logError, logWarn } from "@/server/log";
import type { AiSpendClaims, AiSpendKey } from "@/server/privileged/ai-spend-claims";
import type { PriceLookupCount } from "@/server/privileged/price-lookups";
import type { PriceMonth } from "@/server/privileged/price-month";
import { textIn, withText } from "./texts";
import type { InsightRow, InsightsRepository, StoredPriceMiss } from "./types";
import { createWaitingRoom } from "./waiters";

export interface InsightsDeps {
  repo: InsightsRepository;
  household: () => Promise<ActiveHousehold>;
  /** The vintage as this person sees it; throws NOT_FOUND for one they can't. */
  vintage: (vintageId: string) => Promise<VintageDetail>;
  /** The language to write in: the person's own. */
  locale: () => Promise<string>;
  /**
   * Whether nobody else is in the person's active household. Without it, or when it cannot be read, a profile in another
   * language is not written again: somebody else may be reading it.
   */
  alone?: () => Promise<boolean>;
  /** Null = no AI configured. */
  llm: LlmProvider | null;
  /** Spends from the insights budget; throws RATE_LIMITED when it is gone. */
  spend: () => Promise<void>;
  /** Spends from the (smaller) budget for looking up prices on the web. */
  spendValuation?: () => Promise<void>;
  /** What the household and the person may still look up this month. Without it many wines at once are not offered. */
  priceMonth?: (householdId: string) => Promise<PriceMonth>;
  /** The bottles in the cellar now, for which of its wines have no price. */
  stock?: (householdId: string) => Promise<PriceGapBottle[]>;
  now?: () => Date;
  recordUsage: (entry: {
    householdId: string | null;
    task: string;
    status: "ok" | "error" | "timeout" | "invalid_output" | "rate_limited" | "budget_exhausted";
    usage: AiUsage;
  }) => Promise<void>;
  /**
   * Adds one paid price lookup to the daily counts, which name no wine, person or household. It returns at once: the
   * lookup neither waits for it nor fails with it.
   */
  countPriceLookup?: (count: PriceLookupCount) => void;
  /** Fills in details of a wine the household added itself; may refuse (shared catalogue wines are read-only). */
  fillWine?: (
    wineId: string,
    patch: { countryCode?: string; region?: string; appellation?: string },
  ) => Promise<unknown>;
  /** Today as YYYY-MM-DD (injectable so reminders can be tested). */
  today?: () => string;
  /**
   * Offers a researched profile to every household as the shared one for its vintage and language (server-side,
   * service role). Without it, profiles are only ever kept privately.
   */
  publishShared?: (entry: {
    vintageId: string;
    language: ProfileLanguage;
    output: InsightOutput;
    model: string;
    generatedAt: string;
  }) => Promise<boolean>;
  /**
   * The claim that is taken before anything is paid for, whatever the wine: one request per household, vintage and
   * kind (migration 0087). Without an answer from it nothing is spent.
   */
  spendClaims: AiSpendClaims;
  /**
   * Says a shareable vintage is being researched in this language now; not `mine` when another household's request
   * said so moments ago (its profile is then waited for instead of paying for the same research). Failing = nothing
   * is spent.
   */
  claimShared?: (
    vintageId: string,
    language: ProfileLanguage,
  ) => Promise<{ mine: boolean; token: string | null }>;
  /**
   * Gives the claim back as soon as this request is done with it (researched and published, failed, or refused by
   * its rate limit), so nobody waits for a profile that is not coming. Missing or failing = the claim expires.
   */
  releaseShared?: (vintageId: string, language: ProfileLanguage, token: string) => Promise<void>;
  /** Waits (injectable so tests do not). */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * How long a request waits for the answer another request is paying for, checked every two seconds. Each check also asks
 * the database twice, so this many seconds of sleep are about 50 in all: the person hears "being looked up" before a
 * phone that gives up after 60 s would have cut it off. It stops waiting at once when the answer is there or when the
 * other request gave its claim back; it never waits for ever, and it never pays because its wait ran out. Only a few
 * requests wait for one answer at a time (./waiters.ts).
 */
export const CLAIM_WAIT = { everyMs: 2_000, forMs: 44_000 } as const;

/** How long one call to the model may take. With web search it is one attempt; without, there may be one repair. */
export const PAID_CALL_MS = {
  research: 60_000,
  plain: 40_000,
  valuation: VALUATION_LIMITS.timeoutMs,
} as const;

/**
 * What is kept free at the end of a claim, for writing the answer down. No paid call is started that could still be
 * running then, so a claim never expires (and changes hands) while its holder is paying.
 */
export const CLAIM_RESERVE_MS = 30_000;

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

/** The person has not agreed to send this wine's facts to the AI (server/ai/consent.ts): nothing is sent or spent. */
const consentRequired = () => new DomainError("CONSENT_REQUIRED");

/**
 * Someone else's request is still paying for this very answer. The person can look again; nothing was spent. Not a
 * CONFLICT: the clients read that one as "looked up already". The app knows this by its sentence (`errors.known.beingAsked`)
 * and goes on reading the stored answer (apps/mobile-expo/src/features/cellar/insight-ask.ts).
 */
const BEING_ASKED = "This is already being looked up. Look again in a minute.";
const beingAsked = () => new DomainError("AI_UNAVAILABLE", BEING_ASKED, { retryable: true });
const aiAway = () => new DomainError("AI_UNAVAILABLE", undefined, { retryable: true });
/** The AI gave no answer. When this person's own share of it is used up, that is said, with when it works again. */
const unansweredBy = (result: AiResult<unknown>) =>
  !result.ok && result.share
    ? new DomainError("AI_UNAVAILABLE", AI_SHARE_USED[result.share], { retryable: true })
    : aiAway();
/** A claim that cannot be asked: nothing is spent. What the claim itself says about it (not yours, not ready) stays. */
const claimRefused = (error: unknown): never => {
  throw error instanceof DomainError ? error : aiAway();
};

/**
 * The lookup was made and paid for, and found no price for this wine. That is kept (`savePriceMiss`), so the same
 * question is paid for again only after PRICE_MISS_WAIT_DAYS.
 */
const NO_PRICE = "No price with a trustworthy source was found.";
const noPrice = () => new DomainError("NOT_FOUND", NO_PRICE);
const isNoPrice = (error: unknown): error is DomainError =>
  error instanceof DomainError && error.message === NO_PRICE;

/** The month's bound for looking up prices is reached (server/privileged/price-month.ts). Nothing was spent. */
const MONTH_DONE = "This month's price look-ups are used up. There are new ones next month.";
class MonthDoneError extends DomainError {
  constructor(readonly until: string) {
    super("AI_UNAVAILABLE", MONTH_DONE, { retryable: false });
  }
}

/** The platform's budget for the day or the month has no room for this call. Nothing was sent. */
const NO_ROOM = "The AI has no room left for now. Try again tomorrow.";
const noRoom = () => new DomainError("AI_UNAVAILABLE", NO_ROOM, { retryable: true });

/** The first of the next month (UTC), when a month's share begins again. */
const nextMonth = (now: Date) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();

/** What an error means for a round of many wines; null for one that nobody expects. */
function stepOf(error: unknown, now: Date): PriceStep | null {
  if (!(error instanceof DomainError)) return null;
  const stop = (why: PriceHalt, until: string | null = null): PriceStep => ({
    result: "stop",
    why,
    until,
  });
  if (error instanceof MonthDoneError) return stop("month", error.until);
  if (error.message === NO_ROOM) return stop("budget");
  // this person's own share: nothing was sent, so the wine is not left alone for it, and the next one would get the same
  if (error.message === AI_SHARE_USED.day) return stop("budget");
  if (error.message === AI_SHARE_USED.month) return stop("month", nextMonth(now));
  if (error.message === NOT_READY) return stop("off");
  if (error.message === BEING_ASKED) return { result: "busy" };
  if (error.message === NO_PRICE) return { result: "none" };
  switch (error.code) {
    case "RATE_LIMITED": {
      const seconds = error.limit?.retryAfterSeconds;
      return stop("hour", seconds ? new Date(now.getTime() + seconds * 1_000).toISOString() : null);
    }
    case "CONSENT_REQUIRED":
      return stop("consent");
    // it got a price meanwhile, or it is gone
    case "CONFLICT":
    case "NOT_FOUND":
      return { result: "known" };
    case "AI_UNAVAILABLE":
      return error.retryable ? { result: "failed" } : stop("off");
    default:
      return null;
  }
}

/** One for every service of this process: each request builds a service of its own. */
const waitingRoom = createWaitingRoom();

const NOT_READY =
  "This needs one more database step before it works. Everything else is fine. See docs/SETUP.md, “Updating the database”.";

/** What a value lookup asks about: the wine as it is now, and the household's currency. */
const valuationFacts = (detail: VintageDetail, currency: string) => ({
  producer: detail.wine.producer,
  wine: detail.wine.name,
  year: detail.year,
  region: detail.wine.region,
  country: detail.wine.countryCode,
  currency,
});

/** When the last value was looked up that counts. One of an unsure bottle size does not make a person wait. */
const standing = (history: readonly Valuation[] | null): string | null =>
  history?.findLast((v) => !sizeUnsure(v.sources))?.valuedAt ?? null;

/**
 * The last "no price", when it still says something: it was about the wine as it is now, and no value was found since.
 */
function standingMiss(
  kept: StoredPriceMiss | null,
  question: string,
  lastValuedAt: string | null,
): StoredPriceMiss | null {
  if (!kept || kept.question !== question) return null;
  if (lastValuedAt !== null && Date.parse(kept.lookedUpAt) <= Date.parse(lastValuedAt)) return null;
  return kept;
}

/**
 * How a wine without a price rests for the whole household, for a round of many: two weeks after "no price", a day after
 * a look-up that gave no answer. Null: it may be asked for.
 */
function restOf(kept: Pick<StoredPriceMiss, "lookedUpAt" | "question"> | null, at: Date) {
  if (!kept) return null;
  if (kept.question !== NO_ANSWER)
    return nextValuationAt(null, at, kept.lookedUpAt) ? ("none" as const) : null;
  const since = at.getTime() - Date.parse(kept.lookedUpAt);
  return since < PRICE_REST_DAYS.open * 86_400_000 ? ("open" as const) : null;
}

/**
 * What is stored about a vintage as its page shows it. The one way to put it together: for one wine here and for many
 * at once (./pages.ts), so the two can never say something else. Null = that database step has not been taken.
 */
export function toInsightView({
  found,
  valuations,
  kept,
  detail,
  currency,
  now,
}: {
  found: { row: InsightRow | null } | null;
  /** Oldest first. */
  valuations: Valuation[] | null;
  /** The last look-up that found no price, as stored: shown only while it still says something (`standingMiss`). */
  kept: StoredPriceMiss | null;
  /** The wine as it is now: what a look-up would ask about. */
  detail: VintageDetail;
  /** The household's. */
  currency: string;
  now: Date;
}): VintageInsightView {
  const latest = valuations?.at(-1) ?? null;
  const row = found?.row;
  const miss =
    kept &&
    standingMiss(
      kept,
      valuationQuestion(valuationFacts(detail, currency)),
      latest?.valuedAt ?? null,
    );
  return {
    ready: found !== null,
    insight:
      row?.output && row.model && row.generatedAt
        ? {
            // the grapes kept with the wine come from the label or a person: they go before the profile's
            output: detail.wine.grapes?.length
              ? { ...row.output, grapes: detail.wine.grapes }
              : row.output,
            model: row.model,
            generatedAt: row.generatedAt,
            language: languageOfProfile(row.output),
          }
        : null,
    myValueCents: row?.myValueCents ?? null,
    currency,
    valuationsReady: valuations !== null,
    valuation: latest,
    // One line in one currency: only the values in the latest one's (never mixed, no conversion; money.ts).
    // Nor one that may be another bottle size's: that is shown as the latest value, with that said, and nowhere else.
    valueHistory: (valuations ?? [])
      .filter((v) => v.currency === latest?.currency && !sizeUnsure(v.sources))
      .map((v) => ({
        cents: Math.round((v.lowCents + v.highCents) / 2),
        valuedAt: v.valuedAt,
      })),
    nextValuationAt: nextValuationAt(standing(valuations), now, miss?.lookedUpAt ?? null),
    priceMiss: miss && { lookedUpAt: miss.lookedUpAt, otherVintages: miss.otherVintages },
  };
}

export function createInsightsService(deps: InsightsDeps) {
  const today = deps.today ?? (() => new Date().toISOString().slice(0, 10));

  const now = deps.now ?? (() => new Date());

  async function view(
    householdId: string,
    currency: string,
    vintageId: string,
    detail: VintageDetail,
  ) {
    const [found, valuations, kept] = await Promise.all([
      deps.repo.getInsight(householdId, vintageId),
      deps.repo.listValuations(householdId, vintageId),
      deps.repo.getPriceMiss(householdId, vintageId),
    ]);
    return inTheirLanguage(
      toInsightView({ found, valuations, kept, detail, currency, now: now() }),
      householdId,
      vintageId,
      detail,
    );
  }

  const alone = async () => (await deps.alone?.().catch(() => false)) ?? false;

  /**
   * A profile in another language than the person's (docs/LANGUAGE.md): the household's own text in theirs (0101), else the
   * shared one in theirs, both for free. The shared one is shown and not kept. Else the stored one, and whether it can be
   * written in theirs: always when the household has a place for a second text, and otherwise only for somebody who is alone
   * in it, since it would take the text away. Never asks the AI; when anything cannot be read, it is as stored.
   *
   * When it is not clear which language the stored one is in, the household's own text in theirs still goes before it. If
   * there is none it stays as stored: nothing is offered in its place, since it may well be theirs already.
   */
  async function inTheirLanguage(
    stored: VintageInsightView,
    householdId: string,
    vintageId: string,
    detail: VintageDetail,
  ): Promise<VintageInsightView> {
    const { insight } = stored;
    if (!insight) return stored;
    const mine = await deps.locale().then(profileLanguage, () => null);
    if (mine === null || insight.language === mine) return stored;
    const texts = await deps.repo.listTexts(householdId, vintageId).catch(() => "failed" as const);
    const own = texts && texts !== "failed" ? textIn(texts, mine) : null;
    if (own) return withText(stored, own, mine, detail);
    if (!insight.language) return stored;
    const shared = await deps.repo.getShared(vintageId, mine).catch(() => null);
    const profile = shared?.profile
      ? reusableInsight(shared.profile.output, {
          year: detail.year,
          countryCode: detail.wine.countryCode,
        })
      : null;
    if (shared?.profile && profile)
      return withText(stored, { ...shared.profile, output: profile }, mine, detail);
    const mayWrite = deps.llm !== null && texts !== "failed" && (texts !== null || (await alone()));
    return { ...stored, insight: { ...insight, rewriteIn: mayWrite ? mine : null } };
  }

  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  /**
   * THE ONLY WAY TO PAY for a profile or a valuation. Takes the claim, then asks `arrived` (what is stored is read
   * again: another request may have written it since the first look), and only then runs `pay`, which gets the time it
   * has left. The claim is given back whatever happens.
   *
   * A request that does not get the claim never pays, also not when the other one fails: it waits for that one's
   * answer and then either has it, or says so and leaves asking again to the person. So a burst of requests costs one
   * call, whatever comes of that call. A claim that cannot be asked means the same: nothing is spent.
   *
   * Only a few wait; the next one hears at once that it is being looked up. The wait ends as soon as it has no more
   * use: the answer is there, the other request ended, the wine or the membership is gone, or the claim can no longer
   * be asked about (then the answer may still come, and the person can look again).
   */
  async function payOnce(
    key: AiSpendKey,
    arrived: () => Promise<boolean>,
    pay: (leftMs: () => number) => Promise<void>,
    {
      wait = true,
      deadline = Number.POSITIVE_INFINITY,
    }: {
      wait?: boolean;
      /** An absolute moment (ms) by which every paid call must be done (the automatic profile's route deadline). */
      deadline?: number;
    } = {},
  ): Promise<void> {
    // From before the claim was asked, so the time it is counted to have left is never more than it really has.
    const asked = now().getTime();
    const claim = await deps.spendClaims.claim(key).catch(claimRefused);
    if (claim.token === null) {
      // Not waiting (an automatic profile): the request that holds the claim is already making it.
      if (!wait) throw beingAsked();
      const waiter = waitingRoom.enter(key);
      if (!waiter) throw beingAsked();
      try {
        for (let waited = 0; waited < CLAIM_WAIT.forMs; waited += CLAIM_WAIT.everyMs) {
          await sleep(CLAIM_WAIT.everyMs);
          if (waiter.outcome) throw waiter.outcome;
          // In this order: an answer is written before its claim is given back, so once the claim is gone the answer
          // is there to be read, or is not coming.
          const running = await deps.spendClaims.running(key).catch((error: unknown) => {
            // The wine or the membership is gone, or the database step is not taken: that is the answer.
            if (error instanceof DomainError && !error.retryable) throw error;
            return "unknown" as const;
          });
          if (await arrived()) return;
          if (running === "unknown") throw beingAsked();
          // It may have ended between the look at `outcome` and the question.
          if (!running) throw waiter.outcome ?? aiAway();
        }
        throw beingAsked();
      } finally {
        waiter.leave();
      }
    }
    const until = Math.min(asked + claim.seconds * 1_000 - CLAIM_RESERVE_MS, deadline);
    try {
      if (await arrived()) return;
      await pay(() => until - now().getTime());
    } catch (error) {
      // Paid for, with nothing to store: only from here can whoever waits know it. Before the claim is given back.
      if (isNoPrice(error)) waitingRoom.tell(key, error);
      throw error;
    } finally {
      await deps.spendClaims.release(key, claim.token).catch(() => {});
    }
  }

  async function priceGaps(): Promise<PriceGapsView> {
    const { id } = await deps.household();
    const nothing: PriceGapsView = {
      householdId: id,
      offered: false,
      monthDoneUntil: null,
      wines: [],
      withoutYear: 0,
      otherSize: 0,
      resting: [],
    };
    if (!deps.llm || !deps.priceMonth || !deps.stock) return nothing;
    const month = await deps.priceMonth(id);
    if (month.kind === "unset") return nothing;
    const [stock, priced] = await Promise.all([deps.stock(id), deps.repo.listPriced(id)]);
    if (priced === null) return nothing;
    const skip = new Set(priced.valued);
    for (const u of priced.unsure)
      if (nextValuationAt(u.valuedAt, now()) !== null) skip.add(u.vintageId);
    const { wines, ...leftOut } = gapsIn(stock, skip);
    const rests = new Map(priced.missed.map((m) => [m.vintageId, restOf(m, now())]));
    return {
      ...nothing,
      offered: true,
      monthDoneUntil: month.kind === "done" ? month.until : null,
      ...leftOut,
      wines: wines.filter((w) => !rests.get(w.vintageId)),
      resting: wines.flatMap(({ vintageId }) => {
        const after = rests.get(vintageId);
        return after ? [{ vintageId, after }] : [];
      }),
    };
  }

  const service = {
    /** The saved profile and own value for a vintage. */
    async get(vintageId: string): Promise<VintageInsightView> {
      const { id, currency } = await deps.household();
      return view(id, currency, vintageId, await deps.vintage(vintageId));
    },

    /**
     * The profile of a vintage from what already exists, and nothing else: the household's own stored profile, or
     * the shared profile of this exact wine and vintage in the person's language, which is then kept for the
     * household exactly as `generate` would keep it. NEVER asks the model, never spends from the insights budget
     * and never takes a research claim: when nothing can be reused the answer simply has no profile (`insight`
     * null), and the caller decides whether to pay for one with `generate`.
     *
     * For a batch of wines added at once (Bulk Scan): every wine is first asked here, for free, and only what is
     * still missing is researched. A stored profile is given back as it is, also an older one that `generate`
     * would fill in or research again: upgrading is the wine page's explicit "write it again", not a batch's job.
     */
    async reuse(
      vintageId: string,
      { householdId }: { householdId?: string } = {},
    ): Promise<VintageInsightView> {
      const { id, currency } = await deps.household();
      // For the automatic profile (A5): only for the household that received the bottles.
      if (householdId !== undefined && id !== householdId)
        throw new DomainError("CONFLICT", "The household changed.");
      const detail = await deps.vintage(vintageId);
      const found = await deps.repo.getInsight(id, vintageId);
      // Not switched on (the database step was not taken), or a profile is already there: nothing to look up.
      if (found === null || found.row?.output) return view(id, currency, vintageId, detail);

      const language = profileLanguage(await deps.locale());
      const shared = await deps.repo.getShared(vintageId, language).catch(() => null);
      const profile = shared?.profile
        ? reusableInsight(shared.profile.output, {
            year: detail.year,
            countryCode: detail.wine.countryCode,
          })
        : null;
      if (shared?.profile && profile) {
        // A save that cannot be made is not an error here: the wine simply has no profile yet, as before.
        // Nor one that is not needed any more, because a profile came meanwhile.
        await deps.repo
          .saveInsight(
            id,
            vintageId,
            {
              output: { ...profile, value: null },
              model: shared.profile.model,
              generatedAt: shared.profile.generatedAt,
              cacheResult: "hit",
            },
            found.row?.generatedAt ?? null,
          )
          .catch(() => false);
      }
      return view(id, currency, vintageId, detail);
    },

    /**
     * Asks the AI for a profile of the wine, checks it in code, and keeps it. There is no plain fallback for
     * this (it is the AI's knowledge or nothing), so a failure is an error the screen words kindly; nothing
     * is stored and nothing is lost.
     *
     * `automatic`: nobody asked, the wine was just added (A5, ./auto-profile.ts). Then only a wine without any
     * profile is looked at (an older one is never written again by itself), and it never waits for a request that
     * is already making this profile, for this household or as the shared one: it stops, and that one makes it.
     * Everything else is the same: the person's consent, the claim, the per-person limit, the budget hold, except that
     * every call then needs a held personal and platform budget (`requireHold`).
     *
     * `householdId` (automatic only): the household that received the bottles. Everything is read, claimed and
     * written for that one; when it is no longer the person's active household (they switched, or left), it stops
     * (CONFLICT): at the start, before EVERY paid call (the one without search after a failed research too), and
     * again before the profile is kept. Before every paid call the wine must also still be there with a bottle in the
     * cellar (NOT_FOUND otherwise). `deadline`: no paid call may still run then.
     *
     * `rewriteIn`: the person tapped to have a profile in another language written in this one. Counted and paid as any
     * other; ignored when it is not their language any more. It is kept next to the other one (0101). Without that database
     * step it takes its place, and is ignored when others in the household read the same text.
     */
    async generate(
      vintageId: string,
      {
        automatic = false,
        householdId,
        deadline,
        rewriteIn,
      }: {
        automatic?: boolean;
        householdId?: string;
        deadline?: number;
        rewriteIn?: ProfileLanguage | undefined;
      } = {},
    ): Promise<VintageInsightView> {
      /**
       * The automatic profile only: still the household it is for. `beforePaying`: and the wine is still there with a
       * bottle in the cellar (read again; a wine removed meanwhile is NOT_FOUND), right before every paid call.
       */
      const stillThere = async (beforePaying = false) => {
        if (householdId === undefined) return;
        if ((await deps.household()).id !== householdId)
          throw new DomainError("CONFLICT", "The household changed.");
        if (beforePaying && (await deps.vintage(vintageId)).bottles.length === 0)
          throw new DomainError("NOT_FOUND");
      };
      const { id, currency } = await deps.household();
      if (householdId !== undefined && id !== householdId)
        throw new DomainError("CONFLICT", "The household changed.");
      const detail = await deps.vintage(vintageId);
      // A profile is written once. Asking again only fills in what an older kind of profile lacked, or, once,
      // rewrites an older profile that was never sure of itself; a current profile is simply given back,
      // without asking the AI anything (no paid call, no search).
      const main = (await deps.repo.getInsight(id, vintageId))?.row ?? null;
      const mine = profileLanguage(await deps.locale());
      const written = main?.output ? languageOfProfile(main.output) : null;
      const foreign = written !== null && written !== mine;
      // In another language than the person's. Then this is about the household's text in theirs, which stands next to that
      // one (0101): the one there is, or the one they ask for now. Every other ask stays about the stored one, in its own
      // language. When that language is not clear, only the one there is counts: it is what they read.
      const texts =
        main?.output && written !== mine ? await deps.repo.listTexts(id, vintageId) : null;
      const own = texts && textIn(texts, mine);
      const beside =
        texts !== null && (own !== null || (foreign && rewriteIn === mine && !automatic));
      const row = beside ? own : main;
      const stored = row?.output ?? null;
      // Without that database step the household has one text per vintage: it is only written again in theirs when nobody
      // else in it reads it, and a current one only when they asked for just that.
      const mayTurn = foreign && texts === null && !automatic && (await alone());
      const rewriting = mayTurn && rewriteIn === mine;
      const upgrade = !stored
        ? "new"
        : rewriting
          ? "replace"
          : profileUpgrade(stored, row!.generatedAt, now());
      if (upgrade === "none" || (automatic && upgrade !== "new"))
        return view(id, currency, vintageId, detail);

      // The shared cache, before any budget is spent or model asked: a profile another household already had
      // researched for this very vintage (a canonical wine, so the identity is the same for everyone), in this
      // language, that still meets the bar. A failed or missing lookup only means "not shared": research as before.
      // What is only filled in, or is read by others too, stays in the language it is in: never two in one text.
      const language = foreign && !beside && (upgrade === "fill" || !mayTurn) ? written : mine;
      const wine = { year: detail.year, countryCode: detail.wine.countryCode };
      /**
       * Read again right before a save that takes the other language's text away: an answer takes a minute, and somebody
       * who joined meanwhile may be reading it. Then it stays, and only this answer has the new one (`unkept`).
       */
      const mayReplace = async () => beside || !foreign || language === written || (await alone());
      let unkept: VintageInsightView["insight"] = null;
      type Answer = Parameters<InsightsRepository["saveInsight"]>[2];
      /** False: another profile came in its place meanwhile (two wines were merged), and that one stays as it is. */
      const save = async (insight: Answer): Promise<boolean> => {
        const saved = beside
          ? await deps.repo.saveText(id, vintageId, { ...insight, language: mine })
          : await deps.repo.saveInsight(id, vintageId, insight, main?.generatedAt ?? null);
        if (!saved) throw new DomainError("INTERNAL", NOT_READY);
        return saved !== "changed";
      };
      /**
       * Then an answer that was paid for is kept next to that one, when there was none before: that is what a merge does. One
       * that was there and is another now, or gone, was taken away with what it was about. Nor without a place for it (0101).
       */
      const saveNextToIt = async (insight: Answer): Promise<boolean> =>
        !main?.generatedAt &&
        Boolean((await deps.repo.getInsight(id, vintageId))?.row?.output) &&
        (await deps.repo.saveText(id, vintageId, { ...insight, language }));
      /** The wine is still there, and still of the maker the AI was asked about (0100 corrects a wrong one). */
      const sameWine = async (): Promise<boolean> => {
        try {
          return (await deps.vintage(vintageId)).wine.producer === detail.wine.producer;
        } catch (cause) {
          if (cause instanceof DomainError && cause.code === "NOT_FOUND") return false;
          throw cause;
        }
      };
      /**
       * Keeps an answer that was paid for, if what it is about is still there as it was. False: it is not kept, and only
       * the person who asked gets it (`unkept`), rather than an error for something that was paid.
       *
       * A text in another language says nothing about the profile it is put next to, so that one is looked at first. The look
       * and the write are two requests, so a correction can still come between them. Only just: a correction and a merge of
       * this wine are refused for as long as this request holds its claim, which outlives every paid call. So the claim has to
       * have run out, and the change has to land between two requests that directly follow each other. A wine that is gone
       * is refused by the database itself, whenever it went.
       */
      const keep = async (paid: Answer): Promise<boolean> => {
        if (!(await sameWine())) return false;
        if (beside) {
          const now = (await deps.repo.getInsight(id, vintageId))?.row;
          if (!now?.output || now.generatedAt !== main?.generatedAt) return false;
        }
        try {
          return (await save(paid)) || (await saveNextToIt(paid));
        } catch (cause) {
          if (await sameWine()) throw cause;
          return false;
        }
      };
      /**
       * Keeps the shared profile for this household, if there is a good one. `eligible`: whether this vintage's
       * profile can be shared at all; null when that could not be read just now.
       */
      const takeShared = async (): Promise<{ taken: boolean; eligible: boolean | null }> => {
        const shared = await deps.repo
          .getShared(vintageId, language)
          .catch(() => "failed" as const);
        if (shared === "failed") return { taken: false, eligible: null };
        const profile = shared?.profile ? reusableInsight(shared.profile.output, wine) : null;
        if (!shared?.profile || !profile)
          return { taken: false, eligible: shared?.eligible === true };
        // not kept: the page shows the shared one all the same (`inTheirLanguage`)
        if ((beside && !own) || !(await mayReplace())) return { taken: true, eligible: true };
        await save({
          output:
            stored && upgrade === "fill"
              ? mergeInsight(stored, profile)
              : { ...profile, value: stored?.value ?? null },
          model: shared.profile.model,
          generatedAt: shared.profile.generatedAt,
          cacheResult: "hit",
        });
        return { taken: true, eligible: true };
      };
      const shared = await takeShared();
      if (shared.taken) return view(id, currency, vintageId, detail);
      const shareable = shared.eligible === true;

      if (!deps.llm)
        throw new DomainError("AI_UNAVAILABLE", "Wine profiles aren't switched on yet.", {
          retryable: false,
        });
      // Before a claim is taken or anything spent: what already exists (above) needs no consent, a new profile does.
      if (deps.llm.mayUse && !(await deps.llm.mayUse("wine_insight"))) throw consentRequired();

      // One request per household at a time pays for this wine's profile, in whatever language (`payOnce`).
      await payOnce(
        { householdId: id, vintageId, kind: "profile" },
        // Written since the first look: a profile that is current now, or simply another one than was there.
        async () => {
          if (beside) {
            const now = await deps.repo.listTexts(id, vintageId);
            if (now === null) throw new DomainError("INTERNAL", NOT_READY);
            const text = textIn(now, mine);
            return text !== null && text.generatedAt !== own?.generatedAt;
          }
          const found = await deps.repo.getInsight(id, vintageId);
          if (found === null) throw new DomainError("INTERNAL", NOT_READY); // nowhere to keep it: do not pay
          const fresh = found.row;
          if (!fresh?.output) return false;
          if (rewriting && languageOfProfile(fresh.output) === written)
            return fresh.generatedAt !== row?.generatedAt;
          return (
            profileUpgrade(fresh.output, fresh.generatedAt, now()) === "none" ||
            fresh.generatedAt !== row?.generatedAt
          );
        },
        async (leftMs) => {
          // Not known whether it can be shared: the claim is asked all the same (the database then says so itself).
          if (shared.eligible === false || !deps.claimShared) return research(leftMs);
          // And one household at a time for a wine whose profile can be shared: the first researches, the others wait
          // for that profile instead of paying for the same research. A waiting household takes the claim as soon as it
          // is given back (the first one failed, or was refused by its rate limit); then it is the one that
          // researches, and the rest keep waiting for it. A household whose wait runs out pays nothing. The token is
          // the proof of holding the claim: only a request with a token gives a claim back.
          const claim = () => deps.claimShared!(vintageId, language).catch(claimRefused);
          let answer = await claim();
          for (let waited = 0; !answer.mine; waited += CLAIM_WAIT.everyMs) {
            if (automatic || waited >= CLAIM_WAIT.forMs) throw beingAsked();
            await sleep(CLAIM_WAIT.everyMs);
            if ((await takeShared()).taken) return;
            answer = await claim();
          }
          const token = answer.token;
          try {
            // Looked at again with the claim in hand: the last holder may have published between the look and the claim.
            if ((await takeShared()).taken) return;
            await research(leftMs);
          } finally {
            if (token !== null && deps.releaseShared)
              await deps.releaseShared(vintageId, language, token).catch(() => {});
          }
        },
        { wait: !automatic, ...(deadline !== undefined ? { deadline } : {}) },
      );
      // read again: the profile may have filled in the wine's region or country, which a value lookup asks with
      const last = await deps.vintage(vintageId).catch((cause: unknown) => {
        // gone meanwhile: the person still gets the answer that was paid for
        if (unkept && cause instanceof DomainError && cause.code === "NOT_FOUND") return detail;
        throw cause;
      });
      const after = await view(id, currency, vintageId, last);
      return unkept ? { ...after, insight: unkept } : after;

      async function research(leftMs: () => number): Promise<void> {
        if (leftMs() < PAID_CALL_MS.research) throw beingAsked();
        // Somebody joined while this waited for its turn: it would not be kept, so nobody pays for it. (With a place for a
        // second text, 0101, it always is.)
        if (!(await mayReplace())) return;
        await deps.spend();

        const ask = async (research: boolean) => {
          const timeoutMs = research ? PAID_CALL_MS.research : PAID_CALL_MS.plain;
          // never a paid call that could outlive the claim it is made under
          if (leftMs() < timeoutMs) throw aiAway();
          // the automatic profile: still the household it is for, and the wine still there with a bottle, right
          // before every paid call
          await stillThere(true);
          return deps.llm!.generateObject({
            task: "wine_insight",
            model: "chat",
            system: INSIGHT_SYSTEM,
            user: insightUserMessage({
              producer: detail.wine.producer,
              wine: detail.wine.name,
              year: detail.year,
              type: detail.wine.type,
              region: detail.wine.region,
              country: detail.wine.countryCode,
              appellation: detail.wine.appellation,
              // public facts only: what this household paid is private, and says nothing about the wine
              language: LANGUAGE_IN_ENGLISH[language],
              research,
            }),
            schemaName: "wine_insight",
            jsonSchema: INSIGHT_SCHEMA,
            parse: parseInsight,
            maxOutputTokens: 1200,
            timeoutMs,
            timeLeftMs: leftMs,
            temperature: 0.2,
            // One bounded research call per profile: it must search (at most twice) before it answers.
            ...(research ? { webSearch: true, maxSearches: 2, requireSearch: true } : {}),
            // Nobody asked (A5): only with a held share and budget, for the fallback as well; never fail-open.
            ...(automatic ? { requireHold: true } : {}),
          });
        };
        const record = async (r: Awaited<ReturnType<typeof ask>>) => {
          if (sentNothing(r)) return;
          await deps
            .recordUsage({
              householdId: id,
              task: "wine_insight",
              status: r.ok ? "ok" : STATUS[r.kind],
              usage: r.usage,
            })
            .catch(() => {});
        };
        let result = await ask(true);
        await record(result);
        // consent withdrawn meanwhile: no other call is made, not even the one without search
        if (!result.ok && result.kind === "consent") throw consentRequired();
        // Research counts only when the call came back and a search really ran. Otherwise: an existing profile is
        // kept as it is (a failed search never replaces it with another generic text, nor puts one beside it in another
        // language; asking again later may research it). A new profile is written without search instead, once, and
        // marked as not researched so a later explicit ask can still ground it. Out of budget or rate-limited means stop.
        const researched = result.ok && (result.usage.webSearchCalls ?? 0) > 0;
        if (!researched) {
          if (stored || beside) throw unansweredBy(result);
          if (!result.ok && result.kind !== "budget" && result.kind !== "rate_limited") {
            result = await ask(false);
            await record(result);
          }
        }
        if (!result.ok && result.kind === "consent") throw consentRequired();
        if (!result.ok) throw unansweredBy(result);

        const fresh = checkInsight(
          result.value,
          detail.year,
          researched ? (result.consulted ?? []) : [],
          researched,
        );
        if (!fresh) throw new DomainError("AI_UNAVAILABLE", undefined, { retryable: true });
        // "replace": the new profile stands on its own (an old valuation kept inside it stays).
        const output =
          stored && upgrade === "fill"
            ? mergeInsight(stored, fresh)
            : { ...fresh, value: stored?.value ?? null };
        const generatedAt = new Date().toISOString();
        // Paid for; kept only for the household it was asked for, while the person is still in it.
        await stillThere();
        const paid = { output, model: result.usage.model, generatedAt };
        const kept =
          (await mayReplace()) &&
          (await keep({ ...paid, ...(shareable ? { cacheResult: "miss" as const } : {}) }));
        if (!kept) unkept = { ...paid, language, rewriteIn: null, kept: false };

        // Offer it to every household when it is this exact wine, researched and sure, and agrees with the wine.
        // The fresh profile itself is offered (never one merged with this household's older text or value).
        if (
          shareable &&
          deps.publishShared &&
          shareableInsight(fresh, wine, result.value.country_code)
        )
          await deps
            .publishShared({
              vintageId,
              language,
              output: { ...fresh, value: null },
              model: result.usage.model,
              generatedAt,
            })
            .catch(() => false);

        // What the person left empty (region, appellation, country) is filled in from what the AI knows, judged by
        // the checked profile's confidence and evidence (not the model's own claim); what they typed is never
        // overwritten. A wine from the shared catalogue refuses edits, and that is fine.
        // Nor is it filled in when its maker was corrected meanwhile: the answer says where the wrong one is.
        if (deps.fillWine && (kept || (await sameWine().catch(() => false)))) {
          // as one place, never field by field: "Alsace" from the label with the AI's Germany is no place at all
          const w = detail.wine;
          const patch = fillPlace(w, checkOrigin(result.value, fresh));
          if (Object.keys(patch).length > 0) await deps.fillWine(w.id, patch).catch(() => {});
        }
      }
    },

    /**
     * Looks up what one bottle sells for today, on the web, and keeps it with its sources. At most once a month
     * per vintage: prices move slowly, and every lookup costs money. Without a real source there is no value:
     * that is kept too, with what other vintages cost if the pages said so, and the next try waits for it.
     *
     * `automatic`: nobody tapped for this wine, a client asks by itself (after a wine is added). It waits longer; see
     * `stored`.
     * `many`: it is one of a round of many wines (`priceStep`), which waits as an automatic one does, and never goes ahead
     * without the month's bound. A tap on one wine does when none is set or it cannot be read, as with the platform budget.
     */
    async valuate(
      vintageId: string,
      { automatic = false, many = false }: { automatic?: boolean; many?: boolean } = {},
    ): Promise<VintageInsightView> {
      const { id, currency } = await deps.household();
      const detail = await deps.vintage(vintageId);
      if (!deps.llm)
        throw new DomainError("AI_UNAVAILABLE", "Looking up prices isn't switched on yet.", {
          retryable: false,
        });
      if (deps.llm.mayUse && !(await deps.llm.mayUse("wine_valuation"))) throw consentRequired();
      const llm = deps.llm;
      const question = valuationQuestion(valuationFacts(detail, currency));
      /**
       * What is stored, read afresh: the last value, and whether a paid answer still stands (`end`), so that no new one
       * may be asked for. The look-up a client makes by itself, or one of a round of many, also waits after a miss about
       * the wine as it was before a correction: only a person's own tap may ask the new question within those two weeks.
       */
      const stored = async () => {
        const [history, kept] = await Promise.all([
          deps.repo.listValuations(id, vintageId),
          deps.repo.getPriceMiss(id, vintageId),
        ]);
        if (history === null) throw new DomainError("INTERNAL", NOT_READY);
        const last = history.at(-1)?.valuedAt ?? null;
        const missed = standingMiss(kept, question, last);
        const rest = restOf(automatic || many ? kept : missed, now());
        // After no answer only a round waits: a wine's own page may try again at once.
        const waits = rest === "open" && !many ? null : rest;
        return {
          last,
          hint: missed?.otherVintages ?? null,
          end: nextValuationAt(standing(history), now()) ? ("value" as const) : waits,
        };
      };
      // Only for an answer that IS stored, never for one that is still being looked up (`beingAsked`). No sentence of
      // its own: the clients read the wine again, which says from which day it can be (nextValuationAt).
      const before = await stored();
      if (before.end) throw new DomainError("CONFLICT");
      const locale = await deps.locale();
      // One request per household pays for it; whoever asked at the same moment gets the answer it found, also when that
      // is a value nobody has to wait for (an unsure bottle size).
      let found = before;
      await payOnce(
        { householdId: id, vintageId, kind: "value" },
        async () => {
          found = await stored();
          return found.end !== null || found.last !== before.last;
        },
        lookUp,
      );
      if (found.end === "none") throw noPrice();
      if (found.end === "open") throw beingAsked();
      return view(id, currency, vintageId, detail);

      async function lookUp(leftMs: () => number): Promise<void> {
        if (leftMs() < PAID_CALL_MS.valuation) throw beingAsked();
        // Before the hour's allowance: a month that is used up costs the person nothing of it.
        const month = await deps.priceMonth?.(id).catch((error: unknown) => {
          logError("price_month_not_read", error);
          return null;
        });
        if (month?.kind === "done") throw new MonthDoneError(month.until);
        if (many && month?.kind !== "room") throw aiAway();
        await (deps.spendValuation ?? deps.spend)();
        // the allowance took time too: never a paid call that could outlive its claim
        if (leftMs() < PAID_CALL_MS.valuation) throw aiAway();

        const result = await llm.generateObject({
          ...valuationRequest({
            ...valuationFacts(detail, currency),
            language: LANGUAGE_IN_ENGLISH[profileLanguage(locale)],
          }),
          timeLeftMs: leftMs,
        });
        // An answer without a completed search, or whose searches reported no page, says nothing about the wine's price: a
        // failure, and booked as one, so that /admin shows how often it happens.
        const pages = result.ok && result.consulted?.length ? result.consulted : null;
        if (result.ok && !pages) logWarn("ai_answer_without_search", { task: "wine_valuation" });
        const count = (lookup: Pick<PriceLookupCount, "outcome" | "reason" | "sources">) => {
          try {
            deps.countPriceLookup?.({
              ...lookup,
              vintageGiven: detail.year !== null,
              searches: result.usage.webSearchCalls ?? 0,
            });
          } catch (error) {
            logError("price_lookup_uncounted", error);
          }
        };
        if (!result.ok && !result.usage.notSent)
          count({ outcome: "failed", reason: result.kind, sources: 0 });
        if (!sentNothing(result))
          await deps
            .recordUsage({
              householdId: id,
              task: "wine_valuation",
              status: !result.ok ? STATUS[result.kind] : pages ? "ok" : STATUS.invalid,
              usage: result.usage,
            })
            .catch((error: unknown) => logError("price_lookup_not_recorded", error));
        // It may have been paid for: a round leaves this wine alone for a day, whoever's it is. Not in place of what other
        // vintages cost, which its page still shows: then only the device that asked leaves it alone.
        if (many && !pages && !result.usage.notSent && !found.hint)
          await deps.repo
            .savePriceMiss(id, vintageId, { question: NO_ANSWER, otherVintages: null })
            .catch((error: unknown) => logError("price_miss_unsaved", error));
        if (!result.ok && result.kind === "consent") throw consentRequired();
        // the budget for everybody, when it is not the person's own share of it
        if (!result.ok && result.kind === "budget" && !result.share) throw noRoom();
        if (!result.ok) throw unansweredBy(result);
        // no wait: it says nothing about the price
        if (!pages) {
          count({ outcome: "failed", reason: "no_search", sources: 0 });
          throw aiAway();
        }
        const { valuation, otherVintages, reason } = checkValuation(
          result.value,
          currency,
          pages,
          detail.year,
        );
        count({
          outcome: valuation ? "value" : otherVintages ? "other_vintages" : "none",
          reason,
          sources: result.value.sources.length,
        });
        if (!valuation) {
          // The answer is "no price" also when that cannot be kept: then there is no wait, as before 0090, and the
          // claim, the person's allowance and the platform's budget go on bounding what is paid.
          await deps.repo
            .savePriceMiss(id, vintageId, {
              question,
              otherVintages,
            })
            .catch((error: unknown) => logError("price_miss_unsaved", error));
          throw noPrice();
        }
        // as with a profile: a lookup that cannot be kept (its database step missing) is said so, not shown as kept
        if (!(await deps.repo.addValuation(id, vintageId, valuation, result.usage.model)))
          throw new DomainError("INTERNAL", NOT_READY);
      }
    },

    /** Which wines in the cellar have no price, and whether they can be looked up here (packages/domain, price-rounds). */
    priceGaps,

    /**
     * One wine of a round of many (`PriceRounds`). Everything that is expected is an answer and no error, so that the
     * round knows what to do. Whether the wine has no price is decided here, again for every wine: a client that asks
     * twice, or for a wine that has one, pays for nothing. It goes ahead only when the month's bound is known and leaves
     * room.
     */
    async priceStep(vintageId: string): Promise<PriceStep> {
      const gaps = await priceGaps();
      if (!gaps.offered) return { result: "stop", why: "off", until: null };
      if (gaps.monthDoneUntil) return { result: "stop", why: "month", until: gaps.monthDoneUntil };
      if (!gaps.wines.some((w) => w.vintageId === vintageId)) return { result: "known" };
      try {
        const { valuation } = await service.valuate(vintageId, { many: true });
        // one of an unsure bottle size is kept and shown with that said, and is no price of this wine
        return { result: valuation && !sizeUnsure(valuation.sources) ? "found" : "none" };
      } catch (error) {
        const step = stepOf(error, now());
        if (!step) throw error;
        return step;
      }
    },

    /** Your own idea of what a bottle is worth now (null clears it). */
    async saveMyValue(vintageId: string, cents: number | null): Promise<VintageInsightView> {
      const { id, currency } = await deps.household();
      const detail = await deps.vintage(vintageId);
      if (!(await deps.repo.saveMyValue(id, vintageId, cents)))
        throw new DomainError("INTERNAL", NOT_READY);
      return view(id, currency, vintageId, detail);
    },

    /** What is known about each bottle of a vintage that is in the cellar. */
    async listExtras(vintageId: string): Promise<{ ready: boolean; items: BottleExtrasView[] }> {
      const detail = await deps.vintage(vintageId);
      const items = await deps.repo.listExtras(detail.bottles.map((b) => b.id));
      return items === null ? { ready: false, items: [] } : { ready: true, items };
    },

    async saveExtras(bottleId: string, extras: BottleExtras): Promise<BottleExtrasView> {
      const { id } = await deps.household();
      if (!(await deps.repo.saveExtras(id, bottleId, extras)))
        throw new DomainError("INTERNAL", NOT_READY);
      return { bottleId, ...extras };
    },

    /**
     * Which bottles are kept for an occasion that hasn't passed yet, and per wine how many and for what (the soonest).
     * Never fails the screen that asks: with the database step not taken it is simply empty.
     */
    async reservations(): Promise<{
      vintages: ReadonlyMap<string, Reservation>;
      bottles: ReadonlySet<string>;
    }> {
      const { id } = await deps.household();
      const rows = (await deps.repo.reservedBottles(id)) ?? [];
      const now = today();
      const live = rows.filter((r) => r.on === null || r.on >= now);
      const vintages = new Map<string, Reservation>();
      for (const r of live) {
        const have = vintages.get(r.vintageId);
        const sooner = !have || (r.on !== null && (have.on === null || r.on < have.on));
        vintages.set(r.vintageId, {
          count: (have?.count ?? 0) + 1,
          title: sooner ? r.title : have.title,
          on: sooner ? r.on : have.on,
        });
      }
      return { vintages, bottles: new Set(live.map((r) => r.bottleId)) };
    },

    /** What the AI said about when each vintage drinks well, by vintage id. */
    async windows(): Promise<ReadonlyMap<string, { from: number; until: number }>> {
      const { id } = await deps.household();
      const rows = (await deps.repo.listWindows(id)) ?? [];
      return new Map(rows.map((r) => [r.vintageId, { from: r.from, until: r.until }]));
    },

    /** Bottles being kept for a day that is coming (or just passed). */
    async reminders(): Promise<RemindersView> {
      const { id } = await deps.household();
      const now = today();
      const shift = (days: number) =>
        new Date(Date.parse(`${now}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
      const rows = await deps.repo.reminders(
        id,
        shift(-REMINDER_BEHIND_DAYS),
        shift(REMINDER_AHEAD_DAYS),
      );
      if (rows === null) return { ready: false, items: [] };
      return {
        ready: true,
        items: rows.map((r) => ({ ...r, daysUntil: daysUntil(r.on, now) })),
      };
    },
  };
  return service;
}

export type InsightsService = ReturnType<typeof createInsightsService>;
