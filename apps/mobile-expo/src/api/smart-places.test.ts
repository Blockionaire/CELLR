import { describe, expect, it, vi } from "vitest";
import { ApiError, type ApiClient } from "./client";
import { fetchSmartPlaces } from "./smart-places";

const answering = (get: ReturnType<typeof vi.fn>) => ({ get }) as unknown as ApiClient;

describe("what each place is built as", () => {
  it("is read with GET /smart-cellar/storage, never written", async () => {
    const get = vi.fn().mockResolvedValue([{ id: "p1" }]);
    expect(await fetchSmartPlaces(answering(get))).toEqual([{ id: "p1" }]);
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
});
