import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/clients";
import { createExportRepository } from "./repository";

type Row = Record<string, unknown>;

/** The two tables, as the data API gives them for one household. */
function database(tables: Record<string, Row[] | { code: string }>) {
  const from = (table: string) => {
    const found = tables[table]!;
    let rows = Array.isArray(found) ? found : [];
    const query = {
      select: () => query,
      eq: (column: string, value: unknown) => {
        rows = rows.filter((r) => r[column] === value);
        return query;
      },
      order: () => query,
      range: async (a: number, b: number) =>
        Array.isArray(found)
          ? { data: rows.slice(a, b + 1), error: null }
          : { data: null, error: found },
    };
    return query;
  };
  return { from } as unknown as Db;
}

const output = (summary: string) => ({
  ...{ summary, style: "", grapes: [], tasting: "", serving: null, decantMinutes: null },
  ...{ pairings: [], aging: "", confidence: "high" },
});
const EN = output("This is the second wine of the estate, with depth and a long finish.");
const NL = output("Dit is een krachtige rode wijn met diepte en een lange afdronk.");
const main = (vintage: string, over: Row = {}): Row => ({
  ...{ household_id: "h1", vintage_id: vintage, output: EN, generated_at: "2026-12-01" },
  wine_vintages: { year: 2015, wines: { name: `Wine ${vintage}`, producers: { name: "P" } } },
  ...over,
});
const text = (vintage: string, language: string, over: Row = {}): Row => ({
  ...{ household_id: "h1", vintage_id: vintage, language, output: NL, model: "m" },
  ...{ generated_at: "2026-12-05", ...over },
});

describe("the wine profiles in the export", () => {
  it("has every language of every wine, by name, and only this household's", async () => {
    const db = database({
      vintage_insights: [
        main("v1"),
        main("v2", { output: null }), // only a value of their own: no text
        main("v3", { output: output("Cassis.") }),
        main("v9", { household_id: "h2" }),
      ],
      vintage_profile_texts: [
        text("v1", "nl"),
        text("v1", "und-1", { output: output("Cederhout.") }),
        text("v9", "nl", { household_id: "h2" }),
      ],
    });
    const rows = await createExportRepository(db).profiles("h1");
    expect(rows.map((r) => [r.producer, r.wine, r.year, r.language, r.output.summary])).toEqual([
      ["P", "Wine v1", 2015, "en", EN.summary],
      ["P", "Wine v1", 2015, "nl", NL.summary],
      ["P", "Wine v1", 2015, null, "Cederhout."],
      ["P", "Wine v3", 2015, null, "Cassis."],
    ]);
  });

  it("before 0101 it has the one text of each wine; any other failure is an error, never half an export", async () => {
    const vintage_insights = [main("v1")];
    const before = database({ vintage_insights, vintage_profile_texts: { code: "PGRST205" } });
    expect(await createExportRepository(before).profiles("h1")).toHaveLength(1);
    const broken = database({ vintage_insights, vintage_profile_texts: { code: "57014" } });
    await expect(createExportRepository(broken).profiles("h1")).rejects.toBeTruthy();
  });
});
