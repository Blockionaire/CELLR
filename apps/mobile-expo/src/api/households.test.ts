import {
  CreateHouseholdSchema,
  CreateInviteSchema,
  DeleteAccountSchema,
  JoinHouseholdSchema,
  SetActiveHouseholdSchema,
  SubmitFeedbackSchema,
  UpdateProfileSchema,
} from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { createApiClient, type ApiClient } from "./client";
import { sendFeedback } from "./feedback";
import {
  createHousehold,
  createInvite,
  deleteHousehold,
  fetchHousehold,
  joinHousehold,
  removeMember,
  setActiveHousehold,
} from "./households";
import { deleteAccount, updateProfile } from "./me";

const HOUSE = "33333333-3333-4333-8333-333333333333";
const USER = "44444444-4444-4444-8444-444444444444";

/** An API client that records what it was asked and answers `{}`. */
function recordingApi() {
  const calls = { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() };
  for (const call of Object.values(calls)) call.mockResolvedValue({});
  return { ...calls, api: calls as unknown as ApiClient };
}

describe("the profile and household calls (WP8): the web's routes, in bodies the server's schemas accept", () => {
  it("PATCH /me with a name or a language", async () => {
    const r = recordingApi();
    await updateProfile(r.api, { displayName: "Ann" });
    await updateProfile(r.api, { locale: "nl" });
    const bodies = r.patch.mock.calls.map(([path, body]) => [path, body]);
    expect(bodies).toEqual([
      ["/me", { displayName: "Ann" }],
      ["/me", { locale: "nl" }],
    ]);
    for (const [, body] of bodies) expect(UpdateProfileSchema.safeParse(body).success).toBe(true);
  });

  it("DELETE /me with the typed address in its body", async () => {
    const r = recordingApi();
    await deleteAccount(r.api, "ann@example.org");
    expect(r.delete).toHaveBeenCalledWith("/me", undefined, { email: "ann@example.org" });
    expect(DeleteAccountSchema.safeParse({ email: "ann@example.org" }).success).toBe(true);
  });

  it("PUT /households/active, POST /households, POST /households/join", async () => {
    const r = recordingApi();
    await setActiveHousehold(r.api, HOUSE);
    await createHousehold(r.api, { name: "Thuis", currency: "EUR" });
    await joinHousehold(r.api, "aaaa-bbbb-cccc");
    expect(r.put).toHaveBeenCalledWith("/households/active", { householdId: HOUSE }, undefined);
    expect(SetActiveHouseholdSchema.safeParse({ householdId: HOUSE }).success).toBe(true);
    expect(r.post.mock.calls[0]!.slice(0, 2)).toEqual([
      "/households",
      { name: "Thuis", currency: "EUR" },
    ]);
    expect(CreateHouseholdSchema.safeParse({ name: "Thuis", currency: "EUR" }).success).toBe(true);
    expect(r.post.mock.calls[1]!.slice(0, 2)).toEqual([
      "/households/join",
      { code: "aaaa-bbbb-cccc" },
    ]);
    expect(JoinHouseholdSchema.safeParse({ code: "aaaa-bbbb-cccc" }).success).toBe(true);
  });

  it("one household, its invite, removing someone and deleting it, by id", async () => {
    const r = recordingApi();
    await fetchHousehold(r.api, HOUSE);
    await createInvite(r.api, HOUSE);
    await removeMember(r.api, HOUSE, USER);
    await deleteHousehold(r.api, HOUSE);
    expect(r.get).toHaveBeenCalledWith(`/households/${HOUSE}`, undefined);
    expect(r.post).toHaveBeenCalledWith(`/households/${HOUSE}/invites`, {}, undefined);
    expect(CreateInviteSchema.safeParse({}).success).toBe(true);
    expect(r.delete.mock.calls.map(([path]) => path)).toEqual([
      `/households/${HOUSE}/members/${USER}`,
      `/households/${HOUSE}`,
    ]);
  });

  it("POST /feedback with what the person chose to send, nothing more", async () => {
    const r = recordingApi();
    const feedback = {
      category: "bug" as const,
      message: "Tapped save and nothing happened.",
      location: "Profile",
      device: "iPhone · iOS app",
    };
    await sendFeedback(r.api, feedback);
    expect(r.post).toHaveBeenCalledWith("/feedback", feedback, undefined);
    expect(SubmitFeedbackSchema.safeParse(feedback).success).toBe(true);
  });
});

describe("PUT, and DELETE with a body, through the API client", () => {
  it("are sent as JSON with the bearer and no cookies", async () => {
    const fetch = vi.fn(
      async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }),
    );
    const api = createApiClient({
      baseUrl: "http://localhost:3000",
      session: {
        accessToken: async () => "access-1",
        renew: async () => "access-2",
        epoch: () => 1,
      },
      fetch,
    });
    await setActiveHousehold(api, HOUSE);
    await deleteAccount(api, "ann@example.org");
    await deleteHousehold(api, HOUSE);
    const sent = fetch.mock.calls.map(([url, init]) => ({
      url,
      method: init.method,
      body: init.body,
      headers: init.headers as Record<string, string>,
      credentials: init.credentials,
    }));
    expect(sent.map((s) => [s.method, s.url, s.body])).toEqual([
      [
        "PUT",
        "http://localhost:3000/api/v1/households/active",
        JSON.stringify({ householdId: HOUSE }),
      ],
      ["DELETE", "http://localhost:3000/api/v1/me", JSON.stringify({ email: "ann@example.org" })],
      ["DELETE", `http://localhost:3000/api/v1/households/${HOUSE}`, undefined],
    ]);
    for (const s of sent) {
      expect(s.headers.authorization).toBe("Bearer access-1");
      expect(s.credentials).toBe("omit");
    }
    expect(sent[0]!.headers["content-type"]).toBe("application/json");
    expect(sent[1]!.headers["content-type"]).toBe("application/json");
    expect(sent[2]!.headers["content-type"]).toBeUndefined();
  });
});
