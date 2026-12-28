import { execFileSync, execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  ImportRequestSchema,
  parseWijnkelderBackup,
  planWijnkelderImport,
  slimWijnkelderBackup,
  type ImportPlan,
} from "@cellr/domain";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Database } from "@/server/db/database.types";
import { serverCalls } from "@/server/privileged/server-calls";
import { findCatalogue } from "./import-run";
import { createCellarRepository } from "./repository";
import { createImportOnce } from "./import-once";
import { NEW_YEARS } from "./import-years";
import { createCellarService } from "./service";
import type { CellarRepository, FoundWine } from "./types";

/**
 * Looking up and making in groups against the real Supabase stack, next to doing it one by one: through PostgREST, as
 * signed-in people, under row-level security. CI runs it after `supabase start` (job "Database · real Supabase stack"):
 *   REAL_STACK=1 pnpm --filter @cellr/web exec vitest run catalogue-groups.stack
 * It makes throwaway people on that throwaway stack, and reads its address and keys from `supabase status`.
 */
const root = (path: string) => fileURLToPath(new URL(`../../../../../${path}`, import.meta.url));
const MINUTES = 60_000;

type Fetch = typeof fetch;
interface Person {
  id: string;
  db: ReturnType<typeof createClient<Database>>;
  repo: CellarRepository;
  /** Every request goes through this: to count them, or to let something happen just before one. */
  through: { fetch: Fetch; count: number };
}

describe.skipIf(process.env.REAL_STACK !== "1")("in groups, on the real stack", () => {
  let api = "";
  let anon = "";
  let service = "";
  const tag = randomUUID().slice(0, 8);

  beforeAll(() => {
    const status = execSync("supabase status -o env", { cwd: root(""), encoding: "utf8" });
    const read = (name: string) => new RegExp(`^${name}="?(.*?)"?$`, "m").exec(status)?.[1] ?? "";
    [api, anon, service] = [read("API_URL"), read("ANON_KEY"), read("SERVICE_ROLE_KEY")];
    expect(Boolean(api && anon && service)).toBe(true);
    // The server's own steps, as the app has them.
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", api);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", anon);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", service);
  });
  afterAll(() => vi.unstubAllEnvs());

  const connect = (key: string, through?: Person["through"], token?: string) =>
    createClient<Database>(api, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
        ...(through ? { fetch: (...args) => ((through.count += 1), through.fetch(...args)) } : {}),
      },
    });
  const must = <T>({ data, error }: { data: T; error: unknown }): NonNullable<T> => {
    if (error || data === null || data === undefined) throw new Error(JSON.stringify(error));
    return data;
  };

  async function person(): Promise<Person> {
    const [email, password] = [`${randomUUID()}@example.test`, `Pw-${randomUUID()}`];
    const made = await connect(service).auth.admin.createUser({
      ...{ email, password, email_confirm: true },
    });
    const { data } = await connect(anon).auth.signInWithPassword({ email, password });
    if (!made.data.user || !data.session) throw new Error("no throwaway person");
    const through = { fetch, count: 0 };
    const db = connect(anon, through, data.session.access_token);
    const { id } = made.data.user;
    return { id, db, repo: createCellarRepository(db, serverCalls(id)), through };
  }
  const household = async (p: Person) =>
    must(await p.db.rpc("create_household", { p_name: "Invented" })) as string;

  /** The way it was: every producer, wine and vintage by itself, here one after the other. */
  const oneByOne = (repo: CellarRepository): CellarRepository => ({
    ...repo,
    async findOrCreateProducers(hid, wanted) {
      const ids: string[] = [];
      for (const w of wanted) ids.push(await repo.findOrCreateProducer(hid, w.name, w.countryCode));
      return ids;
    },
    async findOrCreateWines(hid, wanted, own) {
      const found: FoundWine[] = [];
      for (const w of wanted) {
        const { id, catalog } = await repo.findOrCreateWine(hid, w.producerId, w.input, own);
        found.push({ id, catalog: catalog === true });
      }
      return found;
    },
    async findOrCreateVintages(wanted) {
      const ids: string[] = [];
      for (const w of wanted) ids.push(await repo.findOrCreateVintage(w.wineId, w.year));
      return ids;
    },
  });

  const planOf = (file: string): ImportPlan => {
    const parsed = parseWijnkelderBackup(file);
    if (!parsed.ok) throw new Error(parsed.error);
    return planWijnkelderImport(slimWijnkelderBackup(parsed.backup), {
      ...{ currency: "EUR", language: "en" },
    });
  };
  const inventedFile = (...options: string[]) =>
    execFileSync(process.execPath, [root("scripts/invented-wijnkelder-backup.mjs"), ...options], {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
  const invented = (...options: string[]) => planOf(inventedFile(...options));
  /** A plan of these wines: [producer, name, colour, country, year]. */
  type Line = [string, string, string, string, number | null];
  const fileOf = (lines: Line[]) =>
    JSON.stringify({
      ...{ app: "wijnkelder", versie: 1, historie: [], notities: [], wenslijst: [] },
      flessen: lines.map(([producent, naam, kleur, land, jaargang], i) => ({
        ...{ id: `w${i}`, producent, naam, kleur, land, jaargang, aantal: 1, regio: "Nowhere" },
      })),
    });
  const planOfLines = (lines: Line[]) => planOf(fileOf(lines));

  /** What the shared catalogue has: put there with the service role, as its import does. */
  const shared = { status: "canonical", origin: "user_entered" } as const;
  const sharedProducer = async (name: string, country_code: string) =>
    must(
      await connect(service)
        .from("producers")
        .insert({ ...shared, name, country_code } as never)
        .select("id")
        .single(),
    ).id;
  async function sharedWines(producer_id: string, names: string[], years: number[] = []) {
    const db = connect(service);
    const rows = names.map((name) => ({ ...shared, producer_id, name, wine_type: "red" }));
    const made = must(
      await db
        .from("wines")
        .insert(rows as never)
        .select("id, name"),
    );
    const ids = names.map((name) => made.find((w) => w.name === name)!.id);
    const listed = ids.flatMap((wine_id) => years.map((year) => ({ wine_id, year })));
    if (listed.length) must(await db.from("wine_vintages").insert(listed).select("id"));
    return ids;
  }
  /** The years the catalogue lists of a wine, as anyone may read them. */
  const yearsOf = async (p: Person, wine: string) =>
    must(await p.db.from("wine_vintages").select("year").eq("wine_id", wine))
      .map((v) => v.year ?? 0)
      .sort();

  /** All a household has of its own, by what it says and not by its ids. */
  async function has(p: Person, hid: string) {
    const all = async <T>(
      page: (from: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
    ) => {
      const rows: T[] = [];
      for (let from = 0; ; from += 1000) {
        const part = must(await page(from));
        rows.push(...part);
        if (part.length < 1000) return rows;
      }
    };
    const producers = await all((from) =>
      p.db
        .from("producers")
        .select("name, normalized_name, country_code, status, origin, created_by")
        .eq("owner_household_id", hid)
        .order("id")
        .range(from, from + 999),
    );
    const wines = await all((from) =>
      p.db
        .from("wines")
        .select(
          "id, name, normalized_name, wine_type, country_code, region, appellation, status, origin, created_by, producers(name, country_code, status), wine_vintages(year)",
        )
        .eq("owner_household_id", hid)
        .order("id")
        .range(from, from + 999),
    );
    const said = (rows: object[]) =>
      rows
        .map(({ created_by, ...row }: { created_by?: string | null }) =>
          JSON.stringify({ ...row, byThem: created_by === p.id }),
        )
        .sort();
    return {
      producers: said(producers),
      wines: said(
        wines.map(({ id: _, wine_vintages, ...w }) => ({
          ...w,
          years: wine_vintages.map((v) => v.year ?? 0).sort(),
        })),
      ),
    };
  }
  /** Which of a plan's lines ended up as the same wine or vintage: ids as the number of the first that has them. */
  const sameness = (ids: ReadonlyMap<string, string>) => {
    const list = [...ids.values()];
    return [...ids.keys()].map((key, i) => [key, list.indexOf(list[i]!)]);
  };

  /** One plan both ways, in a household each: the same found, the same made. */
  async function bothWays(plan: ImportPlan) {
    const [before, now] = [await person(), await person()];
    const [hidBefore, hidNow] = [await household(before), await household(now)];
    const timed = async (p: Person, work: () => ReturnType<typeof findCatalogue>) => {
      const [from, count] = [Date.now(), p.through.count];
      return { ids: await work(), ms: Date.now() - from, requests: p.through.count - count };
    };
    const old = await timed(before, () => findCatalogue(oneByOne(before.repo), hidBefore, plan));
    const groups = await timed(now, () => findCatalogue(now.repo, hidNow, plan));
    expect(sameness(groups.ids.wineIds)).toEqual(sameness(old.ids.wineIds));
    expect(sameness(groups.ids.vintageIds)).toEqual(sameness(old.ids.vintageIds));
    expect(await has(now, hidNow)).toEqual(await has(before, hidBefore));

    // A next try, in one household: each way finds what the other found, and makes nothing more. (Not always what the
    // first try found: a producer without a country is the catalogue's at first, and their own of another country once
    // the same file has made that one. The rule is the same for both ways, and not changed here.)
    const next = await findCatalogue(now.repo, hidNow, plan);
    const madeNow = await has(now, hidNow);
    expect(await findCatalogue(oneByOne(now.repo), hidNow, plan)).toEqual(next);
    expect(await has(now, hidNow)).toEqual(madeNow);
    const nextBefore = await findCatalogue(oneByOne(before.repo), hidBefore, plan);
    const madeBefore = await has(before, hidBefore);
    expect(await findCatalogue(before.repo, hidBefore, plan)).toEqual(nextBefore);
    expect(await has(before, hidBefore)).toEqual(madeBefore);
    return { old, groups, next, now };
  }
  const say = (what: string, t: { ms: number; requests: number }) =>
    console.log(`INFO  ${what}: ${t.requests} requests in ${t.ms} ms`);

  it("the invented file becomes the same as one by one", { timeout: 5 * MINUTES }, async () => {
    const plan = invented();
    expect(plan.wines).toHaveLength(500);
    const { old, groups, next } = await bothWays(plan);
    expect(next).toEqual(groups.ids);
    say("500 wines, one by one and one after the other", old);
    say("500 wines, in groups", groups);
    expect(groups.requests).toBeLessThan(80);
  });

  it("so do names that are hard to look up", { timeout: 5 * MINUTES }, async () => {
    // The shared catalogue has one producer in France, with one wine of 2015, and one producer in two countries.
    const known = await sharedProducer(`Château Connu ${tag}`, "FR");
    await sharedProducer(`Two Countries ${tag}`, "FR");
    await sharedProducer(`Two Countries ${tag}`, "ES");
    const [wine] = await sharedWines(known, ["Grand Vin"], [2015]);
    const lines: Line[] = [
      [`Chateau  connu ${tag}`, "GRAND VIN", "rood", "Frankrijk", 2015], // the catalogue's, spelled otherwise
      [`Château Connu ${tag}`, "Grand vin", "wit", "Frankrijk", 2015], // another colour: their own
      [`Château Connu ${tag}`, "Second Vin", "rood", "", 2016], // no country, and only one in the catalogue
      [`Château Connu ${tag}`, "Vino", "rood", "Spanje", 2016], // another country: another producer
      [`Two Countries ${tag}`, "Either", "rood", "", null], // which of the two is not said
      [`Two Countries ${tag}`, "Spanish", "rood", "Spanje", null],
      ["Marqués de Riscal", "Reserva", "rood", "Spanje", 2018],
      ["MARQUES DE RISCAL", "Réserva!", "rood", "Spanje", 2019],
      ["Marques-de-Riscal", "reserva", "wit", "Spanje", 2018],
      ["No Country First", "A", "rood", "", 2001],
      ["No Country First", "B", "rood", "Frankrijk", 2001],
      ["Country First", "A", "rood", "Frankrijk", 2001],
      ["Country First", "B", "rood", "", 2001],
      ["Country First", "C", "rood", "Italië", 2001],
      ["Weingut Straße", "Spätlese Ærø Øl", "wit", "Duitsland", 2020],
      ["Weingut Strasse", "Spatlese aero ol", "wit", "Duitsland", 2021],
      ['Quote " and, (comma) \\ back', 'It\'s "a.b,c" (d) {e} * % _', "rood", "", 2010],
      ["null", "null", "rood", "", 2010],
      ["1", "2", "rood", "", 2010],
      ["¡!", "…", "rood", "", 2010], // nothing left of these once the signs are gone
      ["¿?", "N° 5", "rood", "", 2010],
      ["Maison & Fils", "—", "rood", "", null],
      ["🍷", "🍇 Grape", "rood", "", null],
      ["", "Without a producer", "rosé", "", null],
      // Long, and nine characters in an address for each of their own: a group of fifty would not fit.
      ...Array.from({ length: 60 }, (_, i): Line => [
        `${"Поместье ".repeat(12)}${i % 45}`,
        `${"Красное вино ".repeat(11)}${i}`,
        ...(["rood", "", 2000 + (i % 3)] as const),
      ]),
      ...Array.from({ length: 60 }, (_, i): Line => [
        `${"葡萄酒庄".repeat(28)} ${i % 45}`,
        `${"珍藏干红".repeat(38)} ${i}`,
        ...(["rood", "", null] as const),
      ]),
    ];
    const { groups, now } = await bothWays(planOfLines(lines));
    expect([...groups.ids.wineIds.values()]).toContain(wine); // the catalogue's own was found
    say(`${lines.length} hard names, in groups`, groups);

    // The planner makes one of doubles before they get here; the same list with doubles in it gives them one id.
    const hid = await household(now);
    const twice = await now.repo.findOrCreateProducers(hid, [
      { name: "Été", countryCode: "FR" },
      { name: "ete", countryCode: "FR" },
      { name: "ETE!", countryCode: null },
    ]);
    expect(new Set(twice).size).toBe(1);
    const input = { producer: "Été", name: "Été", type: "red" as const };
    const wines = await now.repo.findOrCreateWines(hid, [
      { producerId: twice[0]!, input },
      { producerId: twice[0]!, input: { ...input, name: "ete" } },
    ]);
    expect(wines[1]).toEqual(wines[0]);
    const vintage = { wineId: wines[0]!.id, year: null };
    expect(new Set(await now.repo.findOrCreateVintages([vintage, vintage])).size).toBe(1);
  });

  it("two people at the same moment make no doubles", { timeout: 5 * MINUTES }, async () => {
    const [one, two] = [await person(), await person()];
    const hid = await household(one);
    const code = must(await one.db.rpc("create_invite", { p_household: hid }));
    must(await two.db.rpc("join_household", { p_code: code as string }));
    const list = (from: number, to: number) =>
      planOfLines(
        Array.from({ length: to - from }, (_, i): Line => {
          const n = from + i;
          return [`Same ${n % 120}`, `Moment ${n}`, "rood", "Frankrijk", 2000 + (n % 5)];
        }),
      );
    const [theirs, others] = [list(0, 400), list(200, 600)];
    others.wines.reverse();
    others.bottles.reverse();
    const [a, b] = await Promise.all([
      findCatalogue(one.repo, hid, theirs),
      findCatalogue(two.repo, hid, others),
    ]);
    const shared = [...a.wineIds].filter(([key]) => b.wineIds.has(key));
    expect(shared).toHaveLength(200);
    for (const [key, id] of shared) expect(b.wineIds.get(key)).toBe(id);
    for (const [key, id] of a.vintageIds)
      if (b.vintageIds.has(key)) expect(b.vintageIds.get(key)).toBe(id);
    const made = await has(one, hid);
    expect(made.producers).toHaveLength(120);
    expect(made.wines).toHaveLength(600);
  });

  it("one that someone else makes just before the group goes in is found, and the rest is made", async () => {
    const [one, two] = [await person(), await person()];
    const hid = await household(one);
    const code = must(await one.db.rpc("create_invite", { p_household: hid }));
    must(await two.db.rpc("join_household", { p_code: code as string }));
    const plan = planOfLines(
      Array.from({ length: 30 }, (_, i): Line => [`P ${i}`, `W ${i}`, "rood", "", 2020]),
    );
    const theirs = planOfLines([["P 7", "W 7", "rood", "", 2020]]);
    // Once for each of the three kinds: right before the first person's group is sent, the other makes number 7.
    const steps = new Set(["producers", "wines", "wine_vintages"]);
    one.through.fetch = async (input, init) => {
      const table = new URL(String(input)).pathname.split("/").at(-1)!;
      if (init?.method === "POST" && steps.delete(table)) {
        const producer = await two.repo.findOrCreateProducer(hid, "P 7", null);
        if (table !== "producers") {
          const w = theirs.wines[0]!;
          const wine = await two.repo.findOrCreateWine(hid, producer, {
            ...{ producer: w.producer, name: w.name, type: w.type },
          });
          if (table !== "wines") await two.repo.findOrCreateVintage(wine.id, 2020);
        }
      }
      return fetch(input, init);
    };
    const mine = await findCatalogue(one.repo, hid, plan);
    expect(steps.size).toBe(0); // it did happen, each time
    const made = await has(one, hid);
    expect([made.producers.length, made.wines.length]).toEqual([30, 30]);
    const seven = await findCatalogue(two.repo, hid, theirs);
    for (const [key, id] of seven.wineIds) expect(mine.wineIds.get(key)).toBe(id);
    for (const [key, id] of seven.vintageIds) expect(mine.vintageIds.get(key)).toBe(id);
  });

  it("nobody makes anything in someone else's household, either way", async () => {
    const [one, stranger] = [await person(), await person()];
    const hid = await household(one);
    const plan = planOfLines([["Not Theirs", "At All", "rood", "", 2020]]);
    for (const repo of [oneByOne(stranger.repo), stranger.repo])
      await expect(findCatalogue(repo, hid, plan)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await has(one, hid)).toEqual({ producers: [], wines: [] });
  });

  it("a year the catalogue does not list: the whole cellar comes in, and only once it is confirmed", async () => {
    const maker = `Listed ${tag}`;
    const [known, odd] = await sharedWines(
      await sharedProducer(maker, "FR"),
      ["Known", "Odd"],
      [2015],
    );
    const far = new Date().getFullYear() + 5;
    const file = fileOf([
      [maker, "Known", "rood", "Frankrijk", 2015],
      [maker, "Known", "rood", "Frankrijk", 1999],
      [maker, "Known", "rood", "Frankrijk", null],
      [maker, "Odd", "rood", "Frankrijk", 2015],
      [maker, "Odd", "rood", "Frankrijk", far], // no year the catalogue takes
      ["Their Own", "Wine", "rood", "", 1999],
    ]);
    const parsed = parseWijnkelderBackup(file);
    if (!parsed.ok) throw new Error(parsed.error);
    const one = await person();
    const hid = await household(one);
    const app = createCellarService(one.repo, {
      userId: one.id,
      importOnce: createImportOnce(one.db),
    });
    const request = { backup: parsed.backup, language: "en" as const };

    expect((await app.importWijnkelder({ ...request, dryRun: true })).committed).toBe(false);
    expect(await yearsOf(one, known!)).toEqual([2015]);
    expect(await has(one, hid)).toEqual({ producers: [], wines: [] });

    const done = await app.importWijnkelder({ ...request, dryRun: false });
    expect(done.written).toMatchObject({ bottles: 6 });
    expect(await yearsOf(one, known!)).toEqual([0, 1999, 2015]);
    expect(await yearsOf(one, odd!)).toEqual([2015]); // nothing odd came into the catalogue
    const bottles = must(
      await one.db
        .from("bottles")
        .select("wine_vintages!inner(year, wines!inner(id, name, status))")
        .eq("household_id", hid),
    );
    const seen = bottles.map(({ wine_vintages: { year, wines } }) =>
      [wines.name, year, wines.status].join(" "),
    );
    expect(seen.sort()).toEqual(
      [
        ...["Known 2015 canonical", "Known 1999 canonical", "Known  canonical"],
        ...["Odd 2015 provisional", `Odd ${far} provisional`, "Wine 1999 provisional"],
      ].sort(),
    );

    // Once more: the same wines, and nothing new in the catalogue or of their own.
    const before = await has(one, hid);
    await findCatalogue(one.repo, hid, planOf(file));
    expect(await has(one, hid)).toEqual(before);
    expect(await yearsOf(one, known!)).toEqual([0, 1999, 2015]);
  });

  it("before the server's step is there the wine is their own; when the step fails nothing is", async () => {
    const maker = `No Step ${tag}`;
    const [known] = await sharedWines(await sharedProducer(maker, "FR"), ["Known"], [2015]);
    const one = await person();
    const hid = await household(one);
    const plan = planOfLines([[maker, "Known", "rood", "Frankrijk", 1999]]);
    const calls = serverCalls(one.id);
    const answering = (code: string) =>
      createCellarRepository(one.db, {
        ...calls,
        catalogVintage: (async () => ({ data: null, error: { code } })) as never,
      });
    // cut off, and a step that is there but misses something inside
    for (const code of ["57014", "42883"])
      await expect(findCatalogue(answering(code), hid, plan)).rejects.toMatchObject({
        code: "INTERNAL",
        retryable: true,
      });
    expect((await has(one, hid)).wines).toEqual([]);
    const { wineIds, vintageIds } = await findCatalogue(answering("PGRST202"), hid, plan);
    expect([...wineIds.values()]).not.toContain(known);
    expect(vintageIds.size).toBe(1);
    expect((await has(one, hid)).wines).toHaveLength(1);
    expect(await yearsOf(one, known!)).toEqual([2015]);
  });

  it("one wine by its name: the household's own before the catalogue's, whichever was there first", async () => {
    const maker = `Both ${tag}`;
    const producer = await sharedProducer(maker, "FR");
    const [one, other] = [await person(), await person()];
    const [hid, elsewhere] = [await household(one), await household(other)];
    const red = (name: string) => ({ producer: maker, name, type: "red" as const });
    const ownWine = async (name: string) =>
      (await one.repo.findOrCreateWine(hid, producer, red(name), true)).id;
    // Both orders, so that whichever the database happens to come across first, one of the two would be wrong.
    const ownFirst = await ownWine("Own First");
    const [first, second] = await sharedWines(producer, ["Own First", "Shared First"]);
    const ownSecond = await ownWine("Shared First");
    for (const [name, own, shared] of [
      ["Own First", ownFirst, first!],
      ["Shared First", ownSecond, second!],
    ] as const) {
      expect(own).not.toBe(shared);
      const found = await one.repo.findOrCreateWine(hid, producer, red(name));
      expect(found).toMatchObject({ id: own, created: false });
      const added = await createCellarService(one.repo, { userId: one.id }).createWine(red(name));
      expect(added.id).toBe(own);
      // someone without one of their own gets the catalogue's, and never sees the other's
      const theirs = await other.repo.findOrCreateWine(elsewhere, producer, red(name));
      expect(theirs).toMatchObject({ id: shared, created: false, catalog: true });
    }
  });

  it("nobody adds to the catalogue any other way, signed in or not", async () => {
    const producer = await sharedProducer(`Closed ${tag}`, "FR");
    const [wine] = await sharedWines(producer, ["Closed"], [2015]);
    const one = await person();
    const hid = await household(one);
    const step = { p_wine_id: wine!, p_year: 1999 };
    for (const db of [one.db, connect(anon)]) {
      const tries = [
        db.from("wine_vintages").insert({ wine_id: wine!, year: 1999 }),
        db.from("wines").insert({
          ...{ ...shared, producer_id: producer, name: "New", wine_type: "red" },
        } as never),
        db.from("producers").insert({ ...shared, name: `New ${tag}` } as never),
        db.rpc("catalog_vintage", step),
        db.rpc("catalog_vintage_as_user", { ...step, p_actor: one.id }),
      ];
      for (const [i, { error }] of (await Promise.all(tries)).entries())
        expect([i, error?.code]).toEqual([i, "42501"]);
    }
    // An import's groups are the person's own requests: they do not get there either.
    const year = [{ wineId: wine!, year: 1999 }];
    await expect(one.repo.findOrCreateVintages(year)).rejects.toMatchObject({ code: "FORBIDDEN" });
    // The step itself: a year only, of a catalogue wine only, and only one that can be.
    await expect(one.repo.catalogVintage(wine!, 2099)).rejects.toMatchObject({
      code: "VALIDATION",
    });
    const own = await one.repo.findOrCreateWine(hid, producer, {
      ...{ producer: "Closed", name: "Their own", type: "red" },
    });
    await expect(one.repo.catalogVintage(own.id, 1999)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(await yearsOf(one, wine!)).toEqual([2015]);
  });

  it(
    "how long it takes to add as many years as one import may",
    { timeout: 5 * MINUTES },
    async () => {
      const maker = `Many ${tag}`;
      const names = Array.from({ length: NEW_YEARS / 2 + 10 }, (_, i) => `Many ${i}`);
      const ids = await sharedWines(await sharedProducer(maker, "FR"), names);
      const one = await person();
      const hid = await household(one);
      const lines = names.flatMap((name): Line[] =>
        [2000, 2001].map((year) => [maker, name, "rood", "Frankrijk", year]),
      );
      const from = Date.now();
      const { wineIds } = await findCatalogue(one.repo, hid, planOfLines(lines));
      console.log(`INFO  ${NEW_YEARS} years added to the catalogue in ${Date.now() - from} ms`);
      const found = new Set(wineIds.values());
      expect(ids.filter((id) => found.has(id))).toHaveLength(NEW_YEARS / 2);
      expect((await has(one, hid)).wines).toHaveLength(10); // what was over it
    },
  );

  it("how long the largest file takes", { timeout: 5 * MINUTES }, async () => {
    const plan = invented("--largest");
    const one = await person();
    const hid = await household(one);
    const found: Array<Awaited<ReturnType<typeof findCatalogue>>> = [];
    for (const which of ["first", "next"]) {
      const [from, count] = [Date.now(), one.through.count];
      found.push(await findCatalogue(one.repo, hid, plan));
      const took = { ms: Date.now() - from, requests: one.through.count - count };
      say(`the largest file's 2500 wines in 5000 vintages, ${which} try`, took);
      expect(took.requests).toBeLessThan(400);
    }
    expect(new Set(found[0]!.vintageIds.values()).size).toBe(5000);
    expect(found[1]).toEqual(found[0]);
  });

  /** `maxDuration` of apps/web/src/app/api/v1/import/wijnkelder/route.ts. */
  const ROUTE_LIMIT = 60_000;
  it(
    "the largest file, whole: read, reviewed and brought in",
    { timeout: 5 * MINUTES },
    async () => {
      const parsed = parseWijnkelderBackup(inventedFile("--largest"));
      if (!parsed.ok) throw new Error(parsed.error);
      const body = (dryRun: boolean) =>
        JSON.stringify({ backup: slimWijnkelderBackup(parsed.backup), language: "en", dryRun });
      const one = await person();
      const hid = await household(one);
      const app = createCellarService(one.repo, {
        userId: one.id,
        importOnce: createImportOnce(one.db),
      });
      // Everything the route does after it knows who asks, from the body as it comes in.
      const timed = async (dryRun: boolean) => {
        const [text, from] = [body(dryRun), Date.now()];
        const outcome = await app.importWijnkelder(ImportRequestSchema.parse(JSON.parse(text)));
        return { outcome, ms: Date.now() - from };
      };
      const review = await timed(true);
      const { outcome, ms } = await timed(false);
      console.log(
        `INFO  the largest file, whole: review ${review.ms} ms, import ${ms} ms of the route's ${ROUTE_LIMIT} ms`,
      );
      expect(outcome.written).toMatchObject({
        ...{ units: 200, wines: 2500, bottles: 4000, opened: 1000, tastings: 10_000 },
        ...{ wishes: 2500, values: 4000 },
      });
      const { count } = await one.db
        .from("bottles")
        .select("id", { count: "exact", head: true })
        .eq("household_id", hid);
      expect(count).toBe(5000);
      expect(ms).toBeLessThan(ROUTE_LIMIT);
    },
  );
});
