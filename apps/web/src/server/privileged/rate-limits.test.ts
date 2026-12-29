import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpc, state } = vi.hoisted(() => {
  const state = { answer: { data: null, error: null } as unknown, configured: true };
  return { state, rpc: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => state.answer) };
});
vi.mock("server-only", () => ({}));
vi.mock("./client", () => ({ createServiceClient: () => (state.configured ? { rpc } : null) }));

import { reserveAppRateLimit } from "./rate-limits";

vi.spyOn(console, "warn").mockImplementation(() => {});
vi.spyOn(console, "error").mockImplementation(() => {});
const answers = (data: unknown, error: { code: string; message: string } | null = null) =>
  void (state.answer = { data, error });
const reserve = () => reserveAppRateLimit("u1", "scans", 200);

beforeEach(() => {
  rpc.mockClear();
  state.configured = true;
});

describe("reserving a scan's place (0097)", () => {
  it("answers the event's id, or null when the budget is spent", async () => {
    answers(42);
    expect(await reserve()).toBe(42);
    expect(rpc).toHaveBeenCalledWith("reserve_app_rate_limit", {
      p_user: "u1",
      p_bucket: "scans",
      p_scan_limit: 200,
    });
    answers(null);
    expect(await reserve()).toBeNull();
  });

  it("0097 not applied: the function itself is not there, so the caller counts as before", async () => {
    for (const error of [
      { code: "PGRST202", message: "Could not find the function in the schema cache" },
      {
        code: "42883",
        message: "function public.reserve_app_rate_limit(uuid, text, integer) does not exist",
      },
      {
        code: "42883",
        message: "function reserve_app_rate_limit(uuid, text, integer) does not exist",
      },
    ]) {
      answers(null, error);
      expect(await reserve(), error.message).toBe("unavailable");
    }
    state.configured = false;
    expect(await reserve()).toBe("unavailable");
  });

  it("a function missing inside it is a broken database, not a missing 0097: the scan is refused", async () => {
    for (const message of [
      "function private.scan_rate_lock(uuid) does not exist",
      "function private.reserve_app_rate_limit_inner(uuid) does not exist",
      "",
    ]) {
      answers(null, { code: "42883", message });
      await expect(reserve(), message).rejects.toMatchObject({ name: "DomainError" });
    }
  });
});
