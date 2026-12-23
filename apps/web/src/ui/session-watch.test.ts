import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { api, clientHeaders } from "@/lib/api";
import { watchSession } from "./session-watch";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("watching who is signed in", () => {
  it("the same person read again changes nothing", async () => {
    const client = new QueryClient();
    client.setQueryData(["me"], { userId: A, displayName: "A" });
    const other = vi.fn();
    const stop = watchSession(client, other);
    await client.fetchQuery({
      queryKey: ["me"],
      queryFn: async () => ({ userId: A }),
      staleTime: 0,
    });
    client.setQueryData(["me"], { userId: A, displayName: "A again" });
    expect(other).not.toHaveBeenCalled();
    stop();
  });

  it("an account switch in another tab: the next read of /me clears every cached answer, once", async () => {
    const client = new QueryClient();
    client.setQueryData(["me"], { userId: A });
    client.setQueryData(["insight", "v1"], { ready: true });
    const other = vi.fn();
    watchSession(client, other);
    await client.fetchQuery({
      queryKey: ["me"],
      queryFn: async () => ({ userId: B }),
      staleTime: 0,
    });
    expect(other).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(["insight", "v1"])).toBeUndefined();
    client.setQueryData(["me"], { userId: A });
    expect(other).toHaveBeenCalledTimes(1);
  });

  it("learns the person from the first answer when the page handed none over", async () => {
    const client = new QueryClient();
    const other = vi.fn();
    watchSession(client, other);
    await client.fetchQuery({ queryKey: ["me"], queryFn: async () => ({ userId: A }) });
    expect(other).not.toHaveBeenCalled();
    client.setQueryData(["me"], { userId: B });
    expect(other).toHaveBeenCalledTimes(1);
  });

  it("other queries under the same first key (a household's) are not who is signed in", () => {
    const client = new QueryClient();
    client.setQueryData(["me"], { userId: A });
    const other = vi.fn();
    watchSession(client, other);
    client.setQueryData(["me", "points"], { userId: B });
    expect(other).not.toHaveBeenCalled();
  });
});

describe("saying whose screens a request was put together for", () => {
  it("every request names the first person /me named here; a 409 for someone else starts over, once", async () => {
    const respond = (status: number, body: unknown) =>
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response(JSON.stringify(body), { status })),
      );
    const client = new QueryClient();
    const other = vi.fn();
    const stop = watchSession(client, other);
    expect(clientHeaders()["x-cellr-person"]).toBeUndefined(); // nobody yet: as a client from before
    client.setQueryData(["me"], { userId: A });
    client.setQueryData(["sommelier", "chat"], { turns: 3 });
    expect(clientHeaders()["x-cellr-person"]).toBe(A);

    // B signed in elsewhere in this browser: the server refuses what this tab sends for A
    respond(409, {
      error: {
        code: "PERSON_CHANGED",
        message: "You are signed in as someone else now. Look at your choice about the AI again.",
      },
    });
    await expect(api.post("/sommelier", { messages: [] })).rejects.toMatchObject({
      code: "PERSON_CHANGED",
    });
    await expect(api.get("/me")).rejects.toMatchObject({ code: "PERSON_CHANGED" });
    expect(other).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(["sommelier", "chat"])).toBeUndefined();
    // until the page is gone, what it still sends (a batch's next photo) stays A's, so the server keeps refusing it
    expect(clientHeaders()["x-cellr-person"]).toBe(A);
    client.setQueryData(["me"], { userId: B });
    expect(clientHeaders()["x-cellr-person"]).toBe(A);
    expect(other).toHaveBeenCalledTimes(1);
    stop();
    vi.unstubAllGlobals();
  });

  it("stops saying it once it stops watching", () => {
    const client = new QueryClient();
    client.setQueryData(["me"], { userId: B });
    const stop = watchSession(client, vi.fn());
    expect(clientHeaders()["x-cellr-person"]).toBe(B);
    stop();
    expect(clientHeaders()["x-cellr-person"]).toBeUndefined();
  });
});
