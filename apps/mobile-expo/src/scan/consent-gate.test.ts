import { aiConsentViews, type Me } from "@cellr/domain";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../api/client";
import { createUnsureWithdrawals } from "../api/consent";
import { meKey } from "../api/keys";
import { createAiConsentGate, meReader } from "./consent-gate";

const ANN = "44444444-4444-4444-8444-444444444444";
const BOB = "55555555-5555-4555-8555-555555555555";

const me = (userId: string, aiConsent?: Me["aiConsent"]): Me => ({
  userId,
  email: null,
  displayName: null,
  avatarUrl: null,
  locale: "en",
  activeHouseholdId: null,
  households: [],
  ...(aiConsent ? { aiConsent } : {}),
});
const given = aiConsentViews([
  { purpose: "wine", version: "wine-2026-12-22", givenAt: "x", withdrawnAt: null, revision: 1 },
]);
const withdrawn = aiConsentViews([
  { purpose: "wine", version: "wine-2026-12-22", givenAt: "x", withdrawnAt: "y", revision: 2 },
]);

describe("the consent gate: GET /me afresh before every photo, closed unless consent is current", () => {
  it("lets a photo go only with a current consent, or when the server does not know consent yet", async () => {
    const unsure = createUnsureWithdrawals();
    const answers: (Me | null)[] = [
      me(ANN, given),
      me(ANN, aiConsentViews([])),
      me(ANN, withdrawn),
      me(ANN),
      me(BOB, given),
      null,
    ];
    const readMe = vi.fn(async () => answers.shift() ?? null);
    const gate = createAiConsentGate({ readMe, unsure });
    const seen = [];
    for (let i = 0; i < 6; i += 1) seen.push(await gate.beforeSendingPhoto(ANN));
    expect(seen).toEqual(["granted", "needed", "needed", "granted", "needed", "needed"]);
    expect(readMe).toHaveBeenCalledTimes(6);
  });

  it("a GET /me that fails fails the read: nothing is sent", async () => {
    const gate = createAiConsentGate({
      readMe: () => Promise.reject(new Error("offline")),
      unsure: createUnsureWithdrawals(),
    });
    await expect(gate.beforeSendingPhoto(ANN)).rejects.toThrow("offline");
  });

  it("a withdrawal that got no answer keeps it closed until the server says it is not current", async () => {
    const unsure = createUnsureWithdrawals();
    unsure.set(ANN, true);
    const answers = [me(ANN, given), me(ANN, withdrawn), me(ANN, given)];
    const gate = createAiConsentGate({ readMe: async () => answers.shift()!, unsure });
    expect(await gate.beforeSendingPhoto(ANN)).toBe("needed");
    expect(await gate.beforeSendingPhoto(ANN)).toBe("needed");
    expect(unsure.has(ANN)).toBe(false);
    // given again (on the web, say): it goes again
    expect(await gate.beforeSendingPhoto(ANN)).toBe("granted");
  });

  it("a withdrawal made while the read is on its way wins", async () => {
    const unsure = createUnsureWithdrawals();
    const gate = createAiConsentGate({
      readMe: async () => {
        unsure.set(ANN, true);
        return me(ANN, given);
      },
      unsure,
    });
    expect(await gate.beforeSendingPhoto(ANN)).toBe("needed");
  });

  it("another person's unanswered withdrawal is not mine", async () => {
    const unsure = createUnsureWithdrawals();
    unsure.set(BOB, true);
    const gate = createAiConsentGate({ readMe: async () => me(ANN, given), unsure });
    expect(await gate.beforeSendingPhoto(ANN)).toBe("granted");
  });
});

describe("meReader: GET /me for this person, in this session", () => {
  function apiAnswering(answer: Me, onFetch?: () => void) {
    let generation = 1;
    const api = {
      generation: () => generation,
      get: vi.fn(async () => {
        onFetch?.();
        return answer;
      }),
    } as unknown as ApiClient;
    return { api, nextSession: () => (generation += 1) };
  }

  it("answers and caches the person's own GET /me", async () => {
    const client = new QueryClient();
    const { api } = apiAnswering(me(ANN, given));
    const read = meReader({ api, client, currentUser: () => ANN });
    expect(await read(ANN)).toEqual(me(ANN, given));
    expect(client.getQueryData(meKey(ANN))).toEqual(me(ANN, given));
  });

  it("asks nothing for someone not signed in, and takes no answer from another session or person", async () => {
    const client = new QueryClient();
    const quiet = apiAnswering(me(ANN, given));
    expect(await meReader({ api: quiet.api, client, currentUser: () => BOB })(ANN)).toBeNull();
    expect(quiet.api.get).not.toHaveBeenCalled();

    const moved = apiAnswering(me(ANN, given), () => moved.nextSession());
    expect(await meReader({ api: moved.api, client, currentUser: () => ANN })(ANN)).toBeNull();

    const other = apiAnswering(me(BOB, given));
    expect(await meReader({ api: other.api, client, currentUser: () => ANN })(ANN)).toBeNull();
    expect(client.getQueryData(meKey(ANN))).toBeUndefined();
  });
});
