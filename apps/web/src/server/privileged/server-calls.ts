import "server-only";
import {
  type AiConsentPurpose,
  DomainError,
  type OtherVintages,
  sourceMarks,
  type ValuationSource,
} from "@cellr/domain";
import type { RequestContext } from "@/server/context";
import type { Database, Json } from "@/server/db/database.types";
import { isMissingTable, mapDbError } from "@/server/db/errors";
import { logError } from "@/server/log";
import { createServiceClient } from "./client";
import { isMissingFunction } from "./db-errors";

type Fns = Database["public"]["Functions"];
type ArgsOf<F extends keyof Fns> = Omit<Fns[F]["Args"], "p_actor">;
type ImageUpdate = Database["public"]["Tables"]["bottle_images"]["Update"];

function writer() {
  const db = createServiceClient();
  if (!db) throw new DomainError("INTERNAL");
  return db;
}

/**
 * The database functions only the server may call (migrations 0078 and 0086), each run AS the verified person: `p_actor` is
 * this request's session subject, never a value from the client, and the function applies that person's own checks
 * (household membership, budgets, the sender's folder). Each returns the query itself, so the repositories keep
 * their own handling of the answer.
 */
export function serverCalls(userId: string) {
  // The actor goes last, so no field of the arguments can ever name someone else.
  const as = <A extends object>(a: A) => ({ ...a, p_actor: userId });
  return {
    catalogSearch: (a: ArgsOf<"catalog_search_as_user">) =>
      writer().rpc("catalog_search_as_user", as(a)),
    catalogVintage: (a: ArgsOf<"catalog_vintage_as_user">) =>
      writer().rpc("catalog_vintage_as_user", as(a)),
    recordCatalogConfirmation: (a: ArgsOf<"catalog_record_confirmation_as_user">) =>
      writer().rpc("catalog_record_confirmation_as_user", as(a)),
    mergeWines: (a: ArgsOf<"merge_wines_as_user">) => writer().rpc("merge_wines_as_user", as(a)),
    /**
     * How many reviews this person published from this household's tastings of a wine: only the number, since a review
     * is readable for the server alone (0052). Someone else's are not counted: a merge that would delete one is refused
     * (0096). The person's membership is checked first. 0 before that database step.
     */
    async publishedReviewsOn(householdId: string, wineId: string): Promise<number> {
      const db = writer();
      await assertMember(db, userId, householdId);
      const { count, error } = await db
        .from("community_reviews")
        .select("id, tastings!inner(household_id, wine_vintages!inner(wine_id))", {
          count: "exact",
          head: true,
        })
        .eq("status", "published")
        .eq("user_id", userId)
        .eq("tastings.household_id", householdId)
        .eq("tastings.wine_vintages.wine_id", wineId);
      if (error && isMissingTable(error)) return 0;
      if (error) throw mapDbError(error);
      // a count that did not come is not "none": the screen then says it could not be checked
      if (count === null) throw new DomainError("INTERNAL");
      return count;
    },
    sendFriendRequest: (a: ArgsOf<"send_friend_request_as_user">) =>
      writer().rpc("send_friend_request_as_user", as(a)),
    // blocking and reporting (0086)
    blockPerson: (a: ArgsOf<"block_person">) => writer().rpc("block_person", as(a)),
    unblockPerson: (a: ArgsOf<"unblock_person">) => writer().rpc("unblock_person", as(a)),
    blockedPeople: () => writer().rpc("blocked_people", as({})),
    submitContentReport: (a: ArgsOf<"submit_content_report">) =>
      writer().rpc("submit_content_report", as(a)),
    recommendWineOnce: (a: ArgsOf<"recommend_wine_once">) =>
      writer().rpc("recommend_wine_once", as(a)),
    submitBottlePhotos: (a: ArgsOf<"submit_bottle_photos_as_user">) =>
      writer().rpc("submit_bottle_photos_as_user", as(a)),
    withdrawBottlePhotos: (a: ArgsOf<"withdraw_bottle_photos_as_user">) =>
      writer().rpc("withdraw_bottle_photos_as_user", as(a)),
  };
}
export type ServerCalls = ReturnType<typeof serverCalls>;

/** A product event, for this request's person. A household it names must be one of theirs (checked as them). */
export async function recordAnalyticsEvent(
  ctx: RequestContext,
  event: { name: string; props: Json; householdId?: string | null | undefined },
) {
  if (event.householdId) {
    const { data, error } = await ctx.db
      .from("household_members")
      .select("user_id")
      .eq("household_id", event.householdId)
      .eq("user_id", ctx.userId)
      .maybeSingle();
    if (error) throw mapDbError(error);
    if (!data) throw new DomainError("FORBIDDEN");
  }
  const { error } = await writer()
    .from("analytics_events")
    .insert({
      user_id: ctx.userId,
      name: event.name,
      ...(event.props !== null ? { props: event.props } : {}),
      ...(event.householdId ? { household_id: event.householdId } : {}),
    });
  if (error) throw mapDbError(error);
}

/** Beta feedback from this request's person. False before its database step (20261028000020). */
export async function addBetaFeedback(
  userId: string,
  input: { category: string; message: string; location: string | null; device: string | null },
) {
  const { error } = await writer()
    .from("beta_feedback")
    .insert({ user_id: userId, ...input });
  if (error && (error.code === "PGRST205" || error.code === "42P01")) return false;
  if (error) throw mapDbError(error);
  return true;
}

/**
 * What the server measured about a scan photo it has just stored (the recognition cache's fingerprint and outcome,
 * the label text's result and timings): written by the server only, on the person's own new photo row. Measuring is
 * never worth failing a scan for: a write that does not go through is logged and left out.
 */
export async function recordImageMeasurements(
  userId: string,
  householdId: string,
  imageId: string,
  values: ImageUpdate,
) {
  if (Object.keys(values).length === 0) return;
  const { error } = await writer()
    .from("bottle_images")
    .update(values)
    .eq("id", imageId)
    .eq("household_id", householdId)
    .eq("created_by", userId);
  if (error) logError("bottle_image_measurements_failed", error, { code: error.code ?? null });
}

/**
 * The person is a member of the household now: a household they have left is not theirs to write for.
 * KNOWN RACE (accepted, follow-up): this check and the write after it are two requests, not one transaction. A
 * person removed from the household in between can still have that one write, already under way, go through. Closing
 * it needs the check and the write in one database function (an RPC).
 */
async function assertMember(db: ReturnType<typeof writer>, userId: string, householdId: string) {
  const { count, error } = await db
    .from("household_members")
    .select("user_id", { count: "exact", head: true })
    .eq("household_id", householdId)
    .eq("user_id", userId);
  if (error) throw mapDbError(error);
  if (!count) throw new DomainError("FORBIDDEN");
}

/** The pages a price came from, as they are stored: these fields and nothing else. */
const storedSources = (sources: readonly ValuationSource[]) =>
  sources.map((s) => ({ name: s.name, url: s.url, ...sourceMarks(s) }));

/**
 * What the AI found about a household's wine, after the server checked it and spent the budget for it: written by the
 * server only (0079), for this request's person, in a household they belong to now (the database also keeps the
 * vintage inside that household or the shared catalogue). Members read it and set their own value; they cannot
 * store a profile or a value history of their own making. False before the database step for it.
 */
export function profileWrites(userId: string) {
  return {
    /**
     * The profile, and whether it came from the shared cache (the server's own measurement, 0078).
     *
     * `over`: `generated_at` of the profile the person saw when they asked, null when there was none. An answer takes a
     * minute, and two wines can be merged meanwhile (0096, 0101); writing over a row waits for the merge and then finds
     * its text. So this writes over what was seen and nothing else: "changed" when something else is there by now.
     */
    async saveProfile(
      householdId: string,
      vintageId: string,
      profile: {
        output: Json;
        model: string;
        generatedAt: string;
        cacheResult?: "hit" | "miss" | undefined;
        over: string | null;
      },
    ): Promise<boolean | "changed"> {
      const db = writer();
      await assertMember(db, userId, householdId);
      const values = {
        output: profile.output,
        model: profile.model,
        generated_at: profile.generatedAt,
        ...(profile.cacheResult
          ? { cache_result: profile.cacheResult, cache_checked_at: new Date().toISOString() }
          : {}),
      };
      // Update the row if it is still as it was seen, else insert it. A row that came meanwhile (the household's own value, or
      // a merge) is looked at once more: without a profile it takes this one.
      for (let attempt = 0; attempt < 2; attempt++) {
        const row = db
          .from("vintage_insights")
          .update(values)
          .eq("household_id", householdId)
          .eq("vintage_id", vintageId);
        const updated = await (
          profile.over === null
            ? row.is("generated_at", null)
            : row.eq("generated_at", profile.over)
        ).select("id");
        if (updated.error && isMissingTable(updated.error)) return false;
        if (updated.error) throw mapDbError(updated.error);
        if (updated.data.length > 0) return true;
        // the one that was seen is gone or another: this answer was about that one
        if (profile.over !== null) return "changed";
        const inserted = await db
          .from("vintage_insights")
          .insert({ household_id: householdId, vintage_id: vintageId, ...values });
        if (!inserted.error) return true;
        if (isMissingTable(inserted.error)) return false;
        if (inserted.error.code !== "23505") throw mapDbError(inserted.error);
      }
      return "changed";
    },

    /**
     * The household's own text of a profile in another language than the one it keeps (0101), in place of an earlier one in
     * that language. False: the database step is not taken.
     */
    async saveProfileText(
      householdId: string,
      vintageId: string,
      text: { language: string; output: NonNullable<Json>; model: string; generatedAt: string },
    ): Promise<boolean> {
      const db = writer();
      await assertMember(db, userId, householdId);
      const { error } = await db.from("vintage_profile_texts").upsert(
        {
          household_id: householdId,
          vintage_id: vintageId,
          language: text.language,
          output: text.output,
          model: text.model,
          generated_at: text.generatedAt,
        },
        { onConflict: "household_id,vintage_id,language" },
      );
      if (error && isMissingTable(error)) return false;
      if (error) throw mapDbError(error);
      return true;
    },

    /** One more entry in a vintage's value history (it is never rewritten). */
    async addValuation(
      householdId: string,
      vintageId: string,
      valuation: {
        lowCents: number;
        highCents: number;
        currency: string;
        basis: string;
        sources: readonly ValuationSource[];
      },
      model: string,
    ): Promise<boolean> {
      const db = writer();
      await assertMember(db, userId, householdId);
      const { error } = await db.from("vintage_valuations").insert({
        household_id: householdId,
        vintage_id: vintageId,
        low_cents: valuation.lowCents,
        high_cents: valuation.highCents,
        currency: valuation.currency,
        basis: valuation.basis,
        sources: storedSources(valuation.sources),
        model,
      });
      if (error && isMissingTable(error)) return false;
      if (error) throw mapDbError(error);
      return true;
    },

    /**
     * A lookup found no price (0090), in place of an earlier time. The database checks the person's membership and the
     * vintage itself, in the same step. False before that database step.
     */
    async recordPriceMiss(
      householdId: string,
      vintageId: string,
      miss: { question: string; otherVintages: OtherVintages | null },
    ): Promise<boolean> {
      const other = miss.otherVintages;
      const { error } = await writer().rpc("record_valuation_miss", {
        p_household_id: householdId,
        p_vintage_id: vintageId,
        p_question: miss.question,
        ...(other ? { p_other_vintages: { ...other, sources: storedSources(other.sources) } } : {}),
        p_actor: userId,
      });
      if (error && isMissingFunction(error)) return false;
      if (error) throw mapDbError(error);
      return true;
    },
  };
}
export type ProfileWrites = ReturnType<typeof profileWrites>;

/** What a consent write did: whether it was kept, and the revision the record is at now (0: none). */
export interface AiConsentWriteResult {
  applied: boolean;
  revision: number;
}

/**
 * A person's consent to send data to the AI provider, per purpose (20270101000082): recorded by the server only, for
 * this request's person, never for anyone else, and only through public.set_ai_consent, which dates it in the
 * database. `give` keeps a consent only while the record is still at the revision the person saw (0: none yet), in
 * the generation they saw it in (a restored backup changes it), so a consent that arrives late or twice cannot undo
 * a withdrawal; `withdraw` is always kept. Null before the database
 * step, so nothing is recorded that could not be kept.
 */
export function aiConsentWrites(userId: string) {
  async function call(
    purpose: AiConsentPurpose,
    version: string | null,
    expectedRevision: number | null,
    generation: string | null,
  ): Promise<AiConsentWriteResult | null> {
    const { data, error } = await writer().rpc("set_ai_consent", {
      p_user_id: userId,
      p_purpose: purpose,
      // a withdrawal names no version, revision or generation (the function ignores the last two then)
      p_version: version as string,
      p_expected_revision: expectedRevision as number,
      p_generation: generation as string,
    });
    if (error && (isMissingTable(error) || error.code === "PGRST202" || error.code === "42883"))
      return null;
    if (error) throw mapDbError(error);
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new DomainError("INTERNAL");
    return { applied: row.applied === true, revision: Number(row.revision) };
  }
  return {
    give: (
      purpose: AiConsentPurpose,
      version: string,
      seenRevision: number,
      seenGeneration: string,
    ) => call(purpose, version, seenRevision, seenGeneration),
    withdraw: (purpose: AiConsentPurpose) => call(purpose, null, null, null),
  };
}
export type AiConsentWrites = ReturnType<typeof aiConsentWrites>;
