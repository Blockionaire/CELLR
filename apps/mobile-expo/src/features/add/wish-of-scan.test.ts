import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ScanDraft } from "../../scan/store";
import { mayWish, wishOf } from "./wish-of-scan";

describe("a scanned wine as a wish", () => {
  it("names its vintage only when there is one: none, or one half typed, is any vintage", () => {
    const plain = { note: null, maxPriceCents: null };
    expect(wishOf({ year: 2019 }, true)).toEqual({ year: 2019, ...plain });
    expect(wishOf({ year: 2019 }, false)).toEqual({ year: null, ...plain });
    expect(wishOf({ year: null }, true)).toEqual({ year: null, ...plain });
  });

  it("is offered for a label with an answer, and not once its bottles were sent", () => {
    const read = { result: {}, saved: null, attempts: 0 } as unknown as ScanDraft;
    expect(mayWish(read)).toBe(true);
    expect(mayWish({ ...read, result: null })).toBe(false);
    expect(mayWish({ ...read, attempts: 1 })).toBe(false);
    expect(mayWish({ ...read, saved: {} as ScanDraft["saved"] })).toBe(false);
  });
});

/** Read from the source: a screen cannot be rendered in these tests. */
describe("every dead end has a way on", () => {
  const read = (...path: string[]) =>
    readFileSync(join(__dirname, "..", ...path), "utf8").replace(/\s+/g, " ");

  it("a photo that was not read is filled in under it, in one tap, alone and in a batch", () => {
    expect(read("add", "scanner-screen.tsx")).toContain("flow.byHand()");
    const batch = read("add", "batch-screen.tsx");
    expect(batch).toContain("{canFillIn(batch, item) ? (");
    expect(batch).toContain('flow.byHand(item.key); onOpen("producer");');
  });

  it("a search without a result takes its words along to the add by hand", () => {
    expect(read("cellar", "cellar-screen.tsx")).toContain(
      'router.push({ pathname: "/add", params: { name: query.trim() } })',
    );
    expect(read("places", "fill-spot-sheet.tsx")).toContain(
      "...(query.trim() && found.length === 0 ? { name: query.trim() } : {}),",
    );
    expect(read("add", "add-screen.tsx")).toContain("search={nameOfAdd(params)}");
  });

  it("a wine that is not at hand, and an empty cellar at dinner, lead to the add by hand", () => {
    expect(read("add", "add-screen.tsx")).toContain("onAnyway={() => setAnyway(true)}");
    expect(read("dinner", "answer-screen.tsx")).toContain('onPress={() => router.push("/add")}');
  });

  it("the review stays behind a saved wish, so that Undo brings it back as it was", () => {
    const scanner = read("add", "scanner-screen.tsx");
    expect(scanner).toContain('display: "none"');
    expect(scanner).toContain("<ToWishlist");
    expect(scanner).toContain("<WishedDone");
  });
});
