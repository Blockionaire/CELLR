import type { CellarItem, WijnkelderBackup } from "@cellr/domain";

/** An invented backup of the old Wijnkelder app, for the tests: nobody's cellar, no real wine. */
export const oldBottle = (over: Record<string, unknown> = {}) => ({
  id: "f1",
  naam: "Cuvée Fictief",
  producent: "Domaine Verzonnen",
  land: "Frankrijk",
  regio: "Nergensdal",
  kleur: "rood",
  jaargang: 2019,
  aantal: 3,
  formaat: "fles",
  aankoopPrijs: 12.5,
  locatie: { kelder: "Kelder", rek: "1", rij: 1, vak: 1 },
  ...over,
});

export const oldBackup = (over: Partial<WijnkelderBackup> = {}): WijnkelderBackup => ({
  app: "wijnkelder",
  versie: 1,
  flessen: [
    oldBottle(),
    oldBottle({ id: "f2", naam: "Blanc Bedacht", kleur: "wit", jaargang: null, aantal: 2 }),
  ],
  notities: [{ flesId: "f1", datum: "2025-03-01", score: 4, tekst: "Lekker" }],
  historie: [{ type: "gedronken", flesId: "f1", aantal: 1, datum: "2025-03-01" }],
  ...over,
});

/** A wine of `GET /cellar`: only what the comparison reads matters. */
export const cellarItem = (
  producer: string,
  wineName: string,
  year: number | null,
  count: number,
): CellarItem => ({ producer, wineName, year, count }) as unknown as CellarItem;
