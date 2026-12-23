import { describe, expect, it, vi } from "vitest";
import {
  AI_CONSENT_VERSIONS,
  DomainError,
  type AiConsentPurpose,
  type AiConsentRecord,
} from "@cellr/domain";
import { assembleSummaries, createHouseholdService } from "./service";
import type { HouseholdRepository, HouseholdRow, MemberRow, ProfileRow } from "./types";

/** The consent generation of the fake database (0082). */
const GEN = "6f1c2a0e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";

/** In-memory repository that behaves like RLS for one signed-in user. */
function fakeRepo(
  me: string,
  seed: {
    households?: HouseholdRow[];
    members?: MemberRow[];
    profiles?: ProfileRow[];
    consents?: AiConsentRecord[];
    generation?: string | null;
  } = {},
) {
  const state = {
    households: [...(seed.households ?? [])],
    members: [...(seed.members ?? [])],
    profiles: [
      ...(seed.profiles ?? [{ id: me, displayName: null, locale: "en", activeHouseholdId: null }]),
    ],
    invites: new Map<string, string>(),
    // copies: a test that changes a record never changes another test's fixture
    consents: (seed.consents ?? []).map((c) => ({ ...c })),
    generation: seed.generation === undefined ? GEN : seed.generation,
    calls: [] as string[],
  };
  const myIds = () => state.members.filter((m) => m.userId === me).map((m) => m.householdId);
  let n = 0;
  const repo: HouseholdRepository = {
    async getProfile(id) {
      return state.profiles.find((p) => p.id === id) ?? null;
    },
    async updateProfile(id, patch) {
      state.calls.push("updateProfile");
      const p = state.profiles.find((x) => x.id === id);
      if (!p) return null;
      Object.assign(p, patch);
      return p;
    },
    async getAiConsents(id) {
      return id === me ? state.consents.map((c) => ({ ...c })) : [];
    },
    async getAiConsentGeneration() {
      return state.generation;
    },
    async listHouseholds() {
      return state.households.filter((h) => myIds().includes(h.id));
    },
    async listMembers(ids) {
      return state.members.filter(
        (m) => ids.includes(m.householdId) && myIds().includes(m.householdId),
      );
    },
    async getDisplayNames(ids) {
      return new Map(
        ids.map((id) => [id, state.profiles.find((p) => p.id === id)?.displayName ?? null]),
      );
    },
    async getAvatarPaths(ids) {
      return new Map(
        ids.map((id) => [id, state.profiles.find((p) => p.id === id)?.avatarPath ?? null]),
      );
    },
    async createHousehold(name, currency) {
      const id = `h${++n}`;
      state.households.push({ id, name, currency });
      state.members.push({
        householdId: id,
        userId: me,
        role: "owner",
        joinedAt: "2026-01-01T00:00:00Z",
      });
      return id;
    },
    async updateHousehold(id, patch) {
      state.calls.push("updateHousehold");
      const h = state.households.find((x) => x.id === id);
      if (!h) return null;
      Object.assign(h, patch);
      return h;
    },
    async deleteHousehold(id) {
      state.calls.push("deleteHousehold");
      const before = state.households.length;
      state.households = state.households.filter((h) => h.id !== id);
      return state.households.length < before;
    },
    async createInvite(hid) {
      state.calls.push("createInvite");
      state.invites.set("abcdef012345", hid);
      return "abcdef012345";
    },
    async joinHousehold(code) {
      const hid = state.invites.get(code);
      if (!hid) return null;
      state.members.push({
        householdId: hid,
        userId: me,
        role: "member",
        joinedAt: "2026-02-01T00:00:00Z",
      });
      return hid;
    },
    async removeMember(hid, uid) {
      state.calls.push("removeMember");
      const before = state.members.length;
      state.members = state.members.filter((m) => !(m.householdId === hid && m.userId === uid));
      return state.members.length < before;
    },
  };
  return { repo, state };
}

const H1: HouseholdRow = { id: "h1", name: "Alice & Bob", currency: "EUR" };
const member = (
  householdId: string,
  userId: string,
  role: "owner" | "member",
  joinedAt = "2026-01-01T00:00:00Z",
): MemberRow => ({ householdId, userId, role, joinedAt });

describe("assembleSummaries", () => {
  it("shows the caller's role and counts members", () => {
    const out = assembleSummaries(
      [H1],
      [member("h1", "me", "member"), member("h1", "other", "owner")],
      "me",
    );
    expect(out).toEqual([
      { id: "h1", name: "Alice & Bob", currency: "EUR", role: "member", memberCount: 2 },
    ]);
  });
  it("never invents a role for a household the caller is not in", () => {
    expect(assembleSummaries([H1], [member("h1", "other", "owner")], "me")).toEqual([]);
  });
});

describe("household service", () => {
  const deps = (userId = "me") => ({
    userId,
    email: "me@example.test",
    now: () => new Date("2026-03-01T12:00:00Z"),
  });

  it("creating a household makes the caller its owner and returns the summary", async () => {
    const { repo } = fakeRepo("me");
    const svc = createHouseholdService(repo, deps());
    const h = await svc.createHousehold({ name: "Joost & Merel", currency: "EUR" });
    expect(h).toMatchObject({ name: "Joost & Merel", role: "owner", memberCount: 1 });
  });

  it("me() reports profile, households and a valid active household", async () => {
    const { repo } = fakeRepo("me", {
      households: [H1],
      members: [member("h1", "me", "owner")],
      profiles: [{ id: "me", displayName: "Joost", locale: "nl", activeHouseholdId: "h1" }],
    });
    const me = await createHouseholdService(repo, deps()).me();
    expect(me).toMatchObject({
      userId: "me",
      email: "me@example.test",
      displayName: "Joost",
      locale: "nl",
      activeHouseholdId: "h1",
    });
    expect(me.households).toHaveLength(1);
  });

  it("me() ignores an active household the caller no longer belongs to", async () => {
    const { repo } = fakeRepo("me", {
      profiles: [{ id: "me", displayName: "J", locale: "en", activeHouseholdId: "gone" }],
    });
    expect((await createHouseholdService(repo, deps()).me()).activeHouseholdId).toBeNull();
  });

  it("getHousehold lists owners first and flags the caller", async () => {
    const { repo } = fakeRepo("me", {
      households: [H1],
      members: [
        member("h1", "z-member", "member", "2026-01-01T00:00:00Z"),
        member("h1", "me", "owner", "2026-01-02T00:00:00Z"),
      ],
      profiles: [{ id: "me", displayName: "Joost", locale: "en", activeHouseholdId: null }],
    });
    const detail = await createHouseholdService(repo, deps()).getHousehold("h1");
    expect(detail.members.map((m) => [m.userId, m.role, m.isYou])).toEqual([
      ["me", "owner", true],
      ["z-member", "member", false],
    ]);
    expect(detail.members[0]?.displayName).toBe("Joost");
  });

  it("someone else's household is simply 'not found' (no existence leak)", async () => {
    const { repo } = fakeRepo("me", {
      households: [H1],
      members: [member("h1", "other", "owner")],
    });
    await expect(createHouseholdService(repo, deps()).getHousehold("h1")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  describe("owner-only actions", () => {
    const setup = () =>
      fakeRepo("me", {
        households: [H1],
        members: [member("h1", "me", "member"), member("h1", "boss", "owner")],
      });

    it.each([
      [
        "rename",
        (s: ReturnType<typeof createHouseholdService>) => s.updateHousehold("h1", { name: "x" }),
      ],
      ["delete", (s: ReturnType<typeof createHouseholdService>) => s.deleteHousehold("h1")],
      [
        "invite",
        (s: ReturnType<typeof createHouseholdService>) =>
          s.createInvite("h1", { ttlHours: 24, maxUses: 1 }),
      ],
      [
        "remove another member",
        (s: ReturnType<typeof createHouseholdService>) => s.removeMember("h1", "boss"),
      ],
    ])("a plain member cannot %s — and the repository is never touched", async (_name, act) => {
      const { repo, state } = setup();
      await expect(act(createHouseholdService(repo, deps()))).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      expect(state.calls).toEqual([]);
    });

    it("an owner can rename, invite and remove", async () => {
      const { repo, state } = fakeRepo("me", {
        households: [H1],
        members: [member("h1", "me", "owner"), member("h1", "pal", "member")],
      });
      const svc = createHouseholdService(repo, deps());
      expect((await svc.updateHousehold("h1", { name: "New name" })).name).toBe("New name");
      await svc.removeMember("h1", "pal");
      expect(state.members.map((m) => m.userId)).toEqual(["me"]);
      await svc.deleteHousehold("h1");
      expect(state.households).toEqual([]);
    });

    it("invites carry the plain code, a readable format and an expiry derived from the TTL", async () => {
      const { repo } = fakeRepo("me", { households: [H1], members: [member("h1", "me", "owner")] });
      const invite = await createHouseholdService(repo, deps()).createInvite("h1", {
        ttlHours: 24,
        maxUses: 3,
      });
      expect(invite).toEqual({
        code: "abcdef012345",
        formattedCode: "abcd-ef01-2345",
        expiresAt: "2026-03-02T12:00:00.000Z",
        maxUses: 3,
      });
    });
  });

  it("anyone may leave a household they belong to", async () => {
    const { repo, state } = fakeRepo("me", {
      households: [H1],
      members: [member("h1", "me", "member"), member("h1", "boss", "owner")],
    });
    await createHouseholdService(repo, deps()).removeMember("h1", "me");
    expect(state.members.map((m) => m.userId)).toEqual(["boss"]);
  });

  it("leaving a household you are not in is 'not found'", async () => {
    const { repo } = fakeRepo("me", { households: [H1], members: [member("h1", "boss", "owner")] });
    await expect(
      createHouseholdService(repo, deps()).removeMember("h1", "me"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  describe("joining", () => {
    it("a valid code joins and returns the household", async () => {
      const { repo, state } = fakeRepo("me", {
        households: [H1],
        members: [member("h1", "boss", "owner")],
      });
      state.invites.set("abcdef012345", "h1");
      const joined = await createHouseholdService(repo, deps()).join("abcdef012345");
      expect(joined).toMatchObject({ id: "h1", role: "member", memberCount: 2 });
    });
    it("an unknown code is INVITE_INVALID", async () => {
      const { repo } = fakeRepo("me");
      const err = await createHouseholdService(repo, deps())
        .join("000000000000")
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(DomainError);
      expect(err).toMatchObject({ code: "INVITE_INVALID" });
    });
  });

  it("setActiveHousehold requires membership", async () => {
    const { repo } = fakeRepo("me", { households: [H1], members: [member("h1", "boss", "owner")] });
    await expect(
      createHouseholdService(repo, deps()).setActiveHousehold("h1"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("setActiveHousehold switches the active household", async () => {
    const { repo } = fakeRepo("me", { households: [H1], members: [member("h1", "me", "member")] });
    expect(
      (await createHouseholdService(repo, deps()).setActiveHousehold("h1")).activeHouseholdId,
    ).toBe("h1");
  });

  it("updateProfile only sends the fields that were given", async () => {
    const { repo, state } = fakeRepo("me");
    await createHouseholdService(repo, deps()).updateProfile({ displayName: "Joost" });
    expect(state.profiles[0]).toMatchObject({ displayName: "Joost", locale: "en" });
  });
});

describe("AI consent", () => {
  const WINE = AI_CONSENT_VERSIONS.wine;
  /** What a client sends with a consent: the generation it read and the person it showed. */
  const ID = { generation: GEN, userId: "me" } as const;
  const given: AiConsentRecord = {
    purpose: "wine",
    version: WINE,
    givenAt: "2026-12-22T10:00:00.000Z",
    withdrawnAt: null,
    revision: 1,
  };

  /** A writer that keeps the database function's rules (set_ai_consent, 0082) on the fake repository's records. */
  function setup(consents: AiConsentRecord[] = [], ready = true) {
    const { repo, state } = fakeRepo("me", { consents });
    const at = "2026-12-24T10:00:00.000Z";
    const find = (purpose: AiConsentPurpose) => state.consents.find((c) => c.purpose === purpose);
    const give = vi.fn(
      async (purpose: AiConsentPurpose, version: string, seen: number, generation: string) => {
        if (!ready) return null;
        const row = find(purpose);
        if ((row?.revision ?? 0) !== seen || generation !== state.generation)
          return { applied: false, revision: row?.revision ?? 0 };
        if (!row)
          state.consents.push({ purpose, version, givenAt: at, withdrawnAt: null, revision: 1 });
        else
          Object.assign(row, {
            version,
            givenAt: at,
            withdrawnAt: null,
            revision: row.revision + 1,
          });
        return { applied: true, revision: find(purpose)!.revision };
      },
    );
    const withdraw = vi.fn(async (purpose: AiConsentPurpose) => {
      if (!ready) return null;
      const row = find(purpose);
      if (!row)
        state.consents.push({
          purpose,
          version: null,
          givenAt: null,
          withdrawnAt: at,
          revision: 1,
        });
      else Object.assign(row, { withdrawnAt: row.withdrawnAt ?? at, revision: row.revision + 1 });
      return { applied: true, revision: find(purpose)!.revision };
    });
    const svc = createHouseholdService(repo, {
      userId: "me",
      email: null,
      aiConsent: { give, withdraw },
    });
    return { svc, state, give, withdraw };
  }

  it("me() says when I was never asked, for each purpose", async () => {
    const { aiConsent } = await setup().svc.me();
    expect(aiConsent?.wine).toMatchObject({ current: false, status: "none", revision: 0 });
    expect(aiConsent?.sommelier).toMatchObject({
      current: false,
      status: "none",
      requiredVersion: AI_CONSENT_VERSIONS.sommelier,
    });
  });

  it("me() reports my consent to the current text, for its purpose only", async () => {
    const { aiConsent } = await setup([given]).svc.me();
    expect(aiConsent?.wine).toMatchObject({
      current: true,
      status: "given",
      givenAt: given.givenAt,
      revision: 1,
    });
    expect(aiConsent?.sommelier.current).toBe(false);
  });

  it("me() asks again after a withdrawal or for an older text", async () => {
    const withdrawn = { ...given, withdrawnAt: "2026-12-23T10:00:00.000Z", revision: 2 };
    expect((await setup([withdrawn]).svc.me()).aiConsent?.wine).toMatchObject({
      current: false,
      status: "withdrawn",
      revision: 2,
    });
    const older = { ...given, version: "wine-2026-01-01" };
    expect((await setup([older]).svc.me()).aiConsent?.wine).toMatchObject({
      current: false,
      status: "outdated",
    });
  });

  it("giving consent records the text shown and the revision seen, and nothing else", async () => {
    const { svc, state, give } = setup();
    const me = await svc.updateProfile({
      aiConsent: { purpose: "wine", given: true, version: WINE, revision: 0, ...ID },
    });
    expect(give).toHaveBeenCalledExactlyOnceWith("wine", WINE, 0, GEN);
    expect(state.calls).not.toContain("updateProfile");
    expect(me.aiConsent?.wine).toMatchObject({ current: true, revision: 1 });
  });

  it("withdrawing is kept, also when nothing was given", async () => {
    const { svc, withdraw } = setup();
    const me = await svc.updateProfile({
      aiConsent: { purpose: "sommelier", given: false, userId: "me" },
    });
    expect(withdraw).toHaveBeenCalledExactlyOnceWith("sommelier");
    expect(me.aiConsent?.sommelier).toMatchObject({ status: "withdrawn", revision: 1 });
  });

  it("a consent that arrives after a withdrawal does not undo it", async () => {
    const { svc } = setup([given]);
    // the screen showed revision 1; meanwhile the person withdrew (another tab, the app)
    await svc.updateProfile({ aiConsent: { purpose: "wine", given: false, userId: "me" } });
    await expect(
      svc.updateProfile({
        aiConsent: { purpose: "wine", given: true, version: WINE, revision: 1, ...ID },
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "Your choice about the AI changed in the meantime. Look at it again and choose.",
    });
    expect((await svc.me()).aiConsent?.wine).toMatchObject({ current: false, status: "withdrawn" });
  });

  it("a withdrawal before any consent voids a consent still on its way", async () => {
    const { svc } = setup();
    await svc.updateProfile({ aiConsent: { purpose: "wine", given: false, userId: "me" } });
    await expect(
      svc.updateProfile({
        aiConsent: { purpose: "wine", given: true, version: WINE, revision: 0, ...ID },
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await svc.me()).aiConsent?.wine.current).toBe(false);
  });

  it("the same consent delivered twice is kept once; the second says it moved on", async () => {
    const { svc } = setup();
    const change = { purpose: "wine", given: true, version: WINE, revision: 0, ...ID } as const;
    await svc.updateProfile({ aiConsent: change });
    await expect(svc.updateProfile({ aiConsent: change })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect((await svc.me()).aiConsent?.wine).toMatchObject({ current: true, revision: 1 });
  });

  it("an older text is not taken as consent to the current one", async () => {
    const { svc, give } = setup();
    await expect(
      svc.updateProfile({
        aiConsent: { purpose: "wine", given: true, version: "wine-2020-01-01", revision: 0, ...ID },
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "The text about the AI has changed. Read it again and choose.",
    });
    // nor one purpose's text as consent to the other
    await expect(
      svc.updateProfile({
        aiConsent: { purpose: "sommelier", given: true, version: WINE, revision: 0, ...ID },
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(give).not.toHaveBeenCalled();
  });

  it("refuses a consent together with another change, and changes nothing (no half-done request)", async () => {
    const { svc, state, give, withdraw } = setup();
    const mixed = {
      aiConsent: { purpose: "wine", given: false, userId: "me" },
      locale: "nl",
    } as const;
    await expect(svc.updateProfile(mixed)).rejects.toMatchObject({ code: "VALIDATION" });
    expect(withdraw).not.toHaveBeenCalled();
    expect(give).not.toHaveBeenCalled();
    expect(state.calls).not.toContain("updateProfile");
    expect(state.profiles[0]).toMatchObject({ locale: "en" });
  });

  it("me() gives the generation a consent must name", async () => {
    expect((await setup().svc.me()).aiConsent?.wine.generation).toBe(GEN);
  });

  it("refuses a change for a person other than the one signed in, and changes nothing", async () => {
    const { svc, give, withdraw } = setup([given]);
    // a tab still showing someone who signed out; the session is "me"
    await expect(
      svc.updateProfile({
        aiConsent: {
          purpose: "wine",
          given: true,
          version: WINE,
          revision: 1,
          generation: GEN,
          userId: "other",
        },
      }),
    ).rejects.toMatchObject({
      code: "PERSON_CHANGED",
      message: "You are signed in as someone else now. Look at your choice about the AI again.",
    });
    await expect(
      svc.updateProfile({ aiConsent: { purpose: "wine", given: false, userId: "other" } }),
    ).rejects.toMatchObject({ code: "PERSON_CHANGED" });
    expect(give).not.toHaveBeenCalled();
    expect(withdraw).not.toHaveBeenCalled();
    expect((await svc.me()).aiConsent?.wine).toMatchObject({ current: true, revision: 1 });
  });

  it("a consent read before a restore (another generation) is refused, also at revision 0", async () => {
    const { svc, state } = setup();
    state.generation = "0b9e8d7c-6a5b-4c3d-9e2f-1a0b9c8d7e6f"; // ai_consent_after_restore() ran
    await expect(
      svc.updateProfile({
        aiConsent: { purpose: "wine", given: true, version: WINE, revision: 0, ...ID },
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "Your choice about the AI changed in the meantime. Look at it again and choose.",
    });
    expect((await svc.me()).aiConsent?.wine).toMatchObject({ current: false, status: "none" });
  });

  it("before its database step, says it could not be saved", async () => {
    const { svc } = setup([], false);
    await expect(
      svc.updateProfile({ aiConsent: { purpose: "wine", given: false, userId: "me" } }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "Your choice about the AI can't be saved yet.",
    });
  });

  it("without a writer, refuses rather than pretending", async () => {
    const { repo } = fakeRepo("me");
    const svc = createHouseholdService(repo, { userId: "me", email: null });
    await expect(
      svc.updateProfile({ aiConsent: { purpose: "wine", given: false, userId: "me" } }),
    ).rejects.toBeInstanceOf(DomainError);
  });
});
