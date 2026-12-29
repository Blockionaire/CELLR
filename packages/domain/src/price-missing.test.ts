import { describe, expect, it } from "vitest";
import { missingForPrice } from "./price-missing";

describe("what a price look-up would miss", () => {
  it("nothing, for a wine with its maker and its vintage", () => {
    expect(missingForPrice({ producer: "Trimbach", type: "white" }, 2017)).toBeNull();
    expect(missingForPrice({ producer: "La Rioja Alta", type: "red" }, 2015)).toBeNull();
  });

  it("the maker, when a grape, a place or a kind of wine stands there", () => {
    const maker = (producer: string) => missingForPrice({ producer, type: "white" }, 2017);
    expect(maker("Gewurztraminer")).toEqual({ maker: "grape", year: false });
    expect(maker("Alsace")).toEqual({ maker: "place", year: false });
    expect(maker("Vin Blanc")).toEqual({ maker: "type", year: false });
  });

  it("the vintage, but not of a kind that is sold without one", () => {
    const none = (type: "red" | "dessert" | "sparkling" | "fortified") =>
      missingForPrice({ producer: "Trimbach", type }, null);
    expect(none("red")).toEqual({ maker: null, year: true });
    expect(none("dessert")).toEqual({ maker: null, year: true });
    expect(none("sparkling")).toBeNull();
    expect(none("fortified")).toBeNull();
  });

  it("both", () => {
    expect(missingForPrice({ producer: "Riesling", type: "white" }, null)).toEqual({
      maker: "grape",
      year: true,
    });
  });
});
