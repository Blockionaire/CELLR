import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { leavingBatch } from "./leaving-batch";

const flow = (left: { photos: number; bottles: number } | null) => ({
  unfinished: vi.fn(async () => left),
  abandon: vi.fn(async () => undefined),
});

describe("a household left with an unfinished batch", () => {
  it("deletes the batch only once the household was left, and only what was warned about", async () => {
    const batch = flow({ photos: 2, bottles: 7 });
    const leaving = await leavingBatch(batch, "house-a");
    expect(leaving.left).toEqual({ photos: 2, bottles: 7 });
    expect(batch.abandon).not.toHaveBeenCalled();
    await leaving.gone();
    expect(batch.abandon).toHaveBeenCalledExactlyOnceWith("house-a");
  });

  it("deletes nothing that nobody was warned about", async () => {
    const nothing = flow(null);
    const silent = {
      unfinished: vi.fn(() => Promise.reject(new Error("the keychain did not answer"))),
      abandon: vi.fn(async () => undefined),
    };
    for (const batch of [nothing, silent]) {
      const leaving = await leavingBatch(batch, "house-a");
      expect(leaving.left).toBeNull();
      await leaving.gone();
      expect(batch.abandon).not.toHaveBeenCalled();
    }
    expect((await leavingBatch(nothing, null)).left).toBeNull();
  });

  it("goes on when the iPhone could not delete it: it is asked about in the other household", async () => {
    const batch = {
      ...flow({ photos: 1, bottles: 1 }),
      abandon: () => Promise.reject(new Error()),
    };
    await expect((await leavingBatch(batch, "house-a")).gone()).resolves.toBeUndefined();
  });

  it("every way out of a household in these screens warns first, and lets the batch go before the app moves on", () => {
    const read = (file: string) =>
      readFileSync(join(__dirname, file), "utf8").replace(/\r\n/g, "\n");
    for (const file of ["households-screen.tsx", "add-household-screen.tsx"])
      expect(read(file)).toMatch(
        /warn\(scope\.householdId,[^]*await batch\.gone\(\);[^]*afterSwitch\(/,
      );
    const household = read("household-screen.tsx");
    expect(household.match(/warn\(detail\.id,/g)).toHaveLength(2);
    expect(household).toMatch(/await batch\?\.gone\(\);\s*await settleActive\(/);
    expect(household).toMatch(/await batch\.gone\(\);\s*await settleActive\(/);
  });
});
