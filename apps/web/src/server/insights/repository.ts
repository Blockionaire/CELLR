import "server-only";
import {
  InsightOutputSchema,
  sizeUnsure,
  sourceMarks,
  type OtherVintages,
  type ValuationSource,
  type AcquiredHow,
  type BottleExtras,
  type BottleExtrasView,
  type InsightOutput,
  type Valuation,
} from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import type { Json } from "@/server/db/database.types";
import { isMissingTable, mapDbError } from "@/server/db/errors";
import { allRows } from "@/server/db/paging";
import type { ProfileWrites } from "@/server/privileged/server-calls";
import { PROFILE_TEXT_COLUMNS, toProfileTexts } from "./texts";
import type { InsightRow, InsightsRepository, StoredPriceMiss } from "./types";

/** The value history of one vintage goes back this far: twenty years of a lookup every month. */
export const MAX_VALUATIONS = 240;

const isEmpty = (e: BottleExtras) =>
  e.acquiredHow === null &&
  e.giftFrom === null &&
  e.occasionTitle === null &&
  e.occasionOn === null;

/** Sources as stored (a JSON list), read defensively: only well-formed https pages. */
function readSources(value: unknown): ValuationSource[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((s: unknown) => {
    const o = s as Partial<Record<keyof ValuationSource, unknown>> | null;
    return typeof o?.name === "string" && typeof o.url === "string" && o.url.startsWith("https://")
      ? [{ name: o.name, url: o.url, ...sourceMarks(o) }]
      : [];
  });
}

// ---- What a wine's page reads of it: one wine at a time here, many at once in ./pages.ts ----------------
export const INSIGHT_COLUMNS = "output, model, generated_at, my_value_cents";
export const VALUATION_COLUMNS = "low_cents, high_cents, currency, basis, sources, valued_at";
export const PRICE_MISS_COLUMNS = "question, looked_up_at, other_vintages";
export const EXTRAS_COLUMNS = "bottle_id, acquired_how, gift_from, occasion_title, occasion_on";

export function toInsightRow(r: {
  output: unknown;
  model: string | null;
  generated_at: string | null;
  my_value_cents: number | null;
}): InsightRow {
  // What is stored was checked on the way in; check again on the way out, so a bad row can never reach a screen.
  const parsed = InsightOutputSchema.safeParse(r.output);
  return {
    output: parsed.success ? parsed.data : null,
    model: r.model,
    generatedAt: r.generated_at,
    myValueCents: r.my_value_cents,
  };
}

export const toValuation = (r: {
  low_cents: number;
  high_cents: number;
  currency: string;
  basis: string;
  sources: unknown;
  valued_at: string;
}): Valuation => ({
  lowCents: r.low_cents,
  highCents: r.high_cents,
  currency: r.currency,
  basis: r.basis,
  sources: readSources(r.sources),
  valuedAt: r.valued_at,
});

export const toPriceMiss = (r: {
  question: string;
  looked_up_at: string;
  other_vintages: unknown;
}): StoredPriceMiss => ({
  question: r.question,
  lookedUpAt: r.looked_up_at,
  otherVintages: readOtherVintages(r.other_vintages),
});

export const toExtras = (r: {
  bottle_id: string;
  acquired_how: string | null;
  gift_from: string | null;
  occasion_title: string | null;
  occasion_on: string | null;
}): BottleExtrasView => ({
  bottleId: r.bottle_id,
  acquiredHow: r.acquired_how as AcquiredHow | null,
  giftFrom: r.gift_from,
  occasionTitle: r.occasion_title,
  occasionOn: r.occasion_on,
});

/** The AI's drinking window. A guess the AI itself is unsure about is worse than the style table: none then. */
export function windowOf(output: InsightOutput | null): { from: number; until: number } | null {
  const w = output?.drinkWindow;
  return w && output.confidence !== "low" ? { from: w.from, until: w.until } : null;
}

/** What other vintages cost, as stored; anything that is not whole, or has no page, is left out. */
function readOtherVintages(value: unknown): OtherVintages | null {
  const o = value as Partial<Record<keyof OtherVintages, unknown>> | null;
  const whole = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;
  const sources = readSources(o?.sources);
  return o &&
    whole(o.cents) &&
    whole(o.fromYear) &&
    whole(o.toYear) &&
    typeof o.currency === "string" &&
    sources.length > 0
    ? {
        cents: o.cents,
        currency: o.currency,
        fromYear: o.fromYear,
        toYear: o.toYear,
        sources,
      }
    : null;
}

/**
 * Reads as the person. The household's own value is set as the person; a wine profile and a valuation are written by
 * the server (`writes`, 0079), which only a request of a signed-in person has (a job that only reads has none).
 */
export function createInsightsRepository(db: Db, writes?: ProfileWrites): InsightsRepository {
  const server = () => {
    if (!writes) throw new Error("profile writes need a signed-in person");
    return writes;
  };
  /**
   * Update the row if there is one, else insert it. (A one-statement upsert would also "update" the key
   * columns, which clients are deliberately not allowed to change.)
   */
  async function saveMyValueRow(
    householdId: string,
    vintageId: string,
    values: { my_value_cents: number | null },
  ): Promise<boolean> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const updated = await db
        .from("vintage_insights")
        .update(values)
        .eq("household_id", householdId)
        .eq("vintage_id", vintageId)
        .select("id");
      if (updated.error && isMissingTable(updated.error)) return false;
      if (updated.error) throw mapDbError(updated.error);
      if (updated.data.length > 0) return true;
      const inserted = await db
        .from("vintage_insights")
        .insert({ household_id: householdId, vintage_id: vintageId, ...values });
      if (!inserted.error) return true;
      if (isMissingTable(inserted.error)) return false;
      // Someone saved the same row a moment ago: go round again and update theirs.
      if (inserted.error.code !== "23505") throw mapDbError(inserted.error);
    }
    throw new Error("could not save the insight");
  }

  /** Every looked-up value, oldest first; `unsure`: it may be another bottle size's, and no total may count it. */
  async function lookedUp(householdId: string) {
    const { data, error } = await allRows((a, b) =>
      db
        .from("vintage_valuations")
        .select("id, vintage_id, low_cents, high_cents, valued_at, currency, sources")
        .eq("household_id", householdId)
        .order("id")
        .range(a, b),
    );
    if (error && isMissingTable(error)) return null;
    if (error) throw mapDbError(error);
    return data
      .map((r) => ({
        vintageId: r.vintage_id,
        cents: Math.round((r.low_cents + r.high_cents) / 2),
        valuedAt: r.valued_at,
        currency: r.currency,
        unsure: sizeUnsure(readSources(r.sources)),
      }))
      .sort((x, y) => x.valuedAt.localeCompare(y.valuedAt));
  }

  /** Every last look-up without a price; null while its database step (0090) is not taken. */
  async function misses(householdId: string) {
    const { data, error } = await allRows((a, b) =>
      db
        .from("valuation_misses")
        .select("vintage_id, looked_up_at, question")
        .eq("household_id", householdId)
        .order("vintage_id")
        .range(a, b),
    );
    if (error && isMissingTable(error)) return null;
    if (error) throw mapDbError(error);
    return data.map((r) => ({
      vintageId: r.vintage_id,
      lookedUpAt: r.looked_up_at,
      question: r.question,
    }));
  }

  /** What is kept about every vintage: the AI's profile, checked again on the way out, and the household's own value. */
  async function profiles(householdId: string) {
    const { data, error } = await allRows((a, b) =>
      db
        .from("vintage_insights")
        .select("vintage_id, my_value_cents, output")
        .eq("household_id", householdId)
        .order("vintage_id")
        .range(a, b),
    );
    if (error && isMissingTable(error)) return null;
    if (error) throw mapDbError(error);
    return data.map((r) => {
      const parsed = InsightOutputSchema.safeParse(r.output);
      return {
        vintageId: r.vintage_id,
        ownCents: r.my_value_cents,
        output: parsed.success ? parsed.data : null,
      };
    });
  }
  type Profile = NonNullable<Awaited<ReturnType<typeof profiles>>>[number];
  type LookedUp = NonNullable<Awaited<ReturnType<typeof lookedUp>>>[number];

  /** The latest looked-up value per vintage (when value history is switched on), or the household's own, or the AI's. */
  function valuesOf(rows: readonly Profile[], history: readonly LookedUp[]) {
    // Each with the currency it was made in; the household's own value has none (it is the household's).
    const out = new Map<string, { cents: number; currency: string | null }>();
    // Looked up, but of an unsure bottle size: no value here, also not the older guess in the profile.
    const unsure = new Set<string>();
    for (const v of history)
      if (v.unsure) unsure.add(v.vintageId);
      else out.set(v.vintageId, { cents: v.cents, currency: v.currency });
    for (const r of rows) {
      if (r.ownCents !== null) {
        out.set(r.vintageId, { cents: r.ownCents, currency: null });
        continue;
      }
      if (out.has(r.vintageId) || unsure.has(r.vintageId)) continue;
      const value = r.output?.value;
      if (value)
        out.set(r.vintageId, {
          cents: Math.round((value.lowCents + value.highCents) / 2),
          currency: value.currency,
        });
    }
    return [...out].map(([vintageId, v]) => ({
      vintageId,
      valueCents: v.cents,
      currency: v.currency,
    }));
  }

  /** The AI's drinking windows, where there is one to go by. */
  const windowsOf = (rows: readonly Profile[]) =>
    rows.flatMap(({ vintageId, output }) => {
      const w = windowOf(output);
      return w ? [{ vintageId, ...w }] : [];
    });

  return {
    async getInsight(householdId, vintageId) {
      const { data, error } = await db
        .from("vintage_insights")
        .select(INSIGHT_COLUMNS)
        .eq("household_id", householdId)
        .eq("vintage_id", vintageId)
        .maybeSingle();
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      return { row: data ? toInsightRow(data) : null };
    },

    // checked by the service before it gets here; written by the server, with whether it came from the shared cache
    saveInsight: (householdId, vintageId, insight, over) =>
      server().saveProfile(householdId, vintageId, {
        output: insight.output as Json,
        model: insight.model,
        generatedAt: insight.generatedAt,
        cacheResult: insight.cacheResult,
        over,
      }),

    async listTexts(householdId, vintageId) {
      const { data, error } = await db
        .from("vintage_profile_texts")
        .select(PROFILE_TEXT_COLUMNS)
        .eq("household_id", householdId)
        .eq("vintage_id", vintageId);
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      return toProfileTexts(data);
    },

    saveText: (householdId, vintageId, text) =>
      server().saveProfileText(householdId, vintageId, {
        language: text.language,
        output: text.output as NonNullable<Json>,
        model: text.model,
        generatedAt: text.generatedAt,
      }),

    async getShared(vintageId, language) {
      const { data, error } = await db.rpc("shared_wine_profile", {
        p_vintage_id: vintageId,
        p_language: language,
      });
      // Before 20261030000022 the function does not exist: the shared cache is simply not there.
      if (error && (error.code === "PGRST202" || error.code === "42883")) return null;
      if (error) throw mapDbError(error);
      const [row] = data ?? [];
      if (!row) return { eligible: false, profile: null };
      return {
        eligible: row.eligible === true,
        profile:
          row.output && row.model && row.generated_at
            ? { output: row.output, model: row.model, generatedAt: row.generated_at }
            : null,
      };
    },

    saveMyValue: (householdId, vintageId, cents) =>
      saveMyValueRow(householdId, vintageId, { my_value_cents: cents }),

    async listValuations(householdId, vintageId) {
      const { data, error } = await db
        .from("vintage_valuations")
        .select(VALUATION_COLUMNS)
        .eq("household_id", householdId)
        .eq("vintage_id", vintageId)
        // The newest ones are taken, then turned round: the last value decides what is shown and whether another may be
        // looked up (and paid for), so it must never be the one that is cut off.
        .order("valued_at", { ascending: false })
        .order("id")
        .limit(MAX_VALUATIONS);
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      return data.reverse().map(toValuation);
    },

    addValuation: (householdId, vintageId, v, model) =>
      server().addValuation(householdId, vintageId, v, model),

    // A table of its own: what other vintages cost never comes near a value, a total or the history.
    async getPriceMiss(householdId, vintageId) {
      const { data, error } = await db
        .from("valuation_misses")
        .select(PRICE_MISS_COLUMNS)
        .eq("household_id", householdId)
        .eq("vintage_id", vintageId)
        .maybeSingle();
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      return data && toPriceMiss(data);
    },

    savePriceMiss: (householdId, vintageId, miss) =>
      server().recordPriceMiss(householdId, vintageId, miss),

    async allValuations(householdId) {
      const values = await lookedUp(householdId);
      return values?.flatMap(({ unsure, ...value }) => (unsure ? [] : [value])) ?? null;
    },

    async listOwnValues(householdId) {
      const { data, error } = await allRows((a, b) =>
        db
          .from("vintage_insights")
          .select("vintage_id, my_value_cents")
          .eq("household_id", householdId)
          .not("my_value_cents", "is", null)
          .order("vintage_id")
          .range(a, b),
      );
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      return new Map(data.map((r) => [r.vintage_id, r.my_value_cents!]));
    },

    async listPriced(householdId) {
      const [rows, history, missed] = await Promise.all([
        profiles(householdId),
        lookedUp(householdId),
        misses(householdId),
      ]);
      // Without the household's rests (0090) another member would pay again for what was just looked up.
      if (!rows || !history || !missed) return null;
      return {
        missed,
        valued: valuesOf(rows, history).map((v) => v.vintageId),
        // oldest first, so the last one of a vintage is the one that stays
        unsure: [
          ...new Map(history.filter((v) => v.unsure).map((v) => [v.vintageId, v.valuedAt])),
        ].map(([vintageId, valuedAt]) => ({ vintageId, valuedAt })),
      };
    },

    async listValues(householdId) {
      const rows = await profiles(householdId);
      return rows && valuesOf(rows, (await lookedUp(householdId)) ?? []);
    },

    async listWindows(householdId) {
      const rows = await profiles(householdId);
      return rows && windowsOf(rows);
    },

    async listForCellar(householdId) {
      const [rows, history] = await Promise.all([profiles(householdId), lookedUp(householdId)]);
      return (
        rows && {
          windows: windowsOf(rows),
          values: valuesOf(rows, history ?? []),
          grapes: rows.flatMap(({ vintageId, output }) =>
            output && output.grapes.length > 0 ? [{ vintageId, grapes: output.grapes }] : [],
          ),
        }
      );
    },

    async reservedBottles(householdId) {
      const { data, error } = await allRows((a, b) =>
        db
          .from("bottle_extras")
          .select("bottle_id, occasion_title, occasion_on, bottles!inner(status, vintage_id)")
          .eq("household_id", householdId)
          .eq("bottles.status", "in_cellar")
          .not("occasion_title", "is", null)
          .order("bottle_id")
          .range(a, b),
      );
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      return data.flatMap((r) =>
        r.occasion_title
          ? [
              {
                bottleId: r.bottle_id,
                vintageId: r.bottles.vintage_id,
                title: r.occasion_title,
                on: r.occasion_on,
              },
            ]
          : [],
      );
    },

    async listExtras(bottleIds) {
      if (bottleIds.length === 0) return [];
      const { data, error } = await db
        .from("bottle_extras")
        .select(EXTRAS_COLUMNS)
        .in("bottle_id", [...bottleIds])
        .order("bottle_id");
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      return data.map(toExtras);
    },

    async saveExtras(householdId, bottleId, extras) {
      if (isEmpty(extras)) {
        const { error } = await db.from("bottle_extras").delete().eq("bottle_id", bottleId);
        if (error && isMissingTable(error)) return false;
        if (error) throw mapDbError(error);
        return true;
      }
      const values = {
        acquired_how: extras.acquiredHow,
        gift_from: extras.giftFrom,
        occasion_title: extras.occasionTitle,
        occasion_on: extras.occasionOn,
      };
      for (let attempt = 0; attempt < 2; attempt++) {
        const updated = await db
          .from("bottle_extras")
          .update(values)
          .eq("bottle_id", bottleId)
          .select("bottle_id");
        if (updated.error && isMissingTable(updated.error)) return false;
        if (updated.error) throw mapDbError(updated.error);
        if (updated.data.length > 0) return true;
        const inserted = await db
          .from("bottle_extras")
          .insert({ bottle_id: bottleId, household_id: householdId, ...values });
        if (!inserted.error) return true;
        if (isMissingTable(inserted.error)) return false;
        if (inserted.error.code !== "23505") throw mapDbError(inserted.error);
      }
      throw new Error("could not save the bottle's details");
    },

    async reminders(householdId, from, to) {
      const { data, error } = await allRows((a, b) =>
        db
          .from("bottle_extras")
          .select(
            "bottle_id, occasion_title, occasion_on, bottles!inner(status, vintage_id, wine_vintages!inner(year, wines!inner(name, producers!inner(name))))",
          )
          .eq("household_id", householdId)
          .eq("bottles.status", "in_cellar")
          .gte("occasion_on", from)
          .lte("occasion_on", to)
          .order("occasion_on")
          .order("bottle_id")
          .range(a, b),
      );
      if (error && isMissingTable(error)) return null;
      if (error) throw mapDbError(error);
      return data.flatMap((r) =>
        r.occasion_title && r.occasion_on
          ? [
              {
                bottleId: r.bottle_id,
                vintageId: r.bottles.vintage_id,
                producer: r.bottles.wine_vintages.wines.producers.name,
                wineName: r.bottles.wine_vintages.wines.name,
                year: r.bottles.wine_vintages.year,
                title: r.occasion_title,
                on: r.occasion_on,
              },
            ]
          : [],
      );
    },
  };
}
