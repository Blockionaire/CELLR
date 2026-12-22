import { describe, expect, it } from "vitest";
import {
  AI_CONSENT_VERSION,
  AI_CONSENT_VERSION_PATTERN,
  aiConsentView,
  hasCurrentAiConsent,
} from "./ai-consent";
import { UpdateProfileSchema } from "./households";

const given = { version: AI_CONSENT_VERSION, givenAt: "2026-12-22T10:00:00Z", withdrawnAt: null };

describe("AI consent", () => {
  it("the current version is one the database accepts", () => {
    expect(AI_CONSENT_VERSION).toMatch(AI_CONSENT_VERSION_PATTERN);
    for (const bad of ["", "V1", "-1", "x".repeat(33), "1 0", "1/0"]) {
      expect(AI_CONSENT_VERSION_PATTERN.test(bad)).toBe(false);
    }
  });

  it("never asked: no consent", () => {
    expect(aiConsentView(null)).toEqual({
      current: false,
      status: "none",
      version: null,
      givenAt: null,
      withdrawnAt: null,
      requiredVersion: AI_CONSENT_VERSION,
    });
    expect(hasCurrentAiConsent(null)).toBe(false);
  });

  it("agreed to the current text: consent", () => {
    expect(aiConsentView(given)).toMatchObject({ current: true, status: "given" });
    expect(hasCurrentAiConsent(given)).toBe(true);
  });

  it("withdrawn: no consent, and the record says so", () => {
    const view = aiConsentView({ ...given, withdrawnAt: "2026-12-23T10:00:00Z" });
    expect(view).toMatchObject({
      current: false,
      status: "withdrawn",
      version: AI_CONSENT_VERSION,
    });
  });

  it("agreed to an older text: asked again", () => {
    expect(aiConsentView(given, "2027-06-01")).toMatchObject({
      current: false,
      status: "outdated",
      version: AI_CONSENT_VERSION,
      requiredVersion: "2027-06-01",
    });
  });
});

describe("PATCH /me consent fields", () => {
  it("giving consent names the text version that was shown", () => {
    expect(
      UpdateProfileSchema.safeParse({ aiConsent: true, aiConsentVersion: AI_CONSENT_VERSION })
        .success,
    ).toBe(true);
    expect(UpdateProfileSchema.safeParse({ aiConsent: true }).success).toBe(false);
    expect(
      UpdateProfileSchema.safeParse({ aiConsent: true, aiConsentVersion: "V 1" }).success,
    ).toBe(false);
  });

  it("withdrawing needs no version, and a version alone is refused", () => {
    expect(UpdateProfileSchema.safeParse({ aiConsent: false }).success).toBe(true);
    expect(
      UpdateProfileSchema.safeParse({ aiConsent: false, aiConsentVersion: AI_CONSENT_VERSION })
        .success,
    ).toBe(false);
    expect(UpdateProfileSchema.safeParse({ aiConsentVersion: AI_CONSENT_VERSION }).success).toBe(
      false,
    );
  });

  it("goes with the other profile fields", () => {
    expect(UpdateProfileSchema.parse({ locale: "nl", aiConsent: false })).toEqual({
      locale: "nl",
      aiConsent: false,
    });
  });
});
