import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SommelierConversationList, SommelierConversationSummary } from "@cellr/domain";
import { ApiError } from "@/lib/api";
import {
  changeFailedMessage,
  confirmationStands,
  deleteAllOptions,
  deleteOneOptions,
  listHousehold,
} from "./hooks";
import {
  allConversations,
  historyKeys,
  opened,
  readActive,
  setActive,
  type ListData,
  type ThreadState,
} from "./store";

const sent = vi.hoisted(() => ({
  calls: [] as Array<{ path: string; body: unknown }>,
  answer: (): Promise<unknown> => Promise.resolve(undefined),
}));
vi.mock("@/lib/api", async (original) => {
  const real = await original<typeof import("@/lib/api")>();
  return {
    ...real,
    api: {
      ...real.api,
      delete: (path: string, body?: unknown) => {
        sent.calls.push({ path, body });
        return sent.answer();
      },
    },
  };
});

const H1 = "a1a1a1a1-0000-4000-8000-000000000001";
const H2 = "b2b2b2b2-0000-4000-8000-000000000002";
const A = "0b0f6f4e-52f1-4c5e-9a55-0c8b8a1f3c11";
const B = "1c1f6f4e-52f1-4c5e-9a55-0c8b8a1f3c22";
const keys = historyKeys("p1", H1);

const summary = (id: string): SommelierConversationSummary => ({
  id,
  title: `Conversation ${id}`,
  titleSource: "auto",
  pinned: false,
  createdAt: "2026-12-20T10:00:00.000Z",
  lastActivityAt: "2026-12-20T10:00:00.000Z",
});
const list = (householdId: string, ids: string[]): ListData => ({
  pages: [
    {
      householdId,
      conversations: ids.map(summary),
      next: null,
      total: ids.length,
      retentionDays: null,
    } satisfies SommelierConversationList,
  ],
  pageParams: [null],
});
const held: ThreadState = { turns: [{ role: "user", text: "Hi", id: "q" }], lastAskedAt: 1 };

const world = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(keys.list, list(H1, [A, B]));
  client.setQueryData(keys.thread(A), held);
  setActive(client, keys, opened(A));
  return client;
};
const ids = (client: QueryClient) =>
  allConversations(client.getQueryData<ListData>(keys.list)).map((c) => c.id);

beforeEach(() => {
  sent.calls = [];
  sent.answer = () => Promise.resolve(undefined);
});

describe("a delete acts on the household its confirmation was opened for", () => {
  it("the confirmation takes the household and the count of the list on screen when it opens", () => {
    const client = world();
    const data = client.getQueryData<ListData>(keys.list);
    const confirmation = { householdId: listHousehold(data)!, count: data!.pages[0]!.total! };
    expect(confirmation).toEqual({ householdId: H1, count: 2 });
    expect(confirmationStands(confirmation, data)).toBe(true);
    expect(confirmationStands(null, undefined)).toBe(true);
  });

  it("the list is read again for another household while the confirmation is open: it closes", () => {
    const client = world();
    const confirmation = { householdId: H1, count: 2 };
    // Switched on another device; the screen came back into view and read the list again.
    client.setQueryData(keys.list, list(H2, [B]));
    expect(confirmationStands(confirmation, client.getQueryData<ListData>(keys.list))).toBe(false);
    expect(confirmationStands({ householdId: H1 }, undefined)).toBe(false);
  });

  it("delete-all confirmed after such a reading still names the household it was opened for; refused, nothing goes", async () => {
    const client = world();
    const confirmation = { householdId: H1, count: 2 };
    client.setQueryData(keys.list, list(H2, [B]));
    sent.answer = () => Promise.reject(new ApiError("CONFLICT", "", false));
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await expect(
      new MutationObserver(client, deleteAllOptions(client, keys)).mutate(confirmation),
    ).rejects.toBeInstanceOf(ApiError);
    expect(sent.calls).toEqual([
      { path: "/sommelier/conversations", body: { confirm: "delete-all", householdId: H1 } },
    ]);
    // Nothing on screen is taken for deleted: the list is read again, the copies go, a new conversation is open.
    expect(ids(client)).toEqual([B]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.list });
    expect(client.getQueryData(keys.thread(A))).toBeUndefined();
    expect(readActive(client, keys)?.id).toBeNull();
  });

  it("delete-all that went through in the household it named does not empty another household's list", async () => {
    const client = world();
    const confirmation = { householdId: H1, count: 2 };
    sent.answer = () => {
      // The list is read for the other household while the request is on its way.
      client.setQueryData(keys.list, list(H2, [B]));
      return Promise.resolve({ deleted: 2 });
    };
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await new MutationObserver(client, deleteAllOptions(client, keys)).mutate(confirmation);
    expect(ids(client)).toEqual([B]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.list });
  });

  it("delete-all in the household on screen empties it", async () => {
    const client = world();
    await new MutationObserver(client, deleteAllOptions(client, keys)).mutate({
      householdId: H1,
      count: 2,
    });
    expect(sent.calls[0]?.body).toEqual({ confirm: "delete-all", householdId: H1 });
    expect(ids(client)).toEqual([]);
    expect(client.getQueryData(keys.thread(A))).toBeUndefined();
    expect(readActive(client, keys)?.id).toBeNull();
  });

  it("one conversation: the household of when the confirmation opened is sent, not the list's by then", async () => {
    const client = world();
    const confirmation = { id: A, householdId: H1 };
    client.setQueryData(keys.list, list(H2, [B]));
    sent.answer = () => Promise.reject(new ApiError("CONFLICT", "", false));
    await expect(
      new MutationObserver(client, deleteOneOptions(client, keys)).mutate(confirmation),
    ).rejects.toBeInstanceOf(ApiError);
    expect(sent.calls).toEqual([
      { path: `/sommelier/conversations/${A}`, body: { householdId: H1 } },
    ]);
    expect(ids(client)).toEqual([B]);
  });

  it("one conversation deleted in the household on screen leaves the list and its copy goes", async () => {
    const client = world();
    await new MutationObserver(client, deleteOneOptions(client, keys)).mutate({
      id: A,
      householdId: H1,
    });
    expect(ids(client)).toEqual([B]);
    expect(client.getQueryData(keys.thread(A))).toBeUndefined();
    expect(readActive(client, keys)?.id).toBeNull();
  });
});

describe("a refused rename or pin says why", () => {
  const te = (key: string) => `t:${key}`;
  it("a pin past the limit: the server's sentence, translated", () => {
    const error = new ApiError(
      "VALIDATION",
      "At most 50 conversations can be pinned. Unpin one first.",
      false,
    );
    expect(changeFailedMessage(error, te, "general")).toBe("t:errors.known.sommelierTooManyPinned");
  });
  it("anything else: the general sentence, never the server's English", () => {
    expect(
      changeFailedMessage(new ApiError("VALIDATION", "Some other words", false), te, "general"),
    ).toBe("general");
    expect(changeFailedMessage(new ApiError("NETWORK", "", true), te, "general")).toBe("general");
    expect(changeFailedMessage(new Error("boom"), te, "general")).toBe("general");
  });
});
