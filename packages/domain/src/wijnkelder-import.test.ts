import { describe, expect, it } from "vitest";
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
  wijnkelderFileText,
  toHalfStars,
  utf8Bytes,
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
  it("become half stars (1..10)", () => {
    expect(toHalfStars(4.5, 5)).toBe(9);
    expect(toHalfStars(7, 10)).toBe(7);
    expect(toHalfStars(88, 100)).toBe(9);
    expect(toHalfStars(0, 10)).toBeNull();
    expect(toHalfStars(null, 10)).toBeNull();
    expect(toHalfStars(5, null)).toBeNull();
    expect(toHalfStars(500, 100)).toBe(10); // never above five stars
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
        score: 9,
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
    });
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
      { code: "text-cut", count: 3, example: "Pavillon Rouge" },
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
        fles({ foto: "data:image/jpeg;base64," + "A".repeat(50_000), score: 4 }),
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
      historie: [{ type: "gedronken", flesId: "f1", aantal: 1, datum: "2026-01-02", extra: "x" }],
    });
    const slim = slimWijnkelderBackup(full);
    expect(JSON.stringify(slim).length).toBeLessThan(5_000);
    expect(JSON.stringify(slim)).not.toContain("base64");
    expect(planWijnkelderImport(slim)).toEqual(planWijnkelderImport(full));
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
