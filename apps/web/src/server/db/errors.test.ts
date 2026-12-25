import { describe, expect, it } from "vitest";
import { mapDbError } from "./errors";

describe("mapDbError", () => {
  it.each([
    [{ code: "42501", message: "permission denied for table x" }, "FORBIDDEN"],
    [
      { code: "42501", message: 'new row violates row-level security policy for table "bottles"' },
      "FORBIDDEN",
    ],
    [{ code: "54000", message: "rate_limited" }, "RATE_LIMITED"],
    [{ code: "P0001", message: "last_owner" }, "CONFLICT"],
    [{ code: "23514", message: "slot_out_of_bounds" }, "VALIDATION"],
    [{ code: "23514", message: "location_in_use" }, "CONFLICT"],
    [{ code: "23514", message: "slot_index_ambiguous" }, "CONFLICT"],
    [{ code: "23514", message: "layout_semantics_change" }, "CONFLICT"],
    [{ code: "23514", message: "zones_not_a_split" }, "VALIDATION"],
    [{ code: "23514", message: "depth_not_enabled" }, "VALIDATION"],
    [{ code: "55P03", message: "zone_place_busy" }, "CONFLICT"],
    [{ code: "23505", message: "duplicate key value" }, "CONFLICT"],
    [{ code: "23503", message: "violates foreign key constraint" }, "CONFLICT"],
    [{ code: "23514", message: "violates check constraint" }, "VALIDATION"],
    [{ code: "22023", message: "invalid_arguments" }, "VALIDATION"],
    [
      { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" },
      "NOT_FOUND",
    ],
    [{ code: "PGRST301", message: "JWT expired" }, "UNAUTHENTICATED"],
    [{ code: "XX000", message: "something exploded" }, "INTERNAL"],
    [{}, "INTERNAL"],
  ])("%j → %s", (input, code) => {
    expect(mapDbError(input).code).toBe(code);
  });

  it("a device allowance that is reached is a final conflict, not a retry", () => {
    const error = mapDbError({ code: "23514", message: "push_device_limit" });
    expect(error.code).toBe("CONFLICT");
    expect(error.retryable).toBe(false);
    expect(error.message).toMatch(/ten devices/);
  });

  it("marks rate limiting as retryable and keeps the cause only for unexpected errors", () => {
    expect(mapDbError({ code: "54000" }).retryable).toBe(true);
    expect(mapDbError({ code: "XX000", message: "boom" }).cause).toBeDefined();
  });

  it("says that a day's imports are used up, and does not call that something to try again (0091)", () => {
    const error = mapDbError({ code: "54000", message: "too_many_imports" });
    expect(error.code).toBe("RATE_LIMITED");
    expect(error.retryable).toBe(false);
    expect(error.message).toMatch(/tomorrow/);
  });

  it("gives the last-owner conflict a message that says what to do", () => {
    expect(mapDbError({ code: "P0001", message: "last_owner" }).message).toMatch(/last owner/i);
  });

  it("never exposes database wording to people", () => {
    for (const e of [
      { code: "42501", message: "permission denied for table households" },
      { code: "XX000", message: 'relation "public.x" does not exist' },
    ]) {
      expect(mapDbError(e).message).not.toMatch(/permission denied|relation|households|public\./i);
    }
  });
});
