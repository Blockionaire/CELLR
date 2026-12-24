import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { OtpCodeSchema, SIGN_IN_CODE_FIELD_LENGTH } from "@cellr/domain";

/**
 * Sign-in codes of 6 to 8 digits in the app. The length lives in the domain; the two screens that ask for a code
 * (signing in, and before a PIN is set) are read from the source, because they cannot be drawn in a unit test.
 */
const screens = [
  join(__dirname, "..", "app", "sign-in.tsx"),
  join(__dirname, "..", "features", "security", "security-screen.tsx"),
].map((file) => readFileSync(file, "utf8"));

describe("a sign-in code in the app", () => {
  it.each([
    ["123456", "123456"],
    ["123 456", "123456"],
    ["12345678", "12345678"],
    ["1234 5678", "12345678"],
  ])("takes %s", (typed, code) => {
    expect(typed.length).toBeLessThanOrEqual(SIGN_IN_CODE_FIELD_LENGTH);
    expect(OtpCodeSchema.parse(typed)).toBe(code);
  });

  it.each(["12345", "123456789"])("refuses %s", (typed) => {
    expect(OtpCodeSchema.safeParse(typed).success).toBe(false);
  });

  it("is checked, and its field sized, by the domain on both screens", () => {
    for (const source of screens) {
      expect(source).toContain("OtpCodeSchema.safeParse(code)");
      expect(source).toContain('setCode("")');
      expect(source).toContain("maxLength={SIGN_IN_CODE_FIELD_LENGTH}");
      expect(source).toContain('textContentType="oneTimeCode"');
      expect(source).not.toMatch(/maxLength=\{\d/);
    }
  });

  it("is sent with the button or the keyboard only, so never before it is all there", () => {
    expect(screens[0]).toContain("onChangeText={setCode}");
    expect(screens[1]).toMatch(
      /onChangeText=\{\(value\) => \{\s*setCode\(value\);\s*if \(problem\)/,
    );
  });
});
