import { describe, expect, it, vi } from "vitest";
import type { VintageDetail } from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import { createInsightsRepository, MAX_VALUATIONS } from "./repository";
import { createInsightsService, type InsightsDeps } from "./service";
import { createStatsService } from "../stats/service";

vi.mock("server-only", () => ({}));

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-20T12:00:00Z");

type Row = Record<string, unknown>;

/** The data API as far as these reads use it: it filters, sorts and cuts off in the order the database does. */
function database(tables: Record<string, Row[]>): Db {
  const from = (table: string) => {
    let rows = [...(tables[table] ?? [])];
    const query = {
      select: () => query,
      eq: (column: string, value: unknown) => {
        rows = rows.filter((r) => r[column] === value);
        return query;
      },
      order: (column: string, { ascending = true }: { ascending?: boolean } = {}) => {
        const sign = ascending ? 1 : -1;
        rows.sort((a, b) => sign * String(a[column]).localeCompare(String(b[column])));
        return query;
      },
      not: (column: string, _: string, value: unknown) => {
        rows = rows.filter((r) => r[column] !== value);
        return query;
      },
      range: async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null }),
      limit: async (count: number) => ({ data: rows.slice(0, count), error: null }),
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    };
    return query;
  };
  return { from } as unknown as Db;
}

/** `count` values, a day apart, the newest one day old; stored in no particular order. */
function history(count: number, vintageId = "v1"): Row[] {
  const rows = Array.from({ length: count }, (_, i) => ({
    household_id: "h1",
    vintage_id: vintageId,
    low_cents: i,
    high_cents: i,
    currency: "EUR",
    basis: null,
    sources: [],
    valued_at: new Date(NOW - (count - i) * DAY).toISOString(),
  }));
  return [...rows.filter((_, i) => i % 2 === 1), ...rows.filter((_, i) => i % 2 === 0)];
}

describe("the vintages that need no look-up", () => {
  it("those with a value, and apart those with only one of an unsure bottle size", async () => {
    const page = { name: "Shop", url: "https://shop.example/w" };
    const [value] = history(1);
    const unsure = { ...value, sources: [{ ...page, sizeUnknown: true }] };
    const repo = createInsightsRepository(
      database({
        vintage_insights: [
          { household_id: "h1", vintage_id: "own", my_value_cents: 900, output: null },
          { household_id: "h1", vintage_id: "nothing", my_value_cents: null, output: null },
          { household_id: "h2", vintage_id: "theirs", my_value_cents: 900, output: null },
        ],
        vintage_valuations: [
          value!,
          { ...unsure, vintage_id: "size", valued_at: "2026-12-01T00:00:00Z" },
          { ...unsure, vintage_id: "size", valued_at: "2026-12-15T00:00:00Z" },
        ],
      }),
    );
    const priced = await repo.listPriced("h1");
    expect(priced?.valued.sort()).toEqual(["own", "v1"]);
    expect(priced?.unsure).toEqual([{ vintageId: "size", valuedAt: "2026-12-15T00:00:00Z" }]);
  });
});

describe("the values looked up for a vintage", () => {
  it("a short history comes whole, oldest first", async () => {
    const repo = createInsightsRepository(
      database({ vintage_valuations: [...history(3), ...history(5, "v2")] }),
    );
    expect((await repo.listValuations("h1", "v1"))?.map((v) => v.lowCents)).toEqual([0, 1, 2]);
  });

  it("what was said about a page's price comes back: size not stated, an auction, converted", async () => {
    const [row] = history(1);
    const page = { name: "Shop", url: "https://shop.example/w" };
    const repo = createInsightsRepository(
      database({
        vintage_valuations: [
          {
            ...row,
            sources: [
              { ...page, sizeUnknown: true },
              { ...page, auction: true, converted: true },
              { ...page, sizeUnknown: "x", auction: false, other: true },
            ],
          },
        ],
      }),
    );
    expect((await repo.listValuations("h1", "v1"))![0]!.sources).toEqual([
      { ...page, sizeUnknown: true },
      { ...page, auction: true, converted: true },
      page,
    ]);
  });

  it("one of an unsure bottle size is shown with its page, and is in no total, value over time or history", async () => {
    const page = { name: "Shop", url: "https://shop.example/w" };
    const at = (id: string, vintage: string, days: number, cents: number, unsure: boolean) => ({
      ...history(1, vintage)[0],
      id,
      low_cents: cents,
      high_cents: cents,
      valued_at: new Date(NOW - days * DAY).toISOString(),
      sources: [unsure ? { ...page, sizeUnknown: true } : page],
    });
    const guess = {
      ...{ summary: "", style: "", grapes: [], tasting: "", serving: null, decantMinutes: null },
      ...{ pairings: [], aging: "", confidence: "high", version: 1 },
      value: { lowCents: 7, highCents: 7, currency: "EUR", basis: "" },
    };
    const repo = createInsightsRepository(
      database({
        vintage_valuations: [
          at("1", "v1", 100, 2000, false),
          at("2", "v1", 60, 2200, false),
          at("3", "v1", 1, 9900, true),
          at("4", "v2", 1, 8800, true),
        ],
        // an older guess inside the profile does not take the place of what was looked up
        vintage_insights: [
          { household_id: "h1", vintage_id: "v2", my_value_cents: null, output: guess },
          { household_id: "h1", vintage_id: "v3", my_value_cents: null, output: guess },
        ],
      }),
    );
    expect(await repo.listValues("h1")).toEqual([
      { vintageId: "v1", valueCents: 2200, currency: "EUR" },
      { vintageId: "v3", valueCents: 7, currency: "EUR" },
    ]);
    // the cellar's own list gets the same values, with the rest it needs, from one reading
    expect((await repo.listForCellar("h1"))!.values).toEqual(await repo.listValues("h1"));
    expect((await repo.allValuations("h1"))!.map((v) => v.cents)).toEqual([2000, 2200]);

    const service = createInsightsService({
      repo,
      household: async () => ({ id: "h1", currency: "EUR" }),
      vintage: async () => ({}),
      now: () => new Date(NOW),
    } as unknown as InsightsDeps);
    const view = await service.get("v1");
    expect(view.valuation).toMatchObject({ lowCents: 9900, sources: [{ sizeUnknown: true }] });
    expect(view.valueHistory.map((h) => h.cents)).toEqual([2000, 2200]);
    // and nobody waits a month for a better one
    expect(view.nextValuationAt).toBeNull();

    const stats = await createStatsService({
      household: async () => ({ id: "h1", currency: "EUR" }) as never,
      rows: async () => [],
      opened: async () => [],
      scores: async () => [],
      values: async (id) => (await repo.listValues(id)) ?? [],
      valuations: async (id) => (await repo.allValuations(id)) ?? [],
      spans: async () =>
        ["v1", "v2"].map((vintageId) => ({
          vintageId,
          from: "2026-12-01T00:00:00Z",
          until: null,
          life: null,
        })),
      now: () => new Date(NOW),
    }).overview();
    // two bottles, one of them with a value
    expect(stats.valueByMonth).toEqual([{ month: "2026-12", cents: 2200, bottles: 2, valued: 1 }]);
  });

  it("of more than the limit the newest are kept, still oldest first", async () => {
    const repo = createInsightsRepository(
      database({ vintage_valuations: history(MAX_VALUATIONS + 10) }),
    );
    const values = (await repo.listValuations("h1", "v1"))!.map((v) => v.lowCents);
    expect(values).toEqual(Array.from({ length: MAX_VALUATIONS }, (_, i) => i + 10));
  });

  it("a fresh value after more than the limit is the one shown, and no other is looked up or paid for", async () => {
    const generateObject = vi.fn();
    const spend = vi.fn();
    const service = createInsightsService({
      // the oldest rows are long past the month in which no other value may be looked up
      repo: createInsightsRepository(
        database({ vintage_valuations: history(MAX_VALUATIONS + 40), vintage_insights: [] }),
      ),
      household: async () => ({ id: "h1", currency: "EUR" }),
      vintage: async (vintageId: string) =>
        ({ vintageId, year: 2015, wine: { id: "w" } }) as unknown as VintageDetail,
      locale: async () => "en",
      llm: { generateObject },
      spend,
      spendValuation: spend,
      now: () => new Date(NOW),
      recordUsage: async () => {},
    } as unknown as InsightsDeps);

    const view = await service.get("v1");
    expect(view.valuation?.lowCents).toBe(MAX_VALUATIONS + 39);
    expect(view.nextValuationAt).not.toBeNull();
    const days = view.valueHistory.map((h) => h.valuedAt);
    expect(days).toHaveLength(MAX_VALUATIONS);
    expect(days).toEqual([...days].sort());

    await expect(service.valuate("v1")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(spend).not.toHaveBeenCalled();
    expect(generateObject).not.toHaveBeenCalled();
  });
});
