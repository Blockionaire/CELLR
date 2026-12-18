import { beforeEach, describe, expect, it, vi } from "vitest";
import { DomainError } from "@cellr/domain";

// The route as a native client and a browser meet it: which session ends depends on how the caller is signed in.
const signOut = vi.fn<(accessToken?: string | null) => Promise<void>>(async () => {});
vi.mock("@/server/services", () => ({ getAuthService: async () => ({ signOut }) }));

const { POST } = await import("./route");

const call = (headers: Record<string, string>) =>
  POST(new Request("https://cellr.test/api/v1/auth/sign-out", { method: "POST", headers }), {
    params: Promise.resolve({}),
  });

describe("POST /api/v1/auth/sign-out", () => {
  beforeEach(() => signOut.mockClear());

  it("a browser on our own origin ends its cookie session", async () => {
    const res = await call({ host: "cellr.test", origin: "https://cellr.test" });
    expect(res.status).toBe(204);
    expect(signOut).toHaveBeenCalledWith(null);
  });

  it("a native client ends the session of the access token it presents, with no origin to show", async () => {
    const res = await call({ authorization: "Bearer abc.def.ghi" });
    expect(res.status).toBe(204);
    expect(signOut).toHaveBeenCalledWith("abc.def.ghi");
  });

  it("a malformed bearer is no exemption from the origin check, and nothing is signed out", async () => {
    const res = await call({ authorization: "Bearer <script>", host: "cellr.test" });
    expect(res.status).toBe(403);
    expect(signOut).not.toHaveBeenCalled();
  });

  it("a cross-site form post still cannot sign a browser out", async () => {
    const res = await call({ host: "cellr.test", origin: "https://evil.test" });
    expect(res.status).toBe(403);
    expect(signOut).not.toHaveBeenCalled();
  });

  it("an auth server that does not answer is a retryable error, not a false 'signed out'", async () => {
    signOut.mockRejectedValueOnce(new DomainError("INTERNAL", undefined, { retryable: true }));
    const res = await call({ authorization: "Bearer abc.def.ghi" });
    expect(res.status).toBe(500);
    expect((await res.json()).error.retryable).toBe(true);
  });
});
