import { describe, expect, it } from "vitest";
import { ERROR_HTTP_STATUS, ERROR_MESSAGES, type HouseholdDetail, type Me } from "@cellr/domain";
import { createAccountService, DELETE_UNFINISHED, type AccountDeps } from "./service";

const member = (userId: string, role: "owner" | "member") => ({
  userId,
  displayName: userId,
  role,
  joinedAt: "2026-01-01T00:00:00Z",
  isYou: userId === "me",
});

type House = {
  id: string;
  name: string;
  role: "owner" | "member";
  members: Array<["owner" | "member", string]>;
};

function setup(
  households: House[],
  options: {
    canDelete?: boolean;
    deleted?: "deleted" | "refused" | "unknown";
    email?: string | null;
    /** What removeContent answers, try by try (the last one repeats); a thrown error throws. */
    content?: Array<"done" | "unfinished" | Error>;
    left?: { ready: boolean; stuck: string[] };
    /** Households as the second me() sees them (someone joined meanwhile). */
    later?: House[];
  } = {},
) {
  const log: string[] = [];
  let tries = 0;
  let meCalls = 0;
  const deps: AccountDeps = {
    userId: "me",
    email: options.email === undefined ? "joost@example.com" : options.email,
    me: async () =>
      ({
        households: (meCalls++ > 0 && options.later ? options.later : households).map((h) => ({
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
    removeContent: async () => {
      const answers = options.content ?? ["done"];
      const answer = answers[Math.min(tries++, answers.length - 1)]!;
      log.push(`content ${answer instanceof Error ? "error" : answer}`);
      if (answer instanceof Error) throw answer;
      return answer;
    },
    contentLeft: async () => {
      log.push("ready?");
      return options.left ?? { ready: true, stuck: [] };
    },
    purgeAvatar: async () => void log.push("purge avatar"),
    purgeBottlePhotos: async () => void log.push("purge bottle photos"),
    leaveHousehold: async (id) => void log.push(`leave ${id}`),
    canDelete: () => options.canDelete ?? true,
    deleteUser: async (id) => {
      log.push(`user ${id}`);
      return options.deleted ?? "deleted";
    },
  };
  return { service: createAccountService(deps), log };
}

describe("deleting your account", () => {
  it("takes out what is yours (a household only you were in included) first, then leaves the others, removes your photos, checks nothing is left, then the sign-in", async () => {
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
      "content done",
      "leave shared",
      "leave co-owned",
      "purge avatar",
      "purge bottle photos",
      "ready?",
      "user me",
    ]);
  });

  it("stops with the account certainly still there when the time runs out, and trying again carries on", async () => {
    const { service, log } = setup(
      [{ id: "alone", name: "Mine", role: "owner", members: [["owner", "me"]] }],
      { content: ["unfinished", "done"] },
    );
    await expect(service.delete("joost@example.com")).rejects.toMatchObject({
      code: "ACCOUNT_NOT_DELETED",
      message: DELETE_UNFINISHED,
      retryable: true,
    });
    expect(log).toEqual(["content unfinished"]); // nothing left, nothing else touched, the sign-in untouched
    await service.delete("joost@example.com");
    expect(log.slice(1)).toEqual([
      "content done",
      "purge avatar",
      "purge bottle photos",
      "ready?",
      "user me",
    ]);
  });

  it("turns a failure on the way into the certain refusal: the sign-in was not touched", async () => {
    const { service, log } = setup([], { content: [new Error("database busy")] });
    await expect(service.delete("joost@example.com")).rejects.toMatchObject({
      code: "ACCOUNT_NOT_DELETED",
      message: DELETE_UNFINISHED,
      retryable: true,
    });
    expect(log).not.toContain("user me");
  });

  it("does not delete the sign-in while the database still finds something of yours", async () => {
    const { service, log } = setup([], { left: { ready: false, stuck: [] } });
    await expect(service.delete("joost@example.com")).rejects.toMatchObject({
      code: "ACCOUNT_NOT_DELETED",
      message: DELETE_UNFINISHED,
    });
    expect(log).not.toContain("user me");
  });

  it("asks you to sort it out when someone joined your household meanwhile, by its name", async () => {
    const { service, log } = setup(
      [{ id: "alone", name: "Mine", role: "owner", members: [["owner", "me"]] }],
      {
        left: { ready: false, stuck: ["alone"] },
        later: [
          {
            id: "alone",
            name: "Mine",
            role: "owner",
            members: [
              ["owner", "me"],
              ["member", "new"],
            ],
          },
        ],
      },
    );
    await expect(service.delete("joost@example.com")).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("Mine"),
    });
    expect(log).not.toContain("user me");
  });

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
