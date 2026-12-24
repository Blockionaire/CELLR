import { describe, expect, it } from "vitest";
import {
  isCompleteSignInCode,
  isGuessablePin,
  OtpCodeSchema,
  OtpRequestSchema,
  OtpVerifySchema,
  PinSchema,
  PinSignInSchema,
  PinStepUpConfirmSchema,
  SIGN_IN_CODE,
  SIGN_IN_CODE_EXAMPLE,
  SIGN_IN_CODE_FIELD_LENGTH,
} from "./auth";

describe("email", () => {
  it("is trimmed and lowercased", () => {
    expect(OtpRequestSchema.parse({ email: "  Joost@Example.COM " }).email).toBe(
      "joost@example.com",
    );
  });
  it("rejects things that are not emails", () => {
    for (const bad of ["", "joost", "joost@", "@example.com", "a b@example.com"]) {
      expect(OtpRequestSchema.safeParse({ email: bad }).success).toBe(false);
    }
  });
});

describe("OTP code", () => {
  it.each([
    ["123456", "123456"],
    ["123 456", "123456"],
    ["123-456", "123456"],
    [" 123456\n", "123456"],
    ["1234567", "1234567"],
    ["12345678", "12345678"],
    ["1234 5678", "12345678"],
    ["12-34-56-78", "12345678"],
  ])("accepts %j", (input, out) => {
    expect(OtpCodeSchema.parse(input)).toBe(out);
  });
  it.each(["12345", "123456789", "abcdef", "12 34 5a", "1234567a", ""])("rejects %j", (input) => {
    expect(OtpCodeSchema.safeParse(input).success).toBe(false);
    expect(OtpVerifySchema.safeParse({ email: "a@b.co", code: input }).success).toBe(false);
    expect(PinStepUpConfirmSchema.safeParse({ code: input }).success).toBe(false);
  });
  it("has room in its field for the longest code with a separator between every two digits", () => {
    expect("1 2 3 4 5 6 7 8").toHaveLength(SIGN_IN_CODE_FIELD_LENGTH);
  });
  it("shows an example as long as the code that is sent", () => {
    expect(SIGN_IN_CODE_EXAMPLE).toHaveLength(SIGN_IN_CODE.sent);
    expect(OtpCodeSchema.safeParse(SIGN_IN_CODE_EXAMPLE).success).toBe(true);
  });
  it("sends itself at the length that is sent today and at the longest, never in between", () => {
    const sends = (typed: string) => isCompleteSignInCode(typed);
    expect(sends("1".repeat(SIGN_IN_CODE.sent))).toBe(true);
    expect(sends("1".repeat(SIGN_IN_CODE.max))).toBe(true);
    expect(sends("123 456")).toBe(true);
    expect(sends("1234 5678")).toBe(true);
    for (const typed of ["", "12345", "1234567", "123456789", "12345a", "abcdef"])
      expect(sends(typed), typed).toBe(false);
  });
  it("is validated together with the email", () => {
    expect(OtpVerifySchema.safeParse({ email: "a@b.co", code: "000000" }).success).toBe(true);
    expect(OtpVerifySchema.safeParse({ email: "nope", code: "000000" }).success).toBe(false);
  });
});

describe("PIN", () => {
  it.each(["000000", "111111", "123456", "987654", "890123", "121212", "123123"])(
    "%s is too easy to guess",
    (pin) => {
      expect(isGuessablePin(pin)).toBe(true);
      expect(PinSchema.safeParse(pin).success).toBe(false);
    },
  );
  it.each(["482916", "130597", "271828"])("%s is fine", (pin) => {
    expect(PinSchema.parse(pin)).toBe(pin);
  });
  it("is exactly 6 digits", () => {
    for (const bad of ["12345", "1234567", "48291a", ""])
      expect(PinSchema.safeParse(bad).success).toBe(false);
  });
  it("signing in does not judge the PIN, only its shape", () => {
    expect(PinSignInSchema.parse({ email: "A@b.co", pin: "123456" })).toEqual({
      email: "a@b.co",
      pin: "123456",
    });
  });
});
