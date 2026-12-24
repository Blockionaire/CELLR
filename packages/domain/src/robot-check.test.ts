import { describe, expect, it } from "vitest";
import { OtpRequestSchema, PinStepUpRequestSchema } from "./auth";
import { readSignInCheck, RobotCheckMessageSchema, SIGN_IN_CHECK } from "./robot-check";

describe("whether there is a robot check", () => {
  it("no check, the one this code knows, and one it does not", () => {
    expect(readSignInCheck({ check: null })).toBe("off");
    expect(readSignInCheck({ check: SIGN_IN_CHECK })).toBe("known");
    expect(readSignInCheck({ check: { ...SIGN_IN_CHECK, more: true } })).toBe("known");
    expect(readSignInCheck({ check: { kind: "turnstile", version: 2 } })).toBe("unknown");
    expect(readSignInCheck({ check: { kind: "something-new" } })).toBe("unknown");
  });
  it.each([
    null,
    undefined,
    "<html>",
    5,
    {},
    { error: {} },
    { check: "yes" },
    { check: undefined },
  ])("an answer that is not the route's own says nothing: %j", (body) =>
    expect(readSignInCheck(body)).toBeNull(),
  );
});

describe("a request for a code", () => {
  it("carries a token when there is one, and is what it always was without", () => {
    expect(OtpRequestSchema.parse({ email: "a@b.co" })).toEqual({ email: "a@b.co" });
    expect(OtpRequestSchema.parse({ email: "a@b.co", captchaToken: "t" }).captchaToken).toBe("t");
    expect(PinStepUpRequestSchema.parse({})).toEqual({});
  });
  it("refuses a token that cannot be Cloudflare's", () => {
    for (const captchaToken of ["", "x".repeat(2049), 5, null])
      expect(PinStepUpRequestSchema.safeParse({ captchaToken }).success).toBe(false);
    expect(PinStepUpRequestSchema.safeParse({ captchaToken: "x".repeat(2048) }).success).toBe(true);
  });
});

describe("what the page with the check says", () => {
  it("only these messages", () => {
    for (const type of ["ready", "asks", "failed"])
      expect(RobotCheckMessageSchema.safeParse({ type }).success).toBe(true);
    expect(RobotCheckMessageSchema.parse({ type: "token", token: "t" })).toEqual({
      type: "token",
      token: "t",
    });
    for (const other of [
      { type: "token" },
      { type: "token", token: "" },
      { type: "go" },
      null,
      "asks",
    ])
      expect(RobotCheckMessageSchema.safeParse(other).success).toBe(false);
  });
});
