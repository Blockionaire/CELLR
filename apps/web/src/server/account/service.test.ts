import { describe, expect, it } from "vitest";
import { ERROR_HTTP_STATUS, ERROR_MESSAGES, type HouseholdDetail, type Me } from "@cellr/domain";
import { createAccountService, type AccountDeps } from "./service";

const member = (userId: string, role: "owner" | "member") => ({
  userId,
  displayName: userId,
  role,
  joinedAt: "2026-01-01T00:00:00Z",
  isYou: userId === "me",
});

function setup(
  households: Array<{
    id: string;
    name: string;
    role: "owner" | "member";
    members: Array<["owner" | "member", string]>;
  }>,
  options: {
    canDelete?: boolean;
    deleted?: "deleted" | "refused" | "unknown";
    email?: string | null;
    /** A step that fails once, the first time it is reached (as storage or the database refusing). */
    failOnce?: string;
  } = {},
) {
  const log: string[] = [];
  let failing = options.failOnce;
  const step = (name: string) => {
    if (failing && name === failing) {
      failing = undefined;
      throw new Error(`${name} refused`);
    }
    log.push(name);
  };
  const left = new Set<string>();
  const deps: AccountDeps = {
    userId: "me",
    email: options.email === undefined ? "joost@example.com" : options.email,
    me: async () =>
      ({
        households: households
          .filter((h) => !left.has(h.id))
          .map((h) => ({
            id: h.id,
            name: h.name,
            currency: "EUR",
            role: h.role,
            memberCount: h.members.length,
          })),
      }) as unknown as Me,
    household: async (id) => {
      const h = households.find((x) => x.id === id)!;
      return {
        id,
        name: h.name,
        members: h.members.map(([role, userId]) => member(userId, role)),
      } as unknown as HouseholdDetail;
    },
    purgePhotos: async (id) => step(`purge ${id}`),
    purgeBottlePhotos: async () => step("purge bottle photos"),
    deleteHousehold: async (id) => {
      step(`delete ${id}`);
      left.add(id);
    },
    removeOwnContent: async (id) => step(`remove mine from ${id}`),
    leaveHousehold: async (id) => {
      step(`leave ${id}`);
      left.add(id);
    },
    removeBottleArt: async () => step("remove bottle art"),
    canDelete: () => options.canDelete ?? true,
    deleteUser: async (id) => {
      log.push(`user ${id}`);
      return options.deleted ?? "deleted";
    },
  };
  return { service: createAccountService(deps), log };
}

describe("deleting your account", () => {
  it("takes a household only you were in with you, photos first, then takes what is yours out of the others and leaves them, removes the pictures made from your library photos and those photos, then the sign-in", async () => {
    const { service, log } = setup([
      { id: "alone", name: "Mine", role: "owner", members: [["owner", "me"]] },
      {
        id: "shared",
        name: "Ours",
        role: "member",
        members: [
          ["owner", "other"],
          ["member", "me"],
        ],
      },
      {
        id: "co-owned",
        name: "Theirs",
        role: "owner",
        members: [
          ["owner", "me"],
          ["owner", "other"],
        ],
      },
    ]);
    await service.delete("joost@example.com");
    expect(log).toEqual([
      "purge alone",
      "delete alone",
      "remove mine from shared",
      "leave shared",
      "remove mine from co-owned",
      "leave co-owned",
      "remove bottle art",
      "purge bottle photos",
      "user me",
    ]);
  });

  it("deletes an account with no household at all (onboarding never finished)", async () => {
    const { service, log } = setup([]);
    await service.delete("joost@example.com");
    expect(log).toEqual(["remove bottle art", "purge bottle photos", "user me"]);
  });

  const rest = (...steps: string[]) => [...steps, "purge bottle photos", "user me"];
  it.each([
    // nothing was taken out yet: all of it again
    [
      "remove mine from shared",
      rest("remove mine from shared", "leave shared", "remove bottle art"),
    ],
    // still a member: taking out what is mine again is harmless, then the leaving
    ["leave shared", rest("remove mine from shared", "leave shared", "remove bottle art")],
    // the household is left already: it is not visited again
    ["remove bottle art", rest("remove bottle art")],
    ["purge bottle photos", rest("remove bottle art")],
  ])(
    "stops before the sign-in when %s fails, and a second try finishes it",
    async (failing, again) => {
      const { service, log } = setup(
        [
          {
            id: "shared",
            name: "Ours",
            role: "member",
            members: [
              ["owner", "other"],
              ["member", "me"],
            ],
          },
        ],
        { failOnce: failing },
      );
      await expect(service.delete("joost@example.com")).rejects.toThrow(`${failing} refused`);
      expect(log).not.toContain("user me");
      log.length = 0;
      await service.delete("joost@example.com");
      expect(log).toEqual(again);
    },
  );

  it("asks for your own email, any way you type it", async () => {
    const { service } = setup([]);
    await expect(service.delete("someone@else.com")).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(service.delete("")).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(service.delete("  Joost@Example.COM ")).resolves.toBeUndefined();
    await expect(setup([], { email: null }).service.delete("anything")).rejects.toMatchObject({
      code: "VALIDATION",
    });
  });

  it("will not leave a household with other people and nobody in charge", async () => {
    const { service, log } = setup([
      { id: "alone", name: "Mine", role: "owner", members: [["owner", "me"]] },
      {
        id: "busy",
        name: "Busy House",
        role: "owner",
        members: [
          ["owner", "me"],
          ["member", "other"],
        ],
      },
    ]);
    await expect(service.delete("joost@example.com")).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("Busy House"),
    });
    // Nothing at all was touched, not even the household that could have gone.
    expect(log).toEqual([]);
  });

  it("does nothing when this app has no way to delete a sign-in", async () => {
    const { service, log } = setup(
      [{ id: "alone", name: "Mine", role: "owner", members: [["owner", "me"]] }],
      { canDelete: false },
    );
    await expect(service.delete("joost@example.com")).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(log).toEqual([]);
  });

  it("says so when the last step was refused, so it can be tried again: certain, the sign-in is still there", async () => {
    const { service } = setup([], { deleted: "refused" });
    await expect(service.delete("joost@example.com")).rejects.toMatchObject({
      code: "ACCOUNT_NOT_DELETED",
      message: ERROR_MESSAGES.ACCOUNT_NOT_DELETED,
      retryable: true,
    });
    expect(ERROR_HTTP_STATUS.ACCOUNT_NOT_DELETED).toBe(409); // a 4xx: a client that only knows statuses sees a refusal
  });

  it("promises nothing when the last step's outcome is unknown: the plain server error", async () => {
    const { service } = setup([], { deleted: "unknown" });
    await expect(service.delete("joost@example.com")).rejects.toMatchObject({
      code: "INTERNAL",
      message: "Something went wrong on our side. Please try again.",
    });
  });
});
