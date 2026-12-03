import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));

const { initialWhereAt } = await import("./vintage-screen");

/**
 * `/cellar/[vintageId]?where=1` opens the existing "where is it?" sheet as the page arrives (the way `?pick=1` opens
 * its flow). It is ignored when no bottle has a located spot: there is nothing to show. In a browser:
 * e2e/sommelier-interactive.spec.ts.
 */
const at = (id: string, locationId: string | null, row: number | null, col: number | null) => ({
  id,
  locationId,
  locationLabel: locationId === null ? null : "Wijnkast",
  row,
  col,
});

describe("initialWhereAt (?where=1)", () => {
  it("not asked: nothing opens", () => {
    expect(initialWhereAt(false, [at("b1", "u1", 1, 1)])).toBeNull();
  });

  it("asked, and a bottle has a spot: the sheet opens on the located spots", () => {
    const where = initialWhereAt(true, [at("b1", "u1", 2, 3), at("b2", null, null, null)]);
    expect(where?.spots.map((s) => s.id)).toEqual(["b1"]);
    expect(where?.unplaced).toBe(1);
  });

  it("a bottle in a place without a slot counts, exactly as for the page's own button", () => {
    expect(initialWhereAt(true, [at("b1", "u1", null, null)])?.spots).toHaveLength(1);
  });

  it("asked, but no bottle has a spot, or there are no bottles: ignored", () => {
    expect(initialWhereAt(true, [at("b1", null, null, null)])).toBeNull();
    expect(initialWhereAt(true, [])).toBeNull();
  });
});
