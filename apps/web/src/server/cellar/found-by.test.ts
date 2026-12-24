import { describe, expect, it } from "vitest";
import { createFoundBy, foundByOf, type FoundByRows } from "./found-by";

const GRAPES = [
  { id: 1, name: "Syrah", aliases: ["Shiraz"] },
  { id: 2, name: "Pinot Noir", aliases: ["Spätburgunder"] },
];
const rows = (over: Partial<FoundByRows> = {}): FoundByRows => ({
  bottles: [],
  tastings: [],
  profiles: [],
  grapes: GRAPES,
  ...over,
});

describe("what a wine is also found by", () => {
  it("its grapes in the catalogue, under every name they go by", () => {
    const found = foundByOf(rows({ bottles: [{ vintageId: "v1", note: null, grapeIds: [1] }] }));
    expect(found.get("v1")).toEqual({ grapes: ["Syrah", "Shiraz"], notes: [] });
  });

  it("the grapes in its profile: other names for a known grape, as written for an unknown one", () => {
    const found = foundByOf(
      rows({
        bottles: [{ vintageId: "v1", note: null, grapeIds: [] }],
        profiles: [{ vintageId: "v1", grapes: ["spatburgunder", "Druif X"] }],
      }),
    );
    expect(found.get("v1")!.grapes).toEqual(["Pinot Noir", "Spätburgunder", "Druif X"]);
  });

  it("the notes on its bottles and its tastings, each once, blank ones not", () => {
    const found = foundByOf(
      rows({
        bottles: [
          { vintageId: "v1", note: "From the fair", grapeIds: [] },
          { vintageId: "v1", note: "From the fair ", grapeIds: [] },
          { vintageId: "v1", note: "  ", grapeIds: [] },
        ],
        tastings: [{ vintageId: "v1", note: "Cherries" }],
      }),
    );
    expect(found.get("v1")!.notes).toEqual(["From the fair", "Cherries"]);
  });

  it("only vintages in the cellar: a note on a wine that is gone does not come along", () => {
    const found = foundByOf(
      rows({
        tastings: [{ vintageId: "gone", note: "Private" }],
        profiles: [{ vintageId: "gone", grapes: ["Syrah"] }],
      }),
    );
    expect(found.size).toBe(0);
  });
});

describe("reading them", () => {
  /** A PostgREST client that answers per table, and writes down what it was asked. */
  const fakeDb = (answers: Record<string, { data?: unknown[]; code?: string }>) => {
    const asked: string[] = [];
    const from = (table: string) => {
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => (
          asked.push(`${table}.${column}=${String(value)}`),
          chain
        ),
        not: () => chain,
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
  const bottle = {
    id: "b1",
    vintage_id: "v1",
    notes: null,
    wine_vintages: { wines: { wine_grapes: [{ grape_id: 1 }] } },
  };

  it("asks for this household's rows only, and takes a stored profile as it comes", async () => {
    const { db, asked } = fakeDb({
      bottles: { data: [bottle] },
      grapes: { data: GRAPES },
      vintage_insights: { data: [{ vintage_id: "v1", grapes: ["Pinot Noir", 7] }] },
    });
    expect((await createFoundBy(db)("h1")).get("v1")!.grapes).toEqual([
      "Syrah",
      "Shiraz",
      "Pinot Noir",
      "Spätburgunder",
    ]);
    for (const table of ["bottles", "tastings", "vintage_insights"])
      expect(asked).toContain(`${table}.household_id=h1`);
    expect(asked).toContain("bottles.status=in_cellar");
  });

  it("a table that is not there yet is nothing to find; another failure is one", async () => {
    const without = fakeDb({ bottles: { data: [bottle] }, tastings: { code: "PGRST205" } });
    expect((await createFoundBy(without.db)("h1")).get("v1")).toEqual({ grapes: [], notes: [] });
    const broken = fakeDb({ bottles: { code: "57014" } });
    await expect(createFoundBy(broken.db)("h1")).rejects.toBeTruthy();
  });
});
