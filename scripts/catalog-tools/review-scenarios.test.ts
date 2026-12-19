import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DESCRIPTORS,
  InsightOutputSchema,
  PROFILE_VERSION,
  StorageConfigSchema,
  STORAGE_TEMPLATES,
  WINE_TYPES,
  assessDrink,
  checkZones,
  drinkStatus,
  profileUpgrade,
  resolveStorage,
  type InsightOutput,
} from "@cellr/domain";
import { redactDir } from "./redact-results";
import {
  REVIEW_HOUSEHOLD_LIKE,
  REVIEW_NAME_PREFIX,
  isReviewHouseholdId,
  reviewHouseholdId,
  reviewId,
} from "./review-model";
import {
  REVIEW_TABLES,
  buildReviewRows,
  buildScenario,
  countsOf,
  differingTables,
  expectedCounts,
  sameValue,
  type ReviewRows,
} from "./review-rows";
import { REVIEW_SCENARIOS } from "./review-scenarios";
import { PRODUCTION_PROJECT_REFS } from "./lib";
import { buildFence, type ForeignKey } from "./review-fence";
import { MAX_LOCK_ROUNDS, lockNamespace, main as reviewSeed, parseEmails } from "./review-seed";
import { approvedTargets } from "./target";

const NOW = new Date("2026-12-13T12:00:00Z");
const MEMBERS = ["aaaaaaaa-0000-0000-0000-000000000001", "aaaaaaaa-0000-0000-0000-000000000002"];
const build = (now = NOW, members = MEMBERS) => buildReviewRows(REVIEW_SCENARIOS, { now, members });
const scenario = (key: string) => REVIEW_SCENARIOS.find((s) => s.key === key)!;
const rowsOf = (key: string, now = NOW) => buildScenario(scenario(key), { now, members: MEMBERS });
type Row = Record<string, unknown>;

describe("the review namespace", () => {
  it("household ids have one exact shape, and nothing the seed makes inside a household has it", () => {
    expect(reviewHouseholdId(1)).toBe("eeeeeeee-0000-4000-8000-000000000001");
    expect(reviewHouseholdId(255)).toBe("eeeeeeee-0000-4000-8000-0000000000ff");
    expect(() => reviewHouseholdId(0)).toThrow();
    expect(() => reviewHouseholdId(256)).toThrow();
    expect(isReviewHouseholdId(reviewHouseholdId(5))).toBe(true);
    // the load seed's households and the app's random ids are never in it
    expect(isReviewHouseholdId("cccccccc-0000-0000-0000-000000000001")).toBe(false);
    expect(isReviewHouseholdId("dddddddd-0000-0000-0000-000000000200")).toBe(false);
    expect(isReviewHouseholdId("eeeeeeee-0000-4000-8000-000000000001x")).toBe(false);
    expect(REVIEW_HOUSEHOLD_LIKE.startsWith("eeeeeeee-0000-4000-8000-")).toBe(true);
    const rows = build();
    const prefix = REVIEW_HOUSEHOLD_LIKE.slice(0, -1);
    for (const table of REVIEW_TABLES)
      for (const row of rows[table] as Row[])
        if (table !== "households" && typeof row.id === "string")
          expect(row.id.startsWith(prefix)).toBe(false);
    expect(rows.households.every((h) => isReviewHouseholdId(String(h.id)))).toBe(true);
  });

  it("an id depends only on what it names: the same on every run, and unlike any other", () => {
    expect(reviewId("small", "wine", "chablis")).toBe(reviewId("small", "wine", "chablis"));
    expect(reviewId("small", "wine", "chablis")).not.toBe(reviewId("filled", "wine", "chablis"));
    expect(reviewId("a", "b")).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});

describe("the scenarios", () => {
  it("each has its own number, key and name; a number is never reused", () => {
    const numbers = REVIEW_SCENARIOS.map((s) => s.n);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(new Set(REVIEW_SCENARIOS.map((s) => s.key)).size).toBe(numbers.length);
    expect(new Set(REVIEW_SCENARIOS.map((s) => s.name)).size).toBe(numbers.length);
    // the numbers that were seeded: changing one moves a household, so this list only ever grows
    expect(REVIEW_SCENARIOS.map((s) => `${s.n}:${s.key}`)).toEqual([
      "1:empty",
      "2:small",
      "3:filled",
      "4:no-windows",
      "5:edge",
    ]);
    for (const s of REVIEW_SCENARIOS)
      expect(`${REVIEW_NAME_PREFIX}${s.name}`.length).toBeLessThanOrEqual(80);
  });

  it("what the review of today needs is there", () => {
    expect(expectedCounts(scenario("empty"), NOW)).toEqual({
      places: 0,
      wines: 0,
      bottles_in_cellar: 0,
      bottles_placed: 0,
      bottles_gone: 0,
      profiles: 0,
      wishlist: 0,
    });
    expect(expectedCounts(scenario("small"), NOW)).toMatchObject({
      places: 1,
      wines: 6,
      bottles_in_cellar: 14,
      profiles: 2,
    });
    const filled = expectedCounts(scenario("filled"), NOW);
    expect(filled.places).toBe(4);
    expect(filled.wines).toBe(28);
    expect(filled.bottles_in_cellar).toBe(92);
    expect(filled.bottles_in_cellar - filled.bottles_placed).toBe(4);
    // a cellar the app knows nothing about: not one stored profile
    expect(expectedCounts(scenario("no-windows"), NOW).profiles).toBe(0);
    expect(expectedCounts(scenario("no-windows"), NOW).bottles_in_cellar).toBe(33);
  });

  it("the filled cellar has every wine type and a reliable window in every phase", () => {
    const s = scenario("filled");
    expect(new Set(s.wines.map((w) => w.type))).toEqual(new Set(WINE_TYPES));
    const phases = s.wines.flatMap((w) => w.vintages.flatMap((v) => (v.phase ? [v.phase] : [])));
    for (const phase of ["young", "developing", "peak", "ready", "past"] as const)
      expect(phases.filter((p) => p === phase).length, phase).toBeGreaterThanOrEqual(2);
    // Home has bottles to put forward: at their peak and ready to open
    expect(phases.filter((p) => p === "peak").length).toBeGreaterThanOrEqual(3);
    expect(phases.filter((p) => p === "ready").length).toBeGreaterThanOrEqual(3);
  });

  it("the edge cases reach the limits a screen has to hold", () => {
    const rows = rowsOf("edge");
    const longest = (table: keyof ReviewRows, column: string) =>
      Math.max(...(rows[table] as Row[]).map((r) => String(r[column] ?? "").length));
    expect(longest("producers", "name")).toBe(120);
    expect(longest("wines", "name")).toBe(160);
    expect(longest("wines", "region")).toBe(120);
    expect(longest("wines", "appellation")).toBe(160);
    expect(longest("cellar_locations", "label")).toBe(40);
    expect(longest("bottles", "notes")).toBe(2000);
    expect(longest("bottles", "purchased_from")).toBe(120);
    expect(longest("tastings", "note")).toBe(2000);
    expect(longest("wishlist_items", "note")).toBe(500);
    expect(Math.min(...rows.producers.map((r) => String(r.name).length))).toBe(1);
    expect(new Set(rows.wines.map((w) => w.wine_type))).toEqual(new Set(WINE_TYPES));
    expect(new Set(rows.bottles.map((b) => b.format_ml))).toEqual(
      new Set([187, 375, 750, 1500, 3000]),
    );
    const prices = rows.bottles.map((b) => b.purchase_price_cents);
    expect(prices).toContain(0);
    expect(prices).toContain(null);
    expect(prices).toContain(1_250_000);
    const years = rows.wine_vintages.map((v) => v.year);
    expect(years).toContain(null);
    expect(years).toContain(1961);
    expect(years).toContain(2026);
    // a full place, an empty one, a one-bottle one
    const used = (key: string) => {
      const place = rows.cellar_locations.find((l) => l.id === reviewId("edge", "place", key))!;
      const n = rows.bottles.filter((b) => b.location_id === place.id).length;
      return `${n}/${Number(place.grid_rows) * Number(place.grid_cols)}`;
    };
    expect(used("full")).toBe("12/12");
    expect(used("empty")).toBe("0/24");
    expect(used("one")).toBe("1/1");
    expect(used("big")).toBe("48/240");
  });
});

describe("the rows, against the app's and the database's own rules", () => {
  const rows = build();

  it("every id is unique, and every table's rows have the same columns (one insert per table)", () => {
    const ids = REVIEW_TABLES.flatMap((t) =>
      (rows[t] as Row[]).flatMap((r) => (typeof r.id === "string" ? [r.id] : [])),
    );
    expect(new Set(ids).size).toBe(ids.length);
    for (const table of REVIEW_TABLES) {
      const shapes = new Set((rows[table] as Row[]).map((r) => Object.keys(r).join(",")));
      expect(shapes.size, table).toBeLessThanOrEqual(1);
    }
  });

  it("every reference points at a row of the same household", () => {
    const household = new Map<string, unknown>();
    for (const l of rows.cellar_locations) household.set(String(l.id), l.household_id);
    for (const w of rows.wines) household.set(String(w.id), w.owner_household_id);
    for (const p of rows.producers) household.set(String(p.id), p.owner_household_id);
    for (const w of rows.wines)
      expect(household.get(String(w.producer_id))).toBe(w.owner_household_id);
    const vintage = new Map(
      rows.wine_vintages.map((v) => [String(v.id), household.get(String(v.wine_id))]),
    );
    const bottle = new Map(rows.bottles.map((b) => [String(b.id), b]));
    for (const b of rows.bottles) {
      expect(vintage.get(String(b.vintage_id))).toBe(b.household_id);
      if (b.location_id) expect(household.get(String(b.location_id))).toBe(b.household_id);
    }
    for (const t of rows.tastings) {
      const b = bottle.get(String(t.bottle_id))!;
      expect(b.household_id).toBe(t.household_id);
      expect(b.vintage_id).toBe(t.vintage_id);
      expect(b.status).toBe("opened");
    }
    for (const x of rows.bottle_extras)
      expect(bottle.get(String(x.bottle_id))!.household_id).toBe(x.household_id);
    for (const i of rows.vintage_insights)
      expect(vintage.get(String(i.vintage_id))).toBe(i.household_id);
    for (const v of rows.vintage_valuations)
      expect(vintage.get(String(v.vintage_id))).toBe(v.household_id);
    for (const w of rows.wishlist_items)
      expect(household.get(String(w.wine_id))).toBe(w.household_id);
  });

  it("a place is one the Rack Builder could have saved: its template, size, zones and look", () => {
    for (const s of REVIEW_SCENARIOS) {
      expect(new Set(s.places.map((p) => p.label)).size, s.key).toBe(s.places.length);
      const built = buildScenario(s, { now: NOW, members: [] });
      for (const place of built.cellar_locations) {
        expect(String(place.label).trim().length).toBeGreaterThan(0);
        expect(String(place.label).length).toBeLessThanOrEqual(40);
        const zones = built.cellar_location_zones
          .filter((z) => z.location_id === place.id)
          .sort((a, b) => Number(a.zone_index) - Number(b.zone_index))
          .map((z) => ({
            fromRow: z.from_row,
            toRow: z.to_row,
            purpose: z.purpose,
            targetTempC: z.target_temp_c,
          }));
        if (place.template === null) {
          expect(place.slot_semantics).toBeNull();
          expect(place.appearance).toBeNull();
          expect(zones).toEqual([]);
          continue;
        }
        const template = STORAGE_TEMPLATES[place.template as keyof typeof STORAGE_TEMPLATES];
        expect(place.kind).toBe(template.kind);
        expect(place.slot_semantics).toBe(template.semantics);
        const config = StorageConfigSchema.safeParse({
          structure: {
            template: place.template,
            rows: place.grid_rows,
            cols: place.grid_cols,
            cellCapacity: place.cell_capacity,
            zones,
          },
          appearance: place.appearance,
        });
        expect(config.success, `${s.key}/${String(place.label)}: ${config.error?.message}`).toBe(
          true,
        );
        expect(checkZones(template, Number(place.grid_rows), zones as never)).toBeNull();
        // read back as the app reads a stored place: nothing it has to guess or replace
        const resolved = resolveStorage({
          kind: place.kind as never,
          rows: Number(place.grid_rows),
          cols: Number(place.grid_cols),
          template: String(place.template),
          cellCapacity: Number(place.cell_capacity),
          semantics: String(place.slot_semantics),
          zones: zones as never,
          appearance: place.appearance,
        });
        expect(resolved.fallbacks, `${s.key}/${String(place.label)}`).toEqual([]);
      }
    }
  });

  it("a bottle in the cellar is alone on a spot that exists; a bottle that left has none", () => {
    const place = new Map(rows.cellar_locations.map((l) => [String(l.id), l]));
    const taken = new Set<string>();
    for (const b of rows.bottles) {
      expect(Number(b.format_ml)).toBeGreaterThanOrEqual(100);
      expect(Number(b.format_ml)).toBeLessThanOrEqual(30000);
      if (b.status !== "in_cellar" || b.location_id === null) {
        expect([b.location_id, b.loc_row, b.loc_col]).toEqual([null, null, null]);
        continue;
      }
      const l = place.get(String(b.location_id))!;
      expect(Number(b.loc_row)).toBeGreaterThanOrEqual(1);
      expect(Number(b.loc_row)).toBeLessThanOrEqual(Number(l.grid_rows));
      expect(Number(b.loc_col)).toBeGreaterThanOrEqual(1);
      expect(Number(b.loc_col)).toBeLessThanOrEqual(Number(l.grid_cols));
      const spot = `${String(b.location_id)}:${String(b.loc_row)}:${String(b.loc_col)}`;
      expect(taken.has(spot), spot).toBe(false);
      taken.add(spot);
    }
  });

  it("bottles of the filled cellar's serving zone are the ones to serve cold", () => {
    const filled = rowsOf("filled");
    const cooler = reviewId("filled", "place", "cooler");
    const type = new Map(
      filled.wine_vintages.map((v) => [
        String(v.id),
        filled.wines.find((w) => w.id === v.wine_id)!.wine_type,
      ]),
    );
    const serving = filled.bottles.filter(
      (b) => b.location_id === cooler && Number(b.loc_row) <= 3,
    );
    expect(serving.length).toBe(11);
    for (const b of serving)
      expect(["sparkling", "rose", "white"]).toContain(type.get(String(b.vintage_id)));
  });

  it("text fits the columns, and a year, a score and a price are ones the database takes", () => {
    const max = (table: keyof ReviewRows, column: string, length: number) => {
      for (const r of rows[table] as Row[])
        expect(String(r[column] ?? "").length, `${table}.${column}`).toBeLessThanOrEqual(length);
    };
    max("households", "name", 80);
    max("producers", "name", 120);
    max("wines", "name", 160);
    max("wines", "region", 120);
    max("wines", "appellation", 160);
    max("bottles", "purchased_from", 120);
    max("bottles", "notes", 2000);
    max("bottle_extras", "gift_from", 120);
    max("bottle_extras", "occasion_title", 120);
    max("tastings", "note", 2000);
    max("wishlist_items", "note", 500);
    max("vintage_valuations", "basis", 300);
    for (const p of [...rows.producers, ...rows.wines]) {
      expect(String(p.name).trim().length).toBeGreaterThan(0);
      if (p.country_code !== null) expect(String(p.country_code)).toMatch(/^[A-Z]{2}$/);
    }
    for (const v of rows.wine_vintages)
      if (v.year !== null) {
        expect(Number(v.year)).toBeGreaterThanOrEqual(1800);
        expect(Number(v.year)).toBeLessThanOrEqual(NOW.getUTCFullYear());
      }
    for (const t of rows.tastings) {
      if (t.score !== null) expect(Number(t.score) >= 1 && Number(t.score) <= 10).toBe(true);
      const descriptors = t.descriptors as string[];
      expect(descriptors.length).toBeLessThanOrEqual(12);
      for (const d of descriptors) expect(DESCRIPTORS as readonly string[]).toContain(d);
      expect(t.score !== null || t.note !== null || descriptors.length > 0).toBe(true);
    }
    for (const b of rows.bottles) {
      expect((b.purchase_price_cents === null) === (b.currency === null)).toBe(true);
      if (b.status === "opened") expect(b.opened_at).not.toBeNull();
    }
    for (const x of rows.bottle_extras)
      expect(x.occasion_on === null || x.occasion_title !== null).toBe(true);
    for (const w of rows.wishlist_items)
      if (w.max_price_cents !== null)
        expect(Number(w.max_price_cents)).toBeLessThanOrEqual(10_000_000);
    for (const v of rows.vintage_valuations)
      expect(Number(v.low_cents) >= 1 && Number(v.low_cents) <= Number(v.high_cents)).toBe(true);
    // one wine per producer, name and type; one vintage per wine and year
    const wines = rows.wines.map(
      (w) => `${String(w.producer_id)}|${String(w.name).toLowerCase()}|${String(w.wine_type)}`,
    );
    expect(new Set(wines).size).toBe(wines.length);
    const vintages = rows.wine_vintages.map((v) => `${String(v.wine_id)}|${String(v.year)}`);
    expect(new Set(vintages).size).toBe(vintages.length);
  });

  it("a stored profile is one the app wrote itself, and one it never writes again", () => {
    expect(rows.vintage_insights.length).toBeGreaterThan(30);
    const year = new Map(rows.wine_vintages.map((v) => [String(v.id), v.year]));
    for (const i of rows.vintage_insights) {
      const parsed = InsightOutputSchema.safeParse(i.output);
      expect(parsed.success, parsed.error?.message).toBe(true);
      // nothing the schema would add, drop or change
      expect(parsed.data).toEqual(i.output);
      const output = i.output as InsightOutput;
      expect(output.version).toBe(PROFILE_VERSION);
      expect(output.sources).toEqual([]);
      expect(output.value).toBeNull();
      // final: opening the wine never sends it to a model (no paid call, the words stay)
      expect(
        profileUpgrade(output, String(i.generated_at), new Date(NOW.getTime() + 400 * 86_400_000)),
      ).toBe("none");
      if (output.drinkWindow) {
        expect(output.drinkWindow.from).toBeLessThanOrEqual(output.drinkWindow.until);
        // a non-vintage wine keeps no window
        expect(year.get(String(i.vintage_id))).not.toBeNull();
      }
      expect(JSON.stringify(i.output).length).toBeLessThan(8000);
    }
  });

  it("a promised phase holds today and for the year after, in whatever month and year it is seeded", () => {
    let promised = 0;
    for (const seededOn of [
      "2026-12-13T12:00:00Z",
      "2027-01-02T00:00:00Z",
      "2031-06-30T00:00:00Z",
    ]) {
      const now = new Date(seededOn);
      for (const s of REVIEW_SCENARIOS)
        for (const wine of s.wines)
          for (const v of wine.vintages) {
            if (!v.phase) continue;
            promised++;
            expect(v.window, `${s.key}/${wine.key}`).toBeDefined();
            expect(v.profile?.confidence ?? "high").not.toBe("low");
            const window = {
              from: now.getUTCFullYear() + v.window![0],
              until: now.getUTCFullYear() + v.window![1],
              source: "ai" as const,
            };
            for (const monthsOn of [0, 3, 6, 9, 12]) {
              const at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthsOn, 1));
              // counted from January of the seeding year, so a seed in December and one in January both hold
              const from = new Date(Date.UTC(now.getUTCFullYear(), monthsOn, 1));
              for (const t of [at, from]) {
                const assessed = assessDrink(drinkStatus(window, t));
                expect(assessed.reliable).toBe(true);
                expect(assessed.phase, `${s.key}/${wine.key} ${v.age} on ${t.toISOString()}`).toBe(
                  v.phase,
                );
              }
            }
          }
    }
    expect(promised).toBeGreaterThan(60);
  });

  it("years and days move with the moment of seeding; ids do not", () => {
    const later = build(new Date("2029-03-01T08:00:00Z"));
    for (const table of REVIEW_TABLES)
      expect((later[table] as Row[]).map((r) => r.id ?? null)).toEqual(
        (rows[table] as Row[]).map((r) => r.id ?? null),
      );
    const vintage = reviewId("small", "vintage", "hautes-pierres", "age-10");
    expect(rows.wine_vintages.find((v) => v.id === vintage)!.year).toBe(2016);
    expect(later.wine_vintages.find((v) => v.id === vintage)!.year).toBe(2019);
    expect(build()).toEqual(rows);
  });

  it("every reviewer owns every cellar and has the tastings and favourites; without reviewers there are none", () => {
    expect(rows.household_members.length).toBe(REVIEW_SCENARIOS.length * MEMBERS.length);
    expect(rows.household_members.every((m) => m.role === "owner")).toBe(true);
    for (const user of MEMBERS) {
      expect(rows.tastings.filter((t) => t.user_id === user).length).toBe(rows.tastings.length / 2);
      expect(rows.favorites.filter((f) => f.user_id === user).length).toBe(
        rows.favorites.length / 2,
      );
    }
    // one tasting per person per bottle
    const pairs = rows.tastings.map((t) => `${String(t.user_id)}|${String(t.bottle_id)}`);
    expect(new Set(pairs).size).toBe(pairs.length);
    const nobody = build(NOW, []);
    expect([nobody.household_members, nobody.tastings, nobody.favorites]).toEqual([[], [], []]);
    expect(nobody.bottles).toEqual(rows.bottles);
  });

  it("made up, all of it: no address, no link, no person and no source in any row", () => {
    const text = JSON.stringify(build(NOW, []));
    expect(text).not.toMatch(/@/);
    expect(text).not.toMatch(/https?:|www\./i);
    expect(rows.households.every((h) => h.created_by === null)).toBe(true);
    for (const table of ["producers", "wines", "bottles", "wishlist_items"] as const)
      for (const r of rows[table] as Row[]) expect(r.created_by ?? r.added_by ?? null).toBeNull();
    expect(rows.wines.every((w) => w.status === "provisional" && w.origin === "user_entered")).toBe(
      true,
    );
  });
});

describe("the check: row for row, not counts", () => {
  // What the database gives back for the rows the seed wrote: to_jsonb per row, a moment in Postgres' notation
  // (microseconds, an offset), and columns the database fills itself next to the seed's own.
  const moment = (v: unknown): unknown =>
    typeof v === "string" && /^\d{4}-\d{2}-\d{2}T.*Z$/.test(v)
      ? v.replace(/\.(\d{3})Z$/, ".$1000+00:00")
      : Array.isArray(v)
        ? v.map(moment)
        : v !== null && typeof v === "object"
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, moment(x)]))
          : v;
  const stored = (rows: ReviewRows) =>
    Object.fromEntries(
      REVIEW_TABLES.map((t) => [
        t,
        (JSON.parse(JSON.stringify(rows[t])) as Row[])
          // a column the seed does not write is the database's to fill (the seed's own value wins where it writes it)
          .map((r) => ({
            updated_at: "2027-01-01T00:00:00+00:00",
            ...(moment(r) as Row),
            normalized_name: "x",
          }))
          .reverse(),
      ]),
    ) as unknown as ReviewRows;
  const filled = () => rowsOf("filled");

  it("a fresh seed, as the database gives it back, is as seeded", () => {
    for (const s of REVIEW_SCENARIOS) {
      const rows = buildScenario(s, { now: NOW, members: MEMBERS });
      expect(differingTables(rows, stored(rows))).toEqual([]);
    }
  });

  it("sees a change no count can see", () => {
    const rows = filled();
    const there = stored(rows);
    // one bottle's price
    (there.bottles[0] as Row).purchase_price_cents =
      Number((there.bottles[0] as Row).purchase_price_cents ?? 0) + 1;
    expect(differingTables(rows, there)).toEqual(["bottles"]);
    // two bottles that swapped places: the same counts, the same placed bottles
    const again = stored(rows);
    const placed = again.bottles.filter((b) => b.location_id !== null) as Row[];
    const [a, b] = [placed[0]!, placed[1]!];
    [a.loc_row, b.loc_row, a.loc_col, b.loc_col] = [b.loc_row, a.loc_row, b.loc_col, a.loc_col];
    expect(differingTables(rows, again)).toEqual(["bottles"]);
    // a wine deleted and another added in its place
    const swapped = stored(rows);
    swapped.wines[0] = { ...(swapped.wines[0] as Row), id: "00000000-0000-4000-8000-000000000001" };
    expect(differingTables(rows, swapped)).toEqual(["wines"]);
    // a renamed household, a profile's words, a member who joined
    const renamed = stored(rows);
    (renamed.households[0] as Row).name = "Mijn eigen naam";
    ((renamed.vintage_insights[0] as Row).output as Record<string, unknown>).summary = "Anders.";
    renamed.household_members.push({
      household_id: reviewHouseholdId(3),
      user_id: "aaaaaaaa-0000-0000-0000-000000000009",
      role: "member",
    });
    expect(differingTables(rows, renamed)).toEqual([
      "households",
      "household_members",
      "vintage_insights",
    ]);
  });

  it("compares a moment as a moment, and everything else exactly", () => {
    expect(sameValue("2026-12-13T12:00:00.000Z", "2026-12-13T12:00:00+00:00")).toBe(true);
    expect(sameValue("2026-12-13T12:00:00.000Z", "2026-12-13T13:00:00+01:00")).toBe(true);
    expect(sameValue("2026-12-13T12:00:00.000Z", "2026-12-13T12:00:00.001+00:00")).toBe(false);
    expect(sameValue("2026-12-13", "2026-12-13")).toBe(true);
    expect(sameValue("2026-12-13", "2026-12-14")).toBe(false);
    expect(sameValue({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 })).toBe(true);
    expect(sameValue({ a: 1, b: [1, 2] }, { a: 1, b: [2, 1] })).toBe(false);
    expect(sameValue({ a: 1, gone: undefined }, { a: 1 })).toBe(true);
    expect(sameValue(null, undefined)).toBe(true);
    expect(sameValue(8, 8)).toBe(true);
    expect(sameValue("8", 8)).toBe(false);
  });

  it("counts what is there with the same rules as what a seed holds", () => {
    expect(countsOf(filled())).toEqual(expectedCounts(scenario("filled"), NOW));
  });
});

describe("where the tool may run", () => {
  // Every case is refused while the target is judged, before a connection is opened: no host here is ever contacted.
  const hosted = (ref: string) => `postgresql://postgres:pw@db.${ref}.supabase.co:5432/postgres`;
  const run = (...argv: string[]) => reviewSeed(argv);
  const UNAPPROVED = "zzzzzzzzzzzzzzzzzzzz";

  it("never production: not by its address, not by naming it as the staging project, in no mode", async () => {
    expect(approvedTargets().staging_project_refs).not.toContain(UNAPPROVED);
    for (const ref of PRODUCTION_PROJECT_REFS)
      for (const mode of ["seed", "remove", "check"]) {
        await expect(run("--mode", mode, "--db", hosted(ref))).rejects.toThrow(
          /refusing the production project/,
        );
        await expect(
          run("--mode", mode, "--db", hosted(UNAPPROVED), "--staging-project", ref),
        ).rejects.toThrow(/refusing the production project/);
      }
  });

  it("a hosted database only as an approved staging project, and only that project's own address", async () => {
    await expect(run("--mode", "check", "--db", hosted(UNAPPROVED))).rejects.toThrow(
      /local databases only, or --staging-project/,
    );
    await expect(
      run("--mode", "check", "--db", hosted(UNAPPROVED), "--staging-project", UNAPPROVED),
    ).rejects.toThrow(/not an approved staging project/);
    for (const approved of approvedTargets().staging_project_refs)
      await expect(
        run("--mode", "seed", "--db", hosted(UNAPPROVED), "--staging-project", approved),
      ).rejects.toThrow(/does not belong to the project named/);
  });

  it("no driver parameter can redirect the address that was judged", async () => {
    await expect(
      run(
        "--mode",
        "seed",
        "--db",
        "postgresql://postgres@localhost:54322/postgres?host=elsewhere",
      ),
    ).rejects.toThrow(/may not carry host/);
  });

  it("an unknown mode is refused before anything else", async () => {
    await expect(run("--mode", "reset", "--db", hosted(UNAPPROVED))).rejects.toThrow(
      /--mode seed\|remove\|check/,
    );
  });
});

describe("the locks: round after round, until a round finds no new row", () => {
  const fk = (name: string, from: string, column: string, to: string): ForeignKey => ({
    name,
    from,
    fromColumns: [column],
    to,
    toColumns: ["id"],
    onDelete: "c",
  });
  // a vintage hangs from its wine, and its table is locked BEFORE the wine's (households first, then by name)
  const fence = buildFence({
    columns: new Map([
      ["public.households", ["id"]],
      ["public.wines", ["id", "owner_household_id"]],
      ["public.wine_vintages", ["id", "wine_id"]],
      ["public.bottles", ["id", "household_id", "vintage_id"]],
    ]),
    foreignKeys: [
      fk("wines_owner", "public.wines", "owner_household_id", "public.households"),
      fk("vintages_wine", "public.wine_vintages", "wine_id", "public.wines"),
      fk("bottles_household", "public.bottles", "household_id", "public.households"),
      fk("bottles_vintage", "public.bottles", "vintage_id", "public.wine_vintages"),
    ],
  });
  const VINTAGES = "public.wine_vintages";

  /** A connection that answers each round of locks with the rows held then (`n held` per table). */
  function connection(rounds: ReadonlyArray<Readonly<Record<string, string>>>) {
    const asked: string[] = [];
    const client = {
      query: async (sql: string, values: unknown[]) => {
        const table = /from (\S+) x where/.exec(sql)![1]!;
        expect(sql).toMatch(/for update of x\) s$/);
        expect(values).toEqual([REVIEW_HOUSEHOLD_LIKE]);
        asked.push(table);
        const round = rounds[Math.floor((asked.length - 1) / fence.targets.length)]!;
        const [n, held] = (round[table] ?? "5 same").split(" ");
        return { rows: [{ n: Number(n), held }] };
      },
    } as unknown as Parameters<typeof lockNamespace>[0];
    return { client, asked };
  }

  it("locks households first, and every table again to see that nothing new was there", async () => {
    expect(fence.targets).toEqual(["public.households", VINTAGES, "public.wines"]);
    const { client, asked } = connection([{}, {}]);
    expect(await lockNamespace(client, fence)).toBe(2);
    expect(asked).toEqual([...fence.targets, ...fence.targets]);
  });

  it("a vintage committed while the wine's lock was waited for is locked by the next round", async () => {
    // round 1: the vintage is not committed yet when its table is locked; round 2 finds and locks it; round 3: quiet
    const { client, asked } = connection([
      { [VINTAGES]: "5 first" },
      { [VINTAGES]: "6 second" },
      { [VINTAGES]: "6 second" },
    ]);
    expect(await lockNamespace(client, fence)).toBe(3);
    expect(asked).toHaveLength(3 * fence.targets.length);
  });

  it("the same number of rows is not the same rows", async () => {
    const { client } = connection([
      { [VINTAGES]: "5 first" },
      { [VINTAGES]: "5 other" },
      { [VINTAGES]: "5 other" },
    ]);
    expect(await lockNamespace(client, fence)).toBe(3);
  });

  it("stops, having changed nothing, when rows keep being added", async () => {
    const restless = Array.from({ length: MAX_LOCK_ROUNDS }, (_, i) => ({
      [VINTAGES]: `${5 + i} round${i}`,
    }));
    const { client, asked } = connection(restless);
    await expect(lockNamespace(client, fence)).rejects.toThrow(
      /still being added to the review households; nothing was changed/,
    );
    expect(asked).toHaveLength(MAX_LOCK_ROUNDS * fence.targets.length);
  });
});

describe("naming the reviewers", () => {
  it("reads addresses separated by commas, spaces or lines, lower-cased and once each", () => {
    expect(parseEmails(undefined)).toEqual([]);
    expect(parseEmails("  ")).toEqual([]);
    expect(parseEmails("A@b.nl, c@d.nl\n a@B.nl;e@f.nl")).toEqual(["a@b.nl", "c@d.nl", "e@f.nl"]);
  });
});

describe("the staging workflow", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const workflow = read("../../.github/workflows/staging-catalog.yml");
  const script = read("./staging-pilot.sh");

  it("offers the three review modes, and only the seed gets the reviewers' addresses", () => {
    for (const mode of ["review-seed", "review-remove", "review-check"]) {
      expect(workflow).toMatch(new RegExp(`^\\s+${mode},$`, "m"));
      expect(script).toContain(mode);
    }
    const allowed = /case "\$MODE" in ([a-z0-9|-]+)\) ;;/.exec(workflow)![1]!.split("|");
    const usage = /MODE="\$\{1:\?([a-z0-9|-]+)\}"/.exec(script)![1]!.split("|");
    expect(allowed).toEqual(usage);
    expect(allowed).toEqual(
      expect.arrayContaining(["review-seed", "review-remove", "review-check"]),
    );
    expect(workflow).toContain(
      "REVIEW_MEMBER_EMAILS: ${{ inputs.mode == 'review-seed' && secrets.REVIEW_MEMBER_EMAILS || '' }}",
    );
    // the addresses are a secret, never an input: inputs of a run are public in a public repository
    expect(workflow).not.toMatch(/inputs\.[a-z_]*(email|member)/i);
    // behind the same guard as every other write to staging
    expect(script).toMatch(
      /review-seed \| review-remove \| review-check\)\n(\s*#.*\n)*\s*guard write\n/,
    );
  });

  it("the review reports leave a run as they are (counts only), anything else next to them does not", () => {
    const dir = mkdtempSync(join(tmpdir(), "review-redact-"));
    for (const name of [
      "review-seed.json",
      "review-remove.json",
      "review-check.json",
      "review-people.json",
    ])
      writeFileSync(join(dir, name), JSON.stringify({ mode: "seed", rows: { bottles: 1 } }));
    const r = redactDir(dir);
    expect(r.kept.sort()).toEqual(["review-check.json", "review-remove.json", "review-seed.json"]);
    expect(r.deleted).toEqual(["review-people.json"]);
  });
});
