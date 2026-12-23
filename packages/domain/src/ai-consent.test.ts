import { describe, expect, it } from "vitest";
import {
  AI_CONSENT_CLIENT_HEADER,
  CONSENT_REQUIRED_OLDER_CLIENT,
  forOlderClient,
  AI_CONSENT_PURPOSES,
  AI_CONSENT_VERSION_PATTERN,
  AI_CONSENT_VERSIONS,
  AiConsentChangeSchema,
  aiConsentView,
  aiConsentViews,
  hasCurrentAiConsent,
  type AiConsentRecord,
} from "./ai-consent";
import { UpdateProfileSchema } from "./households";

const GEN = "6f1c2a0e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const ME = "00000000-0000-4000-8000-000000000001";

const given: AiConsentRecord = {
  purpose: "wine",
  version: AI_CONSENT_VERSIONS.wine,
  givenAt: "2026-12-22T10:00:00Z",
  withdrawnAt: null,
  revision: 1,
};

describe("AI consent", () => {
  it("every purpose has a version the database accepts, each its own", () => {
    for (const purpose of AI_CONSENT_PURPOSES)
      expect(AI_CONSENT_VERSIONS[purpose]).toMatch(AI_CONSENT_VERSION_PATTERN);
    expect(new Set(Object.values(AI_CONSENT_VERSIONS)).size).toBe(AI_CONSENT_PURPOSES.length);
    for (const bad of ["", "V1", "-1", "x".repeat(33), "1 0", "1/0"]) {
      expect(AI_CONSENT_VERSION_PATTERN.test(bad)).toBe(false);
    }
  });

  it("never asked: no consent, revision 0", () => {
    expect(aiConsentView("wine", null)).toEqual({
      purpose: "wine",
      current: false,
      status: "none",
      version: null,
      givenAt: null,
      withdrawnAt: null,
      requiredVersion: AI_CONSENT_VERSIONS.wine,
      revision: 0,
      generation: null,
    });
    expect(hasCurrentAiConsent("wine", null)).toBe(false);
  });

  it("agreed to the current text: current, with the record's revision", () => {
    expect(aiConsentView("wine", given)).toMatchObject({
      current: true,
      status: "given",
      version: AI_CONSENT_VERSIONS.wine,
      givenAt: given.givenAt,
      withdrawnAt: null,
      revision: 1,
    });
    expect(hasCurrentAiConsent("wine", given)).toBe(true);
  });

  it("withdrawn: no consent, and what was withdrawn stays visible", () => {
    const view = aiConsentView("wine", {
      ...given,
      withdrawnAt: "2026-12-23T10:00:00Z",
      revision: 2,
    });
    expect(view).toMatchObject({
      current: false,
      status: "withdrawn",
      version: given.version,
      revision: 2,
    });
  });

  it("withdrawn before ever agreeing", () => {
    expect(
      aiConsentView("sommelier", {
        purpose: "sommelier",
        version: null,
        givenAt: null,
        withdrawnAt: "2026-12-23T10:00:00Z",
        revision: 1,
      }),
    ).toMatchObject({ current: false, status: "withdrawn", version: null, revision: 1 });
  });

  it("agreed to an older text: outdated, so asked again", () => {
    expect(aiConsentView("wine", { ...given, version: "wine-2020-01-01" })).toMatchObject({
      current: false,
      status: "outdated",
    });
    expect(aiConsentView("wine", given, { requiredVersion: "wine-2027-01-01" }).current).toBe(
      false,
    );
  });

  it("every view carries the generation it was read in", () => {
    const views = aiConsentViews([given], GEN);
    expect(views.wine.generation).toBe(GEN);
    expect(views.sommelier.generation).toBe(GEN);
  });

  it("one purpose's consent is not another's", () => {
    const views = aiConsentViews([given]);
    expect(views.wine.current).toBe(true);
    expect(views.sommelier).toMatchObject({
      purpose: "sommelier",
      current: false,
      status: "none",
      requiredVersion: AI_CONSENT_VERSIONS.sommelier,
    });
    expect(aiConsentView("sommelier", { ...given, purpose: "sommelier" }).status).toBe("outdated");
  });

  it("a consent names a purpose, the version shown, the revision and generation seen, and the person", () => {
    const ok = {
      purpose: "wine",
      given: true,
      version: AI_CONSENT_VERSIONS.wine,
      revision: 0,
      generation: GEN,
      userId: ME,
    };
    expect(AiConsentChangeSchema.safeParse(ok).success).toBe(true);
    expect(AiConsentChangeSchema.safeParse({ ...ok, generation: undefined }).success).toBe(false);
    expect(AiConsentChangeSchema.safeParse({ ...ok, generation: "old" }).success).toBe(false);
    expect(AiConsentChangeSchema.safeParse({ ...ok, userId: undefined }).success).toBe(false);
    expect(AiConsentChangeSchema.safeParse({ ...ok, revision: undefined }).success).toBe(false);
    expect(AiConsentChangeSchema.safeParse({ ...ok, version: undefined }).success).toBe(false);
    expect(AiConsentChangeSchema.safeParse({ ...ok, revision: -1 }).success).toBe(false);
    expect(AiConsentChangeSchema.safeParse({ ...ok, revision: 1.5 }).success).toBe(false);
    expect(AiConsentChangeSchema.safeParse({ ...ok, version: "Version 1" }).success).toBe(false);
    expect(AiConsentChangeSchema.safeParse({ ...ok, purpose: "marketing" }).success).toBe(false);
    expect(AiConsentChangeSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false);
  });

  it("a withdrawal names only the purpose and the person", () => {
    expect(
      AiConsentChangeSchema.safeParse({ purpose: "sommelier", given: false, userId: ME }).success,
    ).toBe(true);
    expect(AiConsentChangeSchema.safeParse({ purpose: "sommelier", given: false }).success).toBe(
      false,
    );
    expect(
      AiConsentChangeSchema.safeParse({
        purpose: "sommelier",
        given: false,
        userId: ME,
        version: AI_CONSENT_VERSIONS.sommelier,
      }).success,
    ).toBe(false);
    expect(AiConsentChangeSchema.safeParse({ purpose: "wine" }).success).toBe(false);
    expect(AiConsentChangeSchema.safeParse({ given: false }).success).toBe(false);
  });

  it("PATCH /me takes a consent only on its own", () => {
    const change = { purpose: "wine", given: false, userId: ME } as const;
    expect(UpdateProfileSchema.safeParse({ aiConsent: change }).success).toBe(true);
    const mixed = UpdateProfileSchema.safeParse({ aiConsent: change, displayName: "Sam" });
    expect(mixed.success).toBe(false);
    expect(mixed.error?.issues[0]?.message).toBe("Change your choice about the AI on its own.");
    expect(UpdateProfileSchema.safeParse({ aiConsent: change, locale: "nl" }).success).toBe(false);
    expect(UpdateProfileSchema.safeParse({ displayName: "Sam", locale: "nl" }).success).toBe(true);
    expect(UpdateProfileSchema.safeParse({ aiConsent: true }).success).toBe(false);
  });
});

describe("an answer for a client from before consent was asked", () => {
  it("says the AI is off wherever it would say consent, at any depth, and changes nothing else", () => {
    const body = {
      result: { outcome: "unread", reason: "consent", wine: null },
      items: [{ reason: "consent" }, { reason: "limit" }, { reason: null }],
      note: "consent",
      at: new Date("2026-12-23T10:00:00Z").toISOString(),
    };
    const copy = structuredClone(body);
    expect(forOlderClient(body)).toEqual({
      result: { outcome: "unread", reason: "ai-off", wine: null },
      items: [{ reason: "ai-off" }, { reason: "limit" }, { reason: null }],
      note: "consent",
      at: body.at,
    });
    expect(body).toEqual(copy);
    expect(forOlderClient(null)).toBeNull();
    const when = new Date("2026-12-23T10:00:00Z");
    expect(forOlderClient({ when }).when).toBe(when);
    expect(forOlderClient(undefined)).toBeUndefined();
  });

  it("the header a client that knows consent sends, and the sentence the others get with a 403", () => {
    expect(AI_CONSENT_CLIENT_HEADER).toBe("x-cellr-ai-consent");
    expect(CONSENT_REQUIRED_OLDER_CLIENT).toMatch(/Reload the page, or update the app/);
  });
});
