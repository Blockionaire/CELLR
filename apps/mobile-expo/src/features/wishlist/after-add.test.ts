import type { WishlistItem } from "@cellr/domain";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { wishesMet, wishFor, type Saved } from "./after-add";

const wish = (id: string, wineId: string, year: number | null) =>
  ({ id, wineId, year }) as WishlistItem;
const saved = (id: string, year: number | null) => ({ wine: { id }, year }) as Saved;

describe("the wishes a purchase meets", () => {
  const any = wish("w1", "alpha", null);
  const of2019 = wish("w2", "alpha", 2019);
  const other = wish("w3", "beta", null);
  const list = [any, of2019, other];

  it("are those for the wine, for any vintage or for the one that was bought", () => {
    expect(wishesMet([], list, [saved("alpha", 2019)])).toEqual([any, of2019]);
    expect(wishesMet([], list, [saved("alpha", 2020)])).toEqual([any]);
    expect(wishesMet([], list, [saved("alpha", null)])).toEqual([any]);
    expect(wishesMet([], list, [saved("gamma", 2019)])).toEqual([]);
    expect(wishesMet([], undefined, [saved("alpha", 2019)])).toEqual([]);
  });

  it("are asked about once each, however many photos were of that wine", () => {
    const batch = [saved("alpha", 2019), saved("alpha", 2019), saved("beta", 2001)];
    expect(wishesMet([], list, batch)).toEqual(list);
  });

  it("stay on the screen once answered, and one put back with Undo is not asked about again", () => {
    const known = wishesMet([], list, [saved("alpha", 2020)]);
    // taken off, and the list was read again
    expect(wishesMet(known, [of2019, other], [saved("alpha", 2020)])).toBe(known);
    // put back: a new wish with the same words
    const back = wish("w9", "alpha", null);
    expect(wishesMet(known, [back, of2019, other], [saved("alpha", 2020)])).toBe(known);
  });

  it("keep the wish 'Bought it' was tapped on, also when another vintage was bought", () => {
    expect(wishesMet([of2019], list, [saved("alpha", 2021)])).toEqual([of2019, any]);
  });
});

describe("the wish a wine's page speaks of", () => {
  const list = [wish("any", "alpha", null), wish("y", "alpha", 2019), wish("b", "beta", null)];

  it("is the one for this vintage, else for any, and never another year's", () => {
    expect(wishFor(list, { wineId: "alpha", year: 2019 })?.id).toBe("y");
    expect(wishFor(list, { wineId: "alpha", year: 2020 })?.id).toBe("any");
    expect(wishFor(list.slice(1), { wineId: "alpha", year: 2020 })).toBeNull();
    expect(wishFor(undefined, { wineId: "alpha", year: 2020 })).toBeNull();
  });
});

describe("where it is asked", () => {
  const source = (...path: string[]) => readFileSync(join(__dirname, "..", ...path), "utf8");

  it("after every way to add: by hand, one scan and many at once", () => {
    for (const file of ["add-screen.tsx", "scanner-screen.tsx", "batch-screen.tsx"]) {
      expect(source("add", file), file).toContain("<WishesAfterAdd");
      expect(source("add", file), file).toContain(
        'import { WishesAfterAdd } from "../wishlist/wishes-after-add";',
      );
    }
  });

  it("nothing leaves the list unasked: only a tap takes a wish off", () => {
    const question = source("wishlist", "wishes-after-add.tsx");
    expect(question).not.toContain("useEffect");
    expect(question.match(/takeOff\(/g)).toHaveLength(1);
    expect(question).toMatch(/onPress=\{\(\) => void take\(\)\}/);
  });
});
