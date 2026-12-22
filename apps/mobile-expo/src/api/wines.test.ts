import {
  BottleActionSchema,
  SaveTastingSchema,
  SetFavoriteSchema,
  UpdateWineSchema,
} from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { fetchHistory, fetchInsight, fetchVintage, openBottle, restoreBottle } from "./cellar";
import type { ApiClient } from "./client";
import { deleteTasting, saveTasting } from "./tastings";
import { setFavorite, updateWine } from "./wines";

/** An API client that records what it was asked and answers `{}`. */
function recordingApi() {
  const calls = { get: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() };
  for (const call of Object.values(calls)) call.mockResolvedValue({});
  return { ...calls, api: calls as unknown as ApiClient };
}
const RACK_ID = "33333333-3333-4333-8333-333333333333";
const sent = (call: ReturnType<typeof vi.fn>) => call.mock.calls[0] as unknown as [string, unknown];

describe("the cellar's calls (WP4)", () => {
  it("reads one wine, its stored value and History, ids escaped", async () => {
    const r = recordingApi();
    await fetchVintage(r.api, "v/1");
    await fetchInsight(r.api, "v/1");
    await fetchHistory(r.api);
    expect(r.get.mock.calls.map((c) => c[0])).toEqual([
      "/cellar/v%2F1",
      "/cellar/v%2F1/insight",
      "/cellar/history",
    ]);
  });

  it("opens and puts back with the bottle actions, in bodies the server's own schema accepts", async () => {
    const r = recordingApi();
    await openBottle(r.api, "b/1");
    await restoreBottle(r.api, "b-1", { locationId: RACK_ID, row: 1, col: 2 });
    await restoreBottle(r.api, "b-1");
    const bodies = r.patch.mock.calls.map((c) => c[1] as unknown);
    expect(r.patch.mock.calls[0]![0]).toBe("/bottles/b%2F1");
    expect(bodies).toEqual([
      { action: "open" },
      { action: "restore", to: { locationId: RACK_ID, row: 1, col: 2 } },
      { action: "restore", to: { locationId: null, row: null, col: null } },
    ]);
    for (const body of bodies) expect(BottleActionSchema.safeParse(body).success).toBe(true);
  });

  it("a tasting is a PUT of the whole note, or a DELETE", async () => {
    const r = recordingApi();
    await saveTasting(r.api, "b-1", { score: 8, descriptors: ["fruity"], note: null });
    const [path, body] = sent(r.put);
    expect(path).toBe("/bottles/b-1/tasting");
    expect(SaveTastingSchema.safeParse(body).success).toBe(true);
    await deleteTasting(r.api, "b-1");
    expect(sent(r.delete)[0]).toBe("/bottles/b-1/tasting");
  });

  it("a favourite is a PUT of the new value; an edit a PATCH of the changed fields", async () => {
    const r = recordingApi();
    await setFavorite(r.api, "w-1", true);
    expect(sent(r.put)).toEqual(["/wines/w-1/favorite", { favorite: true }]);
    expect(SetFavoriteSchema.safeParse(sent(r.put)[1]).success).toBe(true);
    await updateWine(r.api, "w-1", { region: "Médoc" });
    expect(sent(r.patch)).toEqual(["/wines/w-1", { region: "Médoc" }]);
    expect(UpdateWineSchema.safeParse(sent(r.patch)[1]).success).toBe(true);
  });

  it("refuses to send what the server's schema would refuse", async () => {
    const r = recordingApi();
    await expect(
      saveTasting(r.api, "b-1", { score: 99, descriptors: [], note: null }),
    ).rejects.toThrow();
    expect(r.put).not.toHaveBeenCalled();
  });
});
