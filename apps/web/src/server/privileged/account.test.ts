import { AuthApiError, AuthRetryableFetchError, AuthUnknownError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

// deleteAuthUser against a stand-in for the service-role client: only the refusals Auth gives before deleting (an
// allowlist) are certain; everything else may have deleted the sign-in.
let answer: { error: unknown } = { error: null };
let configured = true;
vi.mock("server-only", () => ({}));
vi.mock("@/server/log", () => ({ logError: vi.fn() }));
vi.mock("./client", () => ({
  createServiceClient: () =>
    configured ? { auth: { admin: { deleteUser: vi.fn(async () => answer) } } } : null,
}));
const { deleteAuthUser } = await import("./account");

describe("deleteAuthUser", () => {
  beforeEach(() => {
    answer = { error: null };
    configured = true;
  });

  it("deleted when Auth says so", async () => {
    expect(await deleteAuthUser("u1")).toBe("deleted");
  });

  it("refused, certainly not deleted: a known refusal from Auth (400, 401, 403, 429), or no service key", async () => {
    for (const status of [400, 401, 403, 429]) {
      answer = { error: new AuthApiError("no", status, "some_code") };
      expect(await deleteAuthUser("u1")).toBe("refused");
    }
    configured = false;
    expect(await deleteAuthUser("u1")).toBe("refused");
  });

  it("unknown, it may have happened: no answer, a server error, no such user, or a 4xx not on the list", async () => {
    for (const error of [
      new AuthApiError("no", 409, "conflict"),
      new AuthApiError("no", 422, "unexpected"),
      new AuthApiError("teapot", 418, "some_new_code"),
      new AuthApiError("boom", 503, "unavailable"),
      new AuthRetryableFetchError("fetch failed", 0),
      new AuthRetryableFetchError("bad gateway", 502),
      new AuthApiError("boom", 500, "unexpected_failure"),
      new AuthApiError("gone", 404, "user_not_found"),
      new AuthUnknownError("cut off", new Error("json")),
    ]) {
      answer = { error };
      expect(await deleteAuthUser("u1")).toBe("unknown");
    }
  });
});
