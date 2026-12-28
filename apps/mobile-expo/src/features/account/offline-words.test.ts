import { createTranslator, type IntlError } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { catalog } from "../../i18n/catalog";
import type { Locale } from "../../i18n/locale";
import type { CopyProgress } from "../../offline/progress";
import type { Translate } from "../places/copy";
import { offlineWords } from "./offline-words";

const of = (locale: Locale) =>
  createTranslator({
    locale,
    messages: catalog[locale],
    onError: (error: IntlError) => {
      throw error;
    },
  }) as unknown as Translate;

const progress = (more: Partial<CopyProgress>): CopyProgress => ({
  wines: 214,
  saved: 40,
  filling: false,
  full: false,
  ...more,
});

describe("how much of the cellar can be opened without internet", () => {
  it.each<[string, Partial<CopyProgress>, boolean, string, string]>([
    [
      "all of it",
      { saved: 214 },
      false,
      "All 214 wines are available without internet.",
      "Alle 214 wijnen zijn beschikbaar zonder internet.",
    ],
    [
      "one wine",
      { saved: 1, wines: 1 },
      true,
      "Your wine is available without internet.",
      "Je wijn is beschikbaar zonder internet.",
    ],
    [
      "on its way",
      { filling: true },
      false,
      "Still saving for use without internet: 40 of 214 wines.",
      "Nog bezig met bewaren voor gebruik zonder internet: 40 van 214 wijnen.",
    ],
    [
      "on its way, but there is no connection now",
      { filling: true },
      true,
      "40 of 214 wines are available without internet.",
      "40 van de 214 wijnen zijn beschikbaar zonder internet.",
    ],
    [
      "more than fits",
      { full: true, saved: 1900, wines: 5000 },
      false,
      "1,900 of 5,000 wines are available without internet. There is no room for more.",
      "1.900 van de 5.000 wijnen zijn beschikbaar zonder internet. Voor meer is geen plaats.",
    ],
  ])("%s", (_, more, readOnly, en, nl) => {
    expect(offlineWords(of("en"), progress(more), readOnly)).toBe(en);
    expect(offlineWords(of("nl"), progress(more), readOnly)).toBe(nl);
  });

  it("says nothing while nothing is known, or the cellar is empty", () => {
    expect(offlineWords(of("en"), null, false)).toBeNull();
    expect(offlineWords(of("en"), progress({ wines: 0, saved: 0 }), false)).toBeNull();
  });
});
