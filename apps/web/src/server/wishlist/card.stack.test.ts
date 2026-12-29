import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Database } from "@/server/db/database.types";
import { createVintagePages } from "@/server/cellar/pages";
import { createHouseholdRepository } from "@/server/households/repository";
import { createInsightPages } from "@/server/insights/pages";
import { createPurchaseCheckRepository } from "@/server/purchase-check/repository";
import { createWishlistRepository } from "./repository";
import { createWishlistService } from "./service";

vi.mock("server-only", () => ({}));

/**
 * A wish's full card against the real Supabase stack: through PostgREST, as signed-in people, under row-level
 * security. CI runs it after `supabase start` (job "Database · real Supabase stack"):
 *   REAL_STACK=1 pnpm --filter @cellr/web exec vitest run wishlist/card.stack
 * It makes throwaway people on that throwaway stack, and reads its address and keys from `supabase status`.
 */
const ROOT = fileURLToPath(new URL("../../../../../", import.meta.url));

type Client = ReturnType<typeof createClient<Database>>;
interface Person {
  id: string;
  db: Client;
}

describe.skipIf(process.env.REAL_STACK !== "1")("a wish's card, on the real stack", () => {
  let api = "";
  let anon = "";
  let service = "";

  beforeAll(() => {
    const status = execSync("supabase status -o env", { cwd: ROOT, encoding: "utf8" });
    const read = (name: string) => new RegExp(`^${name}="?(.*?)"?$`, "m").exec(status)?.[1] ?? "";
    [api, anon, service] = [read("API_URL"), read("ANON_KEY"), read("SERVICE_ROLE_KEY")];
    expect(Boolean(api && anon && service)).toBe(true);
  });

  const connect = (key: string, token?: string): Client =>
    createClient<Database>(api, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      ...(token ? { global: { headers: { Authorization: `Bearer ${token}` } } } : {}),
    });
  const must = <T>({ data, error }: { data: T; error: unknown }): NonNullable<T> => {
    if (error || data === null || data === undefined) throw new Error(JSON.stringify(error));
    return data;
  };
  async function person(name: string): Promise<Person> {
    const [email, password] = [`${randomUUID()}@example.test`, `Pw-${randomUUID()}`];
    const made = await connect(service).auth.admin.createUser({
      ...{ email, password, email_confirm: true },
    });
    const { data } = await connect(anon).auth.signInWithPassword({ email, password });
    if (!made.data.user || !data.session) throw new Error("no throwaway person");
    const { id } = made.data.user;
    const db = connect(anon, data.session.access_token);
    must(await db.from("profiles").update({ display_name: name }).eq("id", id).select("id"));
    return { id, db };
  }
  const household = async (p: Person) =>
    must(await p.db.rpc("create_household", { p_name: "Invented" })) as string;

  /** The wishlist as this person, in this household. */
  const listOf = (p: Person, householdId: string) =>
    createWishlistService({
      userId: p.id,
      repo: createWishlistRepository(p.db),
      household: async () => ({ id: householdId, currency: "EUR" }),
      wineExists: async () => true,
      bottlesByWine: async () => new Map(),
      names: (ids) => createHouseholdRepository(p.db).getDisplayNames(ids),
      card: {
        vintages: createVintagePages(p.db),
        insights: createInsightPages(p.db),
        sharedProfiles: (wineId, language) =>
          createPurchaseCheckRepository(p.db).listSharedProfiles(wineId, language),
        bottleArt: async () => new Map(),
        locale: async () => "en",
      },
    });

  it("opens for its own household with the wine's facts and who added it, and for nobody else", async () => {
    const [one, mate, other] = [await person("One"), await person("Mate"), await person("Other")];
    const [mine, theirs] = [await household(one), await household(other)];
    const code = must(await one.db.rpc("create_invite", { p_household: mine })) as string;
    must(await mate.db.rpc("join_household", { p_code: code }));

    // a wine of the shared catalogue, so that the wine itself is there for everyone: only the wish is not
    const shared = { status: "canonical", origin: "user_entered" };
    const admin = connect(service);
    const producer = must(
      await admin
        .from("producers")
        .insert({ ...shared, name: `Maker ${randomUUID()}`, country_code: "ES" } as never)
        .select("id")
        .single(),
    ).id;
    const wine = must(
      await admin
        .from("wines")
        .insert({
          ...shared,
          ...{ producer_id: producer, name: "Reserva", wine_type: "red" },
          ...{ country_code: "ES", appellation: "Invented DOCa" },
        } as never)
        .select("id")
        .single(),
    ).id;
    const vintage = must(
      await admin.from("wine_vintages").insert({ wine_id: wine, year: 2016 }).select("id").single(),
    ).id;
    must(
      await one.db
        .from("bottles")
        .insert({ household_id: mine, vintage_id: vintage } as never)
        .select("id"),
    );
    const wish = await listOf(one, mine).add({
      ...{ wineId: wine, year: 2018, note: "for the summer", maxPriceCents: 2500 },
    });

    const card = await listOf(one, mine).card(wish.id);
    expect(card).toMatchObject({
      wish: { id: wish.id, year: 2018, inCellar: 1, addedBy: { mine: true } },
      wine: { appellation: "Invented DOCa", grapes: [] },
      vintages: [{ vintageId: vintage, year: 2016, count: 1 }],
      ...{ tastings: [], profile: null, image: null, art: null },
    });
    // the housemate sees the same, and who added it
    expect((await listOf(mate, mine).card(wish.id)).wish.addedBy).toEqual({
      mine: false,
      name: "One",
    });

    // another household: neither from its own list, nor by naming the household the wish is in
    const refused = { code: "NOT_FOUND" };
    await expect(listOf(other, theirs).card(wish.id)).rejects.toMatchObject(refused);
    await expect(listOf(other, mine).card(wish.id)).rejects.toMatchObject(refused);
    // a member who is looking at another household of theirs does not open it from there either
    const second = await household(one);
    await expect(listOf(one, second).card(wish.id)).rejects.toMatchObject(refused);
    // ...nor changes or removes it from there; the wish stays as it was
    await expect(listOf(one, second).update(wish.id, { note: "x" })).rejects.toMatchObject(refused);
    await expect(listOf(one, second).remove(wish.id)).rejects.toMatchObject(refused);
    await expect(listOf(other, theirs).remove(wish.id)).rejects.toMatchObject(refused);
    expect((await listOf(one, mine).card(wish.id)).wish.note).toBe("for the summer");
    // and the same wine on the other household's own list shows nothing of the first one's
    const own = await listOf(other, theirs).add({
      ...{ wineId: wine, year: null, note: null, maxPriceCents: null },
    });
    expect(await listOf(other, theirs).card(own.id)).toMatchObject({
      wish: { inCellar: 0 },
      ...{ vintages: [], tastings: [], profile: null, image: null },
    });
  }, 60_000);
});
