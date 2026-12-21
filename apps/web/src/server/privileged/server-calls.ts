import "server-only";
import { DomainError } from "@cellr/domain";
import type { RequestContext } from "@/server/context";
import type { Database, Json } from "@/server/db/database.types";
import { mapDbError } from "@/server/db/errors";
import { logError } from "@/server/log";
import { createServiceClient } from "./client";

type Fns = Database["public"]["Functions"];
type ArgsOf<F extends keyof Fns> = Omit<Fns[F]["Args"], "p_actor">;
type ImageUpdate = Database["public"]["Tables"]["bottle_images"]["Update"];

function writer() {
  const db = createServiceClient();
  if (!db) throw new DomainError("INTERNAL");
  return db;
}

/**
 * The database functions only the server may call (migration 0078), each run AS the verified person: `p_actor` is
 * this request's session subject, never a value from the client, and the function applies that person's own checks
 * (household membership, budgets, the sender's folder). Each returns the query itself, so the repositories keep
 * their own handling of the answer.
 */
export function serverCalls(userId: string) {
  const me = { p_actor: userId };
  return {
    catalogSearch: (a: ArgsOf<"catalog_search_as_user">) =>
      writer().rpc("catalog_search_as_user", { ...me, ...a }),
    catalogVintage: (a: ArgsOf<"catalog_vintage_as_user">) =>
      writer().rpc("catalog_vintage_as_user", { ...me, ...a }),
    recordCatalogConfirmation: (a: ArgsOf<"catalog_record_confirmation_as_user">) =>
      writer().rpc("catalog_record_confirmation_as_user", { ...me, ...a }),
    mergeWines: (a: ArgsOf<"merge_wines_as_user">) =>
      writer().rpc("merge_wines_as_user", { ...me, ...a }),
    sendFriendRequest: (a: ArgsOf<"send_friend_request_as_user">) =>
      writer().rpc("send_friend_request_as_user", { ...me, ...a }),
    submitBottlePhotos: (a: ArgsOf<"submit_bottle_photos_as_user">) =>
      writer().rpc("submit_bottle_photos_as_user", { ...me, ...a }),
    withdrawBottlePhotos: (a: ArgsOf<"withdraw_bottle_photos_as_user">) =>
      writer().rpc("withdraw_bottle_photos_as_user", { ...me, ...a }),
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
 * Whether a household's wine profile came from the shared cache: written by the server only, on the row the person
 * has just saved in their active household (resolved as them). Logged and left out when it does not go through.
 */
export async function recordProfileCache(
  householdId: string,
  vintageId: string,
  cacheResult: "hit" | "miss",
) {
  const { error } = await writer()
    .from("vintage_insights")
    .update({ cache_result: cacheResult, cache_checked_at: new Date().toISOString() })
    .eq("household_id", householdId)
    .eq("vintage_id", vintageId);
  if (error) logError("profile_cache_record_failed", error, { code: error.code ?? null });
}
