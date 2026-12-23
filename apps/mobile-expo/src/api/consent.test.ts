import {
  AI_CONSENT_VERSIONS,
  aiConsentView,
  AiConsentChangeSchema,
  aiConsentViews,
  ERROR_MESSAGES,
  UpdateProfileSchema,
  type Me,
} from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { SignedOutError } from "../auth/tokens";
import { fakeStorage, settle } from "../test/fakes";
import webEn from "../i18n/messages/web.en.json";
import webNl from "../i18n/messages/web.nl.json";
import { ApiError, type ApiClient } from "./client";
import {
  appTooOld,
  canSave,
  changeConsent,
  consentChangeBody,
  consentRefusal,
  createUnsureWithdrawals,
  mayReadLabels,
  readConsentView,
  settleUnsure,
  unsureKey,
  wineConsentOf,
  type WineConsent,
} from "./consent";

const ANN = "44444444-4444-4444-8444-444444444444";
const BOB = "55555555-5555-4555-8555-555555555555";
const VERSION = webEn.aiConsent.wine.version;
const GEN = "c0000000-0000-4000-8000-000000000001";
const DEV = { production: false };
const PROD = { production: true };
/** Outside production builds, unless said otherwise. */
const consentOf = (me: Me, options = DEV): WineConsent => wineConsentOf(me, options);

const meWith = (aiConsent: unknown, userId = ANN): Me =>
  ({
    userId,
    email: null,
    displayName: "Ann",
    avatarUrl: null,
    locale: "en",
    activeHouseholdId: null,
    households: [],
    ...(aiConsent === undefined ? {} : { aiConsent }),
  }) as unknown as Me;

const given = aiConsentViews(
  [
    {
      purpose: "wine",
      version: VERSION,
      givenAt: "2026-12-22T10:00:00Z",
      withdrawnAt: null,
      revision: 1,
    },
  ],
  GEN,
);

describe("the text and its version come from the shared catalogue", () => {
  it("both languages show the version the server asks for", () => {
    expect(webEn.aiConsent.wine.version).toBe(AI_CONSENT_VERSIONS.wine);
    expect(webNl.aiConsent.wine.version).toBe(AI_CONSENT_VERSIONS.wine);
  });
});

describe("reading the consent in GET /me", () => {
  it("reads every state the server makes", () => {
    const none = consentOf(meWith(aiConsentViews([], GEN)));
    expect(none).toEqual({ kind: "known", view: aiConsentView("wine", null, { generation: GEN }) });
    expect(mayReadLabels(none)).toBe(false);
    expect(mayReadLabels(consentOf(meWith(given)))).toBe(true);
    const withdrawn = aiConsentViews([
      { purpose: "wine", version: VERSION, givenAt: "x", withdrawnAt: "y", revision: 2 },
    ]);
    expect(mayReadLabels(consentOf(meWith(withdrawn)))).toBe(false);
    const outdated = aiConsentViews([
      { purpose: "wine", version: "wine-2020-01-01", givenAt: "x", withdrawnAt: null, revision: 1 },
    ]);
    const consent = consentOf(meWith(outdated));
    expect(consent.kind === "known" && consent.view.status).toBe("outdated");
    expect(mayReadLabels(consent)).toBe(false);
  });

  it("no aiConsent at all: outside production a server that does not know consent yet, photos go as before", () => {
    const consent = consentOf(meWith(undefined));
    expect(consent).toEqual({ kind: "unknown" });
    expect(mayReadLabels(consent)).toBe(true);
  });

  it("no aiConsent at all in a production build: no consent, nothing is sent (release gate)", () => {
    const consent = consentOf(meWith(undefined), PROD);
    expect(consent).toEqual({ kind: "unreadable" });
    expect(mayReadLabels(consent)).toBe(false);
    // an unreadable one is no consent in a production build too
    expect(mayReadLabels(consentOf(meWith({ wine: null }), PROD))).toBe(false);
  });

  it("generation null: a choice cannot be saved yet", () => {
    const consent = consentOf(meWith(aiConsentViews([], null)));
    expect(consent.kind === "known" && canSave(consent.view)).toBe(false);
    expect(mayReadLabels(consent)).toBe(false);
    const ready = consentOf(meWith(given));
    expect(ready.kind === "known" && canSave(ready.view)).toBe(true);
  });

  it("anything else is unreadable, and nothing is sent", () => {
    const bad: unknown[] = [
      null,
      "yes",
      [],
      {},
      { wine: null },
      { wine: { ...given.wine, current: "true" } },
      { wine: { ...given.wine, status: "maybe" } },
      { wine: { ...given.wine, revision: -1 } },
      { wine: { ...given.wine, revision: 1.5 } },
      { wine: { ...given.wine, requiredVersion: "" } },
      { wine: { ...given.wine, givenAt: 3 } },
      { wine: { ...given.wine, generation: "not-a-uuid" } },
      { wine: { ...given.wine, generation: undefined } },
      // current and status must agree
      { wine: { ...given.wine, status: "withdrawn" } },
      { wine: { ...given.wine, current: false } },
      { wine: { ...given.wine, purpose: "sommelier" } },
      // the Sommelier's consent is not the wine's
      { sommelier: given.wine },
    ];
    for (const value of bad) {
      const consent = consentOf(meWith(value));
      expect(consent, JSON.stringify(value)).toEqual({ kind: "unreadable" });
      expect(mayReadLabels(consent)).toBe(false);
    }
    expect(readConsentView(given.wine, "wine")).toEqual(given.wine);
  });

  it("a text this app cannot show asks for an update", () => {
    const view = aiConsentView("wine", null, {
      requiredVersion: "wine-2027-06-01",
      generation: GEN,
    });
    expect(appTooOld(view, VERSION)).toBe(true);
    expect(appTooOld(given.wine, VERSION)).toBe(false);
  });
});

describe("changing it: PATCH /me with aiConsent alone, for the account the screen was shown to", () => {
  function recordingApi(answer: Me, generation = 1) {
    const patch = vi.fn(
      async (_path: string, _body: unknown, options?: { beforeSend?: () => void }) => {
        options?.beforeSend?.();
        return answer;
      },
    );
    return { patch, api: { patch, generation: () => generation } as unknown as ApiClient };
  }

  it("a grant names the version shown, the revision and generation seen and the person; a withdrawal the person", async () => {
    const r = recordingApi(meWith(given));
    const audience = { userId: ANN, generation: 1, currentUser: () => ANN };
    await changeConsent(
      r.api,
      { given: true, version: VERSION, revision: 0, generation: GEN },
      audience,
    );
    await changeConsent(r.api, { given: false }, audience);
    const bodies = r.patch.mock.calls.map(([path, body]) => [path, body]);
    expect(bodies).toEqual([
      [
        "/me",
        {
          aiConsent: {
            purpose: "wine",
            given: true,
            version: VERSION,
            revision: 0,
            generation: GEN,
            userId: ANN,
          },
        },
      ],
      ["/me", { aiConsent: { purpose: "wine", given: false, userId: ANN } }],
    ]);
    // the server's own strict schemas accept exactly these
    for (const [, body] of bodies) {
      expect(UpdateProfileSchema.safeParse(body).success).toBe(true);
      expect(
        AiConsentChangeSchema.safeParse((body as { aiConsent: unknown }).aiConsent).success,
      ).toBe(true);
    }
    // the request belongs to the session the consent was read in
    expect(r.patch.mock.calls[0]![2]).toMatchObject({ generation: 1 });
  });

  it("is not sent when someone else is signed in now", async () => {
    const r = recordingApi(meWith(given));
    await expect(
      changeConsent(
        r.api,
        { given: true, version: VERSION, revision: 0, generation: GEN },
        { userId: ANN, generation: 1, currentUser: () => BOB },
      ),
    ).rejects.toBeInstanceOf(SignedOutError);
  });

  it("an answer about someone else is not taken", async () => {
    const r = recordingApi(meWith(given, BOB));
    await expect(
      changeConsent(
        r.api,
        { given: false },
        { userId: ANN, generation: 1, currentUser: () => ANN },
      ),
    ).rejects.toBeInstanceOf(SignedOutError);
  });

  it("the body is built in one place", () => {
    expect(consentChangeBody({ given: false }, ANN)).toEqual({
      aiConsent: { purpose: "wine", given: false, userId: ANN },
    });
  });
});

describe("refusals about consent", () => {
  it("reads the server's sentences and the 403", () => {
    const conflict = (message: string) => new ApiError("CONFLICT", message, false);
    expect(
      consentRefusal(conflict("The text about the AI has changed. Read it again and choose.")),
    ).toBe("changed");
    expect(
      consentRefusal(
        conflict("Your choice about the AI changed in the meantime. Look at it again and choose."),
      ),
    ).toBe("moved");
    expect(consentRefusal(conflict("Your choice about the AI can't be saved yet."))).toBe("notYet");
    // by its code alone (409 PERSON_CHANGED), whatever the sentence; the sentence alone is an ordinary conflict
    expect(consentRefusal(new ApiError("PERSON_CHANGED", "", false))).toBe("otherPerson");
    expect(
      consentRefusal(
        new ApiError(
          "PERSON_CHANGED",
          "You are signed in as someone else now. Look at your choice about the AI again.",
          false,
        ),
      ),
    ).toBe("otherPerson");
    expect(
      consentRefusal(
        conflict("You are signed in as someone else now. Look at your choice about the AI again."),
      ),
    ).toBe("moved");
    expect(
      consentRefusal(new ApiError("CONSENT_REQUIRED", ERROR_MESSAGES.CONSENT_REQUIRED, false)),
    ).toBe("required");
    expect(consentRefusal(new ApiError("NETWORK", "", true))).toBeNull();
    expect(consentRefusal(new Error("x"))).toBeNull();
  });
});

describe("a withdrawal that got no answer", () => {
  it("is kept per person until an answer says consent is not current", () => {
    const unsure = createUnsureWithdrawals();
    const told = vi.fn();
    unsure.subscribe(told);
    unsure.set(ANN, true);
    expect(unsure.has(ANN)).toBe(true);
    expect(unsure.has(BOB)).toBe(false);
    // an answer that still says current settles nothing
    settleUnsure(unsure, ANN, consentOf(meWith(given)));
    expect(unsure.has(ANN)).toBe(true);
    // the server says it is not current: settled
    settleUnsure(unsure, ANN, consentOf(meWith(aiConsentViews([], GEN))));
    expect(unsure.has(ANN)).toBe(false);
    expect(told).toHaveBeenCalledTimes(2);
  });
});

describe("an unanswered withdrawal kept in the Keychain across a restart", () => {
  const KEY = unsureKey("staging");

  it("is written as a list of user ids, and the next launch has it before deciding", async () => {
    const storage = fakeStorage();
    const first = createUnsureWithdrawals({ storage, key: KEY });
    await first.ready();
    first.set(ANN, true);
    await settle();
    expect(JSON.parse(storage.items.get(KEY)!)).toEqual([ANN]);

    const next = createUnsureWithdrawals({ storage, key: KEY });
    await next.ready();
    expect(next.has(ANN)).toBe(true);
    expect(next.has(BOB)).toBe(false);
    // settled: the item goes
    next.set(ANN, false);
    await settle();
    expect(storage.items.has(KEY)).toBe(false);
  });

  it("a choice made in this launch before the Keychain answered wins over what it kept", async () => {
    const storage = fakeStorage({ [KEY]: JSON.stringify([ANN, BOB]) });
    const unsure = createUnsureWithdrawals({ storage, key: KEY });
    unsure.set(ANN, false);
    await unsure.ready();
    expect(unsure.has(ANN)).toBe(false);
    expect(unsure.has(BOB)).toBe(true);
  });

  it("is wiped with everything else, memory and Keychain item", async () => {
    const storage = fakeStorage({ [KEY]: JSON.stringify([ANN]) });
    const unsure = createUnsureWithdrawals({ storage, key: KEY });
    await unsure.clear();
    expect(unsure.has(ANN)).toBe(false);
    expect(storage.items.has(KEY)).toBe(false);
  });

  it("a damaged or unreadable item counts as unsure for everyone until settled in this launch", async () => {
    for (const make of [
      () => fakeStorage({ [KEY]: "{" }),
      () => fakeStorage({ [KEY]: JSON.stringify({ not: "a list" }) }),
      () => {
        const storage = fakeStorage();
        storage.failing.get = true;
        return storage;
      },
    ]) {
      const unsure = createUnsureWithdrawals({ storage: make(), key: KEY });
      await expect(unsure.ready()).resolves.toBeUndefined();
      // what it held is unknown: no AI upload for anyone (adding by hand does not ask this)
      expect(unsure.has(ANN)).toBe(true);
      expect(unsure.has(BOB)).toBe(true);
      // an answer in this launch settles that person only
      unsure.set(ANN, false);
      expect(unsure.has(ANN)).toBe(false);
      expect(unsure.has(BOB)).toBe(true);
    }
  });

  it("a write that failed counts as unsure until it is written, and is tried again before the gate decides", async () => {
    const storage = fakeStorage();
    const unsure = createUnsureWithdrawals({ storage, key: KEY });
    await unsure.ready();
    storage.failing.set = true;
    unsure.set(ANN, true);
    await settle();
    expect(storage.items.has(KEY)).toBe(false);
    expect(unsure.has(ANN)).toBe(true);
    expect(unsure.has(BOB)).toBe(true); // the Keychain does not hold what this launch knows
    storage.failing.set = false;
    await unsure.ready(); // what the gate awaits first
    expect(JSON.parse(storage.items.get(KEY)!)).toEqual([ANN]);
    expect(unsure.has(BOB)).toBe(false);
  });

  it("counts every withdrawal tapped, synchronously, per person", () => {
    const unsure = createUnsureWithdrawals();
    expect(unsure.withdrawals(ANN)).toBe(0);
    unsure.set(ANN, true);
    unsure.set(ANN, false);
    unsure.set(ANN, true);
    expect(unsure.withdrawals(ANN)).toBe(2);
    expect(unsure.withdrawals(BOB)).toBe(0);
  });

  it("a failed write of one person does not follow the next one after a wipe", async () => {
    const storage = fakeStorage();
    const unsure = createUnsureWithdrawals({ storage, key: KEY });
    await unsure.ready();
    storage.failing.set = true;
    unsure.set(ANN, true);
    await settle();
    expect(unsure.has(BOB)).toBe(true);
    const told = vi.fn();
    unsure.subscribe(told);
    await unsure.clear();
    expect(unsure.has(ANN)).toBe(false);
    expect(unsure.has(BOB)).toBe(false);
    expect(told).toHaveBeenCalled();
  });

  it("a wipe that cannot delete the item says so (the session manager reports it and runs it again)", async () => {
    const storage = fakeStorage({ [KEY]: JSON.stringify([ANN]) });
    storage.failing.delete = true;
    const unsure = createUnsureWithdrawals({ storage, key: KEY });
    await expect(unsure.clear()).rejects.toThrow();
    expect(unsure.has(ANN)).toBe(false);
  });
});
