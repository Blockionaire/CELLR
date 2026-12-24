import { describe, expect, it, vi } from "vitest";
import type { VintageDetail } from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import { createInsightsRepository, MAX_VALUATIONS } from "./repository";
import { createInsightsService, type InsightsDeps } from "./service";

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
