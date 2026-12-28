import {
  IMPORT_WARNINGS,
  type ImportOutcome,
  type ImportReport,
  type SkippedCode,
} from "@cellr/domain";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createTranslator, type IntlError } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/client";
import { SignedOutError } from "../../auth/tokens";
import { catalog } from "../../i18n/catalog";
import { LOCALES, type Locale } from "../../i18n/locale";
import type { Translate } from "../places/copy";
import {
  cautionLines,
  extrasText,
  importErrorText,
  lookText,
  notOverTexts,
  ownCopiesText,
  problemText,
  skippedTexts,
  warningTexts,
} from "./copy";

/** The real catalogue, failing on any missing or broken message, as the phone would show it. */
function translator(locale: Locale): Translate {
  return createTranslator({
    locale,
    messages: catalog[locale],
    onError: (error: IntlError) => {
      throw error;
    },
  }) as unknown as Translate;
}
const en = translator("en");
const nl = translator("nl");

describe("what the import says", () => {
  it.each(LOCALES)("words every problem, look and caution (%s)", (locale) => {
    const t = translator(locale);
    for (const problem of [
      "notJson",
      "notWijnkelder",
      "tooBig",
      "fileTooBig",
      "unreadable",
      "pickerFailed",
    ] as const)
      expect(problemText(t, { kind: "file", problem }, locale)).toBeTruthy();
    for (const kind of [
      "changed",
      "sentBefore",
      "underWay",
      "nothingArrived",
      "stoppedReading",
    ] as const)
      expect(problemText(t, { kind }, locale)).toBeTruthy();
    for (const kind of ["wait", "running", "waitOpened", "almost", "cannotTell"] as const)
      expect(lookText(t, { kind }, locale)).toBeTruthy();
    for (const state of ["sent", "done"] as const)
      expect(
        cautionLines(
          t,
          { already: 2, of: 5, earlier: { at: 0, state }, known: null, places: 1 },
          locale,
        ),
      ).toHaveLength(3);
  });

  it("counts what is here already, one and more", () => {
    expect(
      cautionLines(en, { already: 1, of: 5, earlier: null, known: null, places: 0 }, "en"),
    ).toEqual(["1 bottle out of the 5 bottles in this file is already in your cellar."]);
    expect(
      cautionLines(nl, { already: 5, of: 5, earlier: null, known: null, places: 0 }, "nl"),
    ).toEqual(["5 flessen van de 5 flessen in dit bestand staan al in je kelder."]);
    expect(lookText(en, { kind: "partly", got: 3, of: 5 }, "en")).toContain("3 of the 5 bottles");
    expect(lookText(en, { kind: "unfinished", count: 1 }, "en")).toContain(
      "1 bottle you had opened stands",
    );
    expect(problemText(nl, { kind: "onlyPlaces", count: 2 }, "nl")).toContain("2 nieuwe plekken");
  });

  it("says who brought this file over before, and how much", () => {
    const counts = { units: 1, wines: 2, bottles: 5, opened: 1, tastings: 1, favorites: 0 };
    const known = (mine: boolean) => ({
      ...{ already: 0, of: 5, earlier: null, places: 0 },
      known: { key: "k", at: "2027-01-10T12:00:00.000Z", mine, counts },
    });
    expect(cautionLines(en, known(true), "en")).toEqual([
      "You brought it over on January 10, 2027: 6 bottles.",
    ]);
    expect(cautionLines(nl, known(false), "nl")).toEqual([
      "Iemand anders hier haalde het over op 10 januari 2027: 6 flessen.",
    ]);
  });

  it("a backup refused for its size says so, also when the answer is not ours", () => {
    expect(
      importErrorText(en, new ApiError("INTERNAL", "", false, null, 413), { locale: "en" }),
    ).toBe(catalog.en.import.tooBig);
    const ours = "That is more than we can bring in at once. Try a smaller file.";
    expect(
      importErrorText(nl, new ApiError("VALIDATION", ours, false, null, 400), { locale: "nl" }),
    ).toBe(catalog.nl.errors.known.importTooBig);
  });

  it("a limit says when it can be tried again, when the server says so", () => {
    const limited = (seconds: number | null) =>
      new ApiError("RATE_LIMITED", "", false, seconds, 429);
    const now = new Date(2026, 0, 1, 12, 0).getTime();
    expect(importErrorText(nl, limited(1_800), { locale: "nl", now })).toContain("12:30");
    expect(importErrorText(en, limited(null), { locale: "en" })).toContain("in a while");
  });

  it("offline is the app's network sentence, and an ended session says nothing", () => {
    const failed = { kind: "failed", error: new ApiError("NETWORK", "", true) } as const;
    expect(problemText(en, failed, "en")).toBe(catalog.en.errors.network);
    expect(problemText(en, { kind: "failed", error: new SignedOutError() }, "en")).toBeNull();
  });

  it("says which wishes and own values came in, and which were here already", () => {
    type Extras = { wishes?: number; values?: number };
    const outcome = (counts: Extras, written: Extras | null) =>
      ({ committed: true, report: { counts }, written }) as unknown as ImportOutcome;
    const both = { wishes: 3, values: 1 };
    expect(extrasText(en, outcome(both, both))).toBe(
      "3 wines came onto your wishlist. 1 value of your own came along.",
    );
    expect(extrasText(nl, outcome(both, { wishes: 2, values: 0 }))).toBe(
      "2 wijnen op je verlanglijst gezet. 2 wensen of waardes stonden hier al en bleven zoals ze waren.",
    );
    // nothing of the kind in the file, a server from before, and a dry run
    expect(extrasText(en, outcome({ wishes: 0, values: 0 }, { wishes: 0, values: 0 }))).toBeNull();
    expect(extrasText(en, outcome({}, {}))).toBeNull();
    expect(extrasText(en, outcome(both, null))).toBeNull();
  });

  it("says which wines became a copy of their own, when the server says so", () => {
    const outcome = (more: object) => ({ committed: true, ...more }) as unknown as ImportOutcome;
    expect(ownCopiesText(en, outcome({ ownCopies: 2 }))).toBe(
      "2 wines came in as a copy of your own, not as the wine in CELLR's shared catalogue. Is a wine in your cellar twice now? Open your own copy and merge it with the other one.",
    );
    expect(ownCopiesText(nl, outcome({ ownCopies: 1 }))).toMatch(
      /^1 wijn kwam binnen als eigen exemplaar, .* voeg het samen met de andere\.$/,
    );
    expect(ownCopiesText(en, outcome({ ownCopies: 0 }))).toBeNull();
    // a repeat, or a server from before: not known, so not said
    expect(ownCopiesText(en, outcome({}))).toBeNull();
  });

  it("a server from before leaves the wishlist and own values behind too, and that is said", () => {
    const report = (counts: object) => ({ counts }) as unknown as ImportReport;
    expect(notOverTexts(en, report({ wishes: 0, values: 0 }))).toHaveLength(1);
    expect(notOverTexts(nl, report({}))).toEqual([
      catalog.nl.import.notOver,
      expect.stringContaining("verlanglijst"),
    ]);
  });

  it.each(LOCALES)("words every warning and everything left out (%s)", (locale) => {
    const codes: Record<SkippedCode, true> = {
      "bottle-no-name": true,
      "bottle-unknown-bottle": true,
      "bottle-no-content": true,
      "note-no-name": true,
      "note-unknown-bottle": true,
      "note-no-content": true,
      "history-no-name": true,
      "history-unknown-bottle": true,
      "history-no-content": true,
      "wish-no-name": true,
      "wish-not-yet": true,
      "value-not-yet": true,
    };
    const report = {
      warnings: IMPORT_WARNINGS.map((code) => ({ code, count: 2, example: "Fictief" })),
      skipped: Object.keys(codes).map((code) => {
        const [, what, reason] = /^(\w+)-(.+)$/.exec(code)!;
        return { what, reason, example: "Fictief" };
      }),
    } as unknown as ImportReport;
    expect(warningTexts(translator(locale), report)).toHaveLength(IMPORT_WARNINGS.length);
    expect(skippedTexts(translator(locale), report)).toHaveLength(12);
  });

  it("every key the screen uses exists in both languages", () => {
    const source = readFileSync(join(__dirname, "import-screen.tsx"), "utf8");
    const keys = [...source.matchAll(/\bt\(\s*"([^"]+)"/g)].map((m) => m[1]!);
    const steps = ["stepOpen", "stepSave", "stepFiles", "stepChoose"];
    expect(keys.length).toBeGreaterThan(30);
    const values = {
      file: "f",
      count: 2,
      max: 5,
      household: "H",
      bottles: 2,
      opened: 1,
      tastings: 0,
    };
    for (const locale of LOCALES)
      for (const key of [...keys, ...steps.map((step) => `mobile.import.${step}`)])
        expect(() => translator(locale)(key, values), `${locale}: ${key}`).not.toThrow();
  });
});
