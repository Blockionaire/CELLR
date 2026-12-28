import type { ScanResult, WineSummary } from "@cellr/domain";
import { expect, it, vi } from "vitest";
import { nearOf, stateOf, type Batch, type BatchItem } from "./batch";
import { newItem } from "./batch-item";
import { defaultChoice } from "./flow";
import { reviewOf } from "./review";

/** How many wines were compared with the fields of a new one. */
const compared = vi.hoisted(() => ({ wines: 0 }));
vi.mock("./review", async (original) => {
  const review = await original<typeof import("./review")>();
  return {
    ...review,
    nearlyOwn: (...args: Parameters<typeof review.nearlyOwn>) => {
      compared.wines += args[1].length;
      return review.nearlyOwn(...args);
    },
  };
});

const wine = (id: string, name: string): WineSummary => ({
  id,
  producer: `Domaine ${name}`,
  name,
  type: "red",
  countryCode: "FR",
  region: "Bourgogne",
});

const PHOTOS = 150;
const CELLAR = 400;

/** 150 photos of wines nobody has, half of them added already. */
function newWines(): Batch {
  const items = Array.from({ length: PHOTOS }, (_, i): BatchItem => {
    const result = {
      image: { id: `image-${i}`, blurColor: null, width: 1200, height: 1600 },
      outcome: "new",
      facts: {
        producer: `Domaine Nouveau ${i}`,
        name: `Climat ${i}`,
        year: 2019,
        nonVintage: false,
        type: "red",
        countryCode: "FR",
        region: "Bourgogne",
        appellation: null,
        grapes: [],
        abv: null,
        volumeMl: null,
        confidence: { producer: "high", name: "high", year: "high" },
      },
      matches: [],
      reason: null,
      labelCorners: null,
    } as unknown as ScanResult;
    const { start, startsNew } = reviewOf(result);
    return {
      ...newItem(`key-${i}`, i + 1, { uri: "file:///p.jpg", width: 3, height: 4 } as never),
      read: "read",
      result,
      choice: defaultChoice(result),
      fields: start,
      editingNew: startsNew,
      year: 2019,
      vintageSet: true,
      createdWine: i % 2 === 0 ? wine(`made-${i}`, `Climat ${i}`) : null,
    };
  });
  return { id: 1, items, stop: null } as unknown as Batch;
}

it("150 rows compare a new wine with the cellar and the batch once, not again at every change", () => {
  const own = Array.from({ length: CELLAR }, (_, i) => wine(`own-${i}`, `Cuvée ${i}`));
  /** What the list does at every change: each photo's state (without the cellar), and its card (with it). */
  const draw = (batch: Batch) => {
    compared.wines = 0;
    for (const item of batch.items) {
      stateOf(batch, item);
      nearOf(batch, item, own);
    }
    return compared.wines;
  };
  const batch = newWines();
  const made = PHOTOS / 2;
  expect(draw(batch)).toBe(PHOTOS * (CELLAR + made));

  // a count changed on one photo: nothing to compare
  const [first, second, ...rest] = batch.items;
  const counted = { ...batch, items: [{ ...first!, quantity: 6 }, second!, ...rest] };
  expect(draw(counted)).toBe(0);

  // one more wine made: only that one
  const oneMore = {
    ...counted,
    items: [counted.items[0]!, { ...second!, createdWine: wine("made-1", "Climat 1") }, ...rest],
  };
  expect(draw(oneMore)).toBe(PHOTOS);
  expect(draw({ ...oneMore })).toBe(0);
});
