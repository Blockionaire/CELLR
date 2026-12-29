import { CreateHouseholdSchema, JoinHouseholdSchema, UpdateProfileSchema } from "@cellr/domain";
import { createTranslator, type IntlError } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/client";
import { SessionEndedError } from "../../auth/tokens";
import { APP_NAME } from "../../config/app-name";
import { catalog } from "../../i18n/catalog";
import type { Locale } from "../../i18n/locale";
import type { Translate } from "../places/copy";
import {
  checkCode,
  checkHouseholdName,
  checkName,
  checkText,
  failureText,
  nextStep,
  onboardingSteps,
} from "./steps";

function translator(locale: Locale): Translate {
  const t = createTranslator({
    locale,
    messages: catalog[locale],
    onError: (error: IntlError) => {
      throw error;
    },
  });
  return t as unknown as Translate;
}
const en = translator("en");
const nl = translator("nl");

describe("onboarding's steps", () => {
  it("asks the age first and the household last, because a household moves the person on to Home", () => {
    expect(onboardingSteps({ displayName: null })).toEqual(["age", "name", "list", "household"]);
    expect(onboardingSteps({ displayName: "Sam" })).toEqual(["age", "list", "household"]);
    expect(nextStep(["age", "name", "list", "household"], "age")).toBe("name");
    expect(nextStep(["age", "list", "household"], "age")).toBe("list");
    expect(nextStep(["age", "list", "household"], "list")).toBe("household");
    expect(nextStep(["age", "list", "household"], "household")).toBe("household");
  });

  it("the list question can be skipped, says where the import is later, and names no app it cannot read", () => {
    for (const [t, later] of [
      [en, en("nav.profile")],
      [nl, nl("nav.profile")],
    ] as const) {
      expect(t("mobile.onboarding.list.no")).not.toBe("");
      expect(t("mobile.onboarding.list.later")).toContain(later);
      const all = ["title", "body", "yes", "no", "later", "next"]
        .map((key) => t(`mobile.onboarding.list.${key}`, { app: APP_NAME }))
        .join(" ");
      expect(all).toContain("Wijnkelder");
      expect(all).not.toMatch(/vivino|cellartracker|excel|csv|spreadsheet/i);
    }
  });

  it("the 18+ step says, in both languages, that the answer is not kept", () => {
    for (const t of [en, nl]) {
      expect(t("mobile.onboarding.age.confirm")).toMatch(/18/);
      expect(t("mobile.onboarding.age.notKept")).toContain(APP_NAME);
    }
  });
});

describe("what is checked before anything is sent", () => {
  it("a name, trimmed, as PATCH /me takes it; an empty one in the domain's words", () => {
    expect(checkName("  Sam ")).toEqual({ ok: true, value: { displayName: "Sam" } });
    const empty = checkName("   ");
    expect(empty).toEqual({ ok: false, key: "displayName" });
    expect(checkText(nl, empty.ok ? null : empty.key)).toBe(nl("errors.known.displayName"));
    expect(UpdateProfileSchema.safeParse({ displayName: "Sam" }).success).toBe(true);
  });

  it("a household's name with the default currency, as POST /households takes it", () => {
    const check = checkHouseholdName(" Thuis ");
    expect(check).toEqual({ ok: true, value: { name: "Thuis", currency: "EUR" } });
    expect(CreateHouseholdSchema.safeParse(check.ok && check.value).success).toBe(true);
    expect(checkHouseholdName("")).toEqual({ ok: false, key: "householdName" });
    expect(checkHouseholdName("Hemma", "SEK")).toEqual({
      ok: true,
      value: { name: "Hemma", currency: "SEK" },
    });
  });

  it("an invite code however it was typed; a short one in the domain's words", () => {
    expect(checkCode(" ABCD-EF01-2345 ")).toEqual({ ok: true, value: { code: "abcdef012345" } });
    expect(JoinHouseholdSchema.safeParse({ code: "abcdef012345" }).success).toBe(true);
    const short = checkCode("abcd");
    expect(short).toEqual({ ok: false, key: "inviteCode" });
    expect(checkText(en, short.ok ? null : short.key)).toBe(
      "Invite codes have 12 letters and numbers.",
    );
  });
});

describe("what a failed write says", () => {
  it("a refused code names all three reasons the server will not tell apart", () => {
    const refused = new ApiError("INVITE_INVALID", "That invite code didn't work.", false);
    const said = failureText(en, refused)!;
    for (const reason of ["mistyped", "expired", "used"]) expect(said).toContain(reason);
    expect(failureText(nl, refused)).toMatch(/verlopen/);
  });

  it("too many tries, no connection, and nothing at all once the session is gone", () => {
    expect(failureText(en, new ApiError("RATE_LIMITED", "", false))).toBe(
      en("errors.RATE_LIMITED"),
    );
    expect(failureText(nl, new ApiError("NETWORK", "", true))).toBe(nl("errors.network"));
    expect(failureText(en, new SessionEndedError())).toBeNull();
  });

  it("the household's words after an uncertain attempt, an existing membership and a household not opened", () => {
    expect(en("mobile.onboarding.household.createUncertain")).toContain("can't make a second");
    expect(nl("mobile.onboarding.household.alreadyMember", { name: "Thuis" })).toBe(
      "Je hoort al bij Thuis, dus de code is niet gebruikt.",
    );
    expect(en("mobile.onboarding.household.notOpened", { name: "Thuis" })).toContain(APP_NAME);
  });
});
