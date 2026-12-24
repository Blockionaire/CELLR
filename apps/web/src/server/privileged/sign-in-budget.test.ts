import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DomainError } from "@cellr/domain";

const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>();
const log = { logError: vi.fn(), logWarn: vi.fn() };
let db: { rpc: typeof rpc } | null = { rpc };
vi.mock("./client", () => ({ createServiceClient: () => db }));
vi.mock("@/server/log", () => log);

const { spendSignInBudget } = await import("./sign-in-budget");
const refusal = (step: "code" | "check") =>
  spendSignInBudget(step, "a@example.test", "v4:192.0.2.1").then(
    () => null,
    (e: DomainError) => e,
  );

beforeEach(() => {
  db = { rpc };
  rpc.mockReset();
  rpc.mockResolvedValue({ data: [{ allowed: true, retry_after: 0 }], error: null });
  log.logError.mockClear();
  log.logWarn.mockClear();
});

describe("the sign-in code budget", () => {
  it("counts the step for this address and this visitor", async () => {
    await spendSignInBudget("check", "a@example.test", "v6:2001:db8:0:0::/64");
    expect(rpc).toHaveBeenCalledWith("sign_in_budget", {
      p_step: "check",
      p_email: "a@example.test",
      p_source: "v6:2001:db8:0:0::/64",
    });
  });

  it("a visitor it cannot name never shares a bucket with everybody else", async () => {
    for (const source of [null, "unknown", "unreadable"]) {
      await spendSignInBudget("code", "a@example.test", source);
      expect(rpc).toHaveBeenLastCalledWith(
        "sign_in_budget",
        expect.objectContaining({ p_source: "" }),
      );
    }
  });

  it("used up: a limit with the seconds to wait, and nothing about the address", async () => {
    rpc.mockResolvedValue({ data: [{ allowed: false, retry_after: 420 }], error: null });
    const code = await refusal("code");
    expect(code).toMatchObject({
      code: "RATE_LIMITED",
      retryable: true,
      limit: { name: "sign_in_code", max: 5, windowSeconds: 900, retryAfterSeconds: 420 },
    });
    expect(await refusal("check")).toMatchObject({ limit: { name: "sign_in_check", max: 10 } });
    expect(JSON.stringify(code) + code?.message).not.toContain("example.test");
  });

  it("fails open: people can sign in without the count (no migration, no service role, an error)", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "not found" } });
    expect(await refusal("code")).toBeNull();
    expect(await refusal("code")).toBeNull();
    // said once per server instance, not with every sign-in
    expect(log.logWarn).toHaveBeenCalledTimes(1);
    expect(log.logError).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ data: null, error: { code: "57014", message: "timeout" } });
    expect(await refusal("code")).toBeNull();
    expect(log.logError).toHaveBeenCalledTimes(1);
    db = null;
    expect(await refusal("code")).toBeNull();
  });
});
