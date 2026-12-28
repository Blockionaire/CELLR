import { describe, expect, it, vi } from "vitest";
import { ApiError, type ApiClient } from "./client";
import { fetchSmartPlaces, readSmartPlaces } from "./smart-places";

const place = (over: Record<string, unknown> = {}) => ({
  id: "p1",
  label: "Wine fridge",
  kind: "fridge",
  templateId: "cooler_dual",
  layoutTemplateId: "cooler_dual",
  rows: 8,
  cols: 6,
  arrangementKnown: true,
  appearance: { v: 1, material: "metal", color: "stainless", lighting: "cool", door: "glass" },
  zones: [
    { fromRow: 1, toRow: 3, purpose: "serving", targetTempC: 8 },
    { fromRow: 4, toRow: 8, purpose: "storage", targetTempC: 12.5 },
  ],
  ...over,
});

const answering = (get: ReturnType<typeof vi.fn>) => ({ get }) as unknown as ApiClient;

describe("what each place is built as", () => {
  it("is read with GET /smart-cellar/storage, never written", async () => {
    const get = vi.fn().mockResolvedValue([place()]);
    expect(await fetchSmartPlaces(answering(get))).toEqual([place()]);
    expect(get).toHaveBeenCalledWith("/smart-cellar/storage", undefined);
  });

  it("is not known where the Smart Cellar API is closed (404) or not for this person (403)", async () => {
    for (const status of [404, 403]) {
      const get = vi.fn().mockRejectedValue(new ApiError("NOT_FOUND", "", false, null, status));
      expect(await fetchSmartPlaces(answering(get))).toBeNull();
    }
  });

  it("is an error like any read's when something else goes wrong", async () => {
    const get = vi.fn().mockRejectedValue(new ApiError("INTERNAL", "", true, null, 500));
    await expect(fetchSmartPlaces(answering(get))).rejects.toBeInstanceOf(ApiError);
    const offline = vi.fn().mockRejectedValue(new ApiError("NETWORK", "", true));
    await expect(fetchSmartPlaces(answering(offline))).rejects.toBeInstanceOf(ApiError);
  });

  it("is not known when the answer is not a list, and never the error screen", async () => {
    for (const answer of [null, {}, "places", 3]) {
      const get = vi.fn().mockResolvedValue(answer);
      expect(await fetchSmartPlaces(answering(get))).toBeNull();
    }
  });
});

describe("an answer of a shape this version does not know", () => {
  it("leaves out a place it cannot read: drawn as its kind, rows and columns", () => {
    expect(
      readSmartPlaces([null, 3, { id: 7 }, place({ rows: "8" }), place({ id: "p2" })]),
    ).toEqual([place({ id: "p2" })]);
    expect(readSmartPlaces([place({ arrangementKnown: undefined })])).toEqual([]);
  });

  it("has no zones when one of them is not a zone (a null zone, an odd purpose), and the default look", () => {
    const [a] = readSmartPlaces([place({ zones: [null, { fromRow: 4, toRow: 8 }] })])!;
    expect(a?.zones).toEqual([]);
    const [b] = readSmartPlaces([place({ zones: "none", appearance: { v: 9 } })])!;
    expect(b?.zones).toEqual([]);
    expect(b?.appearance).toBeNull();
  });
});

describe("a zone with fields a newer website adds", () => {
  it("keeps the zone: what this version does not know is left aside", () => {
    const zones = [
      { fromRow: 1, toRow: 3, purpose: "serving", targetTempC: 8, humidity: 60 },
      { fromRow: 4, toRow: 8, purpose: "storage", targetTempC: 12.5, label: "Keepers" },
    ];
    expect(readSmartPlaces([place({ zones })])![0]!.zones).toEqual([
      { fromRow: 1, toRow: 3, purpose: "serving", targetTempC: 8 },
      { fromRow: 4, toRow: 8, purpose: "storage", targetTempC: 12.5 },
    ]);
  });
});
