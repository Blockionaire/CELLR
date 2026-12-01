/**
 * Wall-clock timing of servingFactsBlock on a large cellar: NOT part of `pnpm test` or the pull-request job (a busy
 * runner can make any time comparison flake). The pull-request job proves the same thing by counting
 * (annotate.test.ts, "finding the wines asked about, fast, in a large cellar": how many wines are read with the
 * knowledge). This file keeps the end-to-end check that the whole of finding them, the cheap pass over every label
 * included, stays a small part of reading the cellar. Run it by hand on a quiet machine:
 *
 *   pnpm --filter @cellr/domain test:timing
 */
import { describe, expect, it } from "vitest";
import type { CellarItem, DrinkSummary, WineType } from "../cellar";
import type { InsightOutput } from "../insights";
import type { ChatMessage } from "../sommelier";
import { WINE_KNOWLEDGE } from "../pairing-engine/knowledge";
import { readWine } from "../pairing-engine/wine";
import { servingFactsBlock } from "./annotate";

const NOW = new Date("2026-11-19T18:00:00Z");
let n = 0;
const window_ = (over: Partial<DrinkSummary> = {}): DrinkSummary => ({
  source: "estimate",
  reliable: false,
  uncertain: false,
  phase: "peak",
  from: 2022,
  until: 2031,
  urgency: 5,
  yearsUntilOpen: -4,
  yearsLeft: 5,
  position: 0.5,
  ...over,
});
const wine = (over: Partial<CellarItem> & { wineName: string; type: WineType }): CellarItem => ({
  vintageId: `${(0x500000 + ++n).toString(16)}aa-0000-4000-8000-000000000000`,
  wineId: `w${n}`,
  producer: "Domaine Exemple",
  year: 2021,
  region: null,
  appellation: null,
  countryCode: null,
  count: 2,
  places: ["Wine fridge"],
  unplaced: 0,
  image: null,
  favorite: false,
  rating: null,
  drink: window_(),
  ...over,
});
const none = new Map<string, InsightOutput>();
const ask = (text: string): ChatMessage[] => [{ role: "user", text }];
const refs = (items: CellarItem[]) => (id: string) => {
  const i = items.findIndex((x) => x.vintageId === id);
  return i < 0 ? null : `r${i}`;
};
const block = (messages: ChatMessage[], items: CellarItem[]) =>
  servingFactsBlock(messages, items, refs(items), { profiles: none, now: NOW });

describe("finding the wines asked about, fast, in a large cellar (wall clock)", () => {
  const big = (n: number): CellarItem[] => {
    const places: Array<[string, string, string, string]> = [
      ["Barolo", "Barolo", "Piedmont", "IT"],
      ["Chablis", "Chablis", "Burgundy", "FR"],
      ["Pauillac", "Pauillac", "Bordeaux", "FR"],
      ["Rioja Reserva", "Rioja", "Rioja", "ES"],
      ["Morgon", "Morgon", "Beaujolais", "FR"],
    ];
    return Array.from({ length: n }, (_, i) => {
      const [name, appellation, region, countryCode] = places[i % places.length]!;
      return wine({
        producer: `Producteur Numéro ${i}`,
        wineName: `${name} Cuvée ${i}`,
        type: name === "Chablis" ? "white" : "red",
        year: 2000 + (i % 20),
        appellation,
        region,
        countryCode,
      });
    });
  };
  const cellar = big(3000);
  cellar[1717] = { ...cellar[1717]!, producer: "Côte-Rôtie Jamet", wineName: "Côte Brune" };
  // What the old way cost: every wine read with the knowledge before knowing which ones are asked about (about
  // 90 ms at 3,000 wines). A wine's reading does not depend on the others, and the first n wines have the cellar's
  // own mix (the five places take turns), so reading a tenth of the cellar costs a tenth of reading them all: each
  // test compares with that share, read for real, instead of reading every wine and dividing (a sixth of the work).
  const reading = (n: number) => () =>
    cellar.slice(0, n).map((i) =>
      readWine(
        {
          type: i.type,
          name: i.wineName,
          region: i.region,
          appellation: i.appellation ?? null,
          countryCode: i.countryCode,
          profile: null,
        },
        WINE_KNOWLEDGE,
      ),
    );
  /**
   * What `f` and `reference` each cost: both run once unmeasured, then five times each, in turns, so a busy machine
   * slows both alike; the fastest run of each counts, so a run the machine happened to interrupt does not.
   */
  const timed = (f: () => unknown, reference: () => unknown) => {
    f();
    reference();
    let cost = Infinity;
    let against = Infinity;
    for (let run = 0; run < 5; run++) {
      let start = performance.now();
      f();
      cost = Math.min(cost, performance.now() - start);
      start = performance.now();
      reference();
      against = Math.min(against, performance.now() - start);
    }
    return { cost, against };
  };
  it("a question naming a producer reads only that wine: a small part of reading them all", () => {
    const b = block(ask("How should I serve the Jamet?"), cellar)!;
    expect(b.vintageIds).toEqual([cellar[1717]!.vintageId]);
    // Accents in the label do not hide it: "cote" finds "Côte".
    expect(block(ask("Hoe koud moet de Cote Brune?"), cellar)!.vintageIds).toEqual([
      cellar[1717]!.vintageId,
    ]);
    // Measured at about 1.5 ms against about 90 ms (3,000 wines, this machine): at least ten times less, so less
    // than reading a tenth of them.
    const { cost, against } = timed(
      () => block(ask("How should I serve the Jamet?"), cellar),
      reading(cellar.length / 10),
    );
    expect(cost).toBeLessThan(against);
  });
  it("a question naming no wine of the cellar costs no reading of the cellar either", () => {
    expect(block(ask("At what temperature should I serve a Riesling?"), cellar)).toBeNull();
    const { cost, against } = timed(
      () => block(ask("At what temperature should I serve a Riesling?"), cellar),
      reading(cellar.length / 5),
    );
    expect(cost).toBeLessThan(against);
  });
  it("a grape the labels do not carry reads only the wines that could be it", () => {
    // 600 Barolos could be nebbiolo and are read; the Chablis, Pauillac, Rioja and Morgon are not (about 15 ms).
    expect(block(ask("How should I serve my nebbiolo?"), cellar)).toBeNull();
    const { cost, against } = timed(
      () => block(ask("How should I serve my nebbiolo?"), cellar),
      reading(cellar.length / 2),
    );
    expect(cost).toBeLessThan(against);
  });
});
