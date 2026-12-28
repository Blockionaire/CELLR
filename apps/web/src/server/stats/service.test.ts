import { describe, expect, it } from "vitest";
import type { ActiveHousehold, BottleHistory, InventoryRow } from "@/server/cellar/types";
import { createStatsService, type StatsDeps } from "./service";

const row = (over: Partial<InventoryRow> = {}) =>
  ({
    bottleId: "b1",
    vintageId: "v1",
    wineId: "w1",
    producer: "Domaine A",
    wineName: "Rouge",
    type: "red",
    year: 2018,
    region: null,
    appellation: null,
    countryCode: "FR",
    priceCents: 2000,
    currency: null,
    addedAt: "2026-01-10T00:00:00Z",
    ...over,
  }) as InventoryRow;
const stay = (over: Partial<BottleHistory> = {}): BottleHistory => ({
  vintageId: "v1",
  from: "2026-01-10T00:00:00Z",
  until: null,
  life: {
    purchasedAt: "2026-01-09",
    priceCents: 2000,
    addedAt: "2026-01-10T00:00:00Z",
    openedAt: null,
  },
  ...over,
});
const overview = (over: Partial<StatsDeps> = {}) =>
  createStatsService({
    household: async () => ({ id: "h1", currency: "EUR" }) as ActiveHousehold,
    rows: async () => [row(), row({ bottleId: "b2", formatMl: 1500, priceCents: null })],
    opened: async () => [],
    scores: async () => [],
    values: async () => [{ vintageId: "v1", valueCents: 3000, currency: "EUR" }],
    now: () => new Date("2026-12-24T12:00:00Z"),
    ...over,
  }).overview();

describe("the cellar's other figures in the answer", () => {
  it("come from the bottles there are and every bottle's own history, in the household's currency", async () => {
    const { figures } = await overview({
      spans: async () => [
        stay(),
        stay({ until: "2026-05-01T00:00:00Z", life: { ...stay().life!, priceCents: 1500 } }),
      ],
    });
    expect(figures!.volume).toEqual({ ml: 2250, otherSizes: 1 });
    expect(figures!.prices).toMatchObject({ averageCents: 2000, counted: 1, otherSizes: 1 });
    expect(figures!.worthMost).toMatchObject({ cents: 3000, ml: 750, unknown: 1 });
    expect(figures!.spending.years).toEqual([{ year: 2026, cents: 3500, bottles: 2 }]);
  });

  it("never count a bottle that was taken out as a mistake", async () => {
    const { figures } = await overview({
      spans: async () => [stay(), stay({ until: "2026-01-11T00:00:00Z", life: null })],
    });
    expect(figures!.spending.years).toEqual([{ year: 2026, cents: 2000, bottles: 1 }]);
  });

  it("are not there when the history was not read, rather than there and wrong", async () => {
    expect(await overview()).not.toHaveProperty("figures");
  });
});
