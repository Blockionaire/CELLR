import type { HouseholdDetail, HouseholdMemberView, HouseholdSummary, Me } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import {
  appDevice,
  appeared,
  checkHouseholdName,
  checkInviteCode,
  checkName,
  deletionPlan,
  emailMatches,
  householdChanges,
  householdNameMatches,
  leaveBlock,
  legalUrl,
  needsSettling,
  versionLine,
} from "./model";

const ME = "user-me";

const summary = (id: string, role: "owner" | "member", memberCount = 1): HouseholdSummary => ({
  id,
  name: `House ${id}`,
  currency: "EUR",
  role,
  memberCount,
});

const person = (userId: string, role: "owner" | "member"): HouseholdMemberView => ({
  userId,
  displayName: null,
  avatarUrl: null,
  role,
  joinedAt: "2026-01-01T00:00:00Z",
  isYou: userId === ME,
});

const detail = (s: HouseholdSummary, members: HouseholdMemberView[]): HouseholdDetail => ({
  ...s,
  memberCount: members.length,
  members,
});

describe("what deleting the account does to each household (the server's rule)", () => {
  const alone = summary("alone", "owner");
  const sharedOwner = summary("shared-owner", "owner", 2);
  const coOwned = summary("co-owned", "owner", 2);
  const asMember = summary("as-member", "member", 2);
  const offline = summary("offline", "owner", 3);
  const details = new Map<string, HouseholdDetail>([
    [alone.id, detail(alone, [person(ME, "owner")])],
    [sharedOwner.id, detail(sharedOwner, [person(ME, "owner"), person("other", "member")])],
    [coOwned.id, detail(coOwned, [person(ME, "owner"), person("other", "owner")])],
    [asMember.id, detail(asMember, [person("other", "owner"), person(ME, "member")])],
  ]);
  const plan = deletionPlan(ME, [alone, sharedOwner, coOwned, asMember, offline], (id) =>
    details.get(id),
  );

  it("deletes a household only I am in, with everything in it", () => {
    expect(plan.deleted.map((h) => h.id)).toEqual(["alone"]);
  });

  it("is blocked by a household I am the only owner of while others are still in it", () => {
    expect(plan.blocking.map((h) => h.id)).toEqual(["shared-owner"]);
  });

  it("leaves a household someone else owns too, or that I am a member of", () => {
    expect(plan.left.map((h) => h.id)).toEqual(["co-owned", "as-member"]);
  });

  it("does not guess about a household whose members could not be read", () => {
    expect(plan.unknown.map((h) => h.id)).toEqual(["offline"]);
  });

  it("has nothing in the way for an account with no household at all (from onboarding)", () => {
    expect(deletionPlan(ME, [], () => undefined)).toEqual({
      deleted: [],
      left: [],
      blocking: [],
      unknown: [],
    });
  });
});

describe("confirming with the e-mail address", () => {
  it("matches the account's own address trimmed and in any case, as the server compares it", () => {
    expect(emailMatches("  Ann@Example.org ", "ann@example.org")).toBe(true);
    expect(emailMatches("ann@example.or", "ann@example.org")).toBe(false);
    expect(emailMatches("", "ann@example.org")).toBe(false);
    expect(emailMatches("anything", null)).toBe(false);
  });
});

describe("leaving a household (the web's rule)", () => {
  const shared = summary("h", "owner", 2);
  it("offers nothing until the members are known", () => {
    expect(leaveBlock(undefined)).toBe("loading");
  });
  it("is not offered to its only member: they delete it instead", () => {
    expect(leaveBlock(detail(summary("h", "owner"), [person(ME, "owner")]))).toBe("alone");
  });
  it("is not offered to its only owner while others remain", () => {
    expect(leaveBlock(detail(shared, [person(ME, "owner"), person("o", "member")]))).toBe(
      "lastOwner",
    );
  });
  it("is offered to a member, and to an owner with another owner", () => {
    expect(
      leaveBlock(detail(summary("h", "member", 2), [person("o", "owner"), person(ME, "member")])),
    ).toBeNull();
    expect(leaveBlock(detail(shared, [person(ME, "owner"), person("o", "owner")]))).toBeNull();
  });
  it("deleting asks for the household's name, typed exactly", () => {
    expect(householdNameMatches(" Kelder ", { name: "Kelder" })).toBe(true);
    expect(householdNameMatches("kelder", { name: "Kelder" })).toBe(false);
  });
});

describe("a create or join whose answer was lost", () => {
  const before = new Set(["a"]);
  it("finds the household that was not there before, by name for a new one", () => {
    const now = [summary("a", "owner"), { ...summary("b", "owner"), name: "Garage" }];
    expect(appeared(before, now, " Garage ")?.id).toBe("b");
    expect(appeared(before, now, "Other")).toBeNull();
    expect(appeared(before, now)?.id).toBe("b"); // a join gives no name
  });
  it("finds nothing when no new household is there: the write did not happen", () => {
    expect(appeared(before, [summary("a", "owner")], "Garage")).toBeNull();
  });
});

describe("the checks before anything is sent", () => {
  it("a name: given, and at most 40 characters", () => {
    expect(checkName("  Ann ")).toEqual({ ok: true, value: "Ann" });
    expect(checkName("   ")).toEqual({
      ok: false,
      problem: { kind: "known", key: "displayName" },
    });
    expect(checkName("x".repeat(41))).toEqual({ ok: false, problem: { kind: "invalid" } });
  });
  it("a household's name", () => {
    expect(checkHouseholdName(" Thuis ")).toEqual({ ok: true, value: "Thuis" });
    expect(checkHouseholdName("")).toEqual({
      ok: false,
      problem: { kind: "known", key: "householdName" },
    });
  });
  it("what the owner changed about the household: only what differs, nothing when nothing does", () => {
    const saved = { name: "Thuis", currency: "EUR" };
    expect(householdChanges(saved, " Thuis ", "EUR")).toEqual({ ok: true, value: null });
    expect(householdChanges(saved, " Het huis ", "EUR")).toEqual({
      ok: true,
      value: { name: "Het huis" },
    });
    expect(householdChanges(saved, "Thuis", "SEK")).toEqual({
      ok: true,
      value: { currency: "SEK" },
    });
    expect(householdChanges(saved, "Huis", "CHF")).toEqual({
      ok: true,
      value: { name: "Huis", currency: "CHF" },
    });
    expect(householdChanges(saved, "  ", "EUR")).toEqual({
      ok: false,
      problem: { kind: "known", key: "householdName" },
    });
  });
  it("an invite code, typed any way", () => {
    expect(checkInviteCode("ABCD-EF01 2345")).toEqual({ ok: true, value: "abcdef012345" });
    expect(checkInviteCode("abc")).toEqual({
      ok: false,
      problem: { kind: "known", key: "inviteCode" },
    });
  });
});

describe("links and lines", () => {
  it("builds a legal page's address from the configured origin, in the app's language", () => {
    expect(legalUrl("https://api.example.test", "privacy", "nl")).toBe(
      "https://api.example.test/privacy?lang=nl",
    );
    expect(legalUrl("https://api.example.test/", "support", "en")).toBe(
      "https://api.example.test/support?lang=en",
    );
    expect(legalUrl("http://192.168.1.20:3000", "terms", "en")).toBe(
      "http://192.168.1.20:3000/terms?lang=en",
    );
  });
  it("says the version, with the build when there is one", () => {
    expect(versionLine("0.1.0", "12")).toBe("0.1.0 (12)");
    expect(versionLine("0.1.0", null)).toBe("0.1.0");
    expect(versionLine(undefined)).toBeNull();
  });
  it("a feedback's device line names only the kind of device and that it is the app", () => {
    expect(appDevice(false)).toBe("iPhone · iOS app");
    expect(appDevice(true)).toBe("iPad · iOS app");
  });
});

describe("needsSettling: a gone household whose settling may not have happened", () => {
  const me = (activeHouseholdId: string | null, ids: string[]): Me => ({
    userId: ME,
    email: null,
    displayName: "Joost",
    avatarUrl: null,
    locale: "en",
    activeHouseholdId,
    households: ids.map((id) => summary(id, "owner")),
  });
  it("is needed while the server names no active household but others remain", () => {
    expect(needsSettling(me(null, ["b"]), "a")).toBe(true);
  });
  it("is needed while the gone household is still the active one", () => {
    expect(needsSettling(me("a", ["a", "b"]), "a")).toBe(true);
  });
  it("is not needed once another household is active, or none is left (onboarding follows)", () => {
    expect(needsSettling(me("b", ["b"]), "a")).toBe(false);
    expect(needsSettling(me(null, []), "a")).toBe(false);
  });
  it("is not decided without an answer of GET /me", () => {
    expect(needsSettling(undefined, "a")).toBe(false);
  });
});
