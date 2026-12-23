import { AI_CONSENT_VERSIONS, aiConsentView, aiConsentViews, ERROR_MESSAGES } from "@cellr/domain";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createTranslator, type IntlError } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/client";
import type { WineConsent } from "../../api/consent";
import { catalog } from "../../i18n/catalog";
import { LOCALES, type Locale } from "../../i18n/locale";
import { errorText, type Translate } from "../places/copy";
import { consentStatusText } from "./copy";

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

const known = (view: ReturnType<typeof aiConsentView>): WineConsent => ({ kind: "known", view });
const GEN = "c0000000-0000-4000-8000-000000000001";
const given = aiConsentViews(
  [
    {
      purpose: "wine",
      version: AI_CONSENT_VERSIONS.wine,
      givenAt: "2026-12-22T10:00:00Z",
      withdrawnAt: null,
      revision: 1,
    },
  ],
  GEN,
).wine;

describe("where the consent stands, in one line", () => {
  it("in English and Dutch, with the date in the person's language", () => {
    expect(consentStatusText(en, known(given), false, "en")).toBe(
      "Allowed since December 22, 2026.",
    );
    expect(consentStatusText(nl, known(given), false, "nl")).toBe(
      "Toegestaan sinds 22 december 2026.",
    );
    expect(
      consentStatusText(nl, known(aiConsentView("wine", null, { generation: GEN })), false, "nl"),
    ).toBe("Nog niet gekozen.");
    // no consent generation: the server cannot record a choice yet, and that is what the line says
    expect(consentStatusText(en, known(aiConsentView("wine", null)), false, "en")).toBe(
      "Your choice about the AI can't be saved yet.",
    );
    const outdated = aiConsentView(
      "wine",
      {
        purpose: "wine",
        version: "wine-2020-01-01",
        givenAt: "x",
        withdrawnAt: null,
        revision: 3,
      },
      { generation: GEN },
    );
    expect(consentStatusText(en, known(outdated), false, "en")).toBe(
      "The text has changed. Read it again and choose.",
    );
  });

  it("an unanswered withdrawal says it is not certain, whatever the server said before", () => {
    expect(consentStatusText(en, known(given), true, "en")).toMatch(/may not have arrived/);
    expect(consentStatusText(nl, known(given), true, "nl")).toMatch(/misschien niet aangekomen/);
  });

  it("a server that does not know consent yet, and an answer that cannot be read", () => {
    expect(consentStatusText(nl, { kind: "unknown" }, false, "nl")).toBe(
      "Je keuze over de AI kan nog niet worden opgeslagen.",
    );
    expect(consentStatusText(en, { kind: "unreadable" }, false, "en")).toMatch(
      /no label photo is sent/,
    );
  });
});

describe("refusals about consent, in the person's language", () => {
  it("the 403 and the server's 409 sentences are translated", () => {
    expect(
      errorText(nl, new ApiError("CONSENT_REQUIRED", ERROR_MESSAGES.CONSENT_REQUIRED, false)),
    ).toBe(
      "Hiervoor is de AI nodig, en daarvoor eerst je toestemming. Je kunt die geven, of verder zonder.",
    );
    expect(
      errorText(
        nl,
        new ApiError(
          "CONFLICT",
          "Your choice about the AI changed in the meantime. Look at it again and choose.",
          false,
        ),
      ),
    ).toBe("Je keuze over de AI is intussen veranderd. Bekijk hem opnieuw en kies.");
    expect(
      errorText(
        nl,
        new ApiError(
          "CONFLICT",
          "The text about the AI has changed. Read it again and choose.",
          false,
        ),
      ),
    ).toBe("De tekst over de AI is veranderd. Lees hem opnieuw en kies.");
    expect(
      errorText(
        nl,
        new ApiError(
          "PERSON_CHANGED",
          "You are signed in as someone else now. Look at your choice about the AI again.",
          false,
        ),
      ),
    ).not.toMatch(/signed in as/);
    expect(
      errorText(nl, new ApiError("PERSON_CHANGED", ERROR_MESSAGES.PERSON_CHANGED, false)),
    ).toBe("Je bent nu als iemand anders ingelogd. Bekijk je keuze over de AI opnieuw.");
  });

  it("a scan the server refused for consent says so (scan.unread.consent)", () => {
    expect(nl("scan.unread.consent")).toMatch(/toestemming/);
  });
});

describe("the consent screens' words", () => {
  it("exist and parse in both languages, for every key the panel and screen use", () => {
    const keys = new Set<string>();
    for (const file of readdirSync(__dirname).filter((f) => f.endsWith(".tsx")))
      for (const match of readFileSync(join(__dirname, file), "utf8").matchAll(/\bt\("([^"$]+)"/g))
        keys.add(match[1]!);
    for (const key of ["sent1", "sent2", "sent3"]) keys.add(`aiConsent.wine.${key}`);
    for (const key of ["mobile.consent.byHandHint", "mobile.consent.backHint"]) keys.add(key);
    expect(keys.size).toBeGreaterThan(12);
    for (const locale of LOCALES) {
      const t = translator(locale);
      for (const key of keys)
        expect(() => t(key, { date: "d" }), `${locale}: ${key}`).not.toThrow();
    }
  });
});
