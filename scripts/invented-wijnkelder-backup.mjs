// Prints an invented Wijnkelder backup of the largest size the app allows: 5000 bottles, 1000 of them opened, of 500
// wines nobody makes. For the try on staging in docs/MIGRATIONS.md §2l; nothing in it is anybody's cellar.
//   node scripts/invented-wijnkelder-backup.mjs > invented-backup.json
const WINES = 500;
const LYING = 8; // bottles of each wine in the cellar
const OPENED = 2; // and opened before
const RACK = 30; // rows and columns, the biggest rack there is

const note = (what, i) => `Invented ${what} ${i}. ${"Not a real bottle. ".repeat(10)}`.trim();
const flessen = Array.from({ length: WINES }, (_, i) => {
  const spot = i * LYING;
  const inRack = spot % (RACK * RACK);
  return {
    id: `w${i}`,
    naam: `Invented Cuvée ${i}`,
    producent: `Invented Estate ${i % 100}`,
    land: "Frankrijk",
    regio: "Nowhere",
    kleur: ["rood", "wit", "rose"][i % 3],
    jaargang: 1990 + (i % 30),
    aantal: LYING,
    formaat: "fles",
    aankoopPrijs: 12.5,
    aankoopDatum: "2020-05-17",
    leverancier: "An invented shop",
    notitie: note("note", i),
    favoriet: i % 10 === 0,
    locatie: {
      kelder: "Invented",
      rek: String(Math.floor(spot / (RACK * RACK)) + 1),
      rij: Math.floor(inRack / RACK) + 1,
      vak: (inRack % RACK) + 1,
    },
  };
});
const historie = flessen.map((f) => ({
  type: "gedronken",
  flesId: f.id,
  aantal: OPENED,
  datum: "2021-06-01",
}));
const notities = flessen.map((f, i) => ({
  flesId: f.id,
  datum: "2021-06-01",
  score: 80,
  tekst: note("tasting", i),
}));
process.stdout.write(JSON.stringify({ app: "wijnkelder", versie: 1, flessen, historie, notities }));
