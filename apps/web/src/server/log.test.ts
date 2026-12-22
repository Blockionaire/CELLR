import { afterEach, describe, expect, it, vi } from "vitest";

import { logError } from "./log";

function logged(error: unknown): unknown {
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  logError("test_event", error);
  return JSON.parse(spy.mock.calls.at(-1)![0] as string).error;
}

describe("logError keeps codes and drops upstream text", () => {
  afterEach(() => vi.restoreAllMocks());

  it("keeps a Postgres SQLSTATE and a PostgREST code, never the message or details", () => {
    expect(
      logged({ code: "42501", message: "permission denied for table x", details: "row" }),
    ).toEqual({
      name: "Error",
      code: "42501",
    });
    expect(logged({ code: "PGRST116", message: "private" })).toEqual({
      name: "Error",
      code: "PGRST116",
    });
  });

  it("keeps built-in error names, but not arbitrary ones", () => {
    expect(logged(new TypeError("private"))).toEqual({ name: "TypeError" });
    expect(logged(Object.assign(new Error("x"), { name: "user@example.test" }))).toEqual({
      name: "Error",
    });
  });

  it("drops codes that do not look like codes", () => {
    expect(logged({ code: "a value with spaces" })).toEqual({ name: "Error" });
    expect(logged("plain string")).toEqual({ name: "Error" });
  });
});
