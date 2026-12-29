import { afterEach, describe, expect, it, vi } from "vitest";
import { noteOpenChecks } from "./wine-checks";

afterEach(() => vi.restoreAllMocks());

describe("the field checks where a wine is saved", () => {
  const said = (...wine: Parameters<typeof noteOpenChecks>) => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    noteOpenChecks(...wine);
    return info.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
  };

  it("say which questions were left open, and never the wine", () => {
    const lines = said("create", {
      producer: "Gewurztraminer",
      name: "Gewurztraminer",
      type: "white",
      countryCode: "IT",
      region: "Alsace",
    });
    expect(lines).toEqual([
      {
        level: "info",
        event: "wine_saved_with_open_checks",
        action: "create",
        notAMaker: 1,
        place: 1,
      },
    ]);
  });

  it("are silent about an ordinary wine, and about a country that is only not filled in", () => {
    const wine = { producer: "Trimbach", name: "Réserve", type: "white" as const };
    expect(said("edit", { ...wine, countryCode: "FR", region: "Alsace" })).toEqual([]);
    expect(said("edit", { ...wine, countryCode: null, region: "Alsace" })).toEqual([]);
  });
});
