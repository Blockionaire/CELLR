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
function database(
  tables: Record<string, Row[]>,
  errors: Record<string, { code: string; message: string }> = {},
): Db & { read: string[] } {
  const read: string[] = [];
  const from = (table: string) => {
    read.push(table);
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
      range: async (a: number, b: number) => ({ data: rows.slice(a, b + 1), error: null }),
      maybeSingle: async () =>
        errors[table]
          ? { data: null, error: errors[table] }
          : { data: rows[0] ?? null, error: null },
    };
    return query;
  };
  return { from, read } as unknown as Db & { read: string[] };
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

describe("a lookup that found no price (0090)", () => {
  const otherVintages = {
    cents: 1800,
    currency: "EUR",
    fromYear: 2018,
    toYear: 2020,
    sources: [{ name: "Shop", url: "https://shop.example/w" }],
  };
  const row = {
    household_id: "h1",
    vintage_id: "v1",
    question: "a".repeat(64),
    looked_up_at: "2026-12-10T00:00:00Z",
    other_vintages: otherVintages,
  };
  const read = (more: Row = {}) =>
    createInsightsRepository(database({ valuation_misses: [{ ...row, ...more }] })).getPriceMiss(
      "h1",
      "v1",
    );

  it("comes back with its question, its day and what other vintages cost", async () => {
    expect(await read()).toEqual({
      question: row.question,
      lookedUpAt: row.looked_up_at,
      otherVintages,
    });
    expect(await read({ vintage_id: "v2" })).toBeNull();
    expect(await read({ household_id: "h2" })).toBeNull();
  });

  it("an indication without a page, or not whole, is left out: a price always has a source", async () => {
    for (const other of [
      null,
      { ...otherVintages, sources: [] },
      { ...otherVintages, sources: [{ name: "Shop", url: "ftp://shop.example" }] },
      { ...otherVintages, cents: 0 },
      { ...otherVintages, fromYear: "2018" },
      { ...otherVintages, currency: undefined },
      "1800",
    ])
      expect((await read({ other_vintages: other }))?.otherVintages).toBeNull();
  });

  const reading = (code: string) => {
    const generateObject = vi.fn();
    const claim = vi.fn(async () => ({ token: "t", seconds: 300 }));
    const service = createInsightsService({
      repo: createInsightsRepository(database({}, { valuation_misses: { code, message: "" } })),
      household: async () => ({ id: "h1", currency: "EUR" }),
      vintage: async (vintageId: string) =>
        ({ vintageId, year: 2015, wine: { id: "w" } }) as unknown as VintageDetail,
      locale: async () => "en",
      llm: { generateObject },
      spendClaims: { claim, running: vi.fn(), release: async () => {} },
      spend: async () => {},
      now: () => new Date(NOW),
      recordUsage: async () => {},
    } as unknown as InsightsDeps);
    return { service, generateObject, claim };
  };

  it("without its table everything is as before it: no miss, and a lookup may start", async () => {
    const s = reading("PGRST205");
    expect(await s.service.get("v1")).toMatchObject({ priceMiss: null, nextValuationAt: null });
    s.generateObject.mockResolvedValue({ ok: false, kind: "timeout", usage: { model: "m" } });
    await expect(s.service.valuate("v1")).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
    expect(s.claim).toHaveBeenCalledOnce();
    expect(s.generateObject).toHaveBeenCalledOnce();
  });

  it("any other failure is one: nothing is claimed, sent or paid", async () => {
    const s = reading("57014");
    await expect(s.service.valuate("v1")).rejects.toBeTruthy();
    expect(s.claim).not.toHaveBeenCalled();
    expect(s.generateObject).not.toHaveBeenCalled();
  });

  it("the household's totals and the value history never read it", async () => {
    const db = database({ vintage_valuations: history(3), valuation_misses: [row] });
    const repo = createInsightsRepository(db);
    await repo.listValuations("h1", "v1");
    await repo.allValuations("h1");
    await repo.listValues("h1");
    expect(db.read).toContain("vintage_valuations");
    expect(db.read).not.toContain("valuation_misses");
  });
});
