import { describe, expect, it, vi } from "vitest";
import type { Fetch } from "../api/client";
import { jsonResponse } from "../test/fakes";
import { SignInError } from "./auth-errors";
import { createPinSignIn, subjectOf } from "./pin-sign-in";

const BASE = "http://192.168.1.20:3000";

/** A token shaped like a JWT whose payload names this person. Not signed: the client only reads `sub`. */
const fakeJwt = (sub: string, extra: Record<string, unknown> = {}) =>
  [
    "eyJhbGciOiJub25lIn0",
    Buffer.from(JSON.stringify({ sub, role: "authenticated", ...extra })).toString("base64url"),
    "sig",
  ].join(".");

const answered = (status: number, body?: unknown) =>
  vi.fn<Fetch>(async () => jsonResponse(status, body));

describe("PIN sign-in (contract §3.1.1)", () => {
  it("asks for the native branch, sends nothing a browser would, and only the address and the PIN", async () => {
    const fetch = answered(200, {
      access_token: fakeJwt("user-a"),
      refresh_token: "refresh-p",
      expires_at: 9_000,
    });
    await createPinSignIn({ baseUrl: BASE, fetch })("a@example.test", "482916");

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(`${BASE}/api/v1/auth/pin`);
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("omit");
    expect(init.headers).toEqual({
      accept: "application/json",
      "content-type": "application/json",
      "x-cellr-client": "native",
    });
    expect(JSON.parse(init.body as string)).toEqual({ email: "a@example.test", pin: "482916" });
  });

  it("gives the same token set a code sign-in gives, with the person read from the token", async () => {
    const access = fakeJwt("user-a", { email: "ä@example.test" });
    const tokens = await createPinSignIn({
      baseUrl: BASE,
      fetch: answered(200, { access_token: access, refresh_token: "refresh-p", expires_at: 9_000 }),
    })("a@example.test", "482916");
    expect(tokens).toEqual({
      accessToken: access,
      refreshToken: "refresh-p",
      expiresAt: 9_000,
      userId: "user-a",
    });
  });

  it.each([
    [
      "a wrong PIN, no PIN, an unknown address or a PIN switched off",
      422,
      "PIN_INVALID",
      "PIN_INVALID",
    ],
    ["a rate limit", 429, "RATE_LIMITED", "RATE_LIMITED"],
    ["our own failure", 500, "INTERNAL", "INTERNAL"],
    ["a refusal of this client (it sent a browser's header: a bug)", 403, "FORBIDDEN", "INTERNAL"],
    ["a body the server refused", 422, "VALIDATION", "INTERNAL"],
  ])("%s → %s", async (_why, status, code, failure) => {
    const signIn = createPinSignIn({
      baseUrl: BASE,
      fetch: answered(status, { error: { code, message: "…", retryable: false } }),
    });
    await expect(signIn("a@example.test", "482916")).rejects.toEqual(
      new SignInError(failure as never),
    );
  });

  it("a 429 without a body is still a rate limit", async () => {
    const signIn = createPinSignIn({ baseUrl: BASE, fetch: answered(429) });
    await expect(signIn("a@example.test", "482916")).rejects.toMatchObject({
      failure: "RATE_LIMITED",
    });
  });

  it("no answer is a network failure, never 'wrong PIN'", async () => {
    const signIn = createPinSignIn({
      baseUrl: BASE,
      fetch: async () => Promise.reject(new TypeError("Network request failed")),
    });
    await expect(signIn("a@example.test", "482916")).rejects.toMatchObject({ failure: "NETWORK" });
  });

  it("gives up after its deadline", async () => {
    const signIn = createPinSignIn({
      baseUrl: BASE,
      timeoutMs: 5,
      fetch: (_url, init) =>
        new Promise((_, reject) =>
          init.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
        ),
    });
    await expect(signIn("a@example.test", "482916")).rejects.toMatchObject({ failure: "NETWORK" });
  });

  it("gives up on a body that never comes: headers in, the body never, within the same deadline", async () => {
    let bodyAsked = false;
    const signIn = createPinSignIn({
      baseUrl: BASE,
      timeoutMs: 5,
      fetch: async () =>
        ({
          status: 200,
          ok: true,
          json: () => {
            bodyAsked = true;
            return new Promise(() => {}); // the body never arrives, and never fails either
          },
        }) as unknown as Response,
    });
    await expect(signIn("a@example.test", "482916")).rejects.toMatchObject({ failure: "NETWORK" });
    expect(bodyAsked).toBe(true);
  });

  it("stops when the caller gives up, body or no body", async () => {
    const caller = new AbortController();
    const signIn = createPinSignIn({
      baseUrl: BASE,
      fetch: async () =>
        ({ status: 200, ok: true, json: () => new Promise(() => {}) }) as unknown as Response,
    });
    const pending = signIn("a@example.test", "482916", { signal: caller.signal });
    caller.abort();
    await expect(pending).rejects.toMatchObject({ failure: "NETWORK" });
  });

  it("a body that is not JSON is our failure, not the person's", async () => {
    const signIn = createPinSignIn({
      baseUrl: BASE,
      fetch: async () =>
        ({
          status: 200,
          ok: true,
          json: () => Promise.reject(new SyntaxError("Unexpected token <")),
        }) as unknown as Response,
    });
    await expect(signIn("a@example.test", "482916")).rejects.toMatchObject({ failure: "INTERNAL" });
  });

  it.each([
    ["no tokens", {}],
    ["no refresh token", { access_token: fakeJwt("user-a"), expires_at: 9_000 }],
    ["no expiry", { access_token: fakeJwt("user-a"), refresh_token: "r" }],
    [
      "a token that names nobody",
      { access_token: "opaque", refresh_token: "r", expires_at: 9_000 },
    ],
  ])(
    "a success without a usable session (%s) is our failure, and nothing is adopted",
    async (_why, body) => {
      const signIn = createPinSignIn({ baseUrl: BASE, fetch: answered(200, body) });
      await expect(signIn("a@example.test", "482916")).rejects.toMatchObject({
        failure: "INTERNAL",
      });
    },
  );
});

describe("subjectOf", () => {
  it("reads sub from the payload, and nothing from anything else", () => {
    expect(subjectOf(fakeJwt("2f1c-uuid"))).toBe("2f1c-uuid");
    for (const token of [
      "",
      "a",
      "a.b",
      "a.%%%.c",
      `a.${Buffer.from("[]").toString("base64url")}.c`,
    ])
      expect(subjectOf(token), token).toBeNull();
    expect(subjectOf(`a.${Buffer.from('{"sub":""}').toString("base64url")}.c`)).toBeNull();
    expect(subjectOf(`a.${Buffer.from('{"sub":7}').toString("base64url")}.c`)).toBeNull();
  });
});
