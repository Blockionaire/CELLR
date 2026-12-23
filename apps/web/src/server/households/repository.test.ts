import { describe, expect, it } from "vitest";
import { toAiConsent, toHousehold, toMember, toProfile } from "./repository";

describe("row mappers", () => {
  it("map a household row", () => {
    expect(toHousehold({ id: "h", name: "N", currency: "EUR" })).toEqual({
      id: "h",
      name: "N",
      currency: "EUR",
    });
  });
  it("map a membership row to camelCase", () => {
    expect(
      toMember({
        household_id: "h",
        user_id: "u",
        role: "owner",
        joined_at: "2026-01-01T00:00:00Z",
      }),
    ).toEqual({
      householdId: "h",
      userId: "u",
      role: "owner",
      joinedAt: "2026-01-01T00:00:00Z",
    });
  });
  it("map a profile row, keeping nulls", () => {
    expect(
      toProfile({ id: "u", display_name: null, locale: "en", active_household_id: null }),
    ).toEqual({
      id: "u",
      displayName: null,
      locale: "en",
      activeHouseholdId: null,
      avatarPath: null,
    });
  });
  it("map an AI consent row", () => {
    expect(
      toAiConsent({
        purpose: "wine",
        text_version: "wine-2026-12-22",
        given_at: "2026-12-22T10:00:00Z",
        withdrawn_at: null,
        revision: 3,
      }),
    ).toEqual({
      purpose: "wine",
      version: "wine-2026-12-22",
      givenAt: "2026-12-22T10:00:00Z",
      withdrawnAt: null,
      revision: 3,
    });
  });
  it("leave out a consent for a purpose this code does not know", () => {
    expect(
      toAiConsent({
        purpose: "marketing",
        text_version: null,
        given_at: null,
        withdrawn_at: "2026-12-22T10:00:00Z",
        revision: 1,
      }),
    ).toBeNull();
  });
});
