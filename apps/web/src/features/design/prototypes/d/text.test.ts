import { describe, expect, it } from "vitest";
import { WINES } from "../data";
import { shortHouse } from "./text";

describe("shortHouse", () => {
  it("drops the word every house has in front of it, and a lower-case particle after it", () => {
    expect(shortHouse("Domaine de la Goudhoek")).toBe("Goudhoek");
    expect(shortHouse("Château des Hautes Pierres")).toBe("Hautes Pierres");
    expect(shortHouse("Quinta do Vale Sereno")).toBe("Vale Sereno");
    expect(shortHouse("Mas de l'Olivette")).toBe("Olivette");
    expect(shortHouse("Castello di Montelupo")).toBe("Montelupo");
  });

  it("keeps a name that starts with a capital whole", () => {
    // was cut to "nge Akker": "De La" of "De Lange" was taken for the particle "de la"
    expect(shortHouse("Wijngoed De Lange Akker")).toBe("De Lange Akker");
    expect(shortHouse("Domaine du Clos de l'Ardoise")).toBe("Clos de l'Ardoise");
  });

  it("never leaves a house of the prototype cellar empty or starting in the middle of a word", () => {
    for (const wine of WINES) {
      const short = shortHouse(wine.producer);
      expect(short.length).toBeGreaterThan(2);
      // its first word is a whole word of the full name (after an elided article: "l'Olivette" gives "Olivette")
      const whole = wine.producer.split(/\s+/).map((word) => word.replace(/^(l|d)[’']/, ""));
      expect(whole, wine.producer).toContain(short.split(/\s+/)[0]);
    }
  });
});
