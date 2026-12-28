import { describe, expect, it } from "vitest";
import { createTranslator } from "use-intl/core";
import { ApiError } from "../../api/client";
import { catalog } from "../../i18n/catalog";
import { LOCALES } from "../../i18n/locale";
import {
  afterLostChange,
  apiErrorKey,
  changeMayHaveBeenSaved,
  chosenPinProblem,
  confirmedPinProblem,
  pinDigits,
  pinStatusKeys,
} from "./pin-choice";

describe("choosing a PIN", () => {
  it("keeps only digits, six at most", () => {
    expect(pinDigits("48 29-16")).toBe("482916");
    expect(pinDigits("4829167")).toBe("482916");
    expect(pinDigits("abc")).toBe("");
  });

  it("refuses what the server refuses: not six digits, or easy to guess", () => {
    expect(chosenPinProblem("48291")).toBe("errors.known.sixDigits");
    for (const easy of ["111111", "123456", "987654", "121212", "123123"])
      expect(chosenPinProblem(easy), easy).toBe("pin.tooEasy");
    expect(chosenPinProblem("482916")).toBeNull();
  });

  it("wants the same PIN twice", () => {
    expect(confirmedPinProblem("482916", "482916")).toBeNull();
    expect(confirmedPinProblem("482916", "482917")).toBe("pin.noMatch");
  });

  it("words an API failure with the web's sentence for its code, offline included", () => {
    expect(apiErrorKey(new ApiError("NETWORK", "", true))).toBe("errors.network");
    expect(
      apiErrorKey(new ApiError("VALIDATION", "Choose a PIN that is harder to guess.", false)),
    ).toBe("errors.VALIDATION");
    expect(apiErrorKey(new ApiError("CHECK_FAILED", "", false))).toBe(
      "mobile.security.signIn.checkFailed",
    );
    expect(apiErrorKey(new Error("x"))).toBe("errors.INTERNAL");
  });

  it.each(LOCALES)("every key it can give exists in %s", (locale) => {
    const t = createTranslator({ locale, messages: catalog[locale] }) as unknown as (
      key: string,
    ) => string;
    const keys = [
      "errors.known.sixDigits",
      "pin.tooEasy",
      "pin.noMatch",
      "errors.network",
      "errors.INTERNAL",
      "errors.VALIDATION",
      "errors.UNAUTHENTICATED",
      "errors.RATE_LIMITED",
    ];
    for (const key of keys) expect(t(key), key).not.toBe(key);
  });
});

describe("what the status says", () => {
  it("on, off, and switched off after five wrong tries", () => {
    expect(pinStatusKeys({ enabled: true })).toEqual({
      text: "pin.sectionOn",
      action: "pin.change",
    });
    expect(pinStatusKeys({ enabled: false })).toEqual({
      text: "pin.sectionOff",
      action: "pin.offerYes",
    });
    expect(pinStatusKeys({ enabled: false, locked: true })).toEqual({
      text: "pin.sectionLocked",
      action: "pin.setNew",
    });
  });

  it.each(LOCALES)("its sentences exist in %s", (locale) => {
    const t = createTranslator({ locale, messages: catalog[locale] }) as unknown as (
      key: string,
    ) => string;
    for (const status of [{ enabled: true }, { enabled: false }, { enabled: false, locked: true }])
      for (const key of Object.values(pinStatusKeys(status))) expect(t(key)).not.toBe(key);
  });
});

describe("a PIN change that may have been saved", () => {
  it("no answer, a cut-off one or a server error: maybe, so the code step says a new code is needed", () => {
    expect(changeMayHaveBeenSaved(new ApiError("NETWORK", "", true))).toBe(true);
    expect(changeMayHaveBeenSaved(new ApiError("INTERNAL", "", true))).toBe(true);
    expect(changeMayHaveBeenSaved(new Error("cut off"))).toBe(true);
  });
  it("a refusal with a reason saved nothing", () => {
    for (const code of ["VALIDATION", "REAUTH_REQUIRED", "RATE_LIMITED"] as const) {
      expect(changeMayHaveBeenSaved(new ApiError(code, "", false))).toBe(false);
    }
  });
  it("warned at once, and no other PIN is taken until the status was read again after the loss", () => {
    const lostAt = 1_000;
    // The status the screen held before: it may say the code still works, but it is older than the loss.
    expect(afterLostChange({ confirmed: true }, 900, lostAt)).toEqual({ warn: true, next: "code" });
    expect(afterLostChange({ confirmed: true }, lostAt, lostAt)).toEqual({
      warn: true,
      next: "code",
    });
    // Read again: the code was used up (the change reached the server), so a new one is needed.
    expect(afterLostChange({ confirmed: false }, 1_200, lostAt)).toEqual({
      warn: true,
      next: "code",
    });
    // Read again: the code still works, so the change never arrived; the PIN can be chosen again.
    expect(afterLostChange({ confirmed: true }, 1_200, lostAt)).toEqual({
      warn: false,
      next: "choose",
    });
  });
  it("with nothing lost, the status alone decides", () => {
    expect(afterLostChange({ confirmed: false }, 0, null)).toEqual({ warn: false, next: "code" });
    expect(afterLostChange({ confirmed: true }, 0, null)).toEqual({ warn: false, next: "choose" });
    expect(afterLostChange({}, 0, null)).toEqual({ warn: false, next: "choose" }); // an older server: PUT asks
  });
  it("the message exists in both languages", () => {
    for (const locale of LOCALES) {
      const t = createTranslator({ locale, messages: catalog[locale] }) as unknown as (
        key: string,
      ) => string;
      expect(t("mobile.security.pinScreen.lostChange")).toMatch(/code/);
    }
  });
});
