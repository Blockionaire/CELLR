import {
  FindPersonSchema,
  RecommendSchema,
  RespondSchema,
  SaveSharingSchema,
  SendRequestSchema,
  SetHandleSchema,
} from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./client";
import {
  dismissRecommendation,
  fetchFriend,
  fetchFriends,
  fetchRecommendations,
  fetchSharing,
  findPerson,
  markRecommendationsSeen,
  recommendWine,
  removeFriend,
  respondToRequest,
  saveRecommendation,
  saveSharing,
  sendRequest,
  setHandle,
} from "./friends";

const ANN = "44444444-4444-4444-8444-444444444444";
const WINE = "55555555-5555-4555-8555-555555555555";

/** An API client that records what it was asked and answers `{}`. */
function recordingApi() {
  const calls = { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() };
  for (const call of Object.values(calls)) call.mockResolvedValue({});
  return { ...calls, api: calls as unknown as ApiClient };
}

describe("the friends calls: the web's routes, in bodies the server's schemas accept", () => {
  it("reads", async () => {
    const r = recordingApi();
    await fetchFriends(r.api);
    await fetchFriend(r.api, ANN);
    await fetchSharing(r.api);
    await fetchRecommendations(r.api);
    expect(r.get.mock.calls.map(([path]) => path)).toEqual([
      "/friends",
      `/friends/${ANN}`,
      "/sharing",
      "/recommendations",
    ]);
  });

  it("searches with what was typed, encoded", async () => {
    const r = recordingApi();
    await findPerson(r.api, "@a&b=c d");
    const path = r.get.mock.calls[0]![0] as string;
    const q = new URL(path, "http://x.test").searchParams.get("q");
    expect(q).toBe("@a&b=c d");
    expect(FindPersonSchema.safeParse({ q }).success).toBe(true);
  });

  it("asks, answers, removes, and sets the account name", async () => {
    const r = recordingApi();
    await sendRequest(r.api, ANN);
    await respondToRequest(r.api, "a/b", true);
    await removeFriend(r.api, ANN);
    await setHandle(r.api, "wine.lover");
    const [ask, answer] = r.post.mock.calls;
    expect(ask!.slice(0, 2)).toEqual(["/friends", { userId: ANN }]);
    expect(SendRequestSchema.safeParse(ask![1]).success).toBe(true);
    expect(answer!.slice(0, 2)).toEqual(["/friends/requests/a%2Fb", { accept: true }]);
    expect(RespondSchema.safeParse(answer![1]).success).toBe(true);
    expect(r.delete.mock.calls[0]![0]).toBe(`/friends/${ANN}`);
    expect(r.put.mock.calls[0]!.slice(0, 2)).toEqual(["/me/handle", { handle: "wine.lover" }]);
    expect(SetHandleSchema.safeParse(r.put.mock.calls[0]![1]).success).toBe(true);
  });

  it("saves what I share", async () => {
    const r = recordingApi();
    const view = {
      modes: { ratings: "friends", taste: "none", cellar: "chosen" },
      picks: { ratings: [], taste: [], cellar: [ANN] },
    } as const;
    await saveSharing(r.api, {
      modes: view.modes,
      picks: { ratings: [], taste: [], cellar: [ANN] },
    });
    expect(r.put.mock.calls[0]!.slice(0, 2)).toEqual(["/sharing", view]);
    expect(SaveSharingSchema.safeParse(r.put.mock.calls[0]![1]).success).toBe(true);
  });

  it("recommends, marks as seen, saves and dismisses", async () => {
    const r = recordingApi();
    await recommendWine(r.api, { vintageId: WINE, friendIds: [ANN], note: "" });
    await markRecommendationsSeen(r.api);
    await saveRecommendation(r.api, "rec-1");
    await dismissRecommendation(r.api, "rec-1");
    expect(r.post.mock.calls.map(([path]) => path)).toEqual([
      "/recommendations",
      "/recommendations/seen",
      "/recommendations/rec-1/save",
    ]);
    expect(RecommendSchema.safeParse(r.post.mock.calls[0]![1]).success).toBe(true);
    expect(r.delete.mock.calls[0]![0]).toBe("/recommendations/rec-1");
  });
});
