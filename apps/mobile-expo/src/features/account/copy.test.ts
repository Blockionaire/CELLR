import { FEEDBACK_CATEGORIES, type HouseholdSummary } from "@cellr/domain";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createTranslator, type IntlError } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/client";
import { catalog } from "../../i18n/catalog";
import { LOCALES, type Locale } from "../../i18n/locale";
import type { Translate } from "../places/copy";
import { deletionMessage, deletionOutcome } from "./copy";

/** The real catalogue, failing on any missing or broken message, as the phone would show it. */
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

const kelder: HouseholdSummary = {
  id: "h1",
  name: "Kelder",
  currency: "EUR",
  role: "owner",
  memberCount: 2,
};

describe("what the delete screen says", () => {
  const onlyOwner = new ApiError(
    "CONFLICT",
    "You are the only owner of Kelder, which still has other people in it. Remove them or delete the household first.",
    false,
  );

  it("the 409 names the households that block it, in English and Dutch", () => {
    const refused = { step: "refused", error: onlyOwner } as const;
    expect(deletionMessage(en, refused, [kelder])).toBe(
      "Your account was not deleted. You are the only owner of Kelder, which still has other people in it. Remove them or delete the household first.",
    );
    expect(deletionMessage(nl, refused, [kelder])).toContain("enige eigenaar van Kelder");
  });

  it("without the members read, the 409 is still the web's sentence, translated", () => {
    expect(deletionMessage(nl, { step: "refused", error: onlyOwner }, [])).toBe(
      "Je bent de enige eigenaar van een huishouden waar nog anderen in zitten. Verwijder hen of verwijder eerst het huishouden.",
    );
  });

  it("a wrong address is the web's sentence", () => {
    const wrong = new ApiError("VALIDATION", "Type your email address exactly to confirm.", false);
    expect(deletionMessage(nl, { step: "refused", error: wrong }, [])).toBe(
      "Typ je e-mailadres precies over om te bevestigen.",
    );
  });

  it("a lost answer, and an account found still there, are said plainly", () => {
    expect(deletionMessage(en, { step: "uncertain", error: null }, [])).toContain(
      "couldn't tell whether your account was deleted",
    );
    expect(deletionMessage(en, { step: "stillThere" }, [])).toContain("it was not deleted");
    expect(deletionMessage(en, { step: "idle" }, [])).toBeNull();
  });

  it("once the device is wiped: deleted, or signed out because the sign-in ended", () => {
    expect(deletionOutcome(en, { step: "deleted", wipeIncomplete: false })).toEqual({
      title: "Your account has been deleted",
      body: "Your account and what the deletion screen listed have been deleted (reports about you can take about a day more), and nothing of your account is left on this iPhone.",
    });
    expect(deletionOutcome(nl, { step: "ended", wipeIncomplete: false })?.title).toBe(
      "Je bent uitgelogd",
    );
    expect(deletionOutcome(en, { step: "deleted", wipeIncomplete: true })?.body).toContain(
      catalog.en.mobile.shell.signOutIncomplete.body,
    );
    expect(deletionOutcome(en, { step: "refused", error: null })).toBeNull();
  });
});

/** Every literal key the Profile screens translate, read from their source (security.tsx is WP1's, namespaced). */
function keysInSource(): string[] {
  const dirs = [join(__dirname), join(__dirname, "../../app/(tabs)/profile")];
  const keys = new Set<string>();
  for (const dir of dirs)
    for (const file of readdirSync(dir).filter(
      (f) => (f.endsWith(".tsx") && f !== "security.tsx") || f === "copy.ts",
    ))
      for (const match of readFileSync(join(dir, file), "utf8").matchAll(/\bt\("([^"$]+)"/g))
        keys.add(match[1]!);
  return [...keys];
}

describe("the Profile screens' words", () => {
  const values = {
    app: "X",
    version: "1",
    household: "H",
    households: "H",
    name: "N",
    email: "e",
    count: 2,
    code: "c",
    min: 10,
    currency: "SEK",
  };

  it("exist and parse in both languages, for every key the screens use", () => {
    const keys = keysInSource();
    expect(keys.length).toBeGreaterThan(80);
    for (const locale of LOCALES) {
      const t = translator(locale);
      for (const key of keys) expect(() => t(key, values), `${locale}: ${key}`).not.toThrow();
    }
  });

  it("the keys built from data exist too", () => {
    for (const locale of LOCALES) {
      const t = translator(locale);
      for (const c of FEEDBACK_CATEGORIES) t(`feedback.category.${c}`);
      for (const p of ["home", "cellar", "scan", "wine", "profile", "other"])
        t(`feedback.place.${p}`);
      for (const doc of ["privacy", "terms", "support", "sources"])
        t(`mobile.profile.legal.${doc}`);
      for (const key of ["displayName", "householdName", "inviteCode"]) t(`errors.known.${key}`);
    }
  });
});

describe("what the public pages say about the iPhone app", () => {
  // apps/web/messages, namespace `legal`: the pages Profile opens. Not in the app's own copy of the web's messages.
  const legal = (locale: Locale) =>
    (
      JSON.parse(
        readFileSync(join(__dirname, "../../../../web/messages", `${locale}.json`), "utf8"),
      ) as { legal: Record<"privacy" | "support", Record<string, { body: string }>> }
    ).legal;

  it("names the rows of Profile as the app shows them, in both languages", () => {
    for (const [locale, t] of [
      ["en", en],
      ["nl", nl],
    ] as const) {
      const { privacy, support } = legal(locale);
      expect(support.iphone!.body).toContain(`“${t("mobile.profile.deleteAccount.row")}”`);
      for (const text of [privacy.iphone!.body, support.iphone!.body]) {
        expect(text).toContain(`“${t("mobile.profile.labelReading")}”`);
        expect(text).toContain(`“${t("profile.exportLink")}”`);
      }
    }
  });
});
