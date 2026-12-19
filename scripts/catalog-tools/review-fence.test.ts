import { describe, expect, it } from "vitest";
import {
  ACTIVE_HOUSEHOLD,
  HOUSEHOLDS,
  MAX_DEPTH,
  buildFence,
  changedTables,
  crossingsQuery,
  fingerprintQuery,
  householdColumn,
  lockQuery,
  schemaFrom,
  type ForeignKey,
  type Schema,
} from "./review-fence";

// A small catalogue with the shapes of the real one (the SQL itself runs in scripts/db-review-seed.sh, on every
// migration): a household's rows, the shared catalogue, rows of no household that hang from a wine or a vintage,
// people, and keys of every kind.
const key = (
  name: string,
  from: string,
  fromColumns: string[],
  to: string,
  onDelete: string,
  toColumns = ["id"],
): ForeignKey => ({ name, from, fromColumns, to, toColumns, onDelete });

const SCHEMA: Schema = {
  columns: new Map([
    ["public.households", ["id", "name", "created_by"]],
    ["public.profiles", ["id", "active_household_id", "updated_at"]],
    ["auth.users", ["id", "email"]],
    ["public.household_members", ["household_id", "user_id", "role"]],
    ["public.wines", ["id", "owner_household_id", "name"]],
    ["public.wine_vintages", ["id", "wine_id", "year"]],
    ["public.bottles", ["id", "household_id", "vintage_id"]],
    ["public.vintage_valuations", ["id", "household_id", "vintage_id"]],
    ["public.favorites", ["user_id", "wine_id"]],
    ["public.wine_links", ["source_wine_id", "canonical_wine_id"]],
    ["public.analytics_events", ["id", "household_id"]],
    ["public.grapes", ["id", "name"]],
    ["public.wine_grapes", ["wine_id", "grape_id"]],
  ]),
  foreignKeys: [
    key("profiles_id_fkey", "public.profiles", ["id"], "auth.users", "c"),
    key(
      "profiles_active_household_id_fkey",
      "public.profiles",
      ["active_household_id"],
      HOUSEHOLDS,
      "n",
    ),
    key("households_created_by_fkey", HOUSEHOLDS, ["created_by"], "auth.users", "n"),
    key("members_household_fkey", "public.household_members", ["household_id"], HOUSEHOLDS, "c"),
    key("members_user_fkey", "public.household_members", ["user_id"], "public.profiles", "c"),
    key("wines_owner_fkey", "public.wines", ["owner_household_id"], HOUSEHOLDS, "c"),
    key("vintages_wine_fkey", "public.wine_vintages", ["wine_id"], "public.wines", "c"),
    key("bottles_household_fkey", "public.bottles", ["household_id"], HOUSEHOLDS, "c"),
    key("bottles_vintage_fkey", "public.bottles", ["vintage_id"], "public.wine_vintages", "a"),
    key(
      "valuations_household_fkey",
      "public.vintage_valuations",
      ["household_id"],
      HOUSEHOLDS,
      "c",
    ),
    key(
      "valuations_vintage_fkey",
      "public.vintage_valuations",
      ["vintage_id"],
      "public.wine_vintages",
      "c",
    ),
    key("favorites_user_fkey", "public.favorites", ["user_id"], "public.profiles", "c"),
    key("favorites_wine_fkey", "public.favorites", ["wine_id"], "public.wines", "c"),
    key("links_source_fkey", "public.wine_links", ["source_wine_id"], "public.wines", "c"),
    key("links_canonical_fkey", "public.wine_links", ["canonical_wine_id"], "public.wines", "c"),
    key("events_household_fkey", "public.analytics_events", ["household_id"], HOUSEHOLDS, "n"),
    key("wine_grapes_wine_fkey", "public.wine_grapes", ["wine_id"], "public.wines", "c"),
    key("wine_grapes_grape_fkey", "public.wine_grapes", ["grape_id"], "public.grapes", "c"),
  ],
};

describe("the fence around the review namespace", () => {
  const fence = buildFence(SCHEMA);
  const crossing = (name: string) => fence.crossings.some((k) => k.name === name);

  it("names a household by household_id, else owner_household_id", () => {
    expect(householdColumn(["id", "household_id", "owner_household_id"])).toBe("household_id");
    expect(householdColumn(["id", "owner_household_id"])).toBe("owner_household_id");
    expect(householdColumn(["id", "wine_id"])).toBeNull();
  });

  it("finds the tables of no household that go with a review row, to any depth, and never the people", () => {
    expect(fence.derived).toEqual([
      "public.favorites",
      "public.wine_grapes",
      "public.wine_links",
      "public.wine_vintages",
    ]);
    for (const people of ["public.profiles", "auth.users"])
      expect(fence.inside.has(people)).toBe(false);
    // the grapes are a shared list: a wine's grape goes with the wine, the grape itself never
    expect(fence.inside.has("public.grapes")).toBe(false);
  });

  it("asks every key into the namespace, whatever it does on delete; a person's active household is the seed's own", () => {
    // cascade (a valuation of a review vintage), no action (a bottle of one), set null (an event of a review household)
    expect(crossing("valuations_vintage_fkey")).toBe(true);
    expect(crossing("bottles_vintage_fkey")).toBe(true);
    expect(crossing("events_household_fkey")).toBe(true);
    expect(crossing("links_canonical_fkey")).toBe(true);
    expect(crossing("profiles_active_household_id_fkey")).toBe(false);
    expect(ACTIVE_HOUSEHOLD.columns).toEqual(["active_household_id"]);
    // keys to a person or to a table that never holds review rows are not ways in
    expect(crossing("members_user_fkey")).toBe(false);
    expect(crossing("wine_grapes_grape_fkey")).toBe(false);
  });

  it("locks the rows the keys point at, households first, so nothing new can point at them", () => {
    expect(fence.targets).toEqual([HOUSEHOLDS, "public.wine_vintages", "public.wines"]);
    expect(lockQuery(fence, "public.wines")).toMatch(/for update of x\) s$/);
    // which rows a round holds, not only how many: by their place in the table (and their partition)
    expect(lockQuery(fence, "public.wines")).toContain(
      `md5(coalesce(string_agg(s.place, ',' order by s.place), '')) as held`,
    );
    expect(lockQuery(fence, "public.wines")).toContain(`x.tableoid::text || x.ctid::text as place`);
    expect(lockQuery(fence, HOUSEHOLDS)).toContain(`x."id"::text like $1`);
    expect(() => lockQuery(fence, "public.grapes")).toThrow();
  });

  it("judges a row with a household column by that column alone", () => {
    const bottles = fence.inside.get("public.bottles")!("r");
    expect(bottles).toBe(`coalesce(r."household_id"::text like $1, false)`);
    expect(fence.inside.get("public.wines")!("w")).toBe(
      `coalesce(w."owner_household_id"::text like $1, false)`,
    );
  });

  it("counts a row of no household as inside only when it hangs from a review row and from nobody else's", () => {
    const links = fence.inside.get("public.wine_links")!("r");
    // it hangs from a review wine by either key ...
    expect(links).toContain(
      `coalesce((r."source_wine_id") in (select f0."id" from public.wines f0 where coalesce(f0."owner_household_id"::text like $1, false)), false)`,
    );
    // ... and points at no wine of another household (a catalogue wine, with no household, is nobody's)
    expect(links).toContain(` and not (`);
    expect(links).toContain(`coalesce(f0."owner_household_id"::text not like $1, false)`);
    // a vintage's own test reaches through its wine
    expect(fence.inside.get("public.wine_vintages")!("v")).toContain(
      `(v."wine_id") in (select f0."id" from public.wines f0`,
    );
  });

  it("stops following a chain of cascades at MAX_DEPTH, and then counts the row as outside (the run stops)", () => {
    const chain: ForeignKey[] = [];
    const columns = new Map<string, readonly string[]>([
      [HOUSEHOLDS, ["id"]],
      ["public.t0", ["id", "household_id"]],
    ]);
    for (let i = 1; i <= MAX_DEPTH + 2; i++) {
      columns.set(`public.t${i}`, ["id", "parent_id"]);
      chain.push(key(`t${i}_parent`, `public.t${i}`, ["parent_id"], `public.t${i - 1}`, "c"));
    }
    chain.push(key("t0_household", "public.t0", ["household_id"], HOUSEHOLDS, "c"));
    const deep = buildFence({ columns, foreignKeys: chain });
    expect(deep.derived).toHaveLength(MAX_DEPTH + 2);
    const last = deep.inside.get(`public.t${MAX_DEPTH + 2}`)!("r");
    expect(last).toContain("false");
    expect(last).not.toContain(`f${MAX_DEPTH}.`);
  });

  it("asks all keys in one statement, and names only tables and keys", () => {
    const sql = crossingsQuery(fence);
    expect(sql.match(/union all/g)).toHaveLength(fence.crossings.length - 1);
    expect(sql).toContain(`'valuations_vintage_fkey'::text as key`);
    expect(sql).toContain(`'public.vintage_valuations -> public.wine_vintages'::text as path`);
    // a row inside the namespace pointing at another inside row is no crossing
    expect(sql).toContain(`and not coalesce(r."household_id"::text like $1, false)`);
    expect(sql).toMatch(/where n > 0 order by path, key$/);
    expect(crossingsQuery(buildFence({ columns: new Map(), foreignKeys: [] }))).toContain("$1");
  });

  it("fingerprints every row outside the namespace, row by row, with what a table's row is where it is not all of it", () => {
    const sql = fingerprintQuery(fence, ["public.bottles", "public.profiles", "auth.users"], {
      "auth.users": (r) => `${r}.id::text`,
    });
    expect(sql).toContain(
      `from public.bottles r where not coalesce(r."household_id"::text like $1, false)`,
    );
    expect(sql).toContain(`select md5(r::text) as h from public.profiles r) s`);
    expect(sql).toContain(`select md5(r.id::text) as h from auth.users r) s`);
    expect(sql).toContain(`string_agg(h, '' order by h)`);
    expect(() => fingerprintQuery(fence, [])).toThrow();
  });

  it("says which tables changed, also one that appeared or went", () => {
    expect(changedTables({ a: "1", b: "2" }, { a: "1", b: "2" })).toEqual([]);
    expect(changedTables({ a: "1", b: "2" }, { a: "1", b: "3" })).toEqual(["b"]);
    expect(changedTables({ a: "1" }, { a: "1", c: "9" })).toEqual(["c"]);
  });

  it("reads the catalogue's rows into a schema", () => {
    const schema = schemaFrom(
      [
        {
          name: "k",
          from: "public.a",
          from_columns: ["x"],
          to: "public.b",
          to_columns: ["id"],
          on_delete: "c",
        },
      ],
      [{ name: "public.a", columns: ["id", "x"] }],
    );
    expect(schema.foreignKeys[0]).toEqual(key("k", "public.a", ["x"], "public.b", "c"));
    expect(schema.columns.get("public.a")).toEqual(["id", "x"]);
  });
});
