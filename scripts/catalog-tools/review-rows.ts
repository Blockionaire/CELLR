/**
 * From a scenario to the rows the database gets (pure: the same scenario, moment and members give the same rows).
 *
 * The rows mirror what the app writes when a person builds this cellar by hand: a household-owned (provisional)
 * producer and wine, a vintage, one row per bottle on its spot, a place with its template and zones, a tasting per
 * opened bottle, a stored profile. What only the database knows (normalised names, the checks on spots and zones)
 * is left to its own triggers, so a row the app could not have written is refused there.
 */
import {
  PROFILE_VERSION,
  STORAGE_APPEARANCE_VERSION,
  STORAGE_TEMPLATES,
  defaultAppearance,
  defaultZones,
  type InsightOutput,
  type WineType,
} from "@cellr/domain";
import {
  DEFAULT_BOUGHT_DAYS_AGO,
  REVIEW_MODEL,
  REVIEW_NAME_PREFIX,
  reviewHouseholdId,
  reviewId,
  type ReviewPlace,
  type ReviewProfile,
  type ReviewScenario,
  type ReviewVintage,
  type ReviewWine,
} from "./review-model";

export type Row = Record<string, unknown>;

/** Rows per table, in the order they are inserted. */
export interface ReviewRows {
  households: Row[];
  household_members: Row[];
  cellars: Row[];
  cellar_locations: Row[];
  cellar_location_zones: Row[];
  producers: Row[];
  wines: Row[];
  wine_vintages: Row[];
  bottles: Row[];
  bottle_extras: Row[];
  tastings: Row[];
  vintage_insights: Row[];
  vintage_valuations: Row[];
  wishlist_items: Row[];
  favorites: Row[];
}
export const REVIEW_TABLES = [
  "households",
  "household_members",
  "cellars",
  "cellar_locations",
  "cellar_location_zones",
  "producers",
  "wines",
  "wine_vintages",
  "bottles",
  "bottle_extras",
  "tastings",
  "vintage_insights",
  "vintage_valuations",
  "wishlist_items",
  "favorites",
] as const satisfies ReadonlyArray<keyof ReviewRows>;

export const emptyRows = (): ReviewRows =>
  Object.fromEntries(REVIEW_TABLES.map((t) => [t, [] as Row[]])) as unknown as ReviewRows;

export interface BuildOptions {
  /** The moment of seeding: every relative year and day is counted from it. */
  now: Date;
  /** The reviewers (auth user ids): owners of every review household, and the authors of its tastings. */
  members: readonly string[];
}

const DAY = 86_400_000;
const cents = (eur: number) => Math.round(eur * 100);

// ---- A profile's words ---------------------------------------------------------------------------------------------

type ProfileWords = Required<Omit<ReviewProfile, "summary" | "confidence">>;

const dry = (body: number, tannin: number | null, acidity: number) => ({
  body,
  tannin,
  sweetness: 1,
  acidity,
});

/** What a profile says when the scenario does not: plausible for the wine type, and plainly generic. */
export const PROFILE_DEFAULTS: Readonly<Record<WineType, ProfileWords>> = {
  red: {
    style: "Droge, volle rode wijn",
    grapes: [],
    tasting: "Rijp donker fruit, een vleug hout en soepele tannines.",
    serving: { minC: 16, maxC: 18 },
    decantMinutes: 45,
    abvPercent: 13.5,
    pairings: ["Stoofvlees", "Lamsbout", "Oude kaas"],
    pairingKinds: ["beef", "lamb", "cheese"],
    aging: "Wint aan diepte met een paar jaar kelderrust en blijft daarna jaren mooi.",
    structure: dry(4, 4, 3),
    flavors: [
      { group: "black_fruit", notes: ["zwarte bes", "braam"] },
      { group: "oak", notes: ["ceder", "vanille"] },
      { group: "earth", notes: ["leer", "tabak"] },
    ],
  },
  white: {
    style: "Droge, frisse witte wijn",
    grapes: [],
    tasting: "Citrus, wit fruit en een frisse, minerale afdronk.",
    serving: { minC: 9, maxC: 11 },
    decantMinutes: null,
    abvPercent: 12.5,
    pairings: ["Gegrilde vis", "Schaaldieren", "Geitenkaas"],
    pairingKinds: ["fish", "shellfish", "cheese"],
    aging: "Op zijn best in de eerste jaren; de betere flessen winnen aan complexiteit.",
    structure: dry(3, null, 4),
    flavors: [
      { group: "citrus", notes: ["citroen", "limoen"] },
      { group: "tree_fruit", notes: ["groene appel", "peer"] },
      { group: "mineral", notes: ["natte steen"] },
    ],
  },
  rose: {
    style: "Droge, lichte rosé",
    grapes: [],
    tasting: "Aardbei, grapefruit en een droge, frisse afdronk.",
    serving: { minC: 8, maxC: 10 },
    decantMinutes: null,
    abvPercent: 12.5,
    pairings: ["Salade niçoise", "Gegrilde garnalen", "Zomerse borrel"],
    pairingKinds: ["fish", "shellfish", "vegetarian"],
    aging: "Gemaakt om jong te drinken, binnen een jaar of twee na de oogst.",
    structure: dry(2, 1, 3),
    flavors: [
      { group: "red_fruit", notes: ["aardbei", "framboos"] },
      { group: "citrus", notes: ["grapefruit"] },
    ],
  },
  sparkling: {
    style: "Droge mousserende wijn, traditionele methode",
    grapes: [],
    tasting: "Groene appel, brioche en een fijne mousse.",
    serving: { minC: 7, maxC: 9 },
    decantMinutes: null,
    abvPercent: 12,
    pairings: ["Oesters", "Gerookte zalm", "Aperitief"],
    pairingKinds: ["shellfish", "fish", "aperitif"],
    aging: "Klaar om te drinken bij aankoop; jaargangswijnen winnen aan diepte.",
    structure: dry(2, null, 5),
    flavors: [
      { group: "tree_fruit", notes: ["groene appel"] },
      { group: "citrus", notes: ["citroen"] },
      { group: "mineral", notes: ["krijt"] },
    ],
  },
  orange: {
    style: "Droge oranje wijn met schilcontact",
    grapes: [],
    tasting: "Gedroogde abrikoos, thee en een licht bittertje.",
    serving: { minC: 12, maxC: 14 },
    decantMinutes: 30,
    abvPercent: 12.5,
    pairings: ["Geroosterde groenten", "Harde kaas", "Kruidige gerechten"],
    pairingKinds: ["vegetarian", "cheese", "spicy"],
    aging: "Een paar jaar houdbaar; de structuur van de schillen beschermt de wijn.",
    structure: dry(3, 3, 3),
    flavors: [
      { group: "dried_fruit", notes: ["gedroogde abrikoos"] },
      { group: "herbal", notes: ["thee", "salie"] },
    ],
  },
  dessert: {
    style: "Edelzoete witte wijn",
    grapes: [],
    tasting: "Honing, abrikoos en sinaasappelschil, gedragen door frisse zuren.",
    serving: { minC: 8, maxC: 10 },
    decantMinutes: null,
    abvPercent: 13,
    pairings: ["Blauwschimmelkaas", "Tarte tatin", "Foie gras"],
    pairingKinds: ["cheese", "dessert"],
    aging: "Kan tientallen jaren rijpen; de suikers en zuren houden de wijn levend.",
    structure: { body: 5, tannin: null, sweetness: 5, acidity: 4 },
    flavors: [
      { group: "dried_fruit", notes: ["gedroogde abrikoos", "honing"] },
      { group: "citrus", notes: ["sinaasappelschil"] },
    ],
  },
  fortified: {
    style: "Versterkte, zoete rode wijn",
    grapes: [],
    tasting: "Pruimen, chocolade en specerijen; krachtig en lang.",
    serving: { minC: 16, maxC: 18 },
    decantMinutes: 120,
    abvPercent: 20,
    pairings: ["Stilton", "Pure chocolade", "Noten"],
    pairingKinds: ["cheese", "dessert"],
    aging: "Gebouwd voor decennia; jonge flessen vragen geduld.",
    structure: { body: 5, tannin: 4, sweetness: 4, acidity: 3 },
    flavors: [
      { group: "dried_fruit", notes: ["pruim", "vijg"] },
      { group: "spice", notes: ["kaneel", "peper"] },
    ],
  },
};

/** The stored profile of a vintage, exactly as the app keeps one (`InsightOutputSchema`). */
export function profileOutput(
  wine: ReviewWine,
  vintage: ReviewVintage,
  year: number,
): InsightOutput {
  const words = { ...PROFILE_DEFAULTS[wine.type], ...vintage.profile };
  const { confidence, summary, ...rest } = words;
  return {
    summary:
      summary ??
      `${wine.name} van ${wine.producer}${wine.region ? ` uit ${wine.region}` : ""}. Een verzonnen wijn voor de reviewkelder.`,
    ...rest,
    drinkWindow: vintage.window
      ? { from: year + vintage.window[0], until: year + vintage.window[1] }
      : null,
    // the current version, marked as researched: the app treats such a profile as final and never asks a model
    // to write it again (profileUpgrade), so the made-up words stay as they are
    version: PROFILE_VERSION,
    value: null,
    confidence: confidence ?? "high",
    evidence: null,
    researched: true,
    sources: [],
  };
}

// ---- Spots ---------------------------------------------------------------------------------------------------------

/** Hands out the spots of one place: from a given spot onwards, or the first free ones, shelf by shelf. */
function spotsOf(place: ReviewPlace) {
  const taken = new Set<number>();
  const total = place.rows * place.cols;
  return (n: number, at?: readonly [number, number]): Array<{ row: number; col: number }> => {
    const out: Array<{ row: number; col: number }> = [];
    let i = at ? (at[0] - 1) * place.cols + (at[1] - 1) : 0;
    if (at && (at[0] < 1 || at[0] > place.rows || at[1] < 1 || at[1] > place.cols))
      throw new Error(`place ${place.key}: no spot ${at[0]}:${at[1]}`);
    for (; out.length < n && i < total; i++) {
      if (taken.has(i)) continue;
      taken.add(i);
      out.push({ row: Math.floor(i / place.cols) + 1, col: (i % place.cols) + 1 });
    }
    if (out.length < n) throw new Error(`place ${place.key}: no room for ${n} more bottles`);
    return out;
  };
}

// ---- One scenario --------------------------------------------------------------------------------------------------

export function buildScenario(scenario: ReviewScenario, options: BuildOptions): ReviewRows {
  const rows = emptyRows();
  const { now, members } = options;
  const year = now.getUTCFullYear();
  const ago = (days: number) => new Date(now.getTime() - days * DAY).toISOString();
  const household = reviewHouseholdId(scenario.n);
  const id = (...parts: Array<string | number>) => reviewId(scenario.key, ...parts);

  rows.households.push({
    id: household,
    name: `${REVIEW_NAME_PREFIX}${scenario.name}`,
    currency: "EUR",
    // made by nobody: the mark of a seeded household (the app always records who made one)
    created_by: null,
    // the newest of a reviewer's households, so their own stays the one the app falls back to
    created_at: now.toISOString(),
  });
  for (const user of members)
    rows.household_members.push({
      household_id: household,
      user_id: user,
      role: "owner",
      joined_at: now.toISOString(),
    });

  // places
  const spots = new Map<string, ReturnType<typeof spotsOf>>();
  const cellar = id("cellar");
  if (scenario.places.length > 0)
    rows.cellars.push({ id: cellar, household_id: household, name: "Cellar", created_by: null });
  scenario.places.forEach((place, order) => {
    const template = place.template ? STORAGE_TEMPLATES[place.template] : null;
    const kind = template ? template.kind : place.kind;
    if (!kind) throw new Error(`place ${place.key}: a place without a template needs a kind`);
    const location = id("place", place.key);
    spots.set(place.key, spotsOf(place));
    rows.cellar_locations.push({
      id: location,
      cellar_id: cellar,
      household_id: household,
      label: place.label,
      kind,
      grid_rows: place.rows,
      grid_cols: place.cols,
      sort_order: order,
      template: template?.id ?? null,
      cell_capacity: 1,
      slot_semantics: template?.semantics ?? null,
      appearance: template
        ? place.appearance
          ? { v: STORAGE_APPEARANCE_VERSION, ...place.appearance }
          : defaultAppearance(template.id)
        : null,
      created_at: ago(DEFAULT_BOUGHT_DAYS_AGO + order),
    });
    const zones = template ? (place.zones ?? defaultZones(template, place.rows)) : [];
    zones.forEach((zone, i) =>
      rows.cellar_location_zones.push({
        id: id("zone", place.key, i + 1),
        location_id: location,
        household_id: household,
        zone_index: i + 1,
        from_row: zone.fromRow,
        to_row: zone.toRow,
        purpose: zone.purpose,
        target_temp_c: zone.targetTempC,
      }),
    );
  });

  // wines
  const producers = new Map<string, string>();
  for (const wine of scenario.wines) {
    const country = wine.countryCode ?? null;
    const producerKey = `${wine.producer}|${country ?? ""}`;
    let producer = producers.get(producerKey);
    if (!producer) {
      producer = id("producer", producerKey);
      producers.set(producerKey, producer);
      rows.producers.push({
        id: producer,
        name: wine.producer,
        country_code: country,
        status: "provisional",
        owner_household_id: household,
        origin: "user_entered",
        created_by: null,
      });
    }
    const wineId = id("wine", wine.key);
    const bought = wine.vintages.flatMap((v) =>
      v.lots.map((l) => l.boughtDaysAgo ?? DEFAULT_BOUGHT_DAYS_AGO),
    );
    rows.wines.push({
      id: wineId,
      producer_id: producer,
      name: wine.name,
      wine_type: wine.type,
      country_code: country,
      region: wine.region ?? null,
      appellation: wine.appellation ?? null,
      status: "provisional",
      owner_household_id: household,
      origin: "user_entered",
      created_by: null,
      created_at: ago(bought.length > 0 ? Math.max(...bought) : 30),
    });
    if (wine.favourite)
      for (const user of members)
        rows.favorites.push({ user_id: user, wine_id: wineId, created_at: ago(20) });
    if (wine.wish)
      rows.wishlist_items.push({
        id: id("wish", wine.key),
        household_id: household,
        wine_id: wineId,
        year: wine.wish.age === undefined ? null : year - wine.wish.age,
        note: wine.wish.note ?? null,
        max_price_cents: wine.wish.maxPriceEur === undefined ? null : cents(wine.wish.maxPriceEur),
        added_by: null,
        created_at: ago(15),
      });

    for (const vintage of wine.vintages) {
      const vKey = vintage.age === null ? "nv" : `age-${vintage.age}`;
      const vintageId = id("vintage", wine.key, vKey);
      rows.wine_vintages.push({
        id: vintageId,
        wine_id: wineId,
        year: vintage.age === null ? null : year - vintage.age,
      });

      const bottle = (
        key: Array<string | number>,
        lot: ReviewVintage["lots"][number],
        over: Row,
      ) => {
        const added = ago(lot.boughtDaysAgo ?? DEFAULT_BOUGHT_DAYS_AGO);
        const bottleId = id("bottle", wine.key, vKey, ...key);
        rows.bottles.push({
          id: bottleId,
          household_id: household,
          vintage_id: vintageId,
          format_ml: lot.formatMl ?? 750,
          status: "in_cellar",
          location_id: null,
          loc_row: null,
          loc_col: null,
          loc_index: 1,
          purchase_price_cents: lot.priceEur === undefined ? null : cents(lot.priceEur),
          currency: lot.priceEur === undefined ? null : "EUR",
          purchased_at: added.slice(0, 10),
          purchased_from: lot.from ?? null,
          notes: lot.notes ?? null,
          added_by: null,
          opened_at: null,
          opened_by: null,
          created_at: added,
          updated_at: added,
          ...over,
        });
        return bottleId;
      };

      vintage.lots.forEach((lot, lotIndex) => {
        const take = lot.place ? spots.get(lot.place) : null;
        if (lot.place && !take) throw new Error(`${wine.key}: no place "${lot.place}"`);
        const placed = take ? take(lot.n, lot.at) : [];
        for (let k = 0; k < lot.n; k++) {
          const spot = placed[k];
          const bottleId = bottle(
            ["lot", lotIndex, k],
            lot,
            spot
              ? { location_id: id("place", lot.place!), loc_row: spot.row, loc_col: spot.col }
              : {},
          );
          const reserved = k === 0 ? lot.reserved : undefined;
          if (lot.gift || reserved)
            rows.bottle_extras.push({
              bottle_id: bottleId,
              household_id: household,
              acquired_how: lot.gift ? "gift" : null,
              gift_from: lot.gift ?? null,
              occasion_title: reserved?.title ?? null,
              occasion_on:
                reserved && reserved.inDays !== null ? ago(-reserved.inDays).slice(0, 10) : null,
            });
        }
      });

      // bottles that left the cellar: bought with the first lot, and gone on their day
      (vintage.gone ?? []).forEach((gone, k) => {
        const lot = vintage.lots[0] ?? { n: 1 };
        const left = ago(gone.daysAgo);
        const status = gone.status ?? "opened";
        const bottleId = bottle(
          ["gone", k],
          {
            ...lot,
            boughtDaysAgo: Math.max(lot.boughtDaysAgo ?? DEFAULT_BOUGHT_DAYS_AGO, gone.daysAgo + 1),
          },
          { status, opened_at: status === "opened" ? left : null, updated_at: left },
        );
        const says =
          gone.score !== undefined || gone.note !== undefined || gone.descriptors?.length;
        if (status === "opened" && says)
          for (const user of members)
            rows.tastings.push({
              id: id("tasting", wine.key, vKey, k, user),
              household_id: household,
              vintage_id: vintageId,
              bottle_id: bottleId,
              user_id: user,
              score: gone.score ?? null,
              descriptors: gone.descriptors ?? [],
              note: gone.note ?? null,
              tasted_at: left,
              created_at: left,
            });
      });

      if (vintage.window || vintage.profile)
        rows.vintage_insights.push({
          id: id("profile", wine.key, vKey),
          household_id: household,
          vintage_id: vintageId,
          output: profileOutput(wine, vintage, year),
          model: REVIEW_MODEL,
          generated_at: ago(30),
          my_value_cents: null,
        });

      if (vintage.valueEur) {
        const [low, high] = vintage.valueEur;
        // a short history that ends at today's estimate
        [
          [365, 0.88],
          [180, 0.95],
          [10, 1],
        ].forEach(([days, share], i) =>
          rows.vintage_valuations.push({
            id: id("value", wine.key, vKey, i),
            household_id: household,
            vintage_id: vintageId,
            low_cents: cents(low * share!),
            high_cents: cents(high * share!),
            currency: "EUR",
            basis: "Verzonnen waarde voor de reviewkelder.",
            sources: [],
            model: REVIEW_MODEL,
            valued_at: ago(days!),
          }),
        );
      }
    }
  }
  return rows;
}

/** Every scenario's rows together. */
export function buildReviewRows(
  scenarios: readonly ReviewScenario[],
  options: BuildOptions,
): ReviewRows {
  const all = emptyRows();
  for (const scenario of scenarios) {
    const one = buildScenario(scenario, options);
    for (const table of REVIEW_TABLES) all[table].push(...one[table]);
  }
  return all;
}

/** What a freshly seeded scenario holds, for the check's report. Counts only. */
export interface ScenarioCounts {
  places: number;
  wines: number;
  bottles_in_cellar: number;
  bottles_placed: number;
  bottles_gone: number;
  profiles: number;
  wishlist: number;
}
export function expectedCounts(scenario: ReviewScenario, now: Date): ScenarioCounts {
  return countsOf(buildScenario(scenario, { now, members: [] }));
}

/** What a household's rows hold, counted. */
export function countsOf(
  rows: Pick<
    ReviewRows,
    "cellar_locations" | "wines" | "bottles" | "vintage_insights" | "wishlist_items"
  >,
): ScenarioCounts {
  const inCellar = rows.bottles.filter((b) => b.status === "in_cellar");
  return {
    places: rows.cellar_locations.length,
    wines: rows.wines.length,
    bottles_in_cellar: inCellar.length,
    bottles_placed: inCellar.filter((b) => b.location_id !== null && b.location_id !== undefined)
      .length,
    bottles_gone: rows.bottles.length - inCellar.length,
    profiles: rows.vintage_insights.length,
    wishlist: rows.wishlist_items.length,
  };
}

// ---- Comparing with what is there ------------------------------------------------------------------------------------

/** What names a row of each table (the primary key; `id` where it is not listed). */
export const ROW_KEY: Readonly<Partial<Record<keyof ReviewRows, readonly string[]>>> = {
  household_members: ["household_id", "user_id"],
  bottle_extras: ["bottle_id"],
  favorites: ["user_id", "wine_id"],
};
const keyOf = (table: keyof ReviewRows, row: Row) =>
  (ROW_KEY[table] ?? ["id"]).map((c) => String(row[c])).join("|");

/** A moment as the seed writes it (toISOString) or the database gives it back (to_jsonb of a timestamptz). */
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}(:\d{2})?)$/;

/** One JSON text for equal values: object keys sorted, undefined left out (as JSON and jsonb leave it out). */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(",")}}`;
  return JSON.stringify(value ?? null);
}

/** Whether a stored value is the one the seed wrote: the same moment in another notation is the same. */
export function sameValue(written: unknown, stored: unknown): boolean {
  if (
    typeof written === "string" &&
    typeof stored === "string" &&
    MOMENT.test(written) &&
    MOMENT.test(stored)
  )
    return Date.parse(written) === Date.parse(stored);
  return canonical(written) === canonical(stored);
}

/**
 * The tables in which a household's rows (as the database gives them back, to_jsonb per row) are not the ones a seed
 * writes: a row missing, a row more, or a value the seed wrote that is now different. A column the seed does not
 * write (one the database fills itself, such as a normalised name or the moment of the last change) is not compared.
 */
export function differingTables(
  expected: ReviewRows,
  stored: Readonly<Partial<Record<keyof ReviewRows, readonly Row[]>>>,
): Array<keyof ReviewRows> {
  return REVIEW_TABLES.filter((table) => {
    const want = new Map(expected[table].map((r) => [keyOf(table, r), r]));
    const have = stored[table] ?? [];
    if (have.length !== want.size) return true;
    return have.some((row) => {
      const written = want.get(keyOf(table, row));
      return (
        !written ||
        Object.entries(written).some(([column, value]) => !sameValue(value, row[column]))
      );
    });
  });
}
