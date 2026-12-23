import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  SommelierConversationList,
  SommelierConversationPage,
  SommelierConversationSummary,
  SommelierSearchResults,
} from "@cellr/domain";
import { ApiError } from "@/lib/api";
import {
  changeFailedMessage,
  confirmationStands,
  deleteAllOptions,
  deleteOneOptions,
  forgetScope,
  listHousehold,
  listPage,
  readConversation,
  ScopeChanged,
  scopeLoss,
  searchIn,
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
  reads: [] as string[],
  read: ((): Promise<unknown> => Promise.resolve(undefined)) as (path: string) => Promise<unknown>,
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
      get: (path: string) => {
        sent.reads.push(path);
        return sent.read(path);
      },
      post: (path: string, body?: unknown) => {
        sent.calls.push({ path, body });
        return sent.read(path);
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
  sent.reads = [];
  sent.read = () => Promise.resolve(undefined);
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

// Third review of #271/#274, H2: every reading names the household on screen, and an answer of another is dropped.
describe("reads are of the household on screen", () => {
  const page = (householdId: string): SommelierConversationList => ({
    ...list(householdId, [A]).pages[0]!,
  });

  it("the list sends the page's household, the first page and every later one", async () => {
    const client = world();
    sent.read = () => Promise.resolve(page(H1));
    await listPage(client, keys, null);
    await listPage(client, keys, "next-1");
    expect(sent.reads).toEqual([
      `/sommelier/conversations?limit=30&householdId=${H1}`,
      `/sommelier/conversations?limit=30&cursor=next-1&householdId=${H1}`,
    ]);
  });

  it("a page drawn without a household: the first page names it, and every later page sends it back", async () => {
    const client = new QueryClient();
    const open = historyKeys("p1", null);
    client.setQueryData(open.list, list(H1, [A]));
    sent.read = () => Promise.resolve(page(H1));
    await listPage(client, open, null);
    await listPage(client, open, "next-1");
    expect(sent.reads).toEqual([
      "/sommelier/conversations?limit=30",
      `/sommelier/conversations?limit=30&cursor=next-1&householdId=${H1}`,
    ]);
    // A later page that came back for another household is never added to the first one's.
    sent.read = () => Promise.resolve(page(H2));
    await expect(listPage(client, open, "next-2")).rejects.toBeInstanceOf(ScopeChanged);
  });

  it("a search sends the household and drops results of another", async () => {
    sent.read = () =>
      Promise.resolve({ householdId: H1, results: [] } satisfies SommelierSearchResults);
    await searchIn(H1, "lamb");
    expect(sent.calls).toEqual([
      { path: "/sommelier/conversations/search", body: { q: "lamb", householdId: H1 } },
    ]);
    sent.read = () => Promise.resolve({ householdId: H2, results: [] });
    await expect(searchIn(H1, "lamb")).rejects.toBeInstanceOf(ScopeChanged);
  });

  it("a conversation and its older messages are read for the household on screen", async () => {
    const client = world();
    const read: SommelierConversationPage = {
      householdId: H1,
      conversation: summary(A),
      messages: [],
      nextBefore: null,
    };
    sent.read = () => Promise.resolve(read);
    await readConversation(client, keys, A);
    await readConversation(client, keys, A, 40);
    expect(sent.reads).toEqual([
      `/sommelier/conversations/${A}?householdId=${H1}`,
      `/sommelier/conversations/${A}?before=40&householdId=${H1}`,
    ]);
    sent.read = () => Promise.resolve({ ...read, householdId: H2 });
    await expect(readConversation(client, keys, A)).rejects.toBeInstanceOf(ScopeChanged);
  });
});

// H2 and H3: a refusal because the screen shows the wrong history is told apart from any other failure.
describe("a screen that no longer shows the right history", () => {
  it("knows the household changed (409 with that sentence, or an answer of another) from no longer a member (403)", () => {
    expect(
      scopeLoss(
        new ApiError(
          "CONFLICT",
          "Your household changed since this was shown. It is shown again.",
          false,
        ),
      ),
    ).toBe("household");
    expect(scopeLoss(new ScopeChanged())).toBe("household");
    expect(
      scopeLoss(
        new ApiError(
          "FORBIDDEN",
          "You are no longer a member of this household. Nothing was kept.",
          false,
        ),
      ),
    ).toBe("member");
    // Any other refusal is not one: a delete's own 409, a key already used, a consent, a plain failure.
    for (const other of [
      new ApiError(
        "CONFLICT",
        "You switched household since. Look at the list again before you delete.",
        false,
      ),
      new ApiError(
        "CONFLICT",
        "That question is still being answered. Try again in a moment.",
        true,
      ),
      new ApiError("FORBIDDEN", "", false),
      new ApiError("NOT_FOUND", "", false),
      new Error("boom"),
    ])
      expect(scopeLoss(other)).toBeNull();
  });

  it("no longer a member: the list, every conversation's turns and the search results are cleared; a new one is open", async () => {
    const client = world();
    client.setQueryData([...keys.search, "lamb"], {
      householdId: H1,
      results: [{ conversation: summary(A), matchedIn: "title", snippet: null }],
    } satisfies SommelierSearchResults);
    await forgetScope(client, keys);
    expect(ids(client)).toEqual([]);
    expect(client.getQueryData(keys.thread(A))).toBeUndefined();
    expect(client.getQueryData<SommelierSearchResults>([...keys.search, "lamb"])?.results).toEqual(
      [],
    );
    expect(readActive(client, keys)?.id).toBeNull();
  });
});

// M4: a reading on its way when a delete goes out could bring back what the delete takes away.
describe("a delete drops what was read before it", () => {
  it("a search and a conversation read in flight are cancelled, and what they bring back is not shown", async () => {
    const client = world();
    const searchKey = [...keys.search, "lamb"];
    let finishSearch!: (v: SommelierSearchResults) => void;
    let finishThread!: (v: typeof held) => void;
    const searching = client
      .fetchQuery({
        queryKey: searchKey,
        queryFn: () => new Promise<SommelierSearchResults>((r) => (finishSearch = r)),
      })
      .catch((e: unknown) => e);
    const reading = client
      .fetchQuery({
        queryKey: keys.thread(B),
        queryFn: () => new Promise<typeof held>((r) => (finishThread = r)),
      })
      .catch((e: unknown) => e);
    await new MutationObserver(client, deleteOneOptions(client, keys)).mutate({
      id: A,
      householdId: H1,
    });
    // They answer only after the delete: with the conversation it deleted.
    finishSearch({
      householdId: H1,
      results: [{ conversation: summary(A), matchedIn: "title", snippet: null }],
    });
    finishThread(held);
    await searching;
    await reading;
    expect(client.getQueryData(searchKey)).toBeUndefined();
    expect(client.getQueryData(keys.thread(B))).toBeUndefined();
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
