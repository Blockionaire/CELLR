import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { knownMessage } from "@cellr/domain";
import type { Database } from "@/server/db/database.types";
import { serverCalls } from "@/server/privileged/server-calls";
import { createCellarRepository } from "./repository";
import { createCellarService } from "./service";

/**
 * What a merge would lose, as the screen says it before, next to what that merge then does: on the real Supabase stack,
 * since the count of published reviews filters through two joined tables, which only PostgREST itself can prove. CI runs
 * it after `supabase start` (job "Database · real Supabase stack"):
 *   REAL_STACK=1 pnpm --filter @cellr/web exec vitest run merge-losses.stack
 */
const root = fileURLToPath(new URL("../../../../../", import.meta.url));

describe.skipIf(process.env.REAL_STACK !== "1")("what a merge loses, on the real stack", () => {
  let [api, anon, service] = ["", "", ""];
  beforeAll(() => {
    const status = execSync("supabase status -o env", { cwd: root, encoding: "utf8" });
    const read = (name: string) => new RegExp(`^${name}="?(.*?)"?$`, "m").exec(status)?.[1] ?? "";
    [api, anon, service] = [read("API_URL"), read("ANON_KEY"), read("SERVICE_ROLE_KEY")];
    expect(Boolean(api && anon && service)).toBe(true);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", api);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", anon);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", service);
  });
  afterAll(() => vi.unstubAllEnvs());

  const connect = (key: string, token?: string) =>
    createClient<Database>(api, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      ...(token ? { global: { headers: { Authorization: `Bearer ${token}` } } } : {}),
    });
  const must = <T>({ data, error }: { data: T; error: unknown }): NonNullable<T> => {
    if (error || data === null || data === undefined) throw new Error(JSON.stringify(error));
    return data;
  };
  async function person() {
    const [email, password] = [`${randomUUID()}@example.test`, `Pw-${randomUUID()}`];
    const made = await connect(service).auth.admin.createUser({
      ...{ email, password, email_confirm: true },
    });
    const { data } = await connect(anon).auth.signInWithPassword({ email, password });
    if (!made.data.user || !data.session) throw new Error("no throwaway person");
    const { id } = made.data.user;
    const db = connect(anon, data.session.access_token);
    const repo = createCellarRepository(db, serverCalls(id));
    return { id, db, repo, app: createCellarService(repo, { userId: id }) };
  }

  it("counts the person's own published reviews in the household of the wine, not in the active one", async () => {
    const admin = connect(service);
    const [me, partner, stranger] = [await person(), await person(), await person()];
    const household = async (name: string) =>
      must(await me.db.rpc("create_household", { p_name: name })) as string;
    const [active, other] = [await household("Active"), await household("Other")];
    must(
      await admin
        .from("household_members")
        .insert({ household_id: other, user_id: partner.id, role: "member" })
        .select("user_id"),
    );
    must(
      await admin
        .from("profiles")
        .update({ active_household_id: active })
        .eq("id", me.id)
        .select("id"),
    );
    expect((await me.repo.getActiveHousehold(me.id))?.id).toBe(active);

    const wine = async (owner: string | null, name: string) => {
      const whose = owner
        ? { owner_household_id: owner }
        : { status: "canonical", origin: "user_entered" };
      const producer = must(
        await admin
          .from("producers")
          .insert({
            ...whose,
            name: `Invented ${name} ${randomUUID()}`,
            country_code: "FR",
          } as never)
          .select("id")
          .single(),
      ).id;
      const id = must(
        await admin
          .from("wines")
          .insert({ ...whose, producer_id: producer, name, wine_type: "red" } as never)
          .select("id")
          .single(),
      ).id;
      const vintage = must(
        await admin.from("wine_vintages").insert({ wine_id: id, year: 2015 }).select("id").single(),
      ).id;
      return { id, vintage };
    };
    const extra = await wine(other, "Extra");
    const stays = await wine(other, "Stays");
    const [known, second, third] = [
      await wine(null, "Known"),
      await wine(null, "Second"),
      await wine(null, "Third"),
    ];
    must(
      await admin.from("wine_vintages").update({ abv: 13.5 }).eq("id", extra.vintage).select("id"),
    );
    const review = async (
      user: string,
      householdId: string,
      vintage: string,
      subject: string,
      status: "published" | "hidden" = "published",
    ) => {
      const tasting = must(
        await admin
          .from("tastings")
          .insert({ household_id: householdId, vintage_id: vintage, user_id: user, score: 8 })
          .select("id")
          .single(),
      ).id;
      must(
        await admin
          .from("community_reviews")
          .insert({
            tasting_id: tasting,
            user_id: user,
            subject_wine_id: subject,
            vintage_year: 2015,
            score: 8,
            tasted_on: "2026-01-01",
            status,
          })
          .select("id"),
      );
    };
    await review(me.id, other, extra.vintage, known.id);
    await review(partner.id, other, extra.vintage, known.id);
    // and those that do not count: hidden, of the wine that stays, in the active household, and the partner's
    await review(partner.id, other, extra.vintage, second.id, "hidden");
    await review(me.id, other, stays.vintage, second.id);
    await review(me.id, active, known.vintage, third.id);

    expect(await me.app.mergeLosses(extra.id, stays.id)).toEqual({
      ...{ shared: false, grapes: false, alcohol: false, reviews: 1 },
    });
    expect(await me.app.mergeLosses(extra.id, known.id)).toEqual({
      ...{ shared: true, grapes: false, alcohol: true, reviews: 1 },
    });
    expect((await me.app.mergeLosses(stays.id, extra.id)).reviews).toBe(1);
    // someone who is not in that household learns nothing, not even through the count itself
    must(await stranger.db.rpc("create_household", { p_name: "Elsewhere" }));
    await expect(stranger.app.mergeLosses(extra.id, known.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      serverCalls(stranger.id).publishedReviewsOn(other, extra.id),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // the partner's review would go too, so the merge is refused until it is no longer there
    const refused = await me.repo.mergeWines(extra.id, stays.id).then(
      () => null,
      (error: { code: string; message: string }) => error,
    );
    expect([refused?.code, knownMessage(refused?.message)]).toEqual([
      "CONFLICT",
      "mergeReviewOfOther",
    ]);
    must(
      await admin
        .from("community_reviews")
        .delete()
        .eq("user_id", partner.id)
        .eq("subject_wine_id", known.id)
        .select("id"),
    );
    // and then what was said is what happens
    await me.repo.mergeWines(extra.id, stays.id);
    const { data: left } = await admin
      .from("community_reviews")
      .select("user_id")
      .eq("subject_wine_id", known.id);
    expect(left).toEqual([]);
    const kept = must(await admin.from("wine_vintages").select("abv").eq("id", stays.vintage));
    expect(kept).toEqual([{ abv: 13.5 }]);
  }, 60_000);
});
