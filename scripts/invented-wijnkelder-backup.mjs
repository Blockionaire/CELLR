// Prints an invented Wijnkelder backup of 5000 bottles, 1000 of them opened, of wines nobody makes. For the try on
// staging in docs/MIGRATIONS.md §2l; nothing in it is anybody's cellar. The counts that runbook quotes are held to these
// two files by apps/web/src/server/cellar/invented-backup.test.ts.
//   node scripts/invented-wijnkelder-backup.mjs > invented-backup.json
//     500 wines, 500 ratings, 100 wishes and 500 own values: many bottles, as a real big cellar has them
//   node scripts/invented-wijnkelder-backup.mjs --largest > invented-largest.json
//     as much as the app lets one file hold (IMPORT_LIMITS in packages/domain): 2500 wines in 5000 vintages, 200 racks,
//     10,000 ratings, 2500 wishes, and an own value for each of the 4000 bottles in the cellar
const largest = process.argv.includes("--largest");
const LYING = 4000;
const OPENED = 1000;
const WINES = largest ? 2500 : 500;
const VINTAGES = largest ? 2 : 1; // of each wine
const LINES = WINES * VINTAGES;
const WISHES = largest ? 2500 : 100;
const NOTES = largest ? 10_000 : 500;
// The racks are full or nearly: 30 by 30 is the biggest there is, and 200 the most one file brings.
const [ROWS, COLS] = largest ? [4, 5] : [30, 30];
const WORDS = largest ? 1 : 10; // the largest file must still fit in one request

const note = (what, i) => `Invented ${what} ${i}. ${"Not a real bottle. ".repeat(WORDS)}`.trim();
const wine = (i) => ({
  naam: `Invented Cuvée ${i % WINES}`,
  producent: `Invented Estate ${i % 100}`,
  land: "Frankrijk",
  regio: "Nowhere",
  kleur: ["rood", "wit", "rose"][(i % WINES) % 3],
});
// Small: 8 lying and 2 opened of every wine. Largest: one bottle of every vintage, the last 1000 of them opened.
const lying = (i) => (largest ? (i < LYING ? 1 : 0) : LYING / LINES);
const opened = (i) => (largest ? (i < LYING ? 0 : 1) : OPENED / LINES);
const flessen = Array.from({ length: LINES }, (_, i) => {
  const spot = i * lying(0);
  const inRack = spot % (ROWS * COLS);
  return {
    id: `w${i}`,
    ...wine(i),
    jaargang: largest ? 2000 + Math.floor(i / WINES) : 1990 + (i % 30),
    aantal: lying(i),
    formaat: "fles",
    aankoopPrijs: 12.5,
    aankoopDatum: "2020-05-17",
    leverancier: "An invented shop",
    notitie: note("note", i),
    favoriet: i % 10 === 0,
    huidigeWaarde: 20 + (i % 50),
    ...(lying(i) > 0
      ? {
          locatie: {
            kelder: "Invented",
            rek: String(Math.floor(spot / (ROWS * COLS)) + 1),
            rij: Math.floor(inRack / COLS) + 1,
            vak: (inRack % COLS) + 1,
          },
        }
      : {}),
  };
});
const historie = flessen.flatMap((f, i) =>
  opened(i) > 0
    ? [{ type: "gedronken", flesId: f.id, aantal: opened(i), datum: "2021-06-01" }]
    : [],
);
const notities = Array.from({ length: NOTES }, (_, i) => ({
  flesId: `w${i % LINES}`,
  datum: "2021-06-01",
  score: 80,
  tekst: note("tasting", i),
}));
// Wishes for wines that are in the file as well, in a year that is not: they add no wine to look up.
const wenslijst = Array.from({ length: WISHES }, (_, i) => ({
  ...wine(i),
  jaargang: 2021,
  prijs: 30,
  winkel: "An invented shop",
  notitie: note("wish", i),
}));
process.stdout.write(
  JSON.stringify({
    ...{ app: "wijnkelder", versie: 1, instellingen: { valuta: "EUR" } },
    ...{ flessen, historie, notities, wenslijst },
  }),
);
