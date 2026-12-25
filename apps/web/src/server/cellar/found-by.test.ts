import { beforeEach, describe, expect, it } from "vitest";
import {
  AT_ONCE,
  createFoundBy,
  forgetGrapes,
  foundByOf,
  noteLength,
  NOTES_BUDGET,
  type FoundByRows,
} from "./found-by";

const GRAPES = [
  { id: 1, name: "Syrah", aliases: ["Shiraz"] },
  { id: 2, name: "Pinot Noir", aliases: ["Spätburgunder"] },
  { id: 3, name: "Gamay", aliases: [] },
];
const wine = (vintageId: string, profileGrapes: string[] = []) => ({
  vintageId,
  wineId: `w-${vintageId}`,
  profileGrapes,
});
const rows = (over: Partial<FoundByRows> = {}): FoundByRows => ({
  wines: [wine("v1")],
  wineGrapes: [],
  notes: [],
  grapes: GRAPES,
  ...over,
});

describe("what a wine is also found by", () => {
  it("its grapes in the catalogue, by one name; the other names come once for the whole list", () => {
    const found = foundByOf(
      rows({
        wines: [wine("v1"), wine("v2"), wine("v3")],
        wineGrapes: [
          { wineId: "w-v1", grapeId: 1 },
          { wineId: "w-v2", grapeId: 1 },
          { wineId: "w-v3", grapeId: 3 },
        ],
      }),
    );
    expect(found.wines.get("v1")).toEqual({ grapes: ["Syrah"], notes: [] });
    expect(found.wines.get("v2")!.grapes).toEqual(["Syrah"]);
    expect(found.wines.get("v3")!.grapes).toEqual(["Gamay"]);
    // only of the grapes in this cellar, and only where there is another name
    expect(found.grapeNames).toEqual({ Syrah: ["Shiraz"] });
  });

  it("the grapes in its profile: the known name of a known grape, as written for an unknown one", () => {
    const found = foundByOf(
      rows({
        wines: [wine("v1", ["spatburgunder", "Druif X"])],
        wineGrapes: [{ wineId: "w-v1", grapeId: 2 }],
      }),
    );
    expect(found.wines.get("v1")!.grapes).toEqual(["Pinot Noir", "Druif X"]);
    expect(found.grapeNames).toEqual({ "Pinot Noir": ["Spätburgunder"] });
  });

  it("the notes on its bottles and its tastings, each once, blank ones not", () => {
    const found = foundByOf(
      rows({
        notes: ["From the fair", "From the fair ", "  ", null, "Cherries"].map((note) => ({
          vintageId: "v1",
          note,
        })),
      }),
    );
    expect(found.wines.get("v1")!.notes).toEqual(["From the fair", "Cherries"]);
  });

  it("only vintages in the cellar: a note on a wine that is gone does not come along", () => {
    const found = foundByOf(rows({ notes: [{ vintageId: "gone", note: "Private" }] }));
    expect([...found.wines.keys()]).toEqual(["v1"]);
    expect(JSON.stringify([...found.wines])).not.toContain("Private");
  });
});

describe("how much of the notes goes along", () => {
  const sizeOf = (found: ReturnType<typeof foundByOf>) =>
    [...found.wines.values()].flatMap((w) => w.notes).reduce((sum, n) => sum + n.length, 0);

  it("in a small cellar every note goes whole: a word at character 1,900 is there", () => {
    const long = `${"x".repeat(1900)} truffle ${"x".repeat(91)}`;
    const found = foundByOf(
      rows({
        notes: [
          { vintageId: "v1", note: long },
          { vintageId: "v1", note: "A line or two" },
        ],
      }),
    );
    expect(found.wines.get("v1")!.notes).toEqual([long, "A line or two"]);
    expect(found.notesCut).toBe(false);
  });

  it("only what is over the budget is cut, and of the longest notes: the others stay whole", () => {
    const lengths = [2000, 13, 300, 1200];
    expect(noteLength(lengths, 3513)).toBe(Infinity);
    // 13 and 300 go whole; the two long ones share what is left
    expect(noteLength(lengths, 1313)).toBe(500);
    const found = foundByOf(
      rows({ notes: lengths.map((n) => ({ vintageId: "v1", note: "x".repeat(n) })) }),
      1313,
    );
    expect(found.wines.get("v1")!.notes.map((n) => n.length)).toEqual([500, 13, 300, 500]);
    expect(found.notesCut).toBe(true);
  });

  it("many of them stay within the budget together, and none is left out", () => {
    const wines = Array.from({ length: 5000 }, (_, i) => wine(`v${i}`));
    const notes = wines.map((w, i) => ({
      vintageId: w.vintageId,
      note: `${i} ${"z".repeat(i % 2 === 0 ? 100 : 2000)}`,
    }));
    const found = foundByOf(rows({ wines, notes }));
    expect(sizeOf(found)).toBeLessThanOrEqual(NOTES_BUDGET);
    expect([...found.wines.values()].every((w) => w.notes[0]!.length > 0)).toBe(true);
    expect(found.notesCut).toBe(true);
  });
});

describe("reading them", () => {
  beforeEach(forgetGrapes);

  /** A PostgREST client that answers per table, and writes down what it was asked. */
  const fakeDb = (answers: Record<string, { data?: unknown[]; code?: string }>) => {
    const asked: string[] = [];
    const from = (table: string) => {
      asked.push(table);
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => (
          asked.push(`${table}.${column}=${String(value)}`),
          chain
        ),
        in: (column: string, ids: string[]) => (
          asked.push(`${table}.${column} in ${ids.length}`),
          chain
        ),
        not: (column: string) => (asked.push(`${table}.${column} is there`), chain),
        order: () => chain,
        range: async () => ({
          data: answers[table]?.data ?? [],
          error: answers[table]?.code ? { code: answers[table].code } : null,
        }),
      };
      return chain;
    };
    return { db: { from } as unknown as Parameters<typeof createFoundBy>[0], asked };
  };

  it("asks for this household's notes, of the wines in the cellar, and never for bottles without one", async () => {
    const { db, asked } = fakeDb({
      wine_grapes: { data: [{ wine_id: "w-v1", grape_id: 1 }] },
      grapes: { data: GRAPES },
      bottles: { data: [{ id: "b1", vintage_id: "v1", notes: "From the fair" }] },
      tastings: { data: [{ id: "t1", vintage_id: "v1", note: "Cherries" }] },
    });
    const found = await createFoundBy(db)("h1", [wine("v1"), wine("v2", ["Shiraz"])]);
    expect(found.wines.get("v1")).toEqual({
      grapes: ["Syrah"],
      notes: ["From the fair", "Cherries"],
    });
    expect(found.wines.get("v2")!.grapes).toEqual(["Syrah"]);
    for (const line of [
      "bottles.household_id=h1",
      "bottles.status=in_cellar",
      "bottles.notes is there",
      "tastings.household_id=h1",
      "tastings.vintage_id in 2",
      "wine_grapes.wine_id in 2",
    ])
      expect(asked).toContain(line);
  });

  it("asks a hundred wines at a time, and for the grapes once an hour", async () => {
    const { db, asked } = fakeDb({ grapes: { data: GRAPES } });
    let now = 0;
    const read = createFoundBy(db, () => now);
    const wines = Array.from({ length: 250 }, (_, i) => wine(`v${i}`));
    await read("h1", wines);
    expect(asked.filter((a) => a.startsWith("tastings.vintage_id"))).toEqual([
      "tastings.vintage_id in 100",
      "tastings.vintage_id in 100",
      "tastings.vintage_id in 50",
    ]);
    await read("h1", wines);
    expect(asked.filter((a) => a === "grapes")).toHaveLength(1);
    now = 61 * 60_000;
    await read("h1", wines);
    expect(asked.filter((a) => a === "grapes")).toHaveLength(2);
  });

  it("keeps to a few requests at the same time in a very large cellar, and still reads every wine", async () => {
    let running = 0;
    let most = 0;
    const batches: string[][] = [];
    const chainFor = (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: (_: string, ids: string[]) => (batches.push(ids), chain),
        not: () => chain,
        order: () => chain,
        range: async () => {
          const counted = table === "tastings" || table === "wine_grapes";
          if (counted) most = Math.max(most, ++running);
          await new Promise((done) => setTimeout(done, 1));
          if (counted) running -= 1;
          return { data: [], error: null };
        },
      };
      return chain;
    };
    const db = { from: chainFor } as unknown as Parameters<typeof createFoundBy>[0];
    const wines = Array.from({ length: 3000 }, (_, i) => wine(`v${i}`));
    await createFoundBy(db)("h1", wines);
    expect(most).toBe(AT_ONCE);
    expect(batches).toHaveLength(60);
    expect(new Set(batches.flat()).size).toBe(6000);
  });

  it("a table that is not there yet is nothing to find; another failure is one", async () => {
    const without = fakeDb({ tastings: { code: "PGRST205" } });
    const found = await createFoundBy(without.db)("h1", [wine("v1")]);
    expect(found.wines.get("v1")).toEqual({ grapes: [], notes: [] });
    const broken = fakeDb({ bottles: { code: "57014" } });
    await expect(createFoundBy(broken.db)("h1", [wine("v1")])).rejects.toBeTruthy();
  });
});
