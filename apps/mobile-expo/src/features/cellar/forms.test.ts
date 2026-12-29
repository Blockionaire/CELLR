import { latestVintage, MAX_NOTE_LENGTH, RED_GRAPES, TOO_MANY_GRAPES } from "@cellr/domain";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { detail } from "./fixtures";
import {
  correctedYear,
  grapesToTell,
  scoreAtX,
  SentScore,
  slideEnd,
  STAR_GAP,
  starAtX,
  starFeel,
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

  it("grapes: only another list is sent, under the names they are kept by, and none from an older server", () => {
    const syrah = { ...wine, grapes: ["Syrah"] };
    const form = wineFormOf(syrah);
    expect(form.grapes).toBe("Syrah");
    expect(winePatch(syrah, { ...form, grapes: "shiraz" })).toEqual({ ok: true, patch: null });
    expect(winePatch(syrah, { ...form, grapes: "Shiraz, Grenache Noir, Onbekend" })).toEqual({
      ok: true,
      patch: { grapes: ["Syrah", "Grenache"] },
    });
    expect(winePatch(syrah, { ...form, grapes: " " })).toEqual({
      ok: true,
      patch: { grapes: [], grapesRemoved: ["Syrah"] },
    });
    // in the place of another, a grape we do not know takes nothing off the wine
    expect(winePatch(syrah, { ...form, grapes: "Onbekend" })).toEqual({ ok: true, patch: null });
    // an edit of something else says nothing about the grapes
    expect(winePatch(syrah, { ...form, name: "Renamed" })).toEqual({
      ok: true,
      patch: { name: "Renamed" },
    });
    expect(wineFormOf(wine).grapes).toBeNull();
  });

  it("one grape too many is refused in words; a wine that has more already is left alone", () => {
    const twenty = RED_GRAPES.slice(0, 20);
    const full = { ...wine, grapes: [...twenty] };
    const typed = { ...wineFormOf(full), grapes: ["Zweigelt", ...twenty].join(", ") };
    expect(winePatch(full, typed)).toEqual({ ok: false, message: TOO_MANY_GRAPES });
    const over = { ...wine, grapes: [...twenty, "Zweigelt"] };
    expect(winePatch(over, { ...wineFormOf(over), name: "Renamed" })).toEqual({
      ok: true,
      patch: { name: "Renamed" },
    });
  });

  it("compares with the wine as the form opened: another member's grape is not taken off", () => {
    const opened = { ...wine, grapes: ["Syrah"] };
    const form = wineFormOf(opened);
    // meanwhile somebody added Merlot; this person changes the region, or adds a grape
    expect(winePatch(opened, { ...form, region: "Médoc" })).toEqual({
      ok: true,
      patch: { region: "Médoc" },
    });
    expect(winePatch(opened, { ...form, grapes: "Syrah, Malbec" })).toEqual({
      ok: true,
      patch: { grapes: ["Syrah", "Malbec"] },
    });
    const sheet = readFileSync(join(__dirname, "edit-sheet.tsx"), "utf8");
    expect(sheet).toContain("const [wine] = useState<WineDetail>(detail.wine);");
    expect(sheet).toContain("const checked = winePatch(wine, form);");
  });

  it("a grape that cannot be saved is told before the rest is, also while the field has the keyboard", () => {
    const opened = { ...wine, grapes: ["Syrah", "Nieuwe Druif"] };
    const form = wineFormOf(opened);
    expect(grapesToTell(opened, form)).toBe(false);
    expect(grapesToTell(opened, { ...form, grapes: "Onbekend" })).toBe(true);
    expect(grapesToTell(wine, wineFormOf(wine))).toBe(false);
    const sheet = readFileSync(join(__dirname, "edit-sheet.tsx"), "utf8");
    expect(sheet).toMatch(/toldGrapes !== form\.grapes && grapesToTell\(wine, form\)/);
    expect(sheet).toContain("told={toldGrapes === form.grapes}");
  });

  it("sends another producer with the one the person saw, and has no field for it until the server can", () => {
    expect(wineFormOf(wine).producer).toBeNull();
    const own = { ...wine, producerEditable: true };
    const form = wineFormOf(own);
    expect(form.producer).toBe(wine.producer);
    expect(winePatch(own, { ...form, producer: ` ${wine.producer} ` })).toEqual({
      ok: true,
      patch: null,
    });
    expect(winePatch(own, { ...form, producer: "Maison Beta" })).toEqual({
      ok: true,
      patch: { producer: "Maison Beta", producerWas: wine.producer },
    });
    expect(winePatch(own, { ...form, producer: " " }).ok).toBe(false);
  });

  it("refuses what the domain's schema refuses, with its sentence", () => {
    const result = winePatch(wine, { ...wineFormOf(wine), name: "   " });
    expect(result.ok).toBe(false);
  });
});

describe("The vintage of one bottle", () => {
  it("is a year that is there already, or non-vintage", () => {
    const last = latestVintage();
    expect(correctedYear("2019", false)).toBe(2019);
    expect(correctedYear(String(last), false)).toBe(last);
    expect(correctedYear("", true)).toBeNull();
    for (const text of ["", "19", String(last + 1), "1799", "20199", "2O19"])
      expect(correctedYear(text, false), text).toBeUndefined();
  });

  it("does not judge the year a bottle has already", () => {
    const next = latestVintage() + 1;
    expect(correctedYear(String(next), false, next)).toBe(next);
    expect(correctedYear(String(next + 1), false, next)).toBeUndefined();
  });
});

describe("How was it?", () => {
  it("tapping a star gives that many; tapping the full star again takes half off", () => {
    expect(tapStar(null, 4)).toBe(8);
    expect(tapStar(8, 4)).toBe(7);
    expect(tapStar(7, 4)).toBe(8);
    expect(tapStar(7, 2)).toBe(4);
    // never below one star: the first star tapped again stays one star
    expect(tapStar(2, 1)).toBe(2);
    expect(tapStar(null, 1)).toBe(2);
  });

  it("VoiceOver's swipes step in half stars, from one star to five", () => {
    expect(stepStars(null, 1)).toBe(2);
    expect(stepStars(2, -1)).toBeNull();
    expect(stepStars(null, -1)).toBeNull();
    expect(stepStars(10, 1)).toBe(10);
    expect(stepStars(7, 1)).toBe(8);
    expect(stepStars(8, -1)).toBe(7);
    // a rating between two halves goes to the next half: 4.2 up is 4.5, down is 4.0
    expect(stepStars(8.4, 1)).toBe(9);
    expect(stepStars(8.4, -1)).toBe(8);
    // an older half-star rating steps up to one star, down to none
    expect(stepStars(1, 1)).toBe(2);
    expect(stepStars(1, -1)).toBeNull();
    // from none to 4.5 stars in eight swipes, not 36
    let score: number | null = null;
    for (let i = 0; i < 8; i++) score = stepStars(score, 1);
    expect(score).toBe(9);
  });

  it("the − and + buttons and VoiceOver step in tenths, from one star to five", () => {
    expect(stepStars(null, 1, "tenth")).toBe(2);
    expect(stepStars(null, -1, "tenth")).toBeNull();
    expect(stepStars(8, 1, "tenth")).toBe(8.2);
    expect(stepStars(8.4, -1, "tenth")).toBe(8.2);
    expect(stepStars(9.8, 1, "tenth")).toBe(10);
    expect(stepStars(10, 1, "tenth")).toBe(10);
    expect(stepStars(2, -1, "tenth")).toBeNull();
    // an older half-star rating steps up to one star
    expect(stepStars(1, 1, "tenth")).toBe(2);
    // never floating-point noise: every step lands on a tenth of a star
    let score: number | null = null;
    for (let i = 0; i < 45; i++) {
      score = stepStars(score, 1, "tenth");
      expect(Math.abs(score! * 5 - Math.round(score! * 5))).toBeLessThan(1e-9);
    }
    expect(score).toBe(10);
  });

  it("sliding across the stars gives tenths, gaps included, from one star to five", () => {
    const size = 40;
    const unit = size + STAR_GAP;
    expect(scoreAtX(-20, size)).toBe(2);
    expect(scoreAtX(0, size)).toBe(2);
    expect(scoreAtX(unit * 3 + size * 0.2, size)).toBe(6.4);
    expect(scoreAtX(unit * 4 - 1, size)).toBe(8); // in the gap after the fourth star: four whole stars
    expect(scoreAtX(unit * 4 + size, size)).toBe(10);
    expect(scoreAtX(1000, size)).toBe(10);
    for (let x = 0; x <= 5 * unit; x += 0.7) {
      const s = scoreAtX(x, size);
      expect(s).toBeGreaterThanOrEqual(2);
      expect(s).toBeLessThanOrEqual(10);
      expect(Math.abs(s * 5 - Math.round(s * 5))).toBeLessThan(1e-9);
    }
  });

  it("a tap lands on one star", () => {
    expect(starAtX(-5, 40)).toBe(1);
    expect(starAtX(10, 40)).toBe(1);
    expect(starAtX(46 * 2 + 3, 40)).toBe(3);
    expect(starAtX(1000, 40)).toBe(5);
  });

  it("a slide that something else takes over goes back to what it was", () => {
    expect(slideEnd(8, 6.4, false)).toBe(6.4);
    expect(slideEnd(8, 6.4, true)).toBe(8);
    expect(slideEnd(null, 4, true)).toBeNull();
  });

  it("an older render does not overwrite the score just sent", () => {
    const sent = new SentScore(8);
    expect(sent.send(8)).toBe(false);
    expect(sent.send(8.2)).toBe(true);
    expect(sent.send(8.4)).toBe(true);
    sent.rendered(8.2); // the render of the first move comes in late
    expect(sent.shown).toBe(8.4);
    sent.rendered(8.4);
    sent.rendered(6); // after that a change from outside counts again
    expect(sent.shown).toBe(6);
  });

  it("the phone ticks on each tenth and taps firmly on a whole star", () => {
    expect(starFeel(8, 8)).toBe("none");
    expect(starFeel(8, null)).toBe("none");
    expect(starFeel(8, 8.2)).toBe("tick");
    expect(starFeel(7.8, 8)).toBe("whole");
    expect(starFeel(null, 2)).toBe("whole");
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
