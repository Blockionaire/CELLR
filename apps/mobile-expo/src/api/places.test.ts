import { BottleActionSchema, CreateStorageSchema, UpdateStorageSchema } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./client";
import { createApiClient } from "./client";
import {
  createPlace,
  deletePlace,
  moveBottleTo,
  placeUnplaced,
  NO_PLACE,
  swapBottles,
  updatePlace,
} from "./places";

const PLACE_ID = "33333333-3333-4333-8333-333333333333";

/** An API client that records what it was asked and answers `{}`. */
function recordingApi() {
  const calls = { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() };
  for (const call of Object.values(calls)) call.mockResolvedValue({});
  return { ...calls, api: calls as unknown as ApiClient };
}

describe("the place calls", () => {
  it("create a place with POST /storage, in a body the server's own schema accepts", async () => {
    const r = recordingApi();
    const place = { label: "Wine fridge", kind: "fridge" as const, rows: 5, cols: 4 };
    await createPlace(r.api, place);
    expect(r.post).toHaveBeenCalledWith("/storage", place, undefined);
    expect(CreateStorageSchema.safeParse(place).success).toBe(true);
  });

  it("change a place with PATCH /storage/:id and only what changes, without an If-Match", async () => {
    const r = recordingApi();
    await updatePlace(r.api, "place/1", { label: "Garage" });
    await updatePlace(r.api, "place/1", { kind: "cabinet", rows: 4 });
    const sent = r.patch.mock.calls as unknown as [string, unknown, unknown][];
    expect(sent).toEqual([
      ["/storage/place%2F1", { label: "Garage" }, undefined],
      ["/storage/place%2F1", { kind: "cabinet", rows: 4 }, undefined],
    ]);
    for (const [, body] of sent) expect(UpdateStorageSchema.safeParse(body).success).toBe(true);
  });

  it("delete with DELETE /storage/:id", async () => {
    const r = recordingApi();
    await deletePlace(r.api, PLACE_ID);
    expect(r.delete).toHaveBeenCalledWith(`/storage/${PLACE_ID}`, undefined);
  });

  it("move a bottle to a spot, or off its spot, with the plain bottle action, never /smart-cellar", async () => {
    const r = recordingApi();
    await moveBottleTo(r.api, "bottle-1", { locationId: PLACE_ID, row: 2, col: 3 });
    await moveBottleTo(r.api, "bottle-1", NO_PLACE);
    const sent = r.patch.mock.calls as unknown as [string, unknown][];
    expect(sent.map(([path]) => path)).toEqual(["/bottles/bottle-1", "/bottles/bottle-1"]);
    expect(sent[0]![1]).toEqual({ action: "move", to: { locationId: PLACE_ID, row: 2, col: 3 } });
    expect(sent[1]![1]).toEqual({ action: "move", to: { locationId: null, row: null, col: null } });
    for (const [, body] of sent) expect(BottleActionSchema.safeParse(body).success).toBe(true);
  });

  it("say of a bottle without a place that it was seen so, as the server's schema reads it", async () => {
    const r = recordingApi();
    await placeUnplaced(r.api, "bottle-1", { locationId: PLACE_ID, row: 2, col: 3 });
    const body = {
      action: "move",
      to: { locationId: PLACE_ID, row: 2, col: 3 },
      from: "unplaced",
    };
    expect(r.patch.mock.calls).toEqual([["/bottles/bottle-1", body, undefined]]);
    expect(BottleActionSchema.parse(body)).toEqual(body);
  });

  it("swap two bottles in one request, with the spots they were seen on", async () => {
    const r = recordingApi();
    const other = "44444444-4444-4444-8444-444444444444";
    const self = { locationId: PLACE_ID, row: 1, col: 1 };
    const theirs = { locationId: PLACE_ID, row: 2, col: 3 };
    await swapBottles(
      r.api,
      { bottleId: "bottle-1", spot: self },
      { bottleId: other, spot: theirs },
    );
    const body = { action: "swap", with: other, expected: { self, other: theirs } };
    expect(r.patch.mock.calls).toEqual([["/bottles/bottle-1", body, undefined]]);
    expect(BottleActionSchema.safeParse(body).success).toBe(true);
  });
});

describe("DELETE through the API client", () => {
  it("is sent with the bearer, no body and no cookies, and an empty answer is fine", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    const api = createApiClient({
      baseUrl: "http://localhost:3000",
      session: {
        accessToken: async () => "access-1",
        renew: async () => "access-2",
        epoch: () => 1,
      },
      fetch,
    });
    await expect(deletePlace(api, PLACE_ID)).resolves.toBeUndefined();
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`http://localhost:3000/api/v1/storage/${PLACE_ID}`);
    expect(init).toMatchObject({ method: "DELETE", credentials: "omit" });
    expect(init.body).toBeUndefined();
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer access-1");
  });
});
