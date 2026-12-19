import type { AddBottlesResult } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { savedMessage, unreadMessage } from "./copy";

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

  it("words every reason a label was not read", () => {
    for (const reason of ["ai-off", "ai-down", "limit", "budget", "not-a-label", null] as const)
      expect(unreadMessage(reason)).toMatch(/\.$/);
  });
});
