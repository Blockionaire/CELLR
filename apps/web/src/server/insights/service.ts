import "server-only";
import {
  checkInsight,
  checkOrigin,
  checkValuation,
  mergeInsight,
  nextValuationAt,
  profileUpgrade,
  profileLanguage,
  reusableInsight,
  shareableInsight,
  daysUntil,
  DomainError,
  REMINDER_AHEAD_DAYS,
  REMINDER_BEHIND_DAYS,
  type BottleExtras,
  type BottleExtrasView,
  type Reservation,
  type RemindersView,
  type VintageDetail,
  type InsightOutput,
  type ProfileLanguage,
  type VintageInsightView,
} from "@cellr/domain";
import type { AiErrorKind, AiUsage, LlmProvider } from "@/server/ai";
import { sentNothing } from "@/server/ai/consent";
import {
  INSIGHT_SCHEMA,
  INSIGHT_SYSTEM,
  insightUserMessage,
  parseInsight,
} from "@/server/ai/prompts/insight";
import {
  parseValuation,
  VALUATION_SCHEMA,
  VALUATION_SYSTEM,
  valuationUserMessage,
} from "@/server/ai/prompts/valuation";
import type { ActiveHousehold } from "@/server/cellar/types";
import type { InsightsRepository } from "./types";

export interface InsightsDeps {
  repo: InsightsRepository;
  household: () => Promise<ActiveHousehold>;
  /** The vintage as this person sees it; throws NOT_FOUND for one they can't. */
  vintage: (vintageId: string) => Promise<VintageDetail>;
  /** The language to write in: the person's own. */
  locale: () => Promise<string>;
  /** Null = no AI configured. */
  llm: LlmProvider | null;
  /** Spends from the insights budget; throws RATE_LIMITED when it is gone. */
  spend: () => Promise<void>;
  /** Spends from the (smaller) budget for looking up prices on the web. */
  spendValuation?: () => Promise<void>;
  now?: () => Date;
  recordUsage: (entry: {
    householdId: string | null;
    task: string;
    status: "ok" | "error" | "timeout" | "invalid_output" | "rate_limited" | "budget_exhausted";
    usage: AiUsage;
  }) => Promise<void>;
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
   * Says a shareable vintage is being researched in this language now; false when another request said so moments
   * ago (its profile is then waited for instead of paying for the same research). Missing or failing = research as
   * before.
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
 * How long a request waits for another request's research of the same vintage before it researches itself: as long
 * as one research call may take (its timeout), checked every two seconds. A request stops waiting at once when the
 * profile is there or when the other request gave its claim back; it never waits for ever.
 */
export const SHARED_WAIT = { everyMs: 2_000, forMs: 60_000 } as const;

/** How long one call to the model may take. With web search it is one attempt; without, there may be one repair. */
export const PAID_CALL_MS = { research: 60_000, plain: 40_000, valuation: 60_000 } as const;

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

const NOT_READY =
  "This needs one more database step before it works. Everything else is fine. See docs/SETUP.md, “Updating the database”.";

export function createInsightsService(deps: InsightsDeps) {
  const today = deps.today ?? (() => new Date().toISOString().slice(0, 10));

  const now = deps.now ?? (() => new Date());

  async function view(householdId: string, currency: string, vintageId: string) {
    const [found, valuations] = await Promise.all([
      deps.repo.getInsight(householdId, vintageId),
      deps.repo.listValuations(householdId, vintageId),
    ]);
    const latest = valuations?.at(-1) ?? null;
    const history = {
      valuationsReady: valuations !== null,
      valuation: latest,
      // One line in one currency: only the values in the latest one's (never mixed, no conversion; money.ts).
      valueHistory: (valuations ?? [])
        .filter((v) => v.currency === latest?.currency)
        .map((v) => ({
          cents: Math.round((v.lowCents + v.highCents) / 2),
          valuedAt: v.valuedAt,
        })),
      nextValuationAt: nextValuationAt(latest?.valuedAt ?? null, now()),
    };
    if (found === null)
      return {
        ready: false,
        insight: null,
        myValueCents: null,
        currency,
        ...history,
      } satisfies VintageInsightView;
    const row = found.row;
    return {
      ready: true,
      insight:
        row?.output && row.model && row.generatedAt
          ? { output: row.output, model: row.model, generatedAt: row.generatedAt }
          : null,
      myValueCents: row?.myValueCents ?? null,
      currency,
      ...history,
    } satisfies VintageInsightView;
  }

  return {
    /** The saved profile and own value for a vintage. */
    async get(vintageId: string): Promise<VintageInsightView> {
      const { id, currency } = await deps.household();
      await deps.vintage(vintageId);
      return view(id, currency, vintageId);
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
    async reuse(vintageId: string): Promise<VintageInsightView> {
      const { id, currency } = await deps.household();
      const detail = await deps.vintage(vintageId);
      const found = await deps.repo.getInsight(id, vintageId);
      // Not switched on (the database step was not taken), or a profile is already there: nothing to look up.
      if (found === null || found.row?.output) return view(id, currency, vintageId);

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
        await deps.repo
          .saveInsight(id, vintageId, {
            output: { ...profile, value: null },
            model: shared.profile.model,
            generatedAt: shared.profile.generatedAt,
            cacheResult: "hit",
          })
          .catch(() => false);
      }
      return view(id, currency, vintageId);
    },

    /**
     * Asks the AI for a profile of the wine, checks it in code, and keeps it. There is no plain fallback for
     * this (it is the AI's knowledge or nothing), so a failure is an error the screen words kindly; nothing
     * is stored and nothing is lost.
     */
    async generate(vintageId: string): Promise<VintageInsightView> {
      const { id, currency } = await deps.household();
      const detail = await deps.vintage(vintageId);
      // A profile is written once. Asking again only fills in what an older kind of profile lacked, or, once,
      // rewrites an older profile that was never sure of itself; a current profile is simply given back,
      // without asking the AI anything (no paid call, no search).
      const row = (await deps.repo.getInsight(id, vintageId))?.row ?? null;
      const stored = row?.output ?? null;
      const upgrade = stored ? profileUpgrade(stored, row!.generatedAt, now()) : "new";
      if (upgrade === "none") return view(id, currency, vintageId);

      // The shared cache, before any budget is spent or model asked: a profile another household already had
      // researched for this very vintage (a canonical wine, so the identity is the same for everyone), in this
      // language, that still meets the bar. A failed or missing lookup only means "not shared": research as before.
      const language = profileLanguage(await deps.locale());
      const wine = { year: detail.year, countryCode: detail.wine.countryCode };
      const shared = await deps.repo.getShared(vintageId, language).catch(() => null);
      const sharedProfile = shared?.profile ? reusableInsight(shared.profile.output, wine) : null;
      if (shared?.profile && sharedProfile) {
        const output =
          stored && upgrade === "fill"
            ? mergeInsight(stored, sharedProfile)
            : { ...sharedProfile, value: stored?.value ?? null };
        const saved = await deps.repo.saveInsight(id, vintageId, {
          output,
          model: shared.profile.model,
          generatedAt: shared.profile.generatedAt,
          cacheResult: "hit",
        });
        if (!saved) throw new DomainError("INTERNAL", NOT_READY);
        return view(id, currency, vintageId);
      }
      const shareable = shared?.eligible === true;

      if (!deps.llm)
        throw new DomainError("AI_UNAVAILABLE", "Wine profiles aren't switched on yet.", {
          retryable: false,
        });
      // Before a claim is taken or anything spent: what already exists (above) needs no consent, a new profile does.
      if (deps.llm.mayUse && !(await deps.llm.mayUse("wine_insight"))) throw consentRequired();

      // Two households asking for the same uncached vintage at the same moment: the first researches, the others
      // wait for that profile instead of paying for the same research. Only for a wine whose profile can be shared.
      // A waiting request goes ahead as soon as the claim is given back (the first one failed, or was refused by
      // its rate limit) or, at the latest, after one research timeout; then it is the one that researches, and the
      // rest keep waiting for it. Whatever happens next, a claim this request took is given back (see `finally`).
      // The token is the proof of holding the claim: only a request with a token gives a claim back. A request that
      // goes ahead WITHOUT one (the claim could not be asked, or its wait ran out) never touches another's claim.
      let token: string | null = null;
      if (shareable && deps.claimShared) {
        // A claim that cannot be asked is never a reason not to research: go ahead, holding nothing.
        const claim = () =>
          deps.claimShared!(vintageId, language).catch(() => ({ mine: true, token: null }));
        let answer = await claim();
        const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
        for (
          let waited = 0;
          !answer.mine && waited < SHARED_WAIT.forMs;
          waited += SHARED_WAIT.everyMs
        ) {
          await sleep(SHARED_WAIT.everyMs);
          const again = await deps.repo.getShared(vintageId, language).catch(() => null);
          const ready = again?.profile ? reusableInsight(again.profile.output, wine) : null;
          if (again?.profile && ready) {
            const saved = await deps.repo.saveInsight(id, vintageId, {
              output:
                stored && upgrade === "fill"
                  ? mergeInsight(stored, ready)
                  : { ...ready, value: stored?.value ?? null },
              model: again.profile.model,
              generatedAt: again.profile.generatedAt,
              cacheResult: "hit",
            });
            if (!saved) throw new DomainError("INTERNAL", NOT_READY);
            return view(id, currency, vintageId);
          }
          answer = await claim();
        }
        token = answer.mine ? answer.token : null;
      }
      try {
        return await research();
      } finally {
        if (token !== null && deps.releaseShared)
          await deps.releaseShared(vintageId, language, token).catch(() => {});
      }

      async function research(): Promise<VintageInsightView> {
        await deps.spend();

        const ask = (research: boolean) =>
          deps.llm!.generateObject({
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
              currency,
              // A wine whose profile may be shared is researched from public facts only: what this household paid
              // is private and must not shape a text other households will read.
              paidCents: shareable ? null : detail.averagePriceCents,
              language: language === "nl" ? "Dutch" : "English",
              research,
            }),
            schemaName: "wine_insight",
            jsonSchema: INSIGHT_SCHEMA,
            parse: parseInsight,
            maxOutputTokens: 1200,
            timeoutMs: research ? PAID_CALL_MS.research : PAID_CALL_MS.plain,
            temperature: 0.2,
            // One bounded research call per profile: it must search (at most twice) before it answers.
            ...(research ? { webSearch: true, maxSearches: 2, requireSearch: true } : {}),
          });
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
        // kept as it is (a failed search never replaces it with another generic text; asking again later may
        // research it). A new profile is written without search instead, once, and marked as not researched so
        // a later explicit ask can still ground it. Out of budget or rate-limited means stop.
        const researched = result.ok && (result.usage.webSearchCalls ?? 0) > 0;
        if (!researched) {
          if (stored) throw new DomainError("AI_UNAVAILABLE", undefined, { retryable: true });
          if (!result.ok && result.kind !== "budget" && result.kind !== "rate_limited") {
            result = await ask(false);
            await record(result);
          }
        }
        if (!result.ok && result.kind === "consent") throw consentRequired();
        if (!result.ok) throw new DomainError("AI_UNAVAILABLE", undefined, { retryable: true });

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
        const saved = await deps.repo.saveInsight(id, vintageId, {
          output,
          model: result.usage.model,
          generatedAt,
          ...(shareable ? { cacheResult: "miss" as const } : {}),
        });
        if (!saved) throw new DomainError("INTERNAL", NOT_READY);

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
        if (deps.fillWine) {
          const known = checkOrigin(result.value, fresh);
          const w = detail.wine;
          const patch = {
            ...(known.countryCode && !w.countryCode ? { countryCode: known.countryCode } : {}),
            ...(known.region && !w.region ? { region: known.region } : {}),
            ...(known.appellation && !w.appellation ? { appellation: known.appellation } : {}),
          };
          if (Object.keys(patch).length > 0) await deps.fillWine(w.id, patch).catch(() => {});
        }
        return view(id, currency, vintageId);
      }
    },

    /**
     * Looks up what one bottle sells for today, on the web, and keeps it with its sources. At most once a month
     * per vintage: prices move slowly, and every lookup costs money. Without a real source nothing is kept.
     */
    async valuate(vintageId: string): Promise<VintageInsightView> {
      const { id, currency } = await deps.household();
      const detail = await deps.vintage(vintageId);
      if (!deps.llm)
        throw new DomainError("AI_UNAVAILABLE", "Looking up prices isn't switched on yet.", {
          retryable: false,
        });
      if (deps.llm.mayUse && !(await deps.llm.mayUse("wine_valuation"))) throw consentRequired();
      const history = await deps.repo.listValuations(id, vintageId);
      if (history === null) throw new DomainError("INTERNAL", NOT_READY);
      const next = nextValuationAt(history.at(-1)?.valuedAt ?? null, now());
      // No sentence of its own: the clients read the wine again, which says from which day it can be (nextValuationAt).
      if (next) throw new DomainError("CONFLICT");
      await (deps.spendValuation ?? deps.spend)();

      const locale = await deps.locale();
      const result = await deps.llm.generateObject({
        task: "wine_valuation",
        model: "chat",
        system: VALUATION_SYSTEM,
        user: valuationUserMessage({
          producer: detail.wine.producer,
          wine: detail.wine.name,
          year: detail.year,
          region: detail.wine.region,
          country: detail.wine.countryCode,
          currency,
          language: locale === "nl" ? "Dutch" : "English",
        }),
        schemaName: "wine_valuation",
        jsonSchema: VALUATION_SCHEMA,
        parse: parseValuation,
        maxOutputTokens: 700,
        timeoutMs: PAID_CALL_MS.valuation,
        temperature: 0,
        webSearch: true,
        maxSearches: 4,
      });
      if (!sentNothing(result))
        await deps
          .recordUsage({
            householdId: id,
            task: "wine_valuation",
            status: result.ok ? "ok" : STATUS[result.kind],
            usage: result.usage,
          })
          .catch(() => {});
      if (!result.ok && result.kind === "consent") throw consentRequired();
      if (!result.ok) throw new DomainError("AI_UNAVAILABLE", undefined, { retryable: true });
      const valuation = checkValuation(result.value, currency, result.consulted ?? [], detail.year);
      if (!valuation)
        throw new DomainError("NOT_FOUND", "No price with a trustworthy source was found.");
      // as with a profile: a lookup that cannot be kept (its database step missing) is said so, not shown as kept
      if (!(await deps.repo.addValuation(id, vintageId, valuation, result.usage.model)))
        throw new DomainError("INTERNAL", NOT_READY);
      return view(id, currency, vintageId);
    },

    /** Your own idea of what a bottle is worth now (null clears it). */
    async saveMyValue(vintageId: string, cents: number | null): Promise<VintageInsightView> {
      const { id, currency } = await deps.household();
      await deps.vintage(vintageId);
      if (!(await deps.repo.saveMyValue(id, vintageId, cents)))
        throw new DomainError("INTERNAL", NOT_READY);
      return view(id, currency, vintageId);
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
}

export type InsightsService = ReturnType<typeof createInsightsService>;
