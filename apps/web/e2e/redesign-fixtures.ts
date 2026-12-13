import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { aiWindow, apiClient, arrive, bearer, sql } from "./helpers";
import { RACKS, WINES } from "../src/features/design/prototypes/data";

/**
 * The synthetic cellar of Redesign 2.0's baseline, screenshots and measurements (docs/sprints/redesign-2/). Real-
 * sounding names so layouts are judged on believable text (long Dutch and Italian names among them); every bottle,
 * price, window and score is made up. No photo of a real label: `labelPhoto` draws a plain test picture.
 */
const NOW = new Date().getFullYear();

export interface RedesignWine {
  producer: string;
  name: string;
  type: "red" | "white" | "rose" | "sparkling" | "dessert" | "fortified" | "orange";
  countryCode: string;
  region: string;
  year: number | null;
  n: number;
  priceCents?: number;
  /** Paper colour, ink colour and the words of the drawn test label. */
  label?: readonly [string, string, string];
  /** A drinking window to store as the wine's profile (from, until). */
  window?: readonly [number, number];
  wish?: boolean;
}

export const REDESIGN_WINES: readonly RedesignWine[] = [
  {
    producer: "Château Musar",
    name: "Château Musar Rouge",
    type: "red",
    countryCode: "LB",
    region: "Bekaa Valley",
    year: 2016,
    n: 3,
    priceCents: 4200,
    label: ["#efe6d2", "#2b1b14", "CHÂTEAU MUSAR"],
    window: [2024, 2045],
  },
  {
    producer: "Domaine William Fèvre",
    name: "Chablis Premier Cru Montée de Tonnerre",
    type: "white",
    countryCode: "FR",
    region: "Burgundy",
    year: 2021,
    n: 2,
    priceCents: 5400,
    label: ["#f6f2e8", "#1d2a3a", "WILLIAM FÈVRE"],
    window: [NOW - 1, NOW + 7],
  },
  {
    producer: "Bollinger",
    name: "Special Cuvée Brut",
    type: "sparkling",
    countryCode: "FR",
    region: "Champagne",
    year: null,
    n: 1,
    priceCents: 5900,
    label: ["#1b1b1b", "#d9b56b", "BOLLINGER"],
  },
  {
    producer: "Marchesi Antinori",
    name: "Tignanello",
    type: "red",
    countryCode: "IT",
    region: "Tuscany",
    year: NOW - 9,
    n: 2,
    priceCents: 11500,
    window: [NOW - 3, NOW + 6],
  },
  {
    producer: "Château d'Esclans",
    name: "Whispering Angel",
    type: "rose",
    countryCode: "FR",
    region: "Provence",
    year: NOW - 1,
    n: 4,
    priceCents: 1900,
    window: [NOW - 1, NOW],
  },
  {
    producer: "Capichera",
    name: "Vign'Angena Vermentino di Gallura Superiore",
    type: "white",
    countryCode: "IT",
    region: "Vermentino di Gallura Superiore DOCG",
    year: NOW - 2,
    n: 1,
    priceCents: 2800,
  },
  {
    producer: "Wijngoed Apostelhoeve",
    name: "Cuvée XII Brut Méthode Traditionnelle",
    type: "sparkling",
    countryCode: "NL",
    region: "Zuid-Limburg",
    year: NOW - 3,
    n: 2,
    priceCents: 2450,
    label: ["#f3efe4", "#27402f", "APOSTELHOEVE"],
  },
  {
    producer: "Domaine François Cotat",
    name: "Sancerre Les Monts Damnés",
    type: "white",
    countryCode: "FR",
    region: "Loire",
    year: NOW - 4,
    n: 3,
    priceCents: 4600,
    window: [NOW - 2, NOW + 4],
  },
  {
    producer: "Giacomo Conterno",
    name: "Barolo Riserva Monfortino",
    type: "red",
    countryCode: "IT",
    region: "Piedmont",
    year: NOW - 12,
    n: 1,
    priceCents: 78000,
    window: [NOW + 2, NOW + 25],
    wish: true,
  },
  {
    producer: "Weingut Dönnhoff",
    name: "Niederhäuser Hermannshöhle Riesling Spätlese",
    type: "dessert",
    countryCode: "DE",
    region: "Nahe",
    year: NOW - 6,
    n: 2,
    priceCents: 3900,
    window: [NOW - 2, NOW + 15],
  },
  {
    producer: "Taylor's",
    name: "Vintage Port",
    type: "fortified",
    countryCode: "PT",
    region: "Douro",
    year: NOW - 15,
    n: 1,
    priceCents: 8900,
    window: [NOW, NOW + 30],
  },
  {
    producer: "Gravner",
    name: "Ribolla Anfora",
    type: "orange",
    countryCode: "IT",
    region: "Friuli-Venezia Giulia",
    year: NOW - 8,
    n: 1,
    priceCents: 7200,
  },
];

/** A plain test picture of a label (clearly a test image: plain fields and the producer's name). */
export async function labelPhoto(
  page: Page,
  [bg, ink, words]: readonly [string, string, string],
  year: string,
): Promise<Buffer> {
  const base64 = await page.evaluate(
    ([bgc, inkc, text, y]) => {
      const c = document.createElement("canvas");
      c.width = 600;
      c.height = 800;
      const x = c.getContext("2d")!;
      x.fillStyle = "#2a1c1e";
      x.fillRect(0, 0, 600, 800);
      x.fillStyle = bgc;
      x.fillRect(60, 120, 480, 560);
      x.strokeStyle = inkc;
      x.lineWidth = 3;
      x.strokeRect(84, 144, 432, 512);
      x.fillStyle = inkc;
      x.textAlign = "center";
      x.font = "italic 34px serif";
      x.fillText("Grand Vin", 300, 260);
      x.font = "bold 40px serif";
      x.fillText(text, 300, 380);
      x.font = "64px serif";
      x.fillText(y, 300, 500);
      return c.toDataURL("image/jpeg", 0.9).split(",")[1]!;
    },
    [bg, ink, words, year] as const,
  );
  return Buffer.from(base64, "base64");
}

export type Seeded = { email: string; photo: string; plain: string };

/**
 * One believable household: two places, the twelve wines above (some with a label photo, a drinking window or a
 * place on the wishlist) and two bottles opened and rated. Returns who it belongs to and two of its wines.
 */
export async function seedRedesignCellar(page: Page, request: APIRequestContext): Promise<Seeded> {
  const { email, householdId } = await arrive(page, "redesign");
  const { call, token } = await apiClient(request, email);
  const place = (label: string, kind: string, rows: number, cols: number) =>
    call<{ id: string }>("post", "/storage", { label, kind, rows, cols }, 201).then((r) => r.body);
  const fridge = await place("Wijnklimaatkast", "fridge", 6, 8);
  const rack = await place("Kelderrek eiken", "rack", 5, 10);
  const vintages: Record<string, { vintage: string; bottles: string[] }> = {};
  for (const [i, w] of REDESIGN_WINES.entries()) {
    const wine = (
      await call<{ id: string }>(
        "post",
        "/wines",
        {
          producer: w.producer,
          name: w.name,
          type: w.type,
          countryCode: w.countryCode,
          region: w.region,
        },
        201,
      )
    ).body;
    const added = (
      await call<{ bottleIds: string[] }>(
        "post",
        "/bottles",
        {
          wineId: wine.id,
          year: w.year,
          quantity: w.n,
          locationId: i % 3 === 2 ? rack.id : fridge.id,
          ...(w.priceCents ? { priceCents: w.priceCents } : {}),
        },
        201,
      )
    ).body;
    const [v] = await sql<{ vintage_id: string }>(
      "select vintage_id from public.bottles where id = $1",
      [added.bottleIds[0]],
    );
    vintages[w.name] = { vintage: v!.vintage_id, bottles: added.bottleIds };
    if (w.label) {
      const photo = await labelPhoto(page, w.label, String(w.year ?? "NV"));
      const res = await request.post("/api/v1/images", {
        headers: bearer(token),
        multipart: {
          photo: { name: "photo.jpg", mimeType: "image/jpeg", buffer: photo },
          thumb: { name: "thumb.jpg", mimeType: "image/jpeg", buffer: photo },
          side: "front",
          blurColor: w.label[0],
        },
      });
      expect(res.status()).toBe(201);
      const stored = (await res.json()) as { id: string };
      await call("put", `/cellar/${v!.vintage_id}/photo`, { imageId: stored.id }, 200);
    }
    if (w.window) await aiWindow(householdId, w.name, w.window[0], w.window[1]);
    if (w.wish)
      await call("post", "/wishlist", { wineId: wine.id, year: w.year ?? undefined }, 201);
  }
  // two bottles opened and rated: the journal, the taste profile and Home's "opened lately" have something to show
  for (const [name, score] of [
    ["Tignanello", 9],
    ["Sancerre Les Monts Damnés", 7],
  ] as const) {
    const bottle = vintages[name]!.bottles[0]!;
    await call("patch", `/bottles/${bottle}`, { action: "open" }, 200);
    await call("put", `/bottles/${bottle}/tasting`, { score }, 200);
  }
  return {
    email,
    photo: vintages["Château Musar Rouge"]!.vintage,
    plain: vintages["Tignanello"]!.vintage,
  };
}

const COUNTRY_CODE: Record<string, string> = {
  Frankrijk: "FR",
  Italië: "IT",
  Spanje: "ES",
  Duitsland: "DE",
  Argentinië: "AR",
  Nederland: "NL",
  Portugal: "PT",
};

/**
 * The made-up cellar of the screen prototypes (src/features/design/prototypes/data.ts), put into a real household
 * of the local stack: the same twelve wines, counts, prices, racks and rack places, and each wine's drinking window.
 * So a picture of a production page and a picture of a prototype show the same cellar (phase 1d's comparison).
 * What production derives itself (the drink stage of today, the choice for tonight) is production's own; the
 * prototype's ratings and favourites are not copied, because a rating needs an opened bottle and would change the
 * counts.
 */
export async function seedPrototypeCellar(page: Page, request: APIRequestContext): Promise<Seeded> {
  const { email, householdId } = await arrive(page, "redesign-proto");
  // the name the prototypes greet
  await sql(
    "update public.profiles set display_name = 'Sam' where id = (select id from auth.users where email = $1)",
    [email],
  );
  const { call, token } = await apiClient(request, email);
  const racks: Record<string, string> = {};
  for (const rack of RACKS) {
    const kind = rack.name === "Wijnklimaatkast" ? "fridge" : "rack";
    const made = await call<{ id: string }>(
      "post",
      "/storage",
      { label: rack.name, kind, rows: rack.rows, cols: rack.cols },
      201,
    );
    racks[rack.name] = made.body.id;
  }
  const vintages: Record<string, string> = {};
  for (const w of WINES) {
    const code = COUNTRY_CODE[w.country];
    if (!code) throw new Error(`no country code for ${w.country}`);
    const wine = (
      await call<{ id: string }>(
        "post",
        "/wines",
        { producer: w.producer, name: w.name, type: w.type, countryCode: code, region: w.region },
        201,
      )
    ).body;
    // Bottle by bottle, each on the exact place the prototype draws it: a wine's bottles lie side by side from its
    // first place, row after row (as `slotsOf` lays them out).
    const rack = w.place ? RACKS.find((r) => r.name === w.place!.rack)! : null;
    const start = w.place && rack ? (w.place.row - 1) * rack.cols + (w.place.col - 1) : 0;
    const bottleIds: string[] = [];
    for (let k = 0; k < (rack ? w.bottles : 1); k++) {
      const at = start + k;
      const one = await call<{ bottleIds: string[] }>(
        "post",
        "/bottles",
        {
          wineId: wine.id,
          year: w.year,
          quantity: rack ? 1 : w.bottles,
          priceCents: w.price * 100,
          ...(rack && w.place
            ? {
                locationId: racks[w.place.rack],
                slot: { row: Math.floor(at / rack.cols) + 1, col: (at % rack.cols) + 1 },
              }
            : {}),
        },
        201,
      );
      bottleIds.push(...one.body.bottleIds);
    }
    const added = { bottleIds };
    const [v] = await sql<{ vintage_id: string }>(
      "select vintage_id from public.bottles where id = $1",
      [added.bottleIds[0]],
    );
    vintages[w.id] = v!.vintage_id;
    await aiWindow(householdId, w.name, w.window.ready, w.window.end);
  }
  // the one wine the prototype shows with a label print gets a drawn test label here
  const first = WINES[0]!;
  const photo = await labelPhoto(
    page,
    ["#efe6d2", "#2b1b14", "HAUTES PIERRES"],
    String(first.year),
  );
  const res = await request.post("/api/v1/images", {
    headers: bearer(token),
    multipart: {
      photo: { name: "photo.jpg", mimeType: "image/jpeg", buffer: photo },
      thumb: { name: "thumb.jpg", mimeType: "image/jpeg", buffer: photo },
      side: "front",
      blurColor: "#efe6d2",
    },
  });
  expect(res.status()).toBe(201);
  const stored = (await res.json()) as { id: string };
  await call("put", `/cellar/${vintages[first.id]}/photo`, { imageId: stored.id }, 200);
  return { email, photo: vintages[first.id]!, plain: vintages[WINES[1]!.id]! };
}

/**
 * A backup of `bottles` bottles for the importer: wines of 8..17 bottles each in racks of 20 × 25, the same shape
 * e2e/perf.spec.ts measures the server with. Wine names of everyday length instead of "Cuvée 12", so a card or a row
 * is as tall and as wide as a real one.
 */
export function bigCellarBackup(bottles: number) {
  const flessen: Array<Record<string, unknown>> = [];
  const countries = ["Frankrijk", "Italië", "Spanje", "Duitsland", "Portugal"];
  const colours = ["rood", "rood", "wit", "mousserend", "rose"];
  const names = [
    "Chablis Premier Cru Montée de Tonnerre",
    "Barolo Riserva",
    "Rioja Gran Reserva",
    "Riesling Spätlese",
    "Douro Tinto Reserva",
    "Sancerre Les Monts Damnés",
    "Brunello di Montalcino",
  ];
  let left = bottles;
  let nextSpot = 0;
  for (let i = 0; left > 0; i++) {
    const quantity = Math.min(left, 8 + ((i * 7) % 10));
    left -= quantity;
    const rack = Math.floor(nextSpot / 500) + 1;
    const spot = nextSpot % 500;
    nextSpot += quantity;
    flessen.push({
      id: `w${i}`,
      naam: `${names[i % names.length]} ${i}`,
      producent: `Domaine ${i % 40}`,
      land: countries[i % countries.length],
      regio: `Region ${i % 12}`,
      kleur: colours[i % colours.length],
      jaargang: 1995 + (i % 28),
      aantal: quantity,
      aankoopPrijs: 12 + (i % 60),
      favoriet: i % 9 === 0,
      locatie: {
        kelder: "Kelder",
        rek: String(rack),
        rij: Math.floor(spot / 25) + 1,
        vak: (spot % 25) + 1,
      },
    });
  }
  return { app: "wijnkelder", flessen, notities: [], historie: [] };
}
