import {
  AddBottlesSchema,
  BottleActionSchema,
  CreateWineSchema,
  type RackUnit,
} from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { addBottle, addBottles, bottleAt, createWine, freeSpots, moveBottle } from "./bottles";
import type { ApiClient } from "./client";

const KEY = "00000000-0000-4000-8000-000000000001";
const WINE_ID = "11111111-1111-4111-8111-111111111111";
const IMAGE_ID = "22222222-2222-4222-8222-222222222222";
const RACK_ID = "33333333-3333-4333-8333-333333333333";

/** An API client that records what it was asked and answers `{}`. */
function recordingApi() {
  const calls = { get: vi.fn(), post: vi.fn(), patch: vi.fn(), postMultipart: vi.fn() };
  for (const call of Object.values(calls)) call.mockResolvedValue({});
  return { ...calls, api: calls as unknown as ApiClient };
}

describe("the bottle calls", () => {
  it("adds ONE bottle, without a place, with the key, in a body the server's own schema accepts", async () => {
    const r = recordingApi();
    await addBottle(r.api, { wineId: WINE_ID, year: 2019, imageId: IMAGE_ID, idempotencyKey: KEY });
    const [path, body] = r.post.mock.calls[0] as unknown as [string, unknown];
    expect(path).toBe("/bottles");
    expect(body).toEqual({
      wineId: WINE_ID,
      year: 2019,
      quantity: 1,
      locationId: null,
      imageId: IMAGE_ID,
      idempotencyKey: KEY,
    });
    expect(AddBottlesSchema.safeParse(body).success).toBe(true);
  });

  it("leaves the photo out when there is none", async () => {
    const r = recordingApi();
    await addBottle(r.api, { wineId: WINE_ID, year: null, imageId: null, idempotencyKey: KEY });
    const [, body] = r.post.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(body).not.toHaveProperty("imageId");
    expect(AddBottlesSchema.safeParse(body).success).toBe(true);
  });

  it("moves with the plain bottle action, in a body the server's own schema accepts", async () => {
    const r = recordingApi();
    await moveBottle(r.api, "bottle/1", { locationId: RACK_ID, row: 1, col: 2 });
    const [path, body] = r.patch.mock.calls[0] as unknown as [string, unknown];
    expect(path).toBe("/bottles/bottle%2F1");
    expect(BottleActionSchema.safeParse(body).success).toBe(true);
    expect(body).toEqual({ action: "move", to: { locationId: RACK_ID, row: 1, col: 2 } });
  });

  it("creates a wine through POST /wines", async () => {
    const r = recordingApi();
    const wine = { producer: "P", name: "N", type: "red" as const };
    await createWine(r.api, wine);
    expect(r.post).toHaveBeenCalledWith("/wines", wine, undefined);
    expect(CreateWineSchema.safeParse(wine).success).toBe(true);
  });
});

describe("free spots", () => {
  const unit = (bottles: { row: number | null; col: number | null }[]): RackUnit => ({
    id: "rack",
    label: "Rack",
    kind: "rack",
    rows: 2,
    cols: 2,
    capacity: 4,
    used: bottles.length,
    free: 4 - bottles.length,
    bottles: bottles.map((b, i) => ({
      bottleId: `b${i}`,
      vintageId: "v",
      producer: "P",
      wineName: "W",
      type: "red",
      year: null,
      region: null,
      countryCode: null,
      image: null,
      ...b,
    })),
  });

  it("lists every spot no bottle holds, shelf by shelf", () => {
    expect(freeSpots(unit([{ row: 1, col: 2 }]))).toEqual([
      { locationId: "rack", row: 1, col: 1 },
      { locationId: "rack", row: 2, col: 1 },
      { locationId: "rack", row: 2, col: 2 },
    ]);
    expect(bottleAt(unit([{ row: 1, col: 2 }]), 1, 2)?.bottleId).toBe("b0");
    expect(bottleAt(unit([]), 1, 1)).toBeNull();
  });
});

describe("a scan's add with its details", () => {
  it("sends how many, where, the price, the date and the scanned photo, in a body the server accepts", async () => {
    const r = recordingApi();
    await addBottles(r.api, {
      wineId: WINE_ID,
      year: 2019,
      quantity: 3,
      locationId: RACK_ID,
      slot: null,
      priceCents: 1250,
      purchasedAt: "2026-12-01",
      imageId: IMAGE_ID,
      idempotencyKey: KEY,
    });
    const [, body] = r.post.mock.calls[0] as unknown as [string, unknown];
    expect(body).toEqual({
      wineId: WINE_ID,
      year: 2019,
      quantity: 3,
      locationId: RACK_ID,
      priceCents: 1250,
      purchasedAt: "2026-12-01",
      imageId: IMAGE_ID,
      idempotencyKey: KEY,
    });
    expect(AddBottlesSchema.safeParse(body).success).toBe(true);
  });
});
