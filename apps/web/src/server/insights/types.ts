import "server-only";
import type {
  BottleExtras,
  BottleExtrasView,
  InsightOutput,
  OtherVintages,
  PriceMiss,
  Reminder,
  Valuation,
} from "@cellr/domain";
import type { ProfileText } from "./texts";

export interface InsightRow {
  output: InsightOutput | null;
  model: string | null;
  generatedAt: string | null;
  myValueCents: number | null;
}

/** A lookup that found no price, with the fingerprint of what was asked (server/ai/prompts/valuation.ts). */
export type StoredPriceMiss = PriceMiss & { question: string };

/** Every method returns null when the database step for this feature has not been taken yet. */
export interface InsightsRepository {
  getInsight(householdId: string, vintageId: string): Promise<{ row: InsightRow | null } | null>;
  saveInsight(
    householdId: string,
    vintageId: string,
    insight: {
      output: InsightOutput;
      model: string;
      generatedAt: string;
      /** For measuring the shared cache: reused from it (hit) or researched after looking (miss). */
      cacheResult?: "hit" | "miss";
    },
    /**
     * `generatedAt` of the profile that was there when this one was asked for; null when there was none. It is only written
     * over that one: "changed" when there is another by now (two wines were merged, 0101), and then nothing is written.
     */
    over: string | null,
  ): Promise<boolean | "changed">;
  /** The household's own texts of a vintage in other languages than the one `getInsight` gives (0101). */
  listTexts(householdId: string, vintageId: string): Promise<ProfileText[] | null>;
  /** Keeps one of those, in place of an earlier one in that language. False: the database step is not taken. */
  saveText(householdId: string, vintageId: string, text: ProfileText): Promise<boolean>;
  /**
   * The shared profile of a vintage in a language. `eligible`: the vintage has a shared identity (a canonical
   * wine of a canonical producer). `profile` is as stored, still to be checked. Null = the shared cache is not
   * set up yet.
   */
  getShared(
    vintageId: string,
    language: string,
  ): Promise<{
    eligible: boolean;
    profile: { output: unknown; model: string; generatedAt: string } | null;
  } | null>;
  saveMyValue(householdId: string, vintageId: string, cents: number | null): Promise<boolean>;

  /** The values looked up for a vintage, oldest first; of a very long history the newest (null = not switched on). */
  listValuations(householdId: string, vintageId: string): Promise<Valuation[] | null>;
  addValuation(
    householdId: string,
    vintageId: string,
    valuation: Omit<Valuation, "valuedAt">,
    model: string,
  ): Promise<boolean>;
  /**
   * The latest lookup of a vintage that found no price, whatever was asked. Null: none, or the database step (0090) is
   * not taken. Any other failure throws: without this answer nobody knows whether paying again is needed.
   */
  getPriceMiss(householdId: string, vintageId: string): Promise<StoredPriceMiss | null>;
  /** Keeps that a lookup found no price just now (or, with NO_ANSWER, that it gave no answer), in place of an earlier one. False: the database step is not taken. */
  savePriceMiss(
    householdId: string,
    vintageId: string,
    miss: { question: string; otherVintages: OtherVintages | null },
  ): Promise<boolean>;
  /**
   * Every value looked up in the household, for the value of the cellar over time (null = not switched on), each in
   * the currency it was looked up in. Without those of an unsure bottle size (`sizeUnsure`).
   */
  allValuations(householdId: string): Promise<Array<{
    vintageId: string;
    cents: number;
    valuedAt: string;
    currency: string;
  }> | null>;

  /** The household's own values per vintage (null = not switched on). */
  listOwnValues(householdId: string): Promise<Map<string, number> | null>;

  /**
   * The vintages that need no look-up, for asking for many prices at once (null = not switched on): those with a value
   * (`listValues`), and those whose last look-up found only a price of an unsure bottle size (`sizeUnsure`), with when;
   * and every last look-up without a price, with when and what was asked, or NO_ANSWER (server/ai/prompts/valuation.ts).
   * Null too while 0090 is not taken: many are asked for only where the household's rests are kept.
   */
  listPriced(householdId: string): Promise<{
    valued: string[];
    unsure: Array<{ vintageId: string; valuedAt: string }>;
    missed: Array<{ vintageId: string; lookedUpAt: string; question: string }>;
  } | null>;

  /**
   * What one bottle of each vintage is worth now, where the household or the AI said so (null = not switched on):
   * a looked-up value or the AI's in the currency it was made in, the household's own without one (money.ts). A
   * looked-up value of an unsure bottle size (`sizeUnsure`) is none.
   */
  listValues(
    householdId: string,
  ): Promise<Array<{ vintageId: string; valueCents: number; currency: string | null }> | null>;

  /** The AI's drinking window per vintage, where it was confident enough (null = not switched on). */
  listWindows(
    householdId: string,
  ): Promise<Array<{ vintageId: string; from: number; until: number }> | null>;

  /**
   * What the cellar's own list needs of it, in one read (null = not switched on): `listWindows`, `listValues` and the
   * grapes in each profile.
   */
  listForCellar(householdId: string): Promise<{
    windows: Array<{ vintageId: string; from: number; until: number }>;
    values: Array<{ vintageId: string; valueCents: number; currency: string | null }>;
    grapes: Array<{ vintageId: string; grapes: string[] }>;
  } | null>;

  /** Bottles in the cellar that are kept for an occasion (any day), for "this one is reserved" notes. */
  reservedBottles(householdId: string): Promise<Array<{
    bottleId: string;
    vintageId: string;
    title: string;
    on: string | null;
  }> | null>;

  listExtras(bottleIds: readonly string[]): Promise<BottleExtrasView[] | null>;
  /** All-empty extras remove the row. */
  saveExtras(householdId: string, bottleId: string, extras: BottleExtras): Promise<boolean>;

  /** Bottles still in the cellar that are kept for a day between `from` and `to` (inclusive), soonest first. */
  reminders(
    householdId: string,
    from: string,
    to: string,
  ): Promise<Omit<Reminder, "daysUntil">[] | null>;
}
