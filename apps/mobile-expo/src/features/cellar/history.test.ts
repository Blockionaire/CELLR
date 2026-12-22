import type { HistoryItem } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { byMonth, dayLabel, monthLabel } from "./history";

const at = (bottleId: string, iso: string): HistoryItem => ({
  bottleId,
  vintageId: "v-1",
  producer: "Domaine Fictif",
  wineName: "Cuvée Alpha",
  type: "red",
  year: 2019,
  status: "opened",
  at: iso,
  myScore: null,
});

describe("History", () => {
  it("groups by month in the order the server sent them, newest first", () => {
    const groups = byMonth(
      [
        at("b-3", "2026-12-20T19:00:00Z"),
        at("b-2", "2026-12-01T19:00:00Z"),
        at("b-1", "2026-11-30T19:00:00Z"),
      ],
      "en",
    );
    expect(groups.map((g) => [g.title, g.items.map((i) => i.bottleId)])).toEqual([
      ["December 2026", ["b-3", "b-2"]],
      ["November 2026", ["b-1"]],
    ]);
  });

  it("words the month and day in the person's language, in UTC as the server writes them", () => {
    expect(monthLabel("2026-12-20T19:00:00Z", "nl")).toBe("december 2026");
    expect(dayLabel("2026-12-31T23:30:00Z", "en")).toBe("Dec 31");
    expect(dayLabel("2026-03-05T10:00:00Z", "nl")).toBe("5 mrt");
  });
});
