/**
 * Wall-clock timing of prepareAnswerCheck on a large cellar: NOT part of `pnpm test` or the pull-request job (a busy
 * runner can make any time comparison flake). The pull-request job proves by counting that the cellar is indexed
 * once, with the same work per wine at any size, and that checking a text does not touch the cellar again
 * (sommelier-check.review.test.ts, "indexes a large cellar once"). What only a clock shows is kept here: that the
 * index's own work between its maps stays linear (the index before 7a89797 compared every producer group with every
 * other one, about 280 ms at 3,000 wines, without reading a wine more often), and the absolute bounds. Run it by hand
 * on a quiet machine:
 *
 *   pnpm --filter @cellr/domain test:timing
 */
import { describe, expect, it } from "vitest";
import { cellarDigest } from "./sommelier";
import { prepareAnswerCheck } from "./sommelier-check";
import { CELLAR, NOW, cellarItem } from "./sommelier-check.fixtures";

describe("prepareAnswerCheck (wall clock)", () => {
  it("indexes a large cellar once, in time that grows with its size, and checks each text quickly", () => {
    const regions = [
      "Bordeaux",
      "Piedmont",
      "Rioja",
      "Mosel",
      "Champagne",
      "Tuscany",
      "Loire",
      "Rhône",
    ];
    const cellar = (size: number, salt: string) => [
      ...CELLAR,
      ...Array.from({ length: size }, (_, i) =>
        cellarItem({
          producer: `Domaine ${["Alpha", "Beta", "Gamma", "Delta"][i % 4]} ${salt}${i % 700}`,
          wineName: `Cuvée ${["Rouge", "Blanc", "Vieilles Vignes", "Les Clos"][i % 4]} ${salt}${i}`,
          region: regions[i % 8]!,
          year: 1990 + (i % 34),
          places: [`Rack ${i % 5}`],
        }),
      ),
    ];
    /**
     * What one index build of a cellar of this size costs, from `times` builds timed together, each on a cellar
     * not seen before (no cached words).
     */
    const indexTime = (size: number, salt: string, times = 1) => {
      const cellars = Array.from({ length: times }, (_, n) => {
        const items = cellar(size, `${size}${salt}${n}`);
        return { items, digest: cellarDigest(items, "lamb") };
      });
      const started = performance.now();
      for (const { items, digest } of cellars)
        prepareAnswerCheck({ digest, items, budget: null, now: NOW });
      return (performance.now() - started) / times;
    };
    indexTime(300, "w", 3); // warm up the code itself
    // The small cellar is timed as ten builds in one go, so both measurements last about as long: on a busy
    // machine a single short build could slip in between two interruptions where the long one cannot, and the
    // ratio would measure the machine. The fastest of three of each, small and large in turns.
    let small = Infinity;
    let large = Infinity;
    for (const salt of ["a", "b", "c"]) {
      small = Math.min(small, indexTime(300, salt, 10));
      large = Math.min(large, indexTime(3000, salt));
    }
    // Ten times the wines may take about ten times as long, not more than 17 times. Measured on two cores, quiet and
    // beside two busy loops (25 runs each): the index as it is 7.6–13.3; the index before 7a89797, which looked a
    // producer up over every group for every group (about 280 ms at 3,000 wines), 22–41. The bar sits between the
    // two; at 25 that regression passed 9 times in 25. What it is meant to catch: an index that at 3,000 wines costs
    // twice its linear time or more (a ratio near 20 and up). The absolute bound only catches the gross case on
    // a busy machine.
    expect(large / Math.max(small, 0.5)).toBeLessThan(17);
    expect(large).toBeLessThan(1500);

    const items = cellar(3000, "q");
    const big = prepareAnswerCheck({
      digest: cellarDigest(items, "lamb"),
      items,
      budget: null,
      now: NOW,
    });
    big({ text: "Lovely with lamb.", bottles: [], buy: [] });
    const t = performance.now();
    for (let k = 0; k < 20; k += 1) big({ text: "Lovely with lamb.", bottles: [], buy: [] });
    expect((performance.now() - t) / 20).toBeLessThan(5);
    expect(
      big({ text: "You have 5 bottles of the Albe.", bottles: [], buy: [] }).check.codes,
    ).toEqual(["wrong-count"]);
  });
});
