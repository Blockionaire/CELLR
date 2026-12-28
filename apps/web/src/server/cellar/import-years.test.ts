import { DomainError, type ImportPlan } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { findCatalogue } from "./import-run";
import { NEW_YEARS } from "./import-years";
import type { CellarRepository } from "./types";

/** Years of catalogue wines in an import: asked of the server's narrow step, and never a reason to refuse a file. */
const next = new Date().getFullYear() + 1;

/** A catalogue with these wines and the years it lists of them; every other wine is the household's own. */
function setup(catalogue: Record<string, Array<number | null>>) {
  const own = new Set<string>(); // also of a catalogue wine, once it had to be
  const step = vi.fn<CellarRepository["catalogVintage"]>(async (wine, year) => `${wine}/${year}`);
  const added = vi.fn<CellarRepository["findOrCreateVintages"]>(async (wanted) =>
    wanted.map((w) => {
      if (w.wineId.startsWith("shared:")) throw new DomainError("FORBIDDEN");
      return `${w.wineId}/${w.year}`;
    }),
  );
  const repo = {
    findOrCreateProducers: async (_, wanted) => wanted.map((w) => `p:${w.name}`),
    findOrCreateWines: async (_, wanted, ownOnly) =>
      wanted.map(({ input: { name } }) => {
        if (ownOnly) own.add(name);
        const catalog = name in catalogue && !own.has(name);
        return { id: `${catalog ? "shared" : "own"}:${name}`, catalog };
      }),
    findVintages: async (wanted) =>
      wanted.map((w) =>
        catalogue[w.wineId.replace("shared:", "")]!.includes(w.year)
          ? `${w.wineId}/${w.year}`
          : null,
      ),
    findOrCreateVintages: added,
    catalogVintage: step,
  } satisfies Partial<CellarRepository>;
  const bring = (bottles: Array<[string, number | null]>, tastings: typeof bottles = []) => {
    const rows = (list: typeof bottles) => list.map(([wineKey, year]) => ({ wineKey, year }));
    const names = [...new Set([...bottles, ...tastings].map(([name]) => name))];
    const plan = {
      wines: names.map((name) => ({ key: name, name, producer: "P", type: "red" })),
      ...{ bottles: rows(bottles), tastings: rows(tastings) },
    } as unknown as ImportPlan;
    return findCatalogue(repo as unknown as CellarRepository, "home", plan);
  };
  return { bring, step, added, own };
}

describe("years of wines in the shared catalogue", () => {
  it("only a year the catalogue does not list is asked for, and only of the catalogue's wines", async () => {
    const { bring, step, added } = setup({ Known: [2015] });
    const { wineIds, vintageIds } = await bring(
      [
        ...[["Known", 2015] as [string, number], ["Known", 1999] as [string, number]],
        ["Theirs", 1999],
      ],
      [["Known", null]],
    );
    expect(step.mock.calls).toEqual([
      ["shared:Known", 1999],
      ["shared:Known", null],
    ]);
    expect(added.mock.calls[0]![0]).toMatchObject([{ wineId: "own:Theirs", year: 1999 }]);
    expect(wineIds.get("Known")).toBe("shared:Known");
    expect(Object.fromEntries(vintageIds)).toEqual({
      "Known|2015": "shared:Known/2015",
      "Known|1999": "shared:Known/1999",
      "Known|nv": "shared:Known/null",
      "Theirs|1999": "own:Theirs/1999",
    });
  });

  it.each(["FORBIDDEN", "VALIDATION"] as const)(
    "a year that is refused (%s): that wine is their own, with all its years, and the others go on",
    async (code) => {
      const { bring, step } = setup({ Odd: [2015], Fine: [] });
      step.mockImplementation(async (wine, year) => {
        if (year === 1801) throw new DomainError(code);
        return `${wine}/${year}`;
      });
      const { wineIds, vintageIds } = await bring([
        ...[["Odd", 2015] as [string, number], ["Odd", 1801] as [string, number]],
        ["Fine", 2001],
      ]);
      expect(Object.fromEntries(wineIds)).toEqual({ Odd: "own:Odd", Fine: "shared:Fine" });
      expect(Object.fromEntries(vintageIds)).toEqual({
        "Odd|2015": "own:Odd/2015",
        "Odd|1801": "own:Odd/1801",
        "Fine|2001": "shared:Fine/2001",
      });
    },
  );

  it("the step is not in the database: it is not asked again, and the file still comes in", async () => {
    const wines = Array.from({ length: 100 }, (_, i) => `W${i}`);
    const { bring, step } = setup(Object.fromEntries(wines.map((w) => [w, []])));
    step.mockResolvedValue(null);
    const { wineIds, vintageIds } = await bring(wines.map((w) => [w, 2001]));
    expect(step.mock.calls.length).toBeLessThanOrEqual(6); // those under way at that moment
    expect([...wineIds.values()]).toEqual(wines.map((w) => `own:${w}`));
    expect([...vintageIds.values()]).toEqual(wines.map((w) => `own:${w}/2001`));
  });

  it.each([new DomainError("INTERNAL"), new TypeError("fetch failed")])(
    "anything else that goes wrong refuses the import, and nothing becomes their own for it (%s)",
    async (failure) => {
      const { bring, step, added, own } = setup({ A: [], B: [] });
      step.mockRejectedValueOnce(failure);
      const file: Array<[string, number]> = [
        ["A", 2001],
        ["B", 2001],
      ];
      await expect(bring(file)).rejects.toMatchObject({ code: "INTERNAL", retryable: true });
      expect([own.size, added.mock.calls.length]).toEqual([0, 0]);
      // the next try has them in the catalogue
      expect([...(await bring(file)).wineIds.values()]).toEqual(["shared:A", "shared:B"]);
    },
  );

  it("a year that cannot be is not even asked for", async () => {
    const { bring, step } = setup({ Future: [], Coming: [] });
    const { wineIds, ownCopies } = await bring([
      ["Future", next + 1],
      ["Coming", next],
    ]);
    expect(ownCopies).toBe(1);
    expect(step.mock.calls).toEqual([["shared:Coming", next]]);
    expect(wineIds.get("Future")).toBe("own:Future");
  });

  it("one import adds so many years at most; what is over it is their own", async () => {
    const wines = Array.from({ length: 2500 }, (_, i) => `W${i}`);
    const { bring, step } = setup(Object.fromEntries(wines.map((w) => [w, []])));
    const { wineIds, vintageIds, ownCopies } = await bring(
      wines.flatMap((w): Array<[string, number]> => [
        [w, 2000],
        [w, 2001],
      ]),
    );
    expect(step).toHaveBeenCalledTimes(NEW_YEARS);
    const shared = [...wineIds.values()].filter((id) => id.startsWith("shared:"));
    expect(shared).toHaveLength(NEW_YEARS / 2);
    expect(ownCopies).toBe(wines.length - NEW_YEARS / 2);
    expect(vintageIds.size).toBe(5000);
  });
});
