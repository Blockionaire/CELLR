import { describe, expect, it } from "vitest";
import { createTranslator } from "use-intl/core";
import { SignInError } from "../auth/auth-errors";
import { WipeIncompleteError, WipeStillRunningError } from "../auth/session";
import { catalog } from "../i18n/catalog";
import { LOCALES, type Locale } from "../i18n/locale";
import { signInMessage, type SignInMessageKey } from "./copy";

describe("the sign-in screen's wording, in both languages", () => {
  /** What the screen shows for a key, as use-intl reads the catalogue. */
  const say = (locale: Locale, key: SignInMessageKey) =>
    createTranslator({ locale, messages: catalog[locale] })(key);
  const RESTART = { en: /restart the app/i, nl: /start de app opnieuw/i } as const;

  it.each(LOCALES)(
    "%s: says a sign-out is still clearing the device, and that trying again works",
    (locale) => {
      const key = signInMessage(new WipeStillRunningError());
      expect(key).toBe("mobile.security.wipe.stillRunning");
      expect(say(locale, key)).toMatch(locale === "en" ? /Try again/ : /Probeer het/);
    },
  );

  it.each(LOCALES)(
    "%s: says why nobody can sign in while the previous session is not fully removed",
    (locale) => {
      const key = signInMessage(new WipeIncompleteError([]));
      expect(key).toBe("mobile.security.wipe.incomplete");
      expect(say(locale, key)).toMatch(locale === "en" ? /Try again/ : /Probeer het/);
    },
  );

  it.each(LOCALES)(
    "%s: never advises a restart when a restart could open the last account again",
    (locale) => {
      for (const error of [new WipeIncompleteError([], false), new WipeStillRunningError(false)]) {
        const key = signInMessage(error);
        expect(key).toBe("mobile.security.wipe.lastAccountMayRemain");
        expect(say(locale, key)).not.toMatch(RESTART[locale]);
      }
      expect(say(locale, "mobile.security.wipe.lastAccountMayRemain")).toMatch(
        locale === "en" ? /may still be on this iPhone/ : /mogelijk nog op deze iPhone/,
      );
    },
  );

  it.each(LOCALES)("%s: keeps the restart advice where a restart is safe", (locale) => {
    expect(say(locale, signInMessage(new WipeStillRunningError(true)))).toMatch(RESTART[locale]);
    expect(say(locale, signInMessage(new WipeIncompleteError([], true)))).toMatch(RESTART[locale]);
  });

  it("maps every sign-in failure to the web's own sentence, and anything else to INTERNAL", () => {
    expect(signInMessage(new SignInError("NETWORK"))).toBe("errors.network");
    expect(signInMessage(new SignInError("PIN_INVALID"))).toBe("errors.PIN_INVALID");
    expect(signInMessage(new SignInError("SIGNUP_CLOSED"))).toBe("errors.SIGNUP_CLOSED");
    expect(signInMessage(new SignInError("CHECK_FAILED"))).toBe(
      "mobile.security.signIn.checkFailed",
    );
    expect(signInMessage(new Error("anything else"))).toBe("errors.INTERNAL");
    for (const failure of [
      "RATE_LIMITED",
      "OTP_INVALID",
      "PIN_INVALID",
      "NETWORK",
      "SIGNUP_CLOSED",
      "INTERNAL",
    ] as const)
      for (const locale of LOCALES) {
        const text = say(locale, signInMessage(new SignInError(failure)));
        expect(text, `${locale} ${failure}`).toMatch(/\.$/);
      }
  });
});
