import { CLIENT_PERSON_HEADER, OTHER_PERSON_MESSAGE } from "@cellr/domain";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { ENVIRONMENTS } from "../config/env";
import { createSessionManager } from "../auth/session";
import { createTokenStore } from "../auth/token-store";
import { RenewalError, SessionEndedError, SignedOutError, type TokenSet } from "../auth/tokens";
import { deferred, fakeStorage, jsonResponse, platformAnswer, settle, tokens } from "../test/fakes";
import {
  ApiError,
  createApiClient,
  MAX_UPLOAD_BYTES,
  NotSentError,
  OFFLINE_WAIT_MS,
  PersonChangedError,
  REQUEST_TIMEOUT_MS,
  retrySeconds,
  type Fetch,
} from "./client";
import { encodeMultipart } from "./multipart";
import { mayHaveHappened } from "./write-runner";

const BASE = "http://192.168.1.20:3000";

/** A session that hands out access-1 until it is renewed, then access-2. */
function fakeSession() {
  let current = "access-1";
  return {
    accessToken: vi.fn(async () => current),
    renew: vi.fn(async (_rejected?: string) => (current = "access-2")),
    epoch: () => 0,
  };
}

const sentHeaders = (fetch: Mock<Fetch>, call = 0) =>
  (fetch.mock.calls[call]![1] as RequestInit).headers as Record<string, string>;

describe("a call to /api/v1", () => {
  it("goes to the build's base URL with the bearer token, and never with cookies", async () => {
    const fetch = vi.fn<Fetch>(async () => jsonResponse(200, { ok: true }));
    const api = createApiClient({ baseUrl: BASE, session: fakeSession(), fetch });

    expect(await api.get("/cellar")).toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("http://192.168.1.20:3000/api/v1/cellar");
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("omit");
    expect(sentHeaders(fetch)).toEqual({
      accept: "application/json",
      authorization: "Bearer access-1",
      "x-cellr-ai-consent": "1",
    });
    expect(Object.keys(sentHeaders(fetch))).not.toContain("cookie");
  });

  it("names the version a change was made from, on the retry after a 401 too, and only when it is given", async () => {
    const fetch = vi
      .fn<Fetch>(async () => jsonResponse(200, {}))
      .mockResolvedValueOnce(
        jsonResponse(401, { error: { code: "UNAUTHENTICATED", message: "" } }),
      );
    const api = createApiClient({ baseUrl: BASE, session: fakeSession(), fetch });
    const ifMatch = "2026-12-28T10:00:00.123456+00:00";
    await api.put("/smart-cellar/storage/p1/layout", {}, { ifMatch });
    // the server takes the tag character for character (apps/web/src/server/smart-cellar/revision.ts)
    expect([0, 1].map((n) => sentHeaders(fetch, n)["if-match"])).toEqual([
      `"${ifMatch}"`,
      `"${ifMatch}"`,
    ]);
    await api.put("/smart-cellar/storage/p1/layout", {});
    expect(sentHeaders(fetch, 2)).not.toHaveProperty("if-match");
  });

  it("sends a header the server's bearer parser accepts", async () => {
    const fetch = vi.fn(async () => jsonResponse(200, {}));
    await createApiClient({ baseUrl: BASE, session: fakeSession(), fetch }).get("/me");
    // apps/web/src/server/db/session.ts, parseBearer
    expect(sentHeaders(fetch).authorization).toMatch(/^Bearer\s+([A-Za-z0-9._~+/=-]+)$/i);
  });

  it("without a connection sends nothing but reads, and says for certain that nothing happened", async () => {
    const fetch = vi.fn<Fetch>(async () => jsonResponse(200, {}));
    let mayWrite = false;
    const session = fakeSession();
    const api = createApiClient({ baseUrl: BASE, session, fetch, mayWrite: () => mayWrite });
    for (const write of [
      () => api.post("/bottles", {}),
      () => api.put("/bottles/b/extras", {}),
      () => api.patch("/me", {}),
      () => api.delete("/wishlist/w"),
    ]) {
      const error = await write().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(NotSentError);
      expect(error).toMatchObject({ code: "NETWORK" });
      expect(mayHaveHappened(error)).toBe(false);
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(session.accessToken).not.toHaveBeenCalled();
    await api.get("/cellar");
    mayWrite = true;
    await api.post("/bottles", {});
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("tells of every answer in our server's own words, a refusal too: then there is a connection", async () => {
    const onAnswer = vi.fn();
    const answers: [() => Promise<Response>, number][] = [
      [async () => jsonResponse(200, {}), 1],
      [async () => new Response(null, { status: 204 }), 1],
      [async () => jsonResponse(404, { error: { code: "NOT_FOUND", message: "Gone." } }), 1],
      [async () => platformAnswer(502), 0],
      [async () => Promise.reject(new TypeError("Network request failed")), 0],
    ];
    for (const [fetch, times] of answers) {
      onAnswer.mockClear();
      await createApiClient({ baseUrl: BASE, session: fakeSession(), fetch, onAnswer })
        .get("/me")
        .catch(() => undefined);
      expect(onAnswer).toHaveBeenCalledTimes(times);
    }
  });

  it("tells of a change that failed or was refused, never of a read, a change that went well or one not sent", async () => {
    const onWriteFailed = vi.fn();
    const client = (fetch: () => Promise<Response>, mayWrite = true) =>
      createApiClient({
        baseUrl: BASE,
        session: fakeSession(),
        fetch,
        onWriteFailed,
        mayWrite: () => mayWrite,
      });
    const fails = async () => Promise.reject(new TypeError("Network request failed"));
    await client(fails)
      .get("/me")
      .catch(() => undefined);
    await client(async () => jsonResponse(200, {})).post("/bottles", {});
    await client(fails, false)
      .post("/bottles", {})
      .catch(() => undefined);
    expect(onWriteFailed).not.toHaveBeenCalled();
    await client(fails)
      .post("/bottles", {})
      .catch(() => undefined);
    await client(async () => platformAnswer(502))
      .put("/me", {})
      .catch(() => undefined);
    expect(onWriteFailed).toHaveBeenCalledTimes(2);
    // it fails after the session ended: not the next person's trouble
    let epoch = 0;
    const late = createApiClient({
      baseUrl: BASE,
      session: { ...fakeSession(), epoch: () => epoch },
      fetch: async () => {
        epoch = 1;
        throw new TypeError("Network request failed");
      },
      onWriteFailed,
    });
    await late.post("/bottles", {}).catch(() => undefined);
    expect(onWriteFailed).toHaveBeenCalledTimes(2);
  });

  describe("while the iPhone says there is no connection", () => {
    /** What offline/connection.ts says, and a request (or a renewal) that never ends by itself. */
    const phone = (says: boolean) => {
      const listeners = new Set<() => void>();
      return {
        now: () => says,
        subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
        become(next: boolean) {
          says = next;
          for (const l of listeners) l();
        },
        listeners,
      };
    };
    const hangs = () => new Promise<never>(() => undefined);
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());
    const outcome = (work: Promise<unknown>) => {
      const is = { now: "waiting" };
      work.then(
        () => (is.now = "answered"),
        (e: unknown) => (is.now = e instanceof ApiError ? e.code : "other"),
      );
      return is;
    };

    it("a read waits five seconds, for the server and for a token, not twenty", async () => {
      for (const part of ["fetch", "token"]) {
        const offline = phone(true);
        const session = fakeSession();
        if (part === "token") session.accessToken.mockImplementation(hangs);
        const fetch: Fetch = part === "fetch" ? hangs : async () => jsonResponse(200, {});
        const is = outcome(createApiClient({ baseUrl: BASE, session, fetch, offline }).get("/me"));
        await vi.advanceTimersByTimeAsync(OFFLINE_WAIT_MS - 100);
        expect(is.now).toBe("waiting");
        await vi.advanceTimersByTimeAsync(200);
        expect(is.now).toBe("NETWORK");
        expect([vi.getTimerCount(), offline.listeners.size]).toEqual([0, 0]);
      }
    });

    it("one that is under way when the connection goes as well, unless it comes back; a write keeps its time", async () => {
      const offline = phone(false);
      const api = createApiClient({ baseUrl: BASE, session: fakeSession(), fetch: hangs, offline });
      const read = outcome(api.get("/me"));
      const write = outcome(api.post("/bottles", {}));
      await vi.advanceTimersByTimeAsync(1_000);
      offline.become(true);
      await vi.advanceTimersByTimeAsync(OFFLINE_WAIT_MS - 100);
      offline.become(false);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(read.now).toBe("waiting"); // a moment without: from Wi-Fi to mobile data
      offline.become(true);
      await vi.advanceTimersByTimeAsync(OFFLINE_WAIT_MS + 10);
      expect([read.now, write.now]).toEqual(["NETWORK", "waiting"]);
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
      expect(write.now).toBe("NETWORK");
    });
  });

  it("says how many requests someone may be waiting for, without the quiet ones", async () => {
    const onWaiting = vi.fn();
    const fetch = vi
      .fn<Fetch>()
      .mockResolvedValueOnce(jsonResponse(200, {}))
      .mockRejectedValueOnce(new TypeError("Network request failed"))
      .mockResolvedValue(jsonResponse(200, {}));
    const api = createApiClient({ baseUrl: BASE, session: fakeSession(), fetch, onWaiting });
    await Promise.all([api.get("/me"), api.get("/cellar").catch(() => undefined)]);
    expect(onWaiting.mock.calls.flat()).toEqual([1, 2, 1, 0]);
    await api.get("/cellar/pages?ids=a", { quiet: true });
    expect(onWaiting).toHaveBeenCalledTimes(4);
  });

  it("renews once and retries once on a 401", async () => {
    const session = fakeSession();
    const fetch = vi
      .fn<Fetch>()
      .mockResolvedValueOnce(jsonResponse(401, { error: { code: "UNAUTHENTICATED" } }))
      .mockResolvedValueOnce(jsonResponse(200, { items: [] }));
    const api = createApiClient({ baseUrl: BASE, session, fetch });

    expect(await api.get("/cellar")).toEqual({ items: [] });
    expect(session.renew).toHaveBeenCalledTimes(1);
    expect(session.renew).toHaveBeenCalledWith("access-1"); // names the token that was refused
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sentHeaders(fetch, 1).authorization).toBe("Bearer access-2");
  });

  it("does not loop when the renewed token is refused too", async () => {
    const session = fakeSession();
    const fetch = vi.fn(async () => jsonResponse(401, { error: { code: "UNAUTHENTICATED" } }));
    const api = createApiClient({ baseUrl: BASE, session, fetch });

    await expect(api.get("/cellar")).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(session.renew).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not renew for any other failure", async () => {
    const session = fakeSession();
    const fetch = vi.fn(async () =>
      jsonResponse(404, {
        error: { code: "NOT_FOUND", message: "Create or join a household first." },
      }),
    );
    const error = await createApiClient({ baseUrl: BASE, session, fetch })
      .get("/cellar")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: "NOT_FOUND",
      serverMessage: "Create or join a household first.",
      retryable: false,
      status: 404,
    });
    expect(session.renew).not.toHaveBeenCalled();
  });

  it("reads a failure without a body by its status, and keeps that status", async () => {
    const fetch = vi.fn(async () => jsonResponse(503));
    await expect(
      createApiClient({ baseUrl: BASE, session: fakeSession(), fetch }).get("/me"),
    ).rejects.toMatchObject({ code: "INTERNAL", retryable: true, status: 503 });
  });

  it.each([404, 413, 429, 500, 502, 504])(
    "the hosting platform's own %i has our shape, not our words: it may have happened, and is not shown",
    async (status) => {
      const session = fakeSession();
      const fetch = vi.fn(async () => platformAnswer(status, { "retry-after": "30" }));
      const client = createApiClient({ baseUrl: BASE, session, fetch });
      for (const call of [client.post("/cellar", {}), client.delete("/me")]) {
        const error = await call.catch((e: unknown) => e);
        expect(error).toMatchObject({
          code: "INTERNAL",
          serverMessage: null,
          retryable: status >= 500,
          retryAfterSeconds: 30,
          status,
        });
        expect(mayHaveHappened(error)).toBe(true);
        expect(String(error)).not.toContain("platform");
      }
      expect(fetch).toHaveBeenCalledTimes(2); // each sent once
    },
  );

  it("a server error of ours keeps its code and sentence; a refusal's code on a 502 is not ours", async () => {
    const answers = [
      jsonResponse(503, { error: { code: "AI_UNAVAILABLE", message: "Later.", retryable: true } }),
      jsonResponse(502, { error: { code: "NOT_FOUND", message: "Upstream not found." } }),
    ];
    const fetch = vi.fn(async () => answers.shift()!);
    const client = createApiClient({ baseUrl: BASE, session: fakeSession(), fetch });
    const ours = await client.post("/insights", {}).catch((e: unknown) => e);
    expect(ours).toMatchObject({ code: "AI_UNAVAILABLE", serverMessage: "Later.", status: 503 });
    const theirs = await client.post("/insights", {}).catch((e: unknown) => e);
    expect(theirs).toMatchObject({ code: "INTERNAL", serverMessage: null, status: 502 });
  });

  it("answers nothing for a 204", async () => {
    const fetch = vi.fn(async () => jsonResponse(204));
    expect(
      await createApiClient({ baseUrl: BASE, session: fakeSession(), fetch }).get("/x"),
    ).toBeUndefined();
  });

  it("calls an unreachable server a network failure, which can be retried and has no status", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("Network request failed");
    });
    await expect(
      createApiClient({ baseUrl: BASE, session: fakeSession(), fetch }).get("/me"),
    ).rejects.toMatchObject({ code: "NETWORK", retryable: true, status: null });
  });

  it("gives up on a request that takes too long", async () => {
    const fetch = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    const api = createApiClient({ baseUrl: BASE, session: fakeSession(), fetch, timeoutMs: 5 });
    await expect(api.get("/me")).rejects.toMatchObject({ code: "NETWORK" });
  });

  it("a request may name a time of its own; the others keep the client's", async () => {
    vi.useFakeTimers();
    try {
      const fetch = vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_, reject) => {
            init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
          }),
      );
      const api = createApiClient({ baseUrl: BASE, session: fakeSession(), fetch });
      const ended: string[] = [];
      void api.post("/usual", {}).catch(() => ended.push("usual"));
      void api.post("/long", {}, { timeoutMs: 70_000 }).catch(() => ended.push("long"));
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
      expect(ended).toEqual(["usual"]);
      await vi.advanceTimersByTimeAsync(70_000 - REQUEST_TIMEOUT_MS);
      expect(ended).toEqual(["usual", "long"]);
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives up on a body that never comes after the headers did, and aborts the request", async () => {
    // Expo's fetch resolves at the headers; the body follows. The deadline covers both.
    let signal: AbortSignal | undefined;
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      signal = init.signal ?? undefined;
      return { status: 200, ok: true, json: () => new Promise(() => {}) } as Response;
    });
    const api = createApiClient({ baseUrl: BASE, session: fakeSession(), fetch, timeoutMs: 5 });
    await expect(api.get("/me")).rejects.toMatchObject({ code: "NETWORK", retryable: true });
    expect(signal?.aborted).toBe(true);
  });

  it("a success whose body cannot be read (cut off) is a retryable failure, for a read too", async () => {
    const fetch = vi.fn(async () => jsonResponse(200));
    const api = createApiClient({ baseUrl: BASE, session: fakeSession(), fetch });
    const error = await api.get("/cellar").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: "NETWORK", retryable: true });
  });

  it("checks the caller's beforeSend right before every send: a cancel during the token wait sends nothing", async () => {
    const token = deferred<string>();
    const session = { ...fakeSession(), accessToken: vi.fn(() => token.promise) };
    const fetch = vi.fn<Fetch>(async () => jsonResponse(200, {}));
    let cancelled = false;
    const call = createApiClient({ baseUrl: BASE, session, fetch }).post(
      "/scans",
      {},
      {
        beforeSend: () => {
          if (cancelled) throw new Error("the scan was ended");
        },
      },
    );
    await settle();
    cancelled = true; // Cancel while the token is being renewed
    token.resolve("access-1");
    await expect(call).rejects.toThrow("the scan was ended");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("…and a cancel during the renewal after a 401 sends no second request", async () => {
    const renewed = deferred<string>();
    const session = { ...fakeSession(), renew: vi.fn(() => renewed.promise) };
    const fetch = vi
      .fn<Fetch>()
      .mockResolvedValueOnce(jsonResponse(401, { error: { code: "UNAUTHENTICATED" } }));
    let cancelled = false;
    const call = createApiClient({ baseUrl: BASE, session, fetch }).post(
      "/scans",
      {},
      {
        beforeSend: () => {
          if (cancelled) throw new Error("the scan was ended");
        },
      },
    );
    await settle();
    expect(session.renew).toHaveBeenCalledTimes(1);
    cancelled = true;
    renewed.resolve("access-2");
    await expect(call).rejects.toThrow("the scan was ended");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("passes the screen's own cancellation through as it is", async () => {
    const controller = new AbortController();
    const fetch = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("cancelled by screen")));
        }),
    );
    const call = createApiClient({ baseUrl: BASE, session: fakeSession(), fetch }).get("/me", {
      signal: controller.signal,
    });
    await settle();
    controller.abort();
    await expect(call).rejects.toThrow("cancelled by screen");
  });

  it("sends nothing when nobody is signed in", async () => {
    const fetch = vi.fn();
    const session = {
      accessToken: vi.fn(async () => {
        throw new SignedOutError();
      }),
      renew: vi.fn(),
      epoch: () => 0,
    };
    await expect(
      createApiClient({ baseUrl: BASE, session, fetch }).get("/me"),
    ).rejects.toBeInstanceOf(SignedOutError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("shows offline, not signed out, when the token cannot be renewed for lack of an answer", async () => {
    const session = {
      accessToken: vi.fn(async () => {
        throw new RenewalError("unavailable");
      }),
      renew: vi.fn(),
      epoch: () => 0,
    };
    await expect(
      createApiClient({ baseUrl: BASE, session, fetch: vi.fn() }).get("/me"),
    ).rejects.toMatchObject({ code: "NETWORK", retryable: true });
  });

  it("lets the end of the session through when the renewal after a 401 is refused", async () => {
    const session = {
      accessToken: vi.fn(async () => "access-1"),
      renew: vi.fn(async () => {
        throw new SessionEndedError();
      }),
      epoch: () => 0,
    };
    const fetch = vi.fn(async () => jsonResponse(401));
    await expect(
      createApiClient({ baseUrl: BASE, session, fetch }).get("/me"),
    ).rejects.toBeInstanceOf(SessionEndedError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("stops waiting for a renewal that hangs, without abandoning it", async () => {
    const gate = deferred<string>();
    const session = { accessToken: vi.fn(() => gate.promise), renew: vi.fn(), epoch: () => 0 };
    const fetch = vi.fn(async () => jsonResponse(200, {}));
    const api = createApiClient({ baseUrl: BASE, session, fetch, timeoutMs: 5 });
    await expect(api.get("/me")).rejects.toMatchObject({ code: "NETWORK" });
    expect(fetch).not.toHaveBeenCalled();
    gate.resolve("access-2"); // the renewal finishes later; nothing breaks
    await settle();
  });
});

describe("a refusal by a limit (429)", () => {
  const limited = (limit?: Record<string, unknown>, headers: Record<string, string> = {}) =>
    new Response(
      JSON.stringify({
        error: {
          code: "RATE_LIMITED",
          message: "Too many requests.",
          retryable: true,
          ...(limit ? { limit } : {}),
        },
      }),
      { status: 429, headers: { "content-type": "application/json", ...headers } },
    );

  it("carries how long to wait when the body says so (error.limit.retryAfterSeconds)", async () => {
    const fetch = vi.fn<Fetch>(async () =>
      limited({ name: "catalog_search", max: 30, windowSeconds: 60, retryAfterSeconds: 42 }),
    );
    const api = createApiClient({ baseUrl: BASE, session: fakeSession(), fetch });
    const error = await api.get("/catalog/search?q=ab").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: "RATE_LIMITED", retryAfterSeconds: 42 });
  });

  it("else from a Retry-After header in seconds, else not at all", async () => {
    const header = vi.fn<Fetch>(async () => limited(undefined, { "retry-after": "15" }));
    await expect(
      createApiClient({ baseUrl: BASE, session: fakeSession(), fetch: header }).get("/me"),
    ).rejects.toMatchObject({ retryAfterSeconds: 15 });
    const none = vi.fn<Fetch>(async () => limited());
    await expect(
      createApiClient({ baseUrl: BASE, session: fakeSession(), fetch: none }).get("/me"),
    ).rejects.toMatchObject({ retryAfterSeconds: null });
  });

  it("takes only a believable number of seconds", () => {
    expect(retrySeconds(30)).toBe(30);
    expect(retrySeconds("30")).toBe(30);
    expect(retrySeconds(0)).toBeNull();
    expect(retrySeconds(-5)).toBeNull();
    expect(retrySeconds(86_401)).toBeNull();
    expect(retrySeconds("Wed, 21 Oct 2026 07:28:00 GMT")).toBeNull();
    expect(retrySeconds(null)).toBeNull();
  });
});

describe("a write to /api/v1", () => {
  it("sends JSON with its content type, the bearer token and no cookies", async () => {
    const fetch = vi.fn<Fetch>(async () => jsonResponse(201, { id: "wine-1" }));
    const api = createApiClient({ baseUrl: BASE, session: fakeSession(), fetch });

    expect(await api.post("/wines", { producer: "P", name: "N" })).toEqual({ id: "wine-1" });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("http://192.168.1.20:3000/api/v1/wines");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("omit");
    expect(init.body).toBe('{"producer":"P","name":"N"}');
    expect(sentHeaders(fetch)).toEqual({
      accept: "application/json",
      authorization: "Bearer access-1",
      "x-cellr-ai-consent": "1",
      "content-type": "application/json",
    });
  });

  it("sends PATCH the same way", async () => {
    const fetch = vi.fn<Fetch>(async () => jsonResponse(200, {}));
    await createApiClient({ baseUrl: BASE, session: fakeSession(), fetch }).patch("/bottles/b-1", {
      action: "move",
    });
    expect(fetch.mock.calls[0]![1].method).toBe("PATCH");
    expect(fetch.mock.calls[0]![1].body).toBe('{"action":"move"}');
  });

  it("sends PUT the same way, and DELETE without a body", async () => {
    const fetch = vi.fn<Fetch>(async () => jsonResponse(200, {}));
    const api = createApiClient({ baseUrl: BASE, session: fakeSession(), fetch });
    await api.put("/wines/w-1/favorite", { favorite: true });
    await api.delete("/bottles/b-1/tasting");
    const [put, del] = fetch.mock.calls.map((c) => c[1]);
    expect(put!.method).toBe("PUT");
    expect(put!.body).toBe('{"favorite":true}');
    expect(del!.method).toBe("DELETE");
    expect(del!.body).toBeUndefined();
    expect(fetch.mock.calls.map((c) => c[0])).toEqual([
      "http://192.168.1.20:3000/api/v1/wines/w-1/favorite",
      "http://192.168.1.20:3000/api/v1/bottles/b-1/tasting",
    ]);
  });

  it("sends a multipart body as its bytes, with its type and its length (the server refuses an undeclared size)", async () => {
    const fetch = vi.fn<Fetch>(async () => jsonResponse(200, {}));
    const body = encodeMultipart([
      { name: "photo", filename: "label.jpg", type: "image/jpeg", bytes: new Uint8Array(1234) },
      { name: "side", value: "front" },
    ]);
    await createApiClient({ baseUrl: BASE, session: fakeSession(), fetch }).postMultipart(
      "/scans",
      body,
    );
    const init = fetch.mock.calls[0]![1];
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("omit");
    expect(init.body).toBe(body.bytes);
    expect(sentHeaders(fetch)).toEqual({
      accept: "application/json",
      authorization: "Bearer access-1",
      "x-cellr-ai-consent": "1",
      "content-type": body.contentType,
      "content-length": String(body.bytes.byteLength),
    });
  });

  it("sends a photo that replaces another as a multipart PUT, by the same rules", async () => {
    const fetch = vi.fn<Fetch>(async () => jsonResponse(200, {}));
    const api = createApiClient({ baseUrl: BASE, session: fakeSession(), fetch });
    const body = encodeMultipart([
      { name: "photo", filename: "avatar.jpg", type: "image/jpeg", bytes: new Uint8Array(12) },
    ]);
    await api.putMultipart("/me/avatar", body);
    expect(fetch.mock.calls[0]![1]).toMatchObject({ method: "PUT", body: body.bytes });
    expect(sentHeaders(fetch)).toMatchObject({
      authorization: "Bearer access-1",
      "content-type": body.contentType,
      "content-length": String(body.bytes.byteLength),
    });
    const big = { ...body, bytes: new Uint8Array(MAX_UPLOAD_BYTES + 1) };
    await expect(api.putMultipart("/me/avatar", big)).rejects.toMatchObject({
      code: "UPLOAD_REJECTED",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("refuses an upload over the server's limit before sending anything", async () => {
    const fetch = vi.fn<Fetch>(async () => jsonResponse(200, {}));
    const api = createApiClient({ baseUrl: BASE, session: fakeSession(), fetch });
    const body = encodeMultipart([
      {
        name: "photo",
        filename: "label.jpg",
        type: "image/jpeg",
        bytes: new Uint8Array(MAX_UPLOAD_BYTES + 1),
      },
    ]);
    await expect(api.postMultipart("/scans", body)).rejects.toMatchObject({
      code: "UPLOAD_REJECTED",
      retryable: false,
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("a success whose body cannot be read (cut off) is a retryable failure, not an empty success", async () => {
    for (const status of [200, 201]) {
      const fetch = vi.fn<Fetch>(async () => jsonResponse(status));
      const api = createApiClient({ baseUrl: BASE, session: fakeSession(), fetch });
      const error = await api.post("/bottles", { idempotencyKey: "k" }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ code: "NETWORK", retryable: true });
    }
  });

  it("on a 401 renews once and sends the same body again: the server refused the token before doing anything", async () => {
    const session = fakeSession();
    const fetch = vi
      .fn<Fetch>()
      .mockResolvedValueOnce(jsonResponse(401, { error: { code: "UNAUTHENTICATED" } }))
      .mockResolvedValueOnce(jsonResponse(201, { bottleIds: ["b-1"] }));
    const api = createApiClient({ baseUrl: BASE, session, fetch });

    const body = { wineId: "w", idempotencyKey: "00000000-0000-4000-8000-000000000001" };
    expect(await api.post("/bottles", body)).toEqual({ bottleIds: ["b-1"] });
    expect(session.renew).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls.map(([, init]) => init.body)).toEqual([
      JSON.stringify(body),
      JSON.stringify(body),
    ]);
    expect(sentHeaders(fetch, 1).authorization).toBe("Bearer access-2");
  });

  it("never sends a write again by itself after a network failure: the caller decides, with the same key", async () => {
    const fetch = vi.fn<Fetch>(async () => {
      throw new TypeError("Network request failed");
    });
    const api = createApiClient({ baseUrl: BASE, session: fakeSession(), fetch });
    await expect(api.post("/bottles", {})).rejects.toMatchObject({
      code: "NETWORK",
      retryable: true,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("words a refused write by the server's own code and sentence", async () => {
    const fetch = vi.fn<Fetch>(async () =>
      jsonResponse(409, {
        error: { code: "CONFLICT", message: "That spot was just taken. Pick another." },
      }),
    );
    await expect(
      createApiClient({ baseUrl: BASE, session: fakeSession(), fetch }).patch("/bottles/b", {}),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      serverMessage: "That spot was just taken. Pick another.",
    });
  });
});

describe("with the real session manager (protocol T4)", () => {
  function realSession(refresh: Mock<(...args: [string]) => Promise<TokenSet>>) {
    const store = createTokenStore({
      storage: fakeStorage(),
      environment: "local",
      environments: ENVIRONMENTS,
      binding: "local|a|b",
    });
    return createSessionManager({ store, refresh, now: () => 5_000 });
  }

  it("five calls refused together cause exactly one renewal, and all five succeed", async () => {
    const gate = deferred<TokenSet>();
    const refresh = vi.fn<(...args: [string]) => Promise<TokenSet>>(() => gate.promise);
    const session = realSession(refresh);
    await session.adopt(tokens(1)); // not about to expire on the device's clock, but the server refuses it

    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      const sent = (init.headers as Record<string, string>).authorization;
      return sent === "Bearer access-2"
        ? jsonResponse(200, { sent })
        : jsonResponse(401, { error: { code: "UNAUTHENTICATED" } });
    });
    const api = createApiClient({ baseUrl: BASE, session, fetch });

    const calls = ["/me", "/cellar", "/a", "/b", "/c"].map((path) => api.get(path));
    await settle();
    expect(refresh).toHaveBeenCalledTimes(1);
    gate.resolve(tokens(2));

    expect(await Promise.all(calls)).toEqual(Array(5).fill({ sent: "Bearer access-2" }));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(10); // five refused, five retried
  });

  it("a 401 that arrives after the others were already renewed does not renew again", async () => {
    const refresh = vi.fn<(...args: [string]) => Promise<TokenSet>>(async () => tokens(2));
    const session = realSession(refresh);
    await session.adopt(tokens(1));

    const slow = deferred<Response>();
    const fetch = vi
      .fn<Fetch>()
      .mockImplementationOnce(() => slow.promise) // sent with access-1, answered last
      .mockResolvedValueOnce(jsonResponse(401))
      .mockResolvedValue(jsonResponse(200, { ok: true }));
    const api = createApiClient({ baseUrl: BASE, session, fetch });

    const late = api.get("/slow");
    expect(await api.get("/fast")).toEqual({ ok: true });
    slow.resolve(jsonResponse(401));
    expect(await late).toEqual({ ok: true });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("A's late 401 after B signed in is never retried with B's token (it rejects, signed out)", async () => {
    const refresh = vi.fn<(...args: [string]) => Promise<TokenSet>>(async () => tokens(2));
    const session = realSession(refresh);
    await session.adopt(tokens(1)); // A

    const late = deferred<Response>();
    const fetch = vi
      .fn<Fetch>()
      .mockImplementationOnce(() => late.promise) // A's request, sent with access-1
      .mockResolvedValue(jsonResponse(200, { whose: "B" }));
    const api = createApiClient({ baseUrl: BASE, session, fetch });

    const call = api.get("/cellar");
    await settle();
    await session.wipe(); // A signs out
    await session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" })); // B signs in
    late.resolve(jsonResponse(401, { error: { code: "UNAUTHENTICATED" } }));

    await expect(call).rejects.toBeInstanceOf(SignedOutError);
    expect(fetch).toHaveBeenCalledTimes(1); // nothing sent with B's token for A
    expect(refresh).not.toHaveBeenCalled();
  });

  it("A's late success after B signed in is not handed to anyone", async () => {
    const session = realSession(vi.fn(async () => tokens(2)));
    await session.adopt(tokens(1));
    const late = deferred<Response>();
    const fetch = vi.fn<Fetch>().mockImplementationOnce(() => late.promise);
    const call = createApiClient({ baseUrl: BASE, session, fetch }).get("/cellar");
    await settle();
    await session.wipe();
    await session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    late.resolve(jsonResponse(200, { items: ["A's wine"] }));
    await expect(call).rejects.toBeInstanceOf(SignedOutError);
  });

  it("a request bound to a generation that has ended sends nothing (work begun for A, sent after B signed in)", async () => {
    const session = realSession(vi.fn(async () => tokens(2)));
    await session.adopt(tokens(1));
    const fetch = vi.fn<Fetch>(async () => jsonResponse(200, {}));
    const api = createApiClient({ baseUrl: BASE, session, fetch });
    const generation = api.generation(); // A's photo is being read from its files…
    await session.wipe();
    await session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    await expect(api.get("/cellar", { generation })).rejects.toBeInstanceOf(SignedOutError);
    expect(fetch).not.toHaveBeenCalled(); // …and is never sent with B's token
  });

  it("A's body that arrives after B signed in is not handed to anyone (the headers came before)", async () => {
    const session = realSession(vi.fn(async () => tokens(2)));
    await session.adopt(tokens(1));
    const body = deferred<unknown>();
    const fetch = vi.fn<Fetch>(
      async () => ({ status: 200, ok: true, json: () => body.promise }) as Response,
    );
    const call = createApiClient({ baseUrl: BASE, session, fetch }).get("/cellar");
    await settle(); // A's headers are in, its body is on its way
    await session.wipe();
    await session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    body.resolve({ items: ["A's wine"] });
    await expect(call).rejects.toBeInstanceOf(SignedOutError);
  });
});

describe("the person header (H5)", () => {
  function realSession(refresh: Mock<(...args: [string]) => Promise<TokenSet>>) {
    const store = createTokenStore({
      storage: fakeStorage(),
      environment: "local",
      environments: ENVIRONMENTS,
      binding: "local|a|b",
    });
    return createSessionManager({ store, refresh, now: () => 5_000 });
  }
  const OTHER_PERSON = {
    error: {
      code: "PERSON_CHANGED",
      message: OTHER_PERSON_MESSAGE,
      retryable: false,
    },
  };

  it("names the session's user next to its token, also after a renewal and for the next person", async () => {
    const refresh = vi.fn<(...args: [string]) => Promise<TokenSet>>(async () => tokens(2));
    const session = realSession(refresh);
    await session.adopt(tokens(1));
    const fetch = vi
      .fn<Fetch>()
      .mockResolvedValueOnce(jsonResponse(401, { error: { code: "UNAUTHENTICATED" } }))
      .mockResolvedValue(jsonResponse(200, {}));
    const api = createApiClient({ baseUrl: BASE, session, fetch });
    await api.get("/me");
    expect(sentHeaders(fetch, 0)).toMatchObject({
      authorization: "Bearer access-1",
      [CLIENT_PERSON_HEADER]: "user-a",
    });
    expect(sentHeaders(fetch, 1)).toMatchObject({
      authorization: "Bearer access-2",
      [CLIENT_PERSON_HEADER]: "user-a",
    });

    await session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    await api.get("/me");
    expect(sentHeaders(fetch, 2)).toMatchObject({
      authorization: "Bearer access-b",
      [CLIENT_PERSON_HEADER]: "user-b",
    });
  });

  it("a token that is no longer the session's is sent with no person rather than the next one's", () => {
    const session = realSession(vi.fn());
    expect(session.person("access-1")).toBeNull();
  });

  it("without a person (a session that cannot say) no header is sent", async () => {
    const fetch = vi.fn<Fetch>(async () => jsonResponse(200, {}));
    await createApiClient({ baseUrl: BASE, session: fakeSession(), fetch }).get("/me");
    expect(Object.keys(sentHeaders(fetch))).not.toContain(CLIENT_PERSON_HEADER);
  });

  it("its refusal: PersonChangedError, not retried, and the runtime is told once whose request it was", async () => {
    const session = realSession(vi.fn());
    await session.adopt(tokens(1));
    const fetch = vi.fn<Fetch>(async () => jsonResponse(409, OTHER_PERSON));
    const onPersonChanged = vi.fn();
    const api = createApiClient({ baseUrl: BASE, session, fetch, onPersonChanged });
    const failure = await api.post("/scans", {}).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(PersonChangedError);
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({ code: "PERSON_CHANGED", retryable: false });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(onPersonChanged).toHaveBeenCalledTimes(1);
    expect(onPersonChanged).toHaveBeenCalledWith("user-a");
  });

  it("after a PERSON_CHANGED the next requests are still named: the header never stops (the web's gap)", async () => {
    const session = realSession(vi.fn());
    await session.adopt(tokens(1));
    const fetch = vi
      .fn<Fetch>()
      .mockResolvedValueOnce(jsonResponse(409, OTHER_PERSON))
      .mockResolvedValue(jsonResponse(200, {}));
    const api = createApiClient({ baseUrl: BASE, session, fetch, onPersonChanged: vi.fn() });
    await expect(api.post("/scans", {})).rejects.toBeInstanceOf(PersonChangedError);
    await api.post("/scans", {});
    await api.get("/me");
    expect(fetch.mock.calls.map((_, i) => sentHeaders(fetch, i)[CLIENT_PERSON_HEADER])).toEqual([
      "user-a",
      "user-a",
      "user-a",
    ]);
  });

  it("a session that cannot name the person of its token sends nothing at all, never a request without the header", async () => {
    const fetch = vi.fn<Fetch>(async () => jsonResponse(200, {}));
    const session = { ...fakeSession(), person: () => null };
    const api = createApiClient({ baseUrl: BASE, session, fetch });
    await expect(api.post("/scans", {})).rejects.toBeInstanceOf(SignedOutError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("while an account switch is handled no request goes out unnamed: each is the old person's, the new one's, or none", async () => {
    const session = realSession(vi.fn());
    await session.adopt(tokens(1));
    const answer = deferred<Response>();
    const fetch = vi
      .fn<Fetch>()
      .mockImplementationOnce(() => answer.promise)
      .mockResolvedValue(jsonResponse(200, {}));
    const api = createApiClient({ baseUrl: BASE, session, fetch });
    const first = api.get("/me");
    const switching = session.adopt(tokens(9, { accessToken: "access-b", userId: "user-b" }));
    const during = api.get("/cellar").catch((error: unknown) => error);
    await switching;
    answer.resolve(jsonResponse(200, {}));
    await first.catch(() => undefined);
    await during;
    await api.get("/home");
    for (let i = 0; i < fetch.mock.calls.length; i += 1) {
      const sent = sentHeaders(fetch, i);
      expect([sent.authorization, sent[CLIENT_PERSON_HEADER]]).toEqual(
        sent.authorization === "Bearer access-b"
          ? ["Bearer access-b", "user-b"]
          : ["Bearer access-1", "user-a"],
      );
    }
    expect(sentHeaders(fetch, fetch.mock.calls.length - 1)[CLIENT_PERSON_HEADER]).toBe("user-b");
  });

  it("another 409 is an ordinary conflict, also one with the old sentence: only the code counts", async () => {
    const onPersonChanged = vi.fn();
    const fetch = vi.fn<Fetch>(async () =>
      jsonResponse(409, {
        error: {
          code: "CONFLICT",
          message: "You are signed in as someone else now. Look at your choice about the AI again.",
        },
      }),
    );
    const failure = await createApiClient({
      baseUrl: BASE,
      session: fakeSession(),
      fetch,
      onPersonChanged,
    })
      .patch("/bottles/b", {})
      .catch((error: unknown) => error);
    expect(failure).not.toBeInstanceOf(PersonChangedError);
    expect(onPersonChanged).not.toHaveBeenCalled();
  });
});
