import { describe, expect, it } from "vitest";
import { createTranslator } from "use-intl/core";
import { ApiError } from "../../api/client";
import { catalog } from "../../i18n/catalog";
import { LOCALES } from "../../i18n/locale";
import {
  apiErrorKey,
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
