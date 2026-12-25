import { normalizeText } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/clients";
import { addressGroups, createCatalogueGroups, mapLimit, type OneByOne } from "./catalogue-groups";

/**
 * The parts one cannot make happen at will on a real database: answers cut short, groups that clash, rows that come
 * back in another order. That the outcome is that of one by one is held to the real one: catalogue-groups.stack.test.ts.
 */
const HOME = "home";
type Row = Record<string, unknown> & { id: string };
type Table = "producers" | "wines" | "wine_vintages";

/** The three tables, as far as these requests go: `in` lists, a group in one insert, and the unique names. */
function setup(start: Partial<Record<Table, Row[]>> = {}) {
  const tables: Record<Table, Row[]> = { producers: [], wines: [], wine_vintages: [], ...start };
  const requests: Array<{ table: Table; what: "read" | "add"; size: number }> = [];
  let ids = 0;
  const maxRows = { value: 1000 };
  /** Runs just before a group is added: a failure to answer with, or nothing. */
  const beforeAdding = vi.fn<(table: Table, rows: Row[]) => { code: string } | void>();
  const unique: Record<Table, (r: Row) => string> = {
    producers: (r) => `${r.normalized_name}|${r.country_code ?? ""}|${r.owner_household_id}`,
    wines: (r) => `${r.producer_id}|${r.normalized_name}|${r.wine_type}|${r.owner_household_id}`,
    wine_vintages: (r) => `${r.wine_id}|${r.year ?? ""}`,
  };
  const store = (table: Table, sent: object[]) => {
    const rows = sent.map((r): Row => {
      const { name } = r as { name?: string };
      return {
        ...r,
        id: `${table}-${++ids}`,
        ...(name ? { normalized_name: normalizeText(name) } : {}),
      };
    });
    const taken = new Set(tables[table].map(unique[table]));
    for (const r of rows) {
      if (taken.has(unique[table](r))) return { data: null, error: { code: "23505" } };
      taken.add(unique[table](r));
    }
    tables[table].push(...rows);
    return { data: rows, error: null };
  };
  const db = {
    from: (table: Table) => ({
      select: () => {
        const lists: Array<[string, unknown[]]> = [];
        const query = {
          in: (column: string, list: unknown[]) => (lists.push([column, list]), query),
          ...{ or: () => query, order: () => query },
          then: (done: (answer: unknown) => unknown) => {
            requests.push({ table, what: "read", size: lists[0]![1].length });
            const rows = tables[table].filter((r) => lists.every(([c, l]) => l.includes(r[c])));
            const data = rows.slice(0, maxRows.value);
            return Promise.resolve({ data, error: null, count: rows.length }).then(done);
          },
        };
        return query;
      },
      insert: (sent: object[]) => ({
        select: async () => {
          requests.push({ table, what: "add", size: sent.length });
          const error = beforeAdding(table, sent as Row[]);
          if (error) return { data: null, error };
          const added = store(table, sent);
          return { ...added, data: added.data && [...added.data].reverse() };
        },
      }),
    }),
  } as unknown as Db;

  const single = (table: Table, row: object) => {
    const made = store(table, [row]);
    if (made.data) return made.data[0]!.id;
    const wanted = {
      ...row,
      normalized_name: normalizeText((row as { name?: string }).name ?? ""),
    };
    return tables[table].find((r) => unique[table](r) === unique[table](wanted as unknown as Row))!
      .id;
  };
  const one = {
    producer: vi.fn<OneByOne["producer"]>(async (owner_household_id, name, country_code) =>
      single("producers", { name, country_code, owner_household_id }),
    ),
    wine: vi.fn<OneByOne["wine"]>(async (owner_household_id, producer_id, { name, type }) => ({
      id: single("wines", { name, producer_id, wine_type: type, owner_household_id }),
      catalog: false,
    })),
    listed: vi.fn<OneByOne["listed"]>(
      async (wine_id, year) =>
        tables.wine_vintages.find((r) => r.wine_id === wine_id && r.year === year)?.id ?? null,
    ),
    vintage: vi.fn<OneByOne["vintage"]>(async (wine_id, year) =>
      single("wine_vintages", { wine_id, year }),
    ),
  };
  const groups = createCatalogueGroups(db, one);
  const wines = async (...args: Parameters<typeof groups.wines>) =>
    (await groups.wines(...args)).map((w) => w.id);
  return {
    ...groups,
    wines,
    found: groups.wines,
    tables,
    requests,
    one,
    maxRows,
    beforeAdding,
    store,
  };
}
const names = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ name: `Producer ${i}`, countryCode: "FR" }));
const wine = (name: string, type: "red" | "white" = "red", producerId = "p") => ({
  producerId,
  input: { producer: "P", name, type },
});

describe("groups for an address", () => {
  it("hold fifty at most, and fewer when the names are long", () => {
    const sizes = (n: number, length: number) =>
      addressGroups(Array.from({ length: n }), () => length).map((g) => g.length);
    expect(sizes(120, 20)).toEqual([50, 50, 20]);
    expect(sizes(5, 1500)).toEqual([2, 2, 1]);
    expect(sizes(2, 9000)).toEqual([1, 1]); // one alone still goes
    expect(sizes(0, 1)).toEqual([]);
  });

  it("a name in another script counts as long as it is in an address", async () => {
    const { producers, requests } = setup();
    await producers(HOME, [
      ...Array.from({ length: 20 }, (_, i) => ({
        name: `${"酒".repeat(110)}${i}`,
        countryCode: null,
      })),
    ]);
    const read = requests.filter((r) => r.what === "read");
    expect(read.map((r) => r.size)).toEqual(Array.from({ length: 5 }, () => 4));
  });

  it("run a few at a time, and stop at the first that fails", async () => {
    let [now, most] = [0, 0];
    await mapLimit(Array.from({ length: 20 }), 6, async () => {
      most = Math.max(most, ++now);
      await Promise.resolve();
      now -= 1;
    });
    expect(most).toBe(6);
    await expect(mapLimit([1], 6, () => Promise.reject(new Error("no")))).rejects.toThrow("no");
  });
});

describe("finding or making many at once", () => {
  it("asks and adds in groups, and gives the ids in the order asked, whatever order rows come back in", async () => {
    const { producers, requests, tables, one } = setup();
    const wanted = names(120);
    const ids = await producers(HOME, wanted);
    expect(ids.map((id) => tables.producers.find((r) => r.id === id)!.name)).toEqual(
      wanted.map((w) => w.name),
    );
    expect(requests).toHaveLength(6);
    expect(await producers(HOME, wanted)).toEqual(ids);
    expect(requests).toHaveLength(9); // only looked up
    expect(one.producer).not.toHaveBeenCalled();
  });

  it("asks nothing for an empty list", async () => {
    const { producers, wines, vintages, requests } = setup();
    expect([await producers(HOME, []), await wines(HOME, []), await vintages([])]).toEqual([
      [],
      [],
      [],
    ]);
    expect(requests).toEqual([]);
  });

  it("a producer without a country is the one the list named before it, and not the other way round", async () => {
    const { producers, tables } = setup();
    const [first, second, third] = await producers(HOME, [
      { name: "Château X", countryCode: "FR" },
      { name: "chateau x", countryCode: null },
      { name: "Chateau X", countryCode: "IT" },
    ]);
    expect([second === first, third === first]).toEqual([true, false]);
    expect(tables.producers.map((r) => r.country_code).sort()).toEqual(["FR", "IT"]);

    const other = setup();
    const ids = await other.producers(HOME, [
      { name: "X", countryCode: null },
      { name: "X", countryCode: "FR" }, // the one without a country will do
    ]);
    expect(ids[1]).toBe(ids[0]);
    expect(other.tables.producers).toHaveLength(1);
  });

  it("the household's own comes before the catalogue's", async () => {
    const row = (id: string, owner_household_id: string | null) => ({
      ...{ id, owner_household_id, producer_id: "p", normalized_name: "w", wine_type: "red" },
      country_code: "FR",
    });
    const { producers, wines } = setup({
      producers: [row("catalogue", null), row("own", HOME)],
      wines: [row("catalogue", null), row("own", HOME)],
    });
    expect(await producers(HOME, [{ name: "W", countryCode: "FR" }])).toEqual(["own"]);
    expect(await wines(HOME, [wine("W")])).toEqual(["own"]);
  });

  it("says which wines are the catalogue's, and gives the household's own when only that will do", async () => {
    const shared = { producer_id: "p", wine_type: "red", owner_household_id: null };
    const { found, tables } = setup({
      wines: [
        { id: "shared", ...shared, normalized_name: "w" },
        { id: "other", ...shared, normalized_name: "x" },
      ],
    });
    expect(await found(HOME, [wine("W"), wine("New")])).toEqual([
      { id: "shared", catalog: true },
      { id: expect.stringContaining("wines-"), catalog: false },
    ]);
    // (The rows of others are kept out by the `or` of the request, which these tables do not know.)
    tables.wines = tables.wines.filter((r) => r.owner_household_id === HOME);
    const [own] = await found(HOME, [wine("W")], true);
    expect(own).toEqual({ id: expect.stringContaining("wines-"), catalog: false });
  });

  it("only looking up makes nothing, and an answer cut short is asked again one by one", async () => {
    const { vintages, listed, requests, tables, maxRows, one } = setup();
    const [a, b] = [
      { wineId: "a", year: 2020 },
      { wineId: "a", year: null },
    ];
    const [idOfA, idOfB] = await vintages([a, b]);
    const missing = { wineId: "a", year: 1999 };
    const before = requests.length;
    const ids = await listed([missing, b, a]);
    expect(ids).toEqual([null, idOfB, idOfA]);
    expect(requests.slice(before).map((r) => r.what)).toEqual(["read"]);
    maxRows.value = 1;
    expect(await listed([missing, b, a])).toEqual(ids);
    expect(one.listed).toHaveBeenCalledTimes(3);
    expect(tables.wine_vintages).toHaveLength(2);
  });

  it("doubles in the list are one, and another colour is another wine", async () => {
    const { wines, vintages, tables } = setup();
    const ids = await wines(HOME, [wine("Été"), wine("ete!"), wine("Été", "white")]);
    expect([ids[1] === ids[0], ids[2] === ids[0]]).toEqual([true, false]);
    const [a, b] = [ids[0]!, ids[2]!];
    const years = await vintages([
      ...[
        { wineId: a, year: null },
        { wineId: a, year: 2020 },
        { wineId: a, year: null },
      ],
      { wineId: b, year: 2020 },
    ]);
    expect(years[2]).toBe(years[0]);
    expect(new Set(years).size).toBe(3);
    expect([tables.wines.length, tables.wine_vintages.length]).toEqual([2, 3]);
  });

  it("a name of only signs cannot be asked for in a list, so it goes by itself", async () => {
    const { producers, wines, requests, one } = setup();
    const ids = await producers(HOME, [{ name: "¡!", countryCode: null }, ...names(1)]);
    expect(new Set(ids).size).toBe(2);
    expect(one.producer.mock.calls).toEqual([[HOME, "¡!", null]]);
    await wines(HOME, [wine("…"), wine("Named")]);
    expect(one.wine).toHaveBeenCalledTimes(1);
    expect(requests.every((r) => r.size === 1)).toBe(true);
  });

  it("concludes nothing from an answer that was cut short", async () => {
    const start = setup();
    await start.producers(HOME, names(10));
    const wineIds = await start.wines(
      HOME,
      names(10).map((n) => wine(n.name)),
    );
    const years = wineIds.map((wineId) => ({ wineId, year: 2020 }));
    const yearIds = await start.vintages(years);
    start.maxRows.value = 9;
    const before = JSON.stringify(start.tables);
    await start.producers(HOME, names(10));
    expect(
      await start.wines(
        HOME,
        names(10).map((n) => wine(n.name)),
      ),
    ).toEqual(wineIds);
    expect(await start.vintages(years)).toEqual(yearIds);
    for (const alone of [start.one.producer, start.one.wine, start.one.vintage])
      expect(alone).toHaveBeenCalledTimes(10);
    expect(JSON.stringify(start.tables)).toBe(before);
  });

  it.each(["23505", "40P01"])(
    "a group that clashes (%s) is done one by one, the others stay groups",
    async (code) => {
      const { producers, wines, vintages, tables, one, beforeAdding } = setup();
      const failOnce = () => beforeAdding.mockImplementationOnce(() => ({ code }));
      failOnce();
      const ids = await producers(HOME, names(120));
      failOnce();
      const wineIds = await wines(
        HOME,
        ids.map((id, i) => wine(`Wine ${i}`, "red", id)),
      );
      failOnce();
      const years = await vintages(wineIds.map((wineId) => ({ wineId, year: 2020 })));
      for (const alone of [one.producer, one.wine, one.vintage])
        expect(alone).toHaveBeenCalledTimes(50);
      for (const [list, table] of [
        [ids, tables.producers],
        [wineIds, tables.wines],
        [years, tables.wine_vintages],
      ] as const) {
        expect(new Set(list).size).toBe(120);
        expect(table).toHaveLength(120);
      }
      expect(ids.map((id) => tables.producers.find((r) => r.id === id)!.name)).toEqual(
        names(120).map((n) => n.name),
      );
    },
  );

  it("someone else's new row is taken over when it came in between", async () => {
    const { producers, beforeAdding, store, tables } = setup();
    beforeAdding.mockImplementationOnce(() => {
      store("producers", [{ name: "Producer 1", country_code: "FR", owner_household_id: HOME }]);
    });
    const ids = await producers(HOME, names(3));
    expect(tables.producers).toHaveLength(3);
    expect(ids[1]).toBe(tables.producers.find((r) => r.name === "Producer 1")!.id);
  });

  it("adds in the same order whatever the list's, so that two people never wait for each other crosswise", async () => {
    const sent = async (wanted: ReturnType<typeof names>) => {
      const { producers, beforeAdding } = setup();
      await producers(HOME, wanted);
      return beforeAdding.mock.calls.map(([, rows]) => rows.map((r) => r.name));
    };
    expect(await sent(names(120).reverse())).toEqual(await sent(names(120)));
  });

  it("any other refusal is one, and nothing is tried by itself", async () => {
    const { wines, one, beforeAdding } = setup();
    beforeAdding.mockImplementation(() => ({ code: "42501" }));
    await expect(wines(HOME, [wine("A")])).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(one.wine).not.toHaveBeenCalled();
  });
});
