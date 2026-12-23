import { ERROR_MESSAGES } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/client";
import { checkText, errorText, knownOf, mayHaveHappened } from "./errors";

describe("what a failed call says", () => {
  it("no connection, a sentence the domain knows, the server's own, or the code's", () => {
    expect(errorText(new ApiError("NETWORK", "", true))).toEqual({ key: "network" });
    expect(
      errorText(new ApiError("CONFLICT", "That bottle has already been opened.", false)),
    ).toEqual({ key: "known.alreadyOpened" });
    expect(errorText(new ApiError("CONFLICT", "Something particular.", false))).toEqual({
      text: "Something particular.",
    });
    expect(errorText(new ApiError("FORBIDDEN", ERROR_MESSAGES.FORBIDDEN, false))).toEqual({
      key: "FORBIDDEN",
    });
    expect(errorText(new Error("boom"))).toEqual({ key: "INTERNAL" });
  });

  it("a form check: the known sentence, else the general one", () => {
    expect(checkText(undefined)).toEqual({ key: "VALIDATION" });
    expect(checkText("That bottle has already been opened.")).toEqual({
      key: "known.alreadyOpened",
    });
  });

  it("a write may have happened only when no answer came or the server failed half-way", () => {
    expect(mayHaveHappened(new ApiError("NETWORK", "", true))).toBe(true);
    expect(mayHaveHappened(new ApiError("INTERNAL", "", true))).toBe(true);
    expect(mayHaveHappened(new ApiError("CONFLICT", "", false))).toBe(false);
    expect(mayHaveHappened(new ApiError("VALIDATION", "", false))).toBe(false);
    expect(mayHaveHappened(new TypeError("x"))).toBe(false);
    expect(knownOf(new ApiError("CONFLICT", "That bottle has already been opened.", false))).toBe(
      "alreadyOpened",
    );
    expect(knownOf(new Error("x"))).toBeNull();
  });
});
