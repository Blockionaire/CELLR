import { MAX_NOTE_LENGTH } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { detail } from "./fixtures";
import {
  correctedYear,
  stepStars,
  tapStar,
  tastingFormOf,
  tastingInput,
  wineFormOf,
  winePatch,
} from "./forms";

describe("Edit the wine", () => {
  const wine = detail().wine;

  it("sends only what changed, and nothing when nothing did", () => {
    const form = wineFormOf(wine);
    expect(winePatch(wine, form)).toEqual({ ok: true, patch: null });
    expect(winePatch(wine, { ...form, name: "  Cuvée Alpha  " })).toEqual({
      ok: true,
      patch: null,
    });
    expect(winePatch(wine, { ...form, region: "Médoc", countryCode: "" })).toEqual({
      ok: true,
      patch: { region: "Médoc", countryCode: null },
    });
  });

  it("refuses what the domain's schema refuses, with its sentence", () => {
    const result = winePatch(wine, { ...wineFormOf(wine), name: "   " });
    expect(result.ok).toBe(false);
  });
});

describe("The vintage of one bottle", () => {
  it("is a year up to next year, or non-vintage", () => {
    expect(correctedYear("2019", false, 2026)).toBe(2019);
    expect(correctedYear("2027", false, 2026)).toBe(2027);
    expect(correctedYear("", true, 2026)).toBeNull();
    for (const text of ["", "19", "2028", "1799", "20199", "2O19"])
      expect(correctedYear(text, false, 2026), text).toBeUndefined();
  });
});

describe("How was it?", () => {
  it("tapping a star gives that many; tapping the full star again takes half off", () => {
    expect(tapStar(null, 4)).toBe(8);
    expect(tapStar(8, 4)).toBe(7);
    expect(tapStar(7, 4)).toBe(8);
    expect(tapStar(7, 2)).toBe(4);
  });

  it("VoiceOver steps in half stars, between none and five", () => {
    expect(stepStars(null, 1)).toBe(1);
    expect(stepStars(1, -1)).toBeNull();
    expect(stepStars(null, -1)).toBeNull();
    expect(stepStars(10, 1)).toBe(10);
    expect(stepStars(7, 1)).toBe(8);
  });

  it("needs stars, a word or a note", () => {
    expect(tastingInput(tastingFormOf(null))).toEqual({ ok: false, empty: true });
    expect(tastingInput({ score: null, words: [], note: "  " })).toEqual({
      ok: false,
      empty: true,
    });
    expect(tastingInput({ score: 7, words: [], note: "" })).toEqual({
      ok: true,
      tasting: { score: 7, descriptors: [], note: null },
    });
    expect(tastingInput({ score: null, words: ["fruity"], note: "" })).toMatchObject({ ok: true });
  });

  it("refuses a note that is too long", () => {
    const long = tastingInput({ score: 7, words: [], note: "x".repeat(MAX_NOTE_LENGTH + 1) });
    expect(long).toMatchObject({ ok: false, empty: false });
  });

  it("starts from the person's own note when there is one", () => {
    expect(tastingFormOf({ score: 8, descriptors: ["bold"], note: "Great" })).toEqual({
      score: 8,
      words: ["bold"],
      note: "Great",
    });
  });
});
