import { describe, expect, it, vi } from "vitest";
import {
  DomainError,
  IMPORTED_BEFORE,
  slimWijnkelderBackup,
  type EarlierImport,
} from "@cellr/domain";
import { backupHash, createImportOnce, type ImportOnce } from "./import-once";
import { createCellarService } from "./service";
import type { CellarRepository, WantedProducer, WantedVintage, WantedWine } from "./types";

const counts = {
  ...{ units: 1, wines: 2, bottles: 3, opened: 1 },
  ...{ tastings: 1, favorites: 1, wishes: 1, values: 1 },
};
const AT = "2027-01-10T12:00:00.000Z";
const K1 = "11111111-1111-4111-8111-111111111111";
const K2 = "22222222-2222-4222-8222-222222222222";
const imported = (key: string, mine = true): EarlierImport => ({ key, at: AT, mine, counts });

/** An invented backup: three bottles of one wine in a rack, one opened with a note, and one bottle without a spot. */
const backup = (over: Record<string, unknown> = {}) => ({
  app: "wijnkelder" as const,
  flessen: [
    {
      ...{ id: "f1", naam: "Rood", producent: "Verzonnen", kleur: "rood", jaargang: 2019 },
      ...{
        aantal: 2,
        aankoopPrijs: 12.5,
        leverancier: "Winkel",
        notitie: "Cadeau",
        favoriet: true,
      },
      locatie: { kelder: "Kelder", rek: "1", rij: 1, vak: 1 },
    },
    { id: "f2", naam: "Wit", producent: "Verzonnen", kleur: "wit", aantal: 1, formaat: "magnum" },
  ],
  historie: [{ type: "gedronken", flesId: "f1", aantal: 1, datum: "2025-03-01" }],
  notities: [{ flesId: "f1", datum: "2025-03-01", score: 4.2, tekst: "Lekker" }],
  ...over,
});

describe("what the database says of an import", () => {
  type Answer = { data?: unknown; error?: { code: string; message?: string } | null };
  const db = (answer: Answer) => {
    const rpc = vi.fn(async (_name: string, _args: Record<string, unknown>) => ({
      data: answer.data ?? null,
      error: answer.error ?? null,
    }));
    return {
      rpc,
      once: createImportOnce({ rpc } as unknown as Parameters<typeof createImportOnce>[0]),
    };
  };
  const plan = {
    wines: 0,
    units: [],
    bottles: [],
    tastings: [],
    favorites: [],
    wishes: [],
    values: [],
  };
  const claim = { key: K1, hash: "h", seen: null };
  const row = {
    key: K1,
    at: "2027-01-10T13:00:00+01:00",
    mine: true,
    counts: { ...counts, another: 0 },
  };

  it("before the database step PostgREST does not know the look-up: null", async () => {
    const { once } = db({ error: { code: "PGRST202" } });
    expect(await once.lookup("h1", { key: K1 })).toBeNull();
    // the look-up is asked before every write, so a write that is unknown after it is not "before the step"
    await expect(once.write("h1", claim, plan)).rejects.toMatchObject({ code: "INTERNAL" });
  });

  it.each([
    ["57014", "canceling statement"],
    // a helper inside the functions is gone: the functions themselves are there
    ["42883", "function private.wijnkelder_import_claim(uuid, uuid, text, uuid) does not exist"],
  ])("any other failure (%s) is a failure, never 'before the step'", async (code, message) => {
    const { once } = db({ error: { code, message } });
    await expect(once.lookup("h1", { key: K1 })).rejects.toMatchObject({ code: "INTERNAL" });
    await expect(once.write("h1", claim, plan)).rejects.toMatchObject({ code: "INTERNAL" });
  });

  it("reads what is known, and what was written", async () => {
    const known = db({ data: { running: false, key: { ...row, hash: "h" }, file: null } });
    expect(await known.once.lookup("h1", { key: K1 })).toEqual({
      running: false,
      byKey: { hash: "h", import: imported(K1) },
      byFile: null,
    });
    expect(known.rpc).toHaveBeenCalledWith("wijnkelder_import_lookup", {
      p_household: "h1",
      p_key: K1,
      p_file_hash: null,
    });
    const { once } = db({ data: { status: "added", import: row } });
    expect(await once.write("h1", claim, plan)).toEqual({ status: "added", import: imported(K1) });
  });

  it("an answer that is not shaped as expected is an error, never guessed at", async () => {
    for (const data of [null, {}, { running: false, key: { ...row } }])
      await expect(db({ data }).once.lookup("h1", { key: K1 })).rejects.toMatchObject({
        code: "INTERNAL",
      });
    for (const data of [
      null,
      { status: "maybe", import: row },
      { status: "added", import: { ...row, counts: { bottles: 3 } } },
    ])
      await expect(db({ data }).once.write("h1", claim, plan)).rejects.toMatchObject({
        code: "INTERNAL",
      });
  });
});

describe("the hash of a backup", () => {
  it("is of what is imported: photos, dates of saving and settings do not make it another file", () => {
    const file = backup();
    const withMore = {
      ...file,
      gemaakt: "2026-12-24",
      instellingen: { valuta: "EUR" },
      flessen: file.flessen.map((f) => ({ ...f, foto: "data:image/jpeg;base64,AAAA" })),
    };
    expect(backupHash(withMore)).toBe(backupHash(file));
    expect(backupHash(slimWijnkelderBackup(file))).toBe(backupHash(file)); // what the clients send
    expect(backupHash(backup({ wenslijst: [] }))).toBe(backupHash(file));
    expect(backupHash(backup({ notities: [] }))).not.toBe(backupHash(file));
    // what is read since then never comes into it, so an older app and a newer website agree
    expect(backupHash(backup({ wenslijst: [{ naam: "Wens" }] }))).toBe(backupHash(file));
  });

  // Kept with every import: a build that gives another hash no longer knows the files that came over before it.
  it("is this one for this file, for good", () => {
    const sample = backup({
      notities: [{ flesId: "f1", datum: "2025-03-01", score: 4, tekst: "Lekker" }],
    });
    expect(backupHash(sample)).toBe(
      "fceaf5ec7acfd18f5ecaf21cf1477ca9b785476bb2a5e20a12b09434e02f3e87",
    );
  });
});

/** The parts of the repository an import touches, and a list of what was asked of it. */
function cellar(labels: string[] = []) {
  const asked: string[] = [];
  const taken = [...labels];
  const repo = {
    getActiveHousehold: async () => ({ id: "h1", name: "Home", currency: "EUR", role: "owner" }),
    findOrCreateProducers: async (_: string, wanted: WantedProducer[]) => (
      wanted.length && asked.push("producers"),
      wanted.map((w) => `p:${w.name}`)
    ),
    findOrCreateWines: async (_: string, wanted: WantedWine[]) =>
      wanted.map((w) => ({ id: `w:${w.input.name}`, catalog: false })),
    findVintages: async () => [],
    findOrCreateVintages: async (wanted: WantedVintage[]) =>
      wanted.map((w) => `v:${w.wineId}:${w.year}`),
    listStorage: async () => taken.map((label) => ({ label })),
    createStorage: async () => (asked.push("createStorage"), { id: "u1" }),
    insertBottles: async (_: string, rows: unknown[]) => (
      asked.push("insertBottles"),
      rows.map((__, i) => `b${i}`)
    ),
    markOpened: async () => 1,
    addFavorites: async () => undefined,
    insertTastings: async (rows: unknown[]) => rows.length,
  };
  return { repo: repo as unknown as CellarRepository, asked, taken };
}

/** The database's two functions in memory: the claim's rules, and what it was given to write. */
function memory() {
  const kept: Array<{ hash: string; import: EarlierImport }> = [];
  const plans: Array<Parameters<ImportOnce["write"]>[2]> = [];
  const once: ImportOnce = {
    lookup: async (_, { key, hash }) => ({
      running: false,
      byKey: kept.find((k) => k.import.key === key) ?? null,
      byFile: kept.findLast((k) => k.hash === hash)?.import ?? null,
    }),
    write: async (_, { key, hash }, plan) => {
      plans.push(plan);
      kept.push({ hash, import: imported(key) });
      return { status: "added", import: imported(key) };
    },
  };
  return { once, kept, plans };
}
const service = (repo: CellarRepository, once?: ImportOnce) =>
  createCellarService(repo, { userId: "me", ...(once ? { importOnce: once } : {}) });
const real = (over: Record<string, unknown> = {}) =>
  ({ backup: backup(), dryRun: false, ...over }) as never;

describe("bringing a backup over once", () => {
  it("writes everything in one call, with the ids of its wines and the numbers of its bottles and places", async () => {
    const { repo, asked } = cellar(["rack 1"]);
    const { once, plans } = memory();
    const outcome = await service(repo, once).importWijnkelder(real({ idempotencyKey: K1 }));
    expect(outcome).toMatchObject({
      committed: true,
      written: { ...counts, tastingsSkipped: false },
      once: { earlier: null, replayed: false },
    });
    expect(asked).not.toContain("createStorage");
    expect(asked).not.toContain("insertBottles");
    const [plan] = plans;
    expect(plan!.units).toEqual([{ label: "Rack 1 (2)", kind: "rack", rows: 1, cols: 2 }]);
    expect(plan!.bottles.map((b) => [b.vintage_id, b.unit, b.loc_col, b.opened])).toEqual([
      ["v:w:Rood:2019", 0, 1, false],
      ["v:w:Rood:2019", 0, 2, false],
      ["v:w:Wit:null", null, null, false],
      ["v:w:Rood:2019", null, null, true],
    ]);
    expect(plan!.bottles[0]).toMatchObject({
      purchase_price_cents: 1250,
      currency: "EUR",
      purchased_from: "Winkel",
      notes: "Cadeau",
    });
    expect(plan!.bottles[2]).toMatchObject({ format_ml: 1500, currency: null });
    expect(plan!.tastings).toMatchObject([{ vintage_id: "v:w:Rood:2019", bottle: 3, score: 8.4 }]);
    expect(plan!.favorites).toEqual(["w:Rood"]);
  });

  it("the wishlist and own values go in the same call; another currency's prices keep it", async () => {
    const { repo } = cellar();
    const { once, plans } = memory();
    const [red] = backup().flessen;
    const wenslijst = [{ naam: "Wens", producent: "Verzonnen", kleur: "rood", prijs: 20 }];
    const flessen = [{ ...red, huidigeWaarde: 30 }];
    await service(repo, once).importWijnkelder(
      real({ backup: backup({ flessen, wenslijst }), idempotencyKey: K1 }),
    );
    expect(plans[0]).toMatchObject({
      wines: 1,
      wishes: [{ wine_id: "w:Wens", year: null, note: null, max_price_cents: 2000 }],
      values: [{ vintage_id: "v:w:Rood:2019", my_value_cents: 3000 }],
    });
    const abroad = backup({ flessen, wenslijst, instellingen: { valuta: "GBP" } });
    const outcome = await service(repo, once).importWijnkelder(
      real({ backup: abroad, idempotencyKey: K2, again: K1, language: "nl" }),
    );
    expect(plans[1]).toMatchObject({ wishes: [{ max_price_cents: null }], values: [] });
    expect(plans[1]!.bottles[0]).toMatchObject({
      purchase_price_cents: 1250,
      currency: "GBP",
      notes: "Cadeau\nMijn waarde: GBP 30.00",
    });
    expect(outcome.report.warnings.map((w) => w.code)).toEqual(["currency-differs"]);
  });

  it("only a wishlist is worth bringing over too", async () => {
    const { repo } = cellar();
    const { once, plans } = memory();
    const wishes = { app: "wijnkelder", flessen: [], historie: [], notities: [] };
    await service(repo, once).importWijnkelder(
      real({ backup: { ...wishes, wenslijst: [{ naam: "Wens" }] }, idempotencyKey: K1 }),
    );
    expect(plans[0]).toMatchObject({ wines: 0, bottles: [], wishes: [{ wine_id: "w:Wens" }] });
  });

  it("the same request again gets the first answer: nothing is looked up or made", async () => {
    const { repo, asked } = cellar();
    const { once, plans } = memory();
    await service(repo, once).importWijnkelder(real({ idempotencyKey: K1 }));
    asked.length = 0;
    const again = await service(repo, once).importWijnkelder(real({ idempotencyKey: K1 }));
    expect(again).toMatchObject({ committed: true, written: counts, once: { replayed: true } });
    expect(plans).toHaveLength(1);
    expect(asked).toEqual([]);
  });

  it("says how many catalogue wines became their own copy, with the first answer only", async () => {
    const { repo } = cellar();
    const { once } = memory();
    const s = service(repo, once);
    const shared = {
      // the catalogue has the red one, without its year, and the step that adds one refuses it
      findOrCreateWines: async (_: string, wanted: WantedWine[], ownOnly?: boolean) =>
        wanted.map(({ input: { name } }) => ({
          id: `w:${name}`,
          catalog: name === "Rood" && !ownOnly,
        })),
      findVintages: async (wanted: WantedVintage[]) => wanted.map(() => null),
      catalogVintage: async () => Promise.reject(new DomainError("VALIDATION")),
    };
    Object.assign(repo, shared);
    expect(await s.importWijnkelder(real({ idempotencyKey: K1 }))).toMatchObject({ ownCopies: 1 });
    const again = await s.importWijnkelder(real({ idempotencyKey: K1 }));
    expect(again).toMatchObject({ once: { replayed: true } });
    expect(again).not.toHaveProperty("ownCopies");
    expect(await s.importWijnkelder(real({ dryRun: true }))).not.toHaveProperty("ownCopies");
    // the way from before the database step says it too
    expect(await service(repo).importWijnkelder(real())).toMatchObject({ ownCopies: 1 });
  });

  it("the same file with another key, or without one, is refused until that import was seen", async () => {
    const { repo, asked } = cellar();
    const { once, plans } = memory();
    const s = service(repo, once);
    await s.importWijnkelder(real({ idempotencyKey: K1 }));
    asked.length = 0;
    for (const over of [{ idempotencyKey: K2 }, {}, { idempotencyKey: K2, again: K2 }])
      await expect(s.importWijnkelder(real(over))).rejects.toMatchObject({
        code: "CONFLICT",
        message: IMPORTED_BEFORE,
      });
    expect(asked).toEqual([]);
    const shown = await s.importWijnkelder(real({ dryRun: true }));
    expect(shown).toMatchObject({ committed: false, once: { earlier: { key: K1 } } });
    await s.importWijnkelder(real({ idempotencyKey: K2, again: K1 }));
    expect(plans).toHaveLength(2);
  });

  it("a file with only the places of bottles that are gone comes over once as well", async () => {
    const { repo, asked } = cellar();
    const { once, plans } = memory();
    const s = service(repo, once);
    const gone = { naam: "Rood", producent: "Verzonnen", kleur: "rood", aantal: 0 };
    const flessen = [
      { ...gone, id: "f1", locatie: { kelder: "Kelder", rek: "1", rij: 1, vak: 1 } },
    ];
    const empty = backup({ flessen, historie: [], notities: [] });
    await s.importWijnkelder(real({ backup: empty, idempotencyKey: K1 }));
    expect(plans).toMatchObject([{ units: [{ label: "Rack 1" }], bottles: [], tastings: [] }]);
    for (const over of [{ idempotencyKey: K2 }, {}])
      await expect(s.importWijnkelder(real({ backup: empty, ...over }))).rejects.toMatchObject({
        code: "CONFLICT",
        message: IMPORTED_BEFORE,
      });
    expect(await s.importWijnkelder(real({ backup: empty, idempotencyKey: K1 }))).toMatchObject({
      once: { replayed: true },
    });
    expect(plans).toHaveLength(1);
    expect(asked).not.toContain("createStorage");
  });

  it("a file with nothing in it writes nothing, however often it is sent", async () => {
    const { repo, asked } = cellar();
    const { once, plans } = memory();
    const s = service(repo, once);
    const nothing = backup({ flessen: [], historie: [], notities: [] });
    for (const key of [K1, K2])
      expect(
        await s.importWijnkelder(real({ backup: nothing, idempotencyKey: key })),
      ).toMatchObject({ written: { units: 0, wines: 0, bottles: 0 } });
    expect(plans).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("a file that holds too much is refused in the review already, and before anything is looked up", async () => {
    const { repo, asked } = cellar();
    const { once, plans } = memory();
    const lookup = vi.fn(once.lookup);
    const wine = (i: number) => ({ naam: `W${i}`, producent: "P", kleur: "rood", aantal: 0 });
    const flessen = Array.from({ length: 2501 }, (_, i) => wine(i));
    for (const withOnce of [{ ...once, lookup }, undefined])
      for (const dryRun of [true, false])
        await expect(
          service(repo, withOnce).importWijnkelder(real({ backup: backup({ flessen }), dryRun })),
        ).rejects.toMatchObject({
          code: "VALIDATION",
          message: "That is more than we can bring in at once (2501 wines, the limit is 2500).",
        });
    expect(asked).toEqual([]);
    expect(lookup).not.toHaveBeenCalled();
    expect(plans).toEqual([]);
  });

  it("a file with only a wishlist is not taken for another one: it is known by its key alone", async () => {
    const { repo } = cellar();
    const { once, plans } = memory();
    const s = service(repo, once);
    const only = (naam: string, more: object = {}) =>
      real({
        backup: {
          ...{ app: "wijnkelder", flessen: [], notities: [], historie: [] },
          wenslijst: [{ naam, producent: "Verzonnen", kleur: "rood" }],
        },
        ...more,
      });
    await s.importWijnkelder(only("Een", { idempotencyKey: K1 }));
    const shown = await s.importWijnkelder(only("Twee", { dryRun: true }));
    expect(shown).toMatchObject({ once: { earlier: null } });
    await s.importWijnkelder(only("Twee", { idempotencyKey: K2 }));
    const again = await s.importWijnkelder(only("Twee", { idempotencyKey: K2 }));
    expect(again).toMatchObject({ once: { replayed: true } });
    expect(plans).toHaveLength(2);
  });

  it("says that a file does not name its currency, to a client that has the words for it", async () => {
    const codes = async (over: object) =>
      (
        await service(cellar().repo).importWijnkelder(real({ dryRun: true, ...over }))
      ).report.warnings.map((w) => w.code);
    expect(await codes({ language: "nl" })).toContain("currency-unknown");
    expect(await codes({})).not.toContain("currency-unknown");
  });

  it("a key that was used for another file is refused", async () => {
    const { repo } = cellar();
    const { once } = memory();
    const s = service(repo, once);
    await s.importWijnkelder(real({ idempotencyKey: K1 }));
    await expect(
      s.importWijnkelder(real({ idempotencyKey: K1, backup: backup({ notities: [] }) })),
    ).rejects.toMatchObject({ code: "CONFLICT", message: expect.stringContaining("another file") });
  });

  it("someone takes the name of a place in the same moment: another name, a few times at most", async () => {
    const { repo, taken } = cellar();
    const { once, plans } = memory();
    const write = vi.fn(once.write);
    const nameTaken = async () => {
      taken.push(`Rack 1${taken.length ? ` (${taken.length + 1})` : ""}`);
      const { DomainError } = await import("@cellr/domain");
      throw new DomainError("CONFLICT", "That already exists.");
    };
    write.mockImplementationOnce(nameTaken);
    const s = service(repo, { ...once, write });
    await s.importWijnkelder(real({ idempotencyKey: K1 }));
    expect(plans[0]!.units[0]!.label).toBe("Rack 1 (2)");
    write.mockClear();
    write.mockImplementation(nameTaken);
    await expect(s.importWijnkelder(real({ idempotencyKey: K2, again: K1 }))).rejects.toMatchObject(
      { code: "CONFLICT" },
    );
    expect(write).toHaveBeenCalledTimes(3);
  });

  it("says what became of a key", async () => {
    const { repo } = cellar();
    const { once } = memory();
    const s = service(repo, once);
    expect(await s.importStatus(K1)).toEqual({ state: "unknown", import: null });
    await s.importWijnkelder(real({ idempotencyKey: K1 }));
    expect(await s.importStatus(K1)).toEqual({ state: "done", import: imported(K1) });
    const busy = { ...once, lookup: async () => ({ running: true, byKey: null, byFile: null }) };
    expect(await service(repo, busy).importStatus(K2)).toEqual({ state: "running", import: null });
  });
});

describe("a broken database step", () => {
  it("stops the import: nothing goes in the old way, without the protection", async () => {
    const { repo, asked } = cellar();
    const rpc = async () => ({ data: null, error: { code: "42883", message: "no such helper" } });
    const once = createImportOnce({ rpc } as unknown as Parameters<typeof createImportOnce>[0]);
    const s = service(repo, once);
    for (const dryRun of [true, false])
      await expect(s.importWijnkelder(real({ dryRun }))).rejects.toMatchObject({
        code: "INTERNAL",
      });
    expect(asked).toEqual([]);
    const write = createImportOnce({ rpc } as unknown as Parameters<typeof createImportOnce>[0]);
    const half = service(repo, { ...memory().once, write: write.write });
    await expect(half.importWijnkelder(real())).rejects.toMatchObject({ code: "INTERNAL" });
    expect(asked).not.toContain("insertBottles");
  });
});

describe("a server whose database does not have the step yet", () => {
  const none: ImportOnce = {
    lookup: async () => null,
    write: async () => Promise.reject(new Error("never asked")),
  };

  it.each([
    ["without the functions", none],
    ["without this part of the server", undefined],
  ])("imports as before (%s), key or no key, every time", async (_, once) => {
    const { repo, asked } = cellar();
    const s = service(repo, once);
    for (const over of [{}, { idempotencyKey: K1 }, { idempotencyKey: K1 }]) {
      const outcome = await s.importWijnkelder(real(over));
      expect(outcome).toMatchObject({ committed: true, written: { bottles: 3, opened: 1 } });
      expect(outcome).not.toHaveProperty("once");
    }
    expect(asked.filter((a) => a === "insertBottles")).toHaveLength(3);
    // The wishlist and own values stay behind, which the review and the answer both say.
    for (const dryRun of [true, false]) {
      const [red] = backup().flessen;
      const more = { flessen: [{ ...red, huidigeWaarde: 30 }], wenslijst: [{ naam: "Wens" }] };
      const { report, written } = await s.importWijnkelder(real({ backup: backup(more), dryRun }));
      expect(report.counts).toMatchObject({ wishes: 0, values: 0 });
      expect(report.skipped.map((x) => `${x.what}-${x.reason}`)).toEqual([
        "wish-not-yet",
        "value-not-yet",
      ]);
      if (written) expect(written).toMatchObject({ wines: 1, wishes: 0, values: 0 });
    }
    expect(await s.importWijnkelder(real({ dryRun: true }))).not.toHaveProperty("once");
    expect(await s.importStatus(K1)).toEqual({ state: "unavailable", import: null });
  });
});
