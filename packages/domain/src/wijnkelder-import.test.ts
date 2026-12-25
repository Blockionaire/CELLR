import { describe, expect, it } from "vitest";
import { ScoreSchema, starsOf } from "./tasting";
import { bottlesPresent, bottlesTotal, cellarBottles, plannedBottles } from "./import-overlap";
import {
  detectScoreScale,
  ImportRequestSchema,
  MAX_SLIM_BACKUP_BYTES,
  parseWijnkelderBackup,
  planWijnkelderImport,
  backupOverLimit,
  planOverLimit,
  slimBackupTooBig,
  slimWijnkelderBackup,
  toScore,
  wijnkelderFileText,
  utf8Bytes,
  withoutExtras,
  type WijnkelderBackup,
} from "./wijnkelder-import";

const fles = (over: Record<string, unknown> = {}) => ({
  id: "f1",
  naam: "Pavillon Rouge",
  producent: "Château Margaux",
  land: "Frankrijk",
  regio: "Bordeaux",
  appellatie: "Margaux",
  kleur: "rood",
  jaargang: 2015,
  aantal: 3,
  formaat: "fles",
  aankoopPrijs: 24.5,
  aankoopDatum: "2020-05-17",
  leverancier: "Wijnhandel Smit",
  locatie: { kelder: "Kelder", rek: "1", rij: 2, vak: 3 },
  favoriet: true,
  notitie: "Cadeau",
  ...over,
});

const backup = (over: Partial<WijnkelderBackup> = {}): WijnkelderBackup => ({
  app: "wijnkelder",
  versie: 1,
  flessen: [fles()],
  notities: [],
  historie: [],
  ...over,
});

describe("reading the file", () => {
  it("accepts a Wijnkelder backup and refuses anything else, plainly", () => {
    expect(parseWijnkelderBackup(JSON.stringify(backup())).ok).toBe(true);
    expect(parseWijnkelderBackup("not json at all")).toEqual({ ok: false, error: "not-json" });
    expect(parseWijnkelderBackup(JSON.stringify({ app: "goals", flessen: [] }))).toEqual({
      ok: false,
      error: "not-wijnkelder",
    });
    // An empty cellar is a valid backup too.
    expect(parseWijnkelderBackup(JSON.stringify({ app: "wijnkelder" })).ok).toBe(true);
  });
});

describe("scores", () => {
  it("are read on the scale the old app was used with", () => {
    expect(detectScoreScale([4, 4.5, 3])).toBe(5);
    expect(detectScoreScale([8, 9, 7.5])).toBe(10);
    expect(detectScoreScale([88, 91, 85])).toBe(100);
    expect(detectScoreScale([0, null as never])).toBeNull();
  });
  it("the old app's own five stars, kept out of 100, are the same stars here", () => {
    const stars = [20, 40, 60, 80, 100];
    expect(stars.map((s) => detectScoreScale([s]))).toEqual([100, 100, 100, 100, 100]);
    expect(stars.map((s) => starsOf(toScore(s, 100)!))).toEqual([1, 2, 3, 4, 5]);
  });
  it("keep a tenth of a star, on every scale", () => {
    expect(toScore(84, 100)).toBe(8.4); // 4.2 stars, not 4
    expect(toScore(8.4, 10)).toBe(8.4);
    expect(toScore(4.2, 5)).toBe(8.4);
    expect(toScore(87, 100)).toBe(8.8); // 4.35 stars: up, to 4.4
    expect(toScore(1, 100)).toBe(1); // never under what a rating here can be
    // whatever is in a file, the result is a rating that could have been given here
    for (const scale of [5, 10, 100] as const)
      for (let n = 1; n <= 200; n += 1) {
        const score = toScore((scale * n) / 200, scale);
        expect(ScoreSchema.parse(score), `${n / 2}% of ${scale}`).toBe(score);
      }
  });
  it("become scores of 1 to 10, two to a star", () => {
    expect(toScore(4.5, 5)).toBe(9);
    expect(toScore(7, 10)).toBe(7);
    expect(toScore(0, 10)).toBeNull();
    expect(toScore(null, 10)).toBeNull();
    expect(toScore(5, null)).toBeNull();
    expect(toScore(500, 100)).toBe(10); // never above five stars
  });
});

describe("planning the move", () => {
  it("turns a count into that many bottles, in the spots they were in", () => {
    const plan = planWijnkelderImport(backup());
    expect(plan.wines).toHaveLength(1);
    expect(plan.wines[0]).toMatchObject({
      producer: "Château Margaux",
      name: "Pavillon Rouge",
      type: "red",
      countryCode: "FR",
      region: "Bordeaux",
      appellation: "Margaux",
      favorite: true,
    });
    const cellar = plan.bottles.filter((b) => b.status === "in_cellar");
    expect(cellar).toHaveLength(3);
    expect(cellar[0]).toMatchObject({
      year: 2015,
      formatMl: 750,
      priceCents: 2450,
      purchasedAt: "2020-05-17",
      purchasedFrom: "Wijnhandel Smit",
      notes: "Cadeau",
      row: 2,
      col: 3,
    });
    // The other two take the next free spots in the same rack: nothing is lost.
    expect(cellar.every((b) => b.unitKey !== null)).toBe(true);
    expect(new Set(cellar.map((b) => `${b.row}:${b.col}`)).size).toBe(3);
    expect(plan.units).toEqual(
      [{ key: "|1", label: "Kelder", kind: "rack", rows: 2, cols: 3 }].map((u) => ({
        ...u,
        key: "Kelder|1",
        label: "Rack 1",
      })),
    );
  });

  it("keeps wines apart by vintage but together by wine", () => {
    const plan = planWijnkelderImport(
      backup({
        flessen: [
          fles({ id: "a", jaargang: 2015, aantal: 1 }),
          fles({ id: "b", jaargang: 2016, aantal: 1, locatie: {} }),
        ],
      }),
    );
    expect(plan.wines).toHaveLength(1);
    expect(plan.bottles.map((b) => b.year).sort()).toEqual([2015, 2016]);
  });

  it("understands the old words: colours, countries, sizes, prices with commas", () => {
    const plan = planWijnkelderImport(
      backup({
        flessen: [
          fles({
            kleur: "mousserend",
            land: "Verenigd Koninkrijk",
            formaat: "magnum",
            aankoopPrijs: "42,50",
            aantal: 1,
          }),
          fles({
            id: "x",
            naam: "Other",
            kleur: "zoet",
            land: "Hongarije",
            aantal: 1,
            locatie: {},
          }),
        ],
      }),
    );
    const [a, b] = plan.wines;
    expect(a).toMatchObject({ type: "sparkling", countryCode: "GB" });
    expect(b).toMatchObject({ type: "dessert", countryCode: "HU" });
    expect(plan.bottles[0]).toMatchObject({ formatMl: 1500, priceCents: 4250 });
  });

  it("says what it could not understand, instead of guessing in silence", () => {
    const plan = planWijnkelderImport(
      backup({
        flessen: [
          fles({
            land: "Atlantis",
            jaargang: 1066,
            kleur: "paars",
            aankoopDatum: "gisteren",
            aantal: 1,
          }),
          fles({ id: "n", naam: "", aantal: 1 }),
        ],
      }),
    );
    const codes = plan.report.warnings.map((w) => w.code);
    expect(codes).toEqual(
      expect.arrayContaining(["country-unknown", "year-invalid", "type-unknown", "date-invalid"]),
    );
    expect(plan.report.skipped).toEqual([
      { what: "bottle", reason: "no-name", example: "(no name)" },
    ]);
    // The bottle itself is still imported, as non-vintage.
    expect(plan.bottles[0]).toMatchObject({ year: null });
  });

  it("caps an absurd count, and says so", () => {
    const plan = planWijnkelderImport(backup({ flessen: [fles({ aantal: 5000, locatie: {} })] }));
    expect(plan.bottles).toHaveLength(200);
    expect(plan.report.warnings.find((w) => w.code === "quantity-capped")).toBeTruthy();
  });

  it("when a spot is already taken, the bottle takes the next free one and it is reported", () => {
    const plan = planWijnkelderImport(
      backup({
        flessen: [fles({ id: "a", aantal: 1 }), fles({ id: "b", naam: "Twin", aantal: 1 })],
      }),
    );
    expect(plan.report.warnings.find((w) => w.code === "spot-taken")).toBeTruthy();
    expect(plan.report.counts.unplaced).toBe(0);
  });

  it("opened bottles come from the history, and their tasting notes attach to them", () => {
    const plan = planWijnkelderImport(
      backup({
        flessen: [fles({ aantal: 1 })],
        historie: [
          { type: "toegevoegd", flesId: "f1", aantal: 3 },
          { type: "gedronken", flesId: "f1", aantal: 2, datum: "2026-03-01" },
          {
            type: "gedronken",
            flesId: "gone",
            aantal: 1,
            datum: "2025-12-24",
            momentopname: {
              naam: "Old Friend",
              producent: "Domaine X",
              kleur: "wit",
              land: "Frankrijk",
              jaargang: 2010,
            },
          },
        ],
        notities: [
          {
            flesId: "f1",
            datum: "2026-03-01",
            score: 4.5,
            tekst: "Prachtig",
            geur: "cassis",
            smaak: "zijdezacht",
          },
          { flesId: "gone", datum: "2025-12-24", score: 4, tekst: "" },
          { flesId: "nobody", datum: "2025-01-01", score: 3, tekst: "?" },
        ],
      }),
    );
    expect(plan.report.counts).toMatchObject({ bottlesInCellar: 1, bottlesOpened: 3, wines: 2 });
    const opened = plan.bottles.filter((b) => b.status === "opened");
    expect(opened.map((b) => b.openedAt)).toEqual([
      "2026-03-01T12:00:00.000Z",
      "2026-03-01T12:00:00.000Z",
      "2025-12-24T12:00:00.000Z",
    ]);
    // Scores were on a 5-star scale: 4.5 → 9, 4 → 8.
    expect(plan.tastings).toHaveLength(2);
    const [first, second] = plan.tastings;
    expect(first).toMatchObject({
      score: 9,
      bottleKey: opened[0]!.key,
      note: "Prachtig\nNose: cassis\nPalate: zijdezacht",
    });
    expect(second).toMatchObject({ score: 8, bottleKey: opened[2]!.key, note: null });
    // A note about a bottle nobody knows is reported, not invented.
    expect(
      plan.report.skipped.some((s) => s.what === "note" && s.reason === "unknown-bottle"),
    ).toBe(true);
  });

  it("a score put straight on a bottle becomes a rating too", () => {
    const plan = planWijnkelderImport(
      backup({ flessen: [fles({ score: 88, aantal: 1, aangemaakt: Date.UTC(2024, 0, 5) })] }),
    );
    expect(plan.report.scoreScale).toBe(100);
    expect(plan.tastings).toEqual([
      expect.objectContaining({
        score: 8.8,
        bottleKey: null,
        note: null,
        tastedAt: "2024-01-05T12:00:00.000Z",
      }),
    ]);
  });

  it("builds a rack per rack, labelled so they can be told apart", () => {
    const plan = planWijnkelderImport(
      backup({
        flessen: [
          fles({ id: "a", aantal: 1, locatie: { kelder: "Kelder", rek: "1", rij: 4, vak: 8 } }),
          fles({
            id: "b",
            naam: "B",
            aantal: 1,
            locatie: { kelder: "Kelder", rek: "2", rij: 1, vak: 1 },
          }),
          fles({
            id: "c",
            naam: "C",
            aantal: 1,
            locatie: { kelder: "Garage", rek: "", rij: 2, vak: 2 },
          }),
        ],
      }),
    );
    expect(plan.units.map((u) => [u.label, u.rows, u.cols])).toEqual([
      ["Garage", 2, 2],
      ["Kelder · Rack 1", 4, 8],
      ["Kelder · Rack 2", 1, 1],
    ]);
  });

  it("knows an empty backup", () => {
    const plan = planWijnkelderImport({
      app: "wijnkelder",
      flessen: [],
      notities: [],
      historie: [],
    });
    expect(plan.report.counts).toEqual({
      wines: 0,
      bottlesInCellar: 0,
      bottlesOpened: 0,
      units: 0,
      tastings: 0,
      favorites: 0,
      unplaced: 0,
      wishes: 0,
      values: 0,
    });
  });
});

const wens = (over: Record<string, unknown> = {}) => ({
  ...{ id: "w1", naam: "Barolo Bedacht", producent: "Cantina Finta", land: "Italië" },
  ...{ kleur: "rood", jaargang: 2018, prijs: 45, winkel: "Wijnhandel Smit", notitie: "Tip" },
  ...over,
});
const warned = (plan: ReturnType<typeof planWijnkelderImport>, code: string) =>
  plan.report.warnings.find((w) => w.code === code);

describe("the wishlist", () => {
  it("comes over with its vintage, notes, shop and price, and is no wine in the cellar", () => {
    const plan = planWijnkelderImport(backup({ wenslijst: [wens(), wens({ jaargang: null })] }));
    expect(plan.wishes.map(({ year, note, maxPriceCents }) => [year, note, maxPriceCents])).toEqual(
      [
        [2018, "Tip\nWhere to buy: Wijnhandel Smit", 4500],
        [null, "Tip\nWhere to buy: Wijnhandel Smit", 4500],
      ],
    );
    expect(plan.wines).toHaveLength(2);
    expect(plan.report.counts).toMatchObject({ wines: 1, wishes: 2, bottlesInCellar: 3 });
  });

  it("the same wine twice is one wish, with what both said", () => {
    const plan = planWijnkelderImport(
      backup({
        wenslijst: [
          wens({ prijs: null, winkel: "" }),
          wens({ naam: "BAROLO bedacht", notitie: "Van Kees", winkel: "", prijs: 30 }),
          wens({ prijs: 99, winkel: "" }),
        ],
      }),
    );
    expect(plan.wishes).toMatchObject([{ note: "Tip\nVan Kees", maxPriceCents: 3000 }]);
  });

  it("a wish without a name is left out and said; no price is no price", () => {
    const plan = planWijnkelderImport(
      backup({ wenslijst: [wens({ naam: "" }), wens({ prijs: 0, winkel: "", notitie: "" })] }),
    );
    expect(plan.wishes).toMatchObject([{ note: null, maxPriceCents: null }]);
    expect(plan.report.skipped).toEqual([
      { what: "wish", reason: "no-name", example: "Cantina Finta" },
    ]);
  });
});

describe("what a bottle is worth to you", () => {
  const own = (over: object) => fles({ notitie: "", locatie: {}, aantal: 1, ...over });
  const of = (...flessen: Array<Record<string, unknown>>) =>
    planWijnkelderImport(backup({ flessen }), { currency: "EUR" });
  const notes = (plan: ReturnType<typeof of>) => plan.bottles.map((b) => b.notes);

  it("becomes the own value of its vintage when every bottle of it had that value", () => {
    const plan = of(
      own({ id: "a", huidigeWaarde: "80,50" }),
      own({ id: "b", huidigeWaarde: 80.5, aantal: 2, locatie: { kelder: "Garage", rek: "2" } }),
      own({ id: "c", jaargang: 2016, huidigeWaarde: 0 }), // the old app counts 0 as none
      own({ id: "d", jaargang: 2017, aantal: 0, huidigeWaarde: 60 }), // no bottle to be worth it
    );
    expect(plan.values).toMatchObject([{ year: 2015, cents: 8050 }]);
    expect(plan.report.counts.values).toBe(1);
    expect(notes(plan).join()).not.toContain("My value");
    expect(warned(plan, "value-differs")).toBeUndefined();
  });

  it("never lands on bottles that had none: six without one and a magnum of 200", () => {
    const plan = of(
      own({ id: "a", aantal: 6 }),
      own({ id: "b", formaat: "magnum", huidigeWaarde: 200 }),
    );
    expect(plan.values).toEqual([]);
    expect(notes(plan)).toEqual([...Array.from({ length: 6 }, () => null), "My value: EUR 200.00"]);
    expect(warned(plan, "value-differs")).toEqual({
      ...{ code: "value-differs", count: 1, example: "Pavillon Rouge 2015" },
    });
  });

  it("two values in one vintage stay with their own bottles; another vintage is not touched", () => {
    const plan = of(
      own({ id: "a", huidigeWaarde: 80 }),
      own({ id: "b", huidigeWaarde: 70, notitie: "Van opa" }),
      own({ id: "c", jaargang: 2016, huidigeWaarde: 50 }),
    );
    expect(plan.values).toMatchObject([{ year: 2016, cents: 5000 }]);
    expect(notes(plan)).toEqual(["My value: EUR 80.00", "Van opa\nMy value: EUR 70.00", null]);
  });
});

describe("what CELLR has no field for", () => {
  const own = { druiven: ["Merlot", "Cabernet Franc"], drinkVanaf: 2025, drinkTot: 2032 };

  it("becomes a readable line in the bottle's note, in the person's language", () => {
    const of = (language?: "nl") =>
      planWijnkelderImport(backup({ flessen: [fles({ ...own, aantal: 1 })] }), { language });
    expect(of().bottles[0]!.notes).toBe(
      "Cadeau\nGrapes: Merlot, Cabernet Franc\nMy drinking window: 2025–2032",
    );
    expect(of("nl").bottles[0]!.notes).toBe(
      "Cadeau\nDruiven: Merlot, Cabernet Franc\nMijn drinkvenster: 2025–2032",
    );
  });

  it("half a drinking window is said as half of one", () => {
    const window = (over: object) =>
      planWijnkelderImport(backup({ flessen: [fles({ notitie: "", ...over })] })).bottles[0]!.notes;
    expect(window({ drinkVanaf: 2025 })).toBe("My drinking window: from 2025");
    expect(window({ drinkTot: "2032" })).toBe("My drinking window: until 2032");
    expect(window({})).toBeNull();
  });

  it("an opened bottle says the occasion", () => {
    const plan = planWijnkelderImport(
      backup({
        historie: [
          {
            ...{ type: "gedronken", flesId: "f1", aantal: 1, datum: "2026-03-01" },
            ...{ gelegenheid: "Verjaardag", momentopname: { naam: "X", druiven: ["Merlot"] } },
          },
        ],
      }),
    );
    expect(plan.bottles.at(-1)).toMatchObject({
      status: "opened",
      notes: "Occasion: Verjaardag\nGrapes: Merlot",
    });
  });

  it("a tasting says whether they would buy it again, when they said so", () => {
    const note = (over: object, language?: "nl") =>
      planWijnkelderImport(backup({ notities: [{ flesId: "f1", datum: "2026-01-02", ...over }] }), {
        language,
      }).tastings.map((t) => t.note);
    expect(note({ tekst: "Lekker", opnieuw: true })).toEqual(["Lekker\nBuy again: yes"]);
    expect(note({ tekst: "", opnieuw: false }, "nl")).toEqual(["Opnieuw kopen: nee"]);
    expect(note({ tekst: "Lekker", opnieuw: null })).toEqual(["Lekker"]);
  });

  it("stars and words of an opened bottle come once, also when their note was thrown away", () => {
    const drunk = {
      ...{ type: "gedronken", flesId: "f1", aantal: 1, datum: "2026-03-01" },
      ...{ score: 80, tekst: "Mooi" },
    };
    const note = { flesId: "f1", datum: "2026-03-01", score: 80, tekst: "Mooi" };
    const of = (notities: object[], entry: object = drunk) =>
      planWijnkelderImport(backup({ historie: [entry], notities } as never)).tastings;
    const once = [
      { bottleKey: "b4", score: 8, note: "Mooi", tastedAt: "2026-03-01T12:00:00.000Z" },
    ];
    expect(of([note])).toMatchObject(once);
    expect(of([])).toMatchObject(once);
    expect(of([note])).toHaveLength(1);
    // thrown away and written again, better: only what they say now
    expect(of([{ ...note, score: 60, tekst: "Toch niet" }])).toMatchObject([
      { bottleKey: "b4", score: 6, note: "Toch niet" },
    ]);
    expect(of([{ ...note, score: 60, tekst: "Toch niet" }])).toHaveLength(1);
    // another day's note is about another glass
    expect(of([{ ...note, datum: "2026-04-01" }])).toHaveLength(2);
    // an app from before this sends the history without its words
    const older = Object.fromEntries(Object.entries(drunk).filter(([key]) => key !== "tekst"));
    expect(of([note], older)).toHaveLength(1);
    // the old app's own sentence about bottles that came in or went is nobody's note
    expect(of([], { ...drunk, type: "toegevoegd", score: null })).toEqual([]);
  });

  it("one note stands for one opening: of two on a day, the one whose note was thrown away keeps its stars", () => {
    const at = { flesId: "f1", datum: "2026-03-01" };
    const first = { ...at, score: 80, tekst: "Mooi" };
    const second = { ...at, score: 60, tekst: "Kurk" };
    const drunk = (note: object) => ({ type: "gedronken", aantal: 1, ...note });
    const of = (historie: object[], notities: object[]) =>
      planWijnkelderImport(backup({ historie, notities } as never)).tastings;
    const two = [drunk(first), drunk(second)];
    const says = (notities: object[], historie = two) =>
      of(historie, notities)
        .map((t) => `${t.score} ${t.note}`)
        .sort();
    const both = ["6 Kurk", "8 Mooi"];
    expect(says([first, second])).toEqual(both);
    expect(says([first])).toEqual(both);
    expect(says([second])).toEqual(both);
    expect(says([])).toEqual(both);
    // each on a bottle of its own
    expect(new Set(of(two, [second]).map((t) => t.bottleKey))).toEqual(new Set(["b4", "b5"]));
    // one written again: it takes the place of the one that is gone, not of the one that is still there
    expect(says([second, { ...at, score: 90, tekst: "Top" }])).toEqual(["6 Kurk", "9 Top"]);
    // an app from before kept no words in the history: the stars say which is which
    const wordless = two.map((h) => ({ ...h, tekst: undefined }));
    expect(says([second], wordless)).toEqual(["6 Kurk", "8 null"]);
  });

  it("records without a bottle's id or a readable day never stand for each other", () => {
    const count = (record: object) =>
      planWijnkelderImport(
        backup({
          historie: [{ type: "gedronken", aantal: 1, score: 80, tekst: "Mooi", ...record }],
          notities: [{ score: 60, tekst: "Kurk", ...record }],
        } as never),
      ).tastings.length;
    const momentopname = { naam: "Losse fles", producent: "Domein" };
    expect(count({ flesId: "f1", datum: "2026-03-01" })).toBe(1);
    expect(count({ flesId: "f1", datum: "ooit" })).toBe(2);
    expect(count({ datum: "2026-03-01", momentopname })).toBe(2);
  });

  it("a note without a bottle's id is only of a bottle opened that day when it is the same wine and vintage", () => {
    const wine = (naam: string, jaargang = 2015) => ({ naam, producent: "Domein", jaargang });
    const plan = (opened: object, noted: object) => {
      const { bottles, tastings } = planWijnkelderImport(
        backup({
          flessen: [],
          historie: [{ type: "gedronken", aantal: 1, datum: "2026-03-01", momentopname: opened }],
          notities: [{ score: 80, tekst: "Mooi", datum: "2026-03-01", momentopname: noted }],
        } as never),
      );
      return [bottles.length, tastings.length, tastings[0]!.bottleKey === bottles[0]!.key];
    };
    expect(plan(wine("Rood"), wine("Rood"))).toEqual([1, 1, true]);
    // The database refuses a tasting on a bottle of another wine: both come over, each by itself.
    expect(plan(wine("Rood"), wine("Wit"))).toEqual([1, 1, false]);
    expect(plan(wine("Rood"), wine("Rood", 2016))).toEqual([1, 1, false]);
  });

  it("a moment or a day that does not exist counts as absent, and never stops the file", () => {
    const rated = (aangemaakt: unknown) =>
      planWijnkelderImport(backup({ flessen: [fles({ score: 80, aangemaakt })] })).tastings[0]!
        .tastedAt;
    expect(rated(Date.UTC(2024, 4, 6, 7))).toBe("2024-05-06T12:00:00.000Z");
    for (const absurd of [1e300, -1e300, 8.64e15, "1e99", "soon", {}, "2021-02-30"])
      expect(rated(absurd)).toBe(rated(undefined));
    for (const aankoopDatum of ["2021-02-30", "0000-05-01", "2021-13-01"])
      expect(
        planWijnkelderImport(backup({ flessen: [fles({ aankoopDatum })] })).bottles[0]!.purchasedAt,
      ).toBeNull();
  });

  it("a rack without an exact spot is named in the note; the old app's empty default is not", () => {
    const note = (locatie: object) =>
      planWijnkelderImport(backup({ flessen: [fles({ notitie: "", aantal: 1, locatie })] }))
        .bottles[0]!.notes;
    expect(note({ kelder: "Kelder", rek: "3", rij: null, vak: null })).toBe(
      "Kept in: Kelder, rack 3",
    );
    expect(note({ kelder: "Garage", rek: "Rek B", rij: 2, vak: null })).toBe(
      "Kept in: Garage, Rek B, row 2",
    );
    expect(note({ kelder: "Kelder", rek: "", rij: null, vak: null })).toBeNull();
    expect(note({ kelder: "Kelder", rek: "1", rij: 1, vak: 1 })).toBeNull(); // it has its spot
  });

  it("a bottle without an exact spot never takes one in a rack that others do have spots in", () => {
    const plan = planWijnkelderImport(
      backup({
        flessen: [
          fles({ id: "a", locatie: { kelder: "Kelder", rek: "1", rij: null, vak: null } }),
          fles({ id: "b", naam: "B", aantal: 1 }),
        ],
      }),
    );
    expect(plan.bottles.map((b) => [b.row, b.col])).toEqual([
      ...Array.from({ length: 3 }, () => [null, null]),
      [2, 3],
    ]);
    expect(plan.bottles[0]!.notes).toBe("Cadeau\nKept in: Kelder, rack 1");
    expect(plan.report.counts.unplaced).toBe(3);
    expect(plan.report.warnings).toEqual([]);
  });

  it("the person's own words come first: our lines take what room is left, or stay behind", () => {
    const grapes = Array.from({ length: 400 }, (_, i) => `Druif ${i}`);
    const of = (over: object) => {
      const plan = planWijnkelderImport(
        backup({ flessen: [fles({ ...own, aantal: 1, ...over })] }),
      );
      return { note: plan.bottles[0]!.notes!, said: warned(plan, "text-cut")?.count };
    };
    const story = "n".repeat(1900);
    const long = of({ notitie: story, druiven: grapes });
    expect(long.note.startsWith(`${story}\nGrapes: Druif 0, `)).toBe(true);
    expect(long.note.endsWith("…\nMy drinking window: 2025–2032")).toBe(true);
    expect(long.note).toHaveLength(2000);
    expect(long.said).toBe(1);
    expect(of({ notitie: "n".repeat(1990) })).toEqual({ note: "n".repeat(1990), said: 1 });
    expect(of({ notitie: "n".repeat(2000) })).toEqual({ note: "n".repeat(2000), said: 1 });
  });

  it("a long shop never pushes the words out of a wish, also when the wine is on the list twice", () => {
    const plan = planWijnkelderImport(
      backup({
        wenslijst: [
          wens({ notitie: "Van Kees", winkel: "w".repeat(900) }),
          wens({ notitie: "En van Anna", winkel: "Smit" }),
        ],
      }),
    );
    const { note } = plan.wishes[0]!;
    expect(note!.startsWith("Van Kees\nEn van Anna\nWhere to buy: www")).toBe(true);
    expect(note!.endsWith("…\nWhere to buy: Smit")).toBe(true);
    expect(note!.length).toBeLessThanOrEqual(500);
    expect(warned(plan, "text-cut")).toMatchObject({ count: 1 });
  });

  it("texts that are too long are cut and said", () => {
    const plan = planWijnkelderImport(
      backup({
        flessen: [fles({ ...own, notitie: "n".repeat(3000), leverancier: "s".repeat(121) })],
        wenslijst: [wens({ notitie: `${"w".repeat(499)}🍷`, winkel: "" })],
      }),
    );
    const [bottle] = plan.bottles;
    expect(bottle!.notes).toBe("n".repeat(2000));
    expect(bottle!.purchasedFrom).toHaveLength(120);
    expect(plan.wishes[0]!.note).toBe("w".repeat(499)); // never half an emoji
    expect(warned(plan, "text-cut")).toMatchObject({ count: 2, example: "Pavillon Rouge" });
  });
});

describe("the old app's own sizes", () => {
  it.each([
    ["piccolo", 200],
    ["halve", 375],
    ["liter", 1000],
    ["jeroboam", 3000],
    ["salmanazar", 9000],
    ["bag", 3000],
  ])("%s is %i ml", (formaat, ml) => {
    const plan = planWijnkelderImport(backup({ flessen: [fles({ formaat })] }));
    expect(plan.bottles[0]!.formatMl).toBe(ml);
    expect(plan.report.warnings).toEqual([]);
  });
});

describe("another currency than the household's", () => {
  const file = backup({
    instellingen: { valuta: "GBP" },
    flessen: [fles({ aantal: 1, huidigeWaarde: 40 })],
    wenslijst: [wens({ winkel: "" })],
  });

  it("prices keep their own currency, the rest goes in the notes: nothing is converted or renamed", () => {
    const plan = planWijnkelderImport(file, { currency: "EUR" });
    expect(plan.bottles[0]).toMatchObject({
      ...{ priceCents: 2450, currency: "GBP", notes: "Cadeau\nMy value: GBP 40.00" },
    });
    expect(plan.values).toEqual([]);
    expect(plan.wishes).toMatchObject([
      { note: "Tip\nGuide price: GBP 45.00", maxPriceCents: null },
    ]);
    expect(warned(plan, "currency-differs")).toMatchObject({ count: 3, example: "GBP" });
  });

  it("the same currency, or none known, says nothing", () => {
    for (const plan of [
      planWijnkelderImport(file, { currency: "GBP" }),
      planWijnkelderImport(file),
    ]) {
      expect(plan.bottles[0]).toMatchObject({ priceCents: 2450, currency: null });
      expect(plan.values).toHaveLength(1);
      expect(warned(plan, "currency-differs")).toBeUndefined();
    }
  });
});

describe("a file that does not say its currency", () => {
  const of = (instellingen?: Record<string, unknown>, over: object = { aankoopPrijs: 24.5 }) =>
    planWijnkelderImport(
      backup({
        flessen: [fles({ aantal: 1, ...over })],
        ...(instellingen ? { instellingen } : {}),
      }),
      { currency: "EUR" },
    );

  it("is read in the household's, and the review says so", () => {
    for (const settings of [undefined, {}, { valuta: "" }, { valuta: "€" }, { valuta: "euro" }]) {
      const plan = of(settings);
      expect(plan.bottles[0]).toMatchObject({ priceCents: 2450, currency: null });
      expect(warned(plan, "currency-unknown")).toEqual({
        ...{ code: "currency-unknown", count: 1, example: "EUR" },
      });
    }
  });

  it("nothing is said when it does, or when there is no amount", () => {
    for (const plan of [of({ valuta: "EUR" }), of(undefined, { aankoopPrijs: null })])
      expect(warned(plan, "currency-unknown")).toBeUndefined();
  });
});

describe("a server that cannot keep the extras yet", () => {
  it("leaves the wishlist and own values behind, and says so", () => {
    const plan = withoutExtras(
      planWijnkelderImport(backup({ flessen: [fles({ huidigeWaarde: 40 })], wenslijst: [wens()] })),
    );
    expect(plan).toMatchObject({ wishes: [], values: [], wines: [{ name: "Pavillon Rouge" }] });
    expect(plan.report.counts).toMatchObject({ wines: 1, wishes: 0, values: 0 });
    expect(plan.report.skipped).toEqual([
      { what: "wish", reason: "not-yet", example: "Barolo Bedacht" },
      { what: "value", reason: "not-yet", example: "Pavillon Rouge" },
    ]);
    const plain = planWijnkelderImport(backup());
    expect(withoutExtras(plain)).toBe(plain);
  });
});

describe("hidden characters in a file changed by hand", () => {
  // Written as codes, so that they can be seen here.
  const [NULL, HALF] = ["\u0000", "\ud83c"];
  const hide = (value: string) =>
    `${NULL}${value.slice(0, 2)}${NULL}${HALF}${value.slice(2)}${NULL}`;
  const file = (h: (value: string) => string) =>
    backup({
      flessen: [
        fles({
          ...{ id: h("f1"), naam: h("Reserva"), producent: h("Estate"), land: h("Spanje") },
          ...{ kleur: h("wit"), regio: h("Rioja"), appellatie: h("Rioja Alta"), aantal: 1 },
          ...{ leverancier: h("The shop"), notitie: h("For later 🍷"), druiven: [h("Viura")] },
          locatie: { kelder: h("Cellar"), rek: h("Rack A"), rij: 1, vak: 1 },
        }),
      ],
      historie: [
        {
          ...{ id: h("h1"), type: h("gedronken"), flesId: h("f1"), datum: "2024-05-01", score: 8 },
          ...{
            gelegenheid: h("A birthday"),
            tekst: h("Lovely"),
            momentopname: { naam: h("Reserva") },
          },
        },
      ],
      wenslijst: [wens({ naam: h("Wanted"), winkel: h("Another shop"), notitie: h("Soon") })],
    });
  const planOf = (h: (value: string) => string) =>
    planWijnkelderImport(file(h), { currency: "EUR", language: "en" });

  it("are taken out of every text, and the rest is brought over as if they were never there", () => {
    const plan = planOf(hide);
    expect(plan).toEqual(planOf((value) => value));
    expect(plan.wines[0]).toMatchObject({ name: "Reserva", producer: "Estate", type: "white" });
    expect([plan.bottles.length, plan.tastings.length, plan.wishes.length]).toEqual([2, 1, 1]);
    expect(JSON.stringify(plan)).not.toMatch(/\\u0000|\\ud83c/);
    expect(JSON.stringify(plan)).toContain("🍷"); // a whole one stays
  });

  it("a name of nothing else is no name", () => {
    const plan = planWijnkelderImport(backup({ flessen: [fles({ naam: `${NULL} ${HALF}` })] }));
    expect(plan.wines).toEqual([]);
  });
});

describe("texts longer than CELLR keeps", () => {
  const plan = planWijnkelderImport(
    backup({
      flessen: [
        fles({ notitie: `${"n".repeat(1999)}🍷 and more`, leverancier: "s".repeat(121) }),
        fles({
          id: "f2",
          locatie: {},
          naam: "w".repeat(200),
          producent: "p".repeat(130),
          regio: "r".repeat(130),
          appellatie: "a".repeat(170),
        }),
        fles({
          id: "f3",
          locatie: {},
          naam: "Fits",
          notitie: "n".repeat(2000),
          leverancier: "s".repeat(120),
        }),
      ],
      notities: [{ flesId: "f3", datum: "2021-01-01", tekst: "t".repeat(2500) }],
    }),
  );

  it("are cut to what fits, so that the rest still comes over", () => {
    expect(plan.bottles[0]).toMatchObject({
      notes: "n".repeat(1999), // never half an emoji
      purchasedFrom: "s".repeat(120),
    });
    expect(plan.wines[1]).toMatchObject({
      name: `${"w".repeat(152)} (wlnvx)`,
      producer: `${"p".repeat(112)} (xuonh)`,
      region: "r".repeat(120),
      appellation: "a".repeat(160),
    });
    expect(plan.bottles.at(-1)!.notes).toHaveLength(2000);
    expect(plan.tastings[0]!.note).toHaveLength(2000);
  });

  it("and the report says so, once per wine", () => {
    expect(plan.report.warnings).toEqual([
      { code: "text-cut", count: 3, example: `${"w".repeat(152)} (wlnvx)` },
    ]);
  });
});

describe("names that are the same once shortened", () => {
  const long = (end: string) => `${"w".repeat(170)} ${end}`;
  const file = backup({
    flessen: [
      fles({ id: "a", naam: long("Noord"), aantal: 2, locatie: {} }),
      fles({ id: "b", naam: long("Zuid"), aantal: 1, locatie: {} }),
      fles({ id: "c", naam: long("NOORD"), aantal: 1, locatie: {} }),
      fles({ id: "d", naam: "Rood", producent: `${"p".repeat(130)} Een`, locatie: {}, aantal: 1 }),
      fles({ id: "e", naam: "Rood", producent: `${"p".repeat(130)} Twee`, locatie: {}, aantal: 1 }),
    ],
    historie: [
      {
        ...{ type: "gedronken", flesId: "gone", aantal: 1, datum: "2021-01-01" },
        momentopname: fles({ naam: long("Zuid") }),
      },
    ],
  });
  const plan = planWijnkelderImport(file);

  it("stay different wines and producers, each within what fits, and the review says they were shortened", () => {
    expect(plan.wines.map((w) => [w.producer, w.name])).toEqual([
      ["Château Margaux", `${"w".repeat(152)} (gvexp)`],
      ["Château Margaux", `${"w".repeat(152)} (2kmy9)`],
      [`${"p".repeat(112)} (v4xl1)`, "Rood"],
      [`${"p".repeat(112)} (xqhk8)`, "Rood"],
    ]);
    const north = plan.wines[0]!.key;
    expect(plan.bottles.map((b) => b.wineKey === north)).toEqual([
      ...[true, true, false, true, false, false, false],
    ]);
    expect(plan.bottles.at(-1)).toMatchObject({ status: "opened", wineKey: plan.wines[1]!.key });
    expect(plan.report.warnings.map((w) => w.code)).toEqual(["text-cut"]);
  });

  it("one name in two spellings is still one wine; a name that is just another's first part is not", () => {
    const names = planWijnkelderImport(
      backup({ flessen: [fles(), fles({ id: "b", naam: "PAVILLON rouge" })] }),
    ).wines.map((w) => w.name);
    expect(names).toEqual(["Pavillon Rouge"]);
    const both = planWijnkelderImport(
      backup({
        flessen: [fles({ naam: long("Noord") }), fles({ id: "b", naam: "w".repeat(160) })],
      }),
    );
    expect(both.wines).toHaveLength(2);
    expect(both.wines[1]!.name).toBe("w".repeat(160)); // it fits, so it is left alone
  });

  it("get the same name in every file: in another order, or with fewer wines in it", () => {
    const names = (flessen: Array<Record<string, unknown>>) =>
      new Set(
        planWijnkelderImport(backup({ flessen })).wines.map((w) => `${w.producer}|${w.name}`),
      );
    expect(names([...file.flessen].reverse())).toEqual(names(file.flessen));
    const south = plan.wines[1]!;
    expect(names([file.flessen[1]!])).toEqual(new Set([`${south.producer}|${south.name}`]));
  });

  it("are found again in the cellar they came into, each as itself", () => {
    const planned = plannedBottles(file);
    const wines = new Map(plan.wines.map((w) => [w.key, w]));
    const cellar = plan.bottles
      .filter((b) => b.status === "in_cellar")
      .map((b) => ({
        ...{ producer: wines.get(b.wineKey)!.producer, wineName: wines.get(b.wineKey)!.name },
        ...{ year: b.year, count: 1 },
      }));
    expect(bottlesTotal(planned)).toBe(6);
    expect(bottlesPresent(planned, cellarBottles(cellar))).toBe(6);
    expect(bottlesPresent(planned, cellarBottles(cellar.slice(0, 2)))).toBe(2);
  });
});

describe("which file it is", () => {
  const every = {
    ...{ aankoopPrijs: 12.5, jaargang: 2019, kleur: "rood", appellatie: "A", regio: "R" },
    ...{ land: "Frankrijk", producent: "Verzonnen", naam: "Rood" },
  };
  const file = backup({
    flessen: [
      {
        ...{ locatie: { vak: 2, rij: 1, rek: "1", kelder: "K" }, aangemaakt: 1, score: 4 },
        ...{ notitie: "N", favoriet: true, leverancier: "W", aankoopDatum: "2024-01-01" },
        ...{ formaat: "fles", aantal: 2, id: "f1" },
        ...every,
      },
    ],
    notities: [
      {
        ...{ smaak: "S", geur: "G", tekst: "T", score: 4, datum: "2025-01-01", flesId: "f1" },
        momentopname: every,
      },
    ],
    historie: [
      {
        ...{ score: 4, datum: "2025-01-01", aantal: 1, flesId: "f1", type: "gedronken" },
        momentopname: every,
      },
    ],
  });

  // The hash of every import that was kept is of this text. If this test fails, the code is wrong, not the test.
  it("is this text, for good", () => {
    const wine =
      '"naam":"Rood","producent":"Verzonnen","land":"Frankrijk","regio":"R","appellatie":"A","kleur":"rood","jaargang":2019,"aankoopPrijs":12.5';
    expect(wijnkelderFileText(file)).toBe(
      `{"app":"wijnkelder","flessen":[{${wine},"id":"f1","aantal":2,"formaat":"fles","aankoopDatum":"2024-01-01","leverancier":"W","favoriet":true,"notitie":"N","score":4,"aangemaakt":1,"locatie":{"kelder":"K","rek":"1","rij":1,"vak":2}}],` +
        `"notities":[{"flesId":"f1","datum":"2025-01-01","score":4,"tekst":"T","geur":"G","smaak":"S","momentopname":{${wine}}}],` +
        `"historie":[{"type":"gedronken","flesId":"f1","aantal":1,"datum":"2025-01-01","score":4,"momentopname":{${wine}}}]}`,
    );
  });

  it("does not change with a field another build sends or reads", () => {
    const more = { foto: "x", huidigeWaarde: 30, druiven: ["Merlot"], drinkTot: 2030, nieuw: 1 };
    const sent = {
      ...file,
      ...{ versie: 9, instellingen: { valuta: "USD" }, wenslijst: [{ naam: "Wens" }] },
      flessen: file.flessen.map((f) => ({
        ...f,
        ...more,
        locatie: { ...(f.locatie as object), nieuw: 1 },
      })),
      notities: file.notities.map((n) => ({
        ...n,
        ...more,
        momentopname: { ...every, ...more },
      })),
      historie: file.historie.map((h) => ({ ...h, ...more, tekst: "x", gelegenheid: "y" })),
    };
    expect(wijnkelderFileText(sent)).toBe(wijnkelderFileText(file));
    expect(wijnkelderFileText(slimWijnkelderBackup(sent))).toBe(wijnkelderFileText(file));
    expect(wijnkelderFileText({ ...file, notities: [] })).not.toBe(wijnkelderFileText(file));
  });
});

describe("what one import takes", () => {
  const many = (n: number, one: (i: number) => Record<string, unknown>) =>
    Array.from({ length: n }, (_, i) => one(i));

  it("counts lines without a bottle, bottles and notes before anything is worked out", () => {
    const over = (more: Record<string, unknown>) =>
      backupOverLimit(backup({ flessen: [], ...more }));
    expect(over({ flessen: many(5000, () => ({ aantal: 0 })) })).toBeNull();
    expect(over({ flessen: many(5001, () => ({ aantal: 0 })) })).toEqual({
      ...{ what: "entries", count: 5001, limit: 5000 },
    });
    expect(over({ flessen: many(25, () => ({ aantal: 200 })) })).toBeNull();
    expect(
      over({
        flessen: many(25, () => ({ aantal: 200 })),
        historie: [{ type: "gedronken" }, { type: "toegevoegd", aantal: 50 }],
      }),
    ).toMatchObject({ what: "bottles", count: 5001 });
    expect(over({ notities: many(10_001, () => ({})) })).toMatchObject({ what: "tastings" });
    expect(over({ wenslijst: many(2500, () => ({})) })).toBeNull();
    expect(over({ wenslijst: many(2501, () => ({})) })).toMatchObject({ what: "wishes" });
  });

  it("counts the wines, years and places a small file would make", () => {
    const over = (flessen: Array<Record<string, unknown>>) =>
      planOverLimit(planWijnkelderImport(backup({ flessen })));
    const empty = (i: number) => ({ naam: `W${i}`, producent: "P", kleur: "rood", aantal: 0 });
    expect(over(many(2500, empty))).toBeNull();
    expect(over(many(2501, empty))).toEqual({ what: "wines", count: 2501, limit: 2500 });
    const racks = many(201, (i) => ({
      ...{ naam: "W", producent: "P", kleur: "rood", aantal: 1 },
      locatie: { kelder: "K", rek: String(i), rij: 1, vak: 1 },
    }));
    expect(over(racks)).toMatchObject({ what: "units", count: 201 });
  });
});

describe("sending it over", () => {
  it("drops the heavy extras (label photos) but changes nothing about the plan", () => {
    const full = backup({
      flessen: [
        fles({
          ...{ foto: "data:image/jpeg;base64," + "A".repeat(50_000), score: 4 },
          ...{ huidigeWaarde: 30, druiven: ["Merlot"], drinkVanaf: 2025, drinkTot: 2030 },
        }),
        fles({ id: "g", naam: "Second", locatie: { kelder: "Garage", rek: "", rij: 1, vak: 2 } }),
      ],
      notities: [
        {
          flesId: "f1",
          datum: "2026-01-02",
          score: 4,
          tekst: "Fine",
          foto: "data:image/jpeg;base64," + "B".repeat(50_000),
          momentopname: {
            naam: "Pavillon Rouge",
            producent: "Château Margaux",
            foto: "C".repeat(9),
          },
        },
      ],
      historie: [
        {
          ...{ type: "gedronken", flesId: "f1", aantal: 1, datum: "2026-01-02", extra: "x" },
          ...{ gelegenheid: "Kerst", momentopname: { naam: "X", druiven: ["Merlot"], foto: "D" } },
        },
      ],
      wenslijst: [wens({ foto: "data:image/jpeg;base64," + "E".repeat(50_000) })],
      instellingen: { valuta: "GBP", thema: "donker" },
    });
    const slim = slimWijnkelderBackup(full);
    expect(JSON.stringify(slim).length).toBeLessThan(5_000);
    expect(JSON.stringify(slim)).not.toContain("base64");
    expect(JSON.stringify(slim)).not.toContain("donker");
    const options = { currency: "EUR" };
    expect(planWijnkelderImport(slim, options)).toEqual(planWijnkelderImport(full, options));
    expect(planWijnkelderImport(slim).report.counts).toMatchObject({ wishes: 1, values: 1 });
  });

  it("a request defaults to a dry run, so nothing is written by accident", () => {
    const parsed = ImportRequestSchema.parse({ backup: backup() });
    expect(parsed.dryRun).toBe(true);
    expect(ImportRequestSchema.safeParse({ backup: { app: "other" } }).success).toBe(false);
    expect(ImportRequestSchema.safeParse({ backup: backup(), scoreScale: 7 }).success).toBe(false);
  });
});

describe("racks big enough for what is in them", () => {
  it("grow to hold a count of bottles that all sit at one position", () => {
    const plan = planWijnkelderImport(
      backup({
        flessen: [fles({ aantal: 7, locatie: { kelder: "K", rek: "1", rij: 1, vak: 1 } })],
      }),
    );
    const [unit] = plan.units;
    expect(unit!.rows * unit!.cols).toBeGreaterThanOrEqual(7);
    expect(plan.report.counts.unplaced).toBe(0);
    expect(new Set(plan.bottles.map((b) => `${b.row}:${b.col}`)).size).toBe(7);
  });

  it("stop at the biggest rack the app draws, and what does not fit stays unplaced", () => {
    const plan = planWijnkelderImport(
      backup({
        flessen: Array.from({ length: 5 }, (_, i) =>
          fles({
            id: `f${i}`,
            naam: `W${i}`,
            aantal: 200,
            locatie: { kelder: "K", rek: "1", rij: 1, vak: 1 },
          }),
        ),
      }),
    );
    expect(plan.units[0]).toMatchObject({ rows: 30, cols: 30 });
    expect(plan.report.counts.unplaced).toBe(100);
  });
});

describe("the size of what is sent", () => {
  it("is counted in bytes, as the server and the hosting platform count it", () => {
    for (const text of ["", "plain", "Château €12 🍷", "é".repeat(500), "漢字"])
      expect(utf8Bytes(text)).toBe(new TextEncoder().encode(text).length);
  });

  it("a backup of accents that fits by its characters is still too big by its bytes", () => {
    const of = (letter: string) =>
      backup({ flessen: [fles({ notitie: letter.repeat(MAX_SLIM_BACKUP_BYTES * 0.6) })] });
    expect(slimBackupTooBig(of("e"))).toBe(false);
    expect(slimBackupTooBig(of("é"))).toBe(true);
  });
});
