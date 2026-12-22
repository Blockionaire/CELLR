import { describe, expect, it } from "vitest";
import { suggestedType } from "./wine-type-hint";

const hint = (over: Partial<Parameters<typeof suggestedType>[0]> = {}) =>
  suggestedType({ type: null, name: null, region: null, appellation: null, grapes: [], ...over });

describe("the kind of wine a printed grape settles", () => {
  it("one grape, on its own or in the wine's name", () => {
    expect(hint({ grapes: ["Chardonnay"] })).toBe("white");
    expect(hint({ grapes: ["GEWÜRZTRAMINER"] })).toBe("white");
    expect(hint({ grapes: ["Pinot Gris"] })).toBe("white");
    expect(hint({ grapes: ["Malbec"] })).toBe("red");
    expect(hint({ name: "Estate Riesling Trocken" })).toBe("white");
    expect(hint({ name: "Nero d’Avola" })).toBe("red");
  });

  it("the longest grape name decides", () => {
    expect(hint({ name: "Cabernet Sauvignon Reserve" })).toBe("red");
    expect(hint({ name: "Sauvignon Blanc" })).toBe("white");
    expect(hint({ grapes: ["Grenache Blanc"] })).toBe("white");
    expect(hint({ grapes: ["Grenache"] })).toBe("red");
  });

  it("a blend only when every grape agrees and is known", () => {
    expect(hint({ grapes: ["Cabernet Sauvignon 60%", "Merlot 40%"] })).toBe("red");
    expect(hint({ grapes: ["Syrah", "Viognier"] })).toBeNull();
    expect(hint({ grapes: ["Merlot", "Something Rare"] })).toBeNull();
    expect(hint({ name: "Chardonnay", grapes: ["Pinot Noir"] })).toBeNull();
  });

  it("stays silent when the label shows another style", () => {
    expect(hint({ grapes: ["Pinot Noir"], appellation: "Champagne" })).toBeNull();
    expect(hint({ grapes: ["Pinot Noir"], name: "Rosé" })).toBeNull();
    expect(hint({ grapes: ["Riesling"], name: "Beerenauslese" })).toBeNull();
    expect(hint({ grapes: ["Sémillon"], appellation: "Sauternes" })).toBeNull();
    expect(hint({ grapes: ["Touriga Nacional"], name: "Vintage Port" })).toBeNull();
    expect(hint({ grapes: ["Grenache Gris"] })).toBeNull();
    expect(hint({ grapes: ["Pinot Grigio"], name: "Ramato" })).toBeNull();
    expect(hint({ name: "Blanc de Noirs", grapes: ["Pinot Noir"] })).toBeNull();
  });

  it("a colour or style beside the grape's own name wins", () => {
    for (const name of [
      "White Zinfandel",
      "Bianco di Merlot",
      "Tempranillo Blanco",
      "Cabernet d’Anjou",
      "Riesling Late Harvest",
      "Chardonnay Extra Dry",
    ])
      expect(hint({ name }), name).toBeNull();
    expect(hint({ grapes: ["Zinfandel"], name: "White Zinfandel" })).toBeNull();
    expect(hint({ grapes: ["Pinot Noir"], name: "Pét-Nat" })).toBeNull();
    expect(hint({ grapes: ["Chardonnay"], name: "Méthode Traditionnelle" })).toBeNull();
  });

  it("a blend named in the wine's name needs every partner known", () => {
    expect(hint({ name: "Cabernet Sauvignon & Merlot" })).toBe("red");
    expect(hint({ name: "Chardonnay & Muscat", grapes: ["Chardonnay"] })).toBeNull();
    expect(hint({ name: "Chardonnay & Somethingelse" })).toBeNull();
    expect(hint({ grapes: ["Syrah / Grenache"] })).toBe("red");
  });

  it("Montepulciano is a grape only where the grapes are listed", () => {
    const place = "Vino Nobile di Montepulciano";
    expect(hint({ name: place, appellation: place })).toBeNull();
    expect(hint({ name: "Riserva", grapes: ["Montepulciano"] })).toBe("red");
  });

  it("never from the place alone, and never over what the label says", () => {
    expect(hint({ appellation: "Chablis", region: "Bourgogne" })).toBeNull();
    expect(hint({ type: "sparkling", grapes: ["Chardonnay"] })).toBeNull();
    expect(hint()).toBeNull();
  });
});
