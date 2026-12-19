import type { AddBottlesResult } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { savedMessage, savedWine, unreadMessage } from "./copy";

const saved = (extra: Partial<AddBottlesResult> = {}) =>
  ({ bottleIds: ["b"], placed: 0, unplaced: 1, ...extra }) as AddBottlesResult;

describe("the scanner's wording", () => {
  it("says whether the retry found the bottle already added", () => {
    expect(savedMessage(saved())).toBe("Saved.");
    expect(savedMessage(saved({ replayed: true }))).toMatch(/added no second bottle/);
    expect(savedMessage(saved({ replayed: true, replayedDifferent: true }))).toMatch(
      /already been added, as shown here/,
    );
  });

  it("shows the wine and year the server saved, which after a replay are the first add's", () => {
    const first = saved({
      wine: {
        id: "w1",
        producer: "Domaine Fictif",
        name: "Cuvée Exemple",
        type: "red",
        countryCode: null,
        region: null,
      },
      year: 2019,
      replayed: true,
      replayedDifferent: true,
    });
    expect(savedWine(first)).toBe("Domaine Fictif · Cuvée Exemple · 2019");
    expect(savedWine({ ...first, year: null })).toBe("Domaine Fictif · Cuvée Exemple · NV");
  });

  it("words every reason a label was not read", () => {
    for (const reason of ["ai-off", "ai-down", "limit", "budget", "not-a-label", null] as const)
      expect(unreadMessage(reason)).toMatch(/\.$/);
  });
});
