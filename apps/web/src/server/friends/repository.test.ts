import { describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/clients";
import { codeTyped, createFriendsRepository } from "./repository";

/** A session client whose functions answer as the database did before 0079: with everyone's friend code. */
function session(rows: Record<string, unknown[]>) {
  const rpc = vi.fn(async (fn: string) => ({ data: rows[fn] ?? [], error: null }));
  return createFriendsRepository({ rpc } as unknown as Db, { sendFriendRequest: vi.fn() });
}

const anna = { id: "u2", handle: "anna", display_name: "Anna", friend_code: "ABCD2345" };

describe("someone else's friend code is never passed on (0079)", () => {
  it("not in the list of friends and requests", async () => {
    const repo = session({
      my_friends: [
        {
          friendship_id: "f1",
          user_id: "u2",
          handle: "anna",
          display_name: "Anna",
          friend_code: "ABCD2345",
          status: "accepted",
          direction: "outgoing",
          since: "2026-12-01T00:00:00Z",
        },
      ],
    });
    expect((await repo.list())?.[0]).toMatchObject({ userId: "u2", friendCode: null });
  });

  it("not with a recommendation", async () => {
    const repo = session({
      my_recommendations: [
        {
          id: "r1",
          sender: "u2",
          handle: "anna",
          display_name: "Anna",
          friend_code: "ABCD2345",
          producer: "P",
          wine: "W",
          year: 2019,
          wine_type: "red",
          region: null,
          country_code: null,
          note: null,
          created_at: "2026-12-01T00:00:00Z",
          seen_at: null,
          saved_at: null,
        },
      ],
    });
    expect((await repo.recommendations())?.[0]?.from).toEqual({
      userId: "u2",
      handle: "anna",
      displayName: "Anna",
      friendCode: null,
    });
  });

  it("not when found by account name; only the code they were found by, which the searcher typed", async () => {
    const repo = session({ find_person: [{ ...anna, relation: "none" }] });
    expect((await repo.find("@Anna"))?.friendCode).toBeNull();
    expect((await repo.find("abcd-2345"))?.friendCode).toBe("ABCD2345");
  });

  it("reads a typed code as find_person does", () => {
    expect(codeTyped("  abcd 2345 ")).toBe("ABCD2345");
    expect(codeTyped("@anna.b")).toBe("ANNAB");
  });
});
