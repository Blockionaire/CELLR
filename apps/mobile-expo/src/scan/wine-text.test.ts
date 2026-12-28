import { MATCH, scoreWine, type LabelFacts, type WineSummary } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { mayBeStrong } from "./wine-text";

const ESTATES = ["Domaine", "Château", "Bodegas", "Weingut"];
const HOUSES = [
  "Margelle",
  "Riscou",
  "Lerou",
  "Pennefold",
  "Toresque",
  "Gigondel",
  "Müllers",
  "D'Orval",
];
const NAMES = [
  "Grand Vin",
  "Cuvée Spéciale",
  "Reserva",
  "Vieilles Vignes",
  "Blanc de Blancs",
  "Bin 38",
];
const wines: WineSummary[] = ESTATES.flatMap((estate, e) =>
  HOUSES.flatMap((house, h) =>
    NAMES.map((name, n) => ({
      id: `${e}-${h}-${n}`,
      producer: `${estate} ${house}`,
      name: n % 2 ? name : `${name} ${HOUSES[(h + n) % HOUSES.length]}`,
      type: "red" as const,
      countryCode: "FR",
      region: null,
    })),
  ),
);

/** Texts as a label or a person gets them wrong: a letter gone, one doubled, one swapped, a word left out. */
const slips = (text: string): string[] => {
  const at = Math.floor(text.length / 2);
  return [
    text,
    text.slice(0, at) + text.slice(at + 1),
    text.slice(0, at) + text[at] + text.slice(at),
    `${text.slice(0, -1)}x`,
    text.split(" ").slice(-1)[0]!,
  ];
};

describe("the quick look before comparing a wine with a whole cellar", () => {
  it("leaves out no wine the real comparison would call the same", () => {
    let strong = 0;
    const missed: string[] = [];
    for (const wine of wines.filter((_, i) => i % 37 === 0))
      for (const producer of slips(wine.producer))
        for (const name of slips(wine.name)) {
          const facts = { producer, name, type: "red", countryCode: "FR" } as LabelFacts;
          const kept = new Set(mayBeStrong({ producer, name }, wines));
          for (const other of wines)
            if (scoreWine(facts, other) >= MATCH.strong) {
              strong += 1;
              if (!kept.has(other))
                missed.push(`${producer} / ${name} -> ${other.producer} / ${other.name}`);
            }
        }
    expect(missed).toEqual([]);
    expect(strong).toBeGreaterThan(100);
  });

  it("leaves most of a cellar out", () => {
    const kept = mayBeStrong({ producer: "Domaine Margele", name: "Vieilles Vigne" }, wines);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(wines.length / 10);
  });
});
