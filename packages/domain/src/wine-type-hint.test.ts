import { describe, expect, it } from "vitest";
import { allPlaces, placeKey } from "./wine-places";
import { APPELLATION_KINDS, suggestedType, typeHint } from "./wine-type-hint";

const NOTHING = { type: null, name: null, region: null, appellation: null, grapes: [] };
const hint = (over: Partial<Parameters<typeof suggestedType>[0]> = {}) =>
  suggestedType({ ...NOTHING, ...over });

describe("the kind of wine a printed grape or appellation settles", () => {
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
    expect(hint({ grapes: ["Pinot Noir"], region: "Champagne" })).toBeNull();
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
    // (red by the appellation's rules, not by a grape)
    expect(typeHint({ ...NOTHING, name: place, appellation: place })?.from).toBe("appellation");
    expect(hint({ name: place })).toBeNull();
    expect(hint({ name: "Riserva", grapes: ["Montepulciano"] })).toBe("red");
  });

  it("never from the region alone, and never over what the label says", () => {
    expect(hint({ region: "Chablis" })).toBeNull();
    expect(hint({ appellation: "Bourgogne", region: "Bourgogne" })).toBeNull();
    expect(hint({ type: "sparkling", grapes: ["Chardonnay"] })).toBeNull();
    expect(hint({ type: "white", appellation: "Barolo" })).toBeNull();
    expect(hint()).toBeNull();
  });

  it("an appellation that is one kind by its rules, with its legal words or without", () => {
    expect(typeHint({ ...NOTHING, appellation: "Barolo D.O.C.G." })).toEqual({
      type: "red",
      from: "appellation",
    });
    expect(hint({ appellation: "Appellation Pauillac Contrôlée" })).toBe("red");
    expect(hint({ appellation: "Chablis Premier Cru" })).toBe("white");
    expect(hint({ appellation: "Tavel" })).toBe("rose");
    expect(hint({ appellation: "Sauternes" })).toBe("dessert");
    // whatever grape or colour is printed beside it
    expect(hint({ appellation: "Champagne", grapes: ["Pinot Noir"] })).toBe("sparkling");
    expect(hint({ appellation: "Cava", name: "Rosado" })).toBe("sparkling");
  });

  it("silent where an appellation is more than one kind, or is about to be", () => {
    for (const appellation of [
      ...["Hermitage", "Meursault", "Rioja", "Médoc", "Gigondas", "Vinsobres", "Chianti"],
      ...["Ribera del Duero", "Prosecco", "Soave", "Vouvray", "Maury", "Savennières", "Sancerre"],
    ])
      expect([appellation, hint({ appellation })]).toEqual([appellation, null]);
  });

  it("another word or grape beside the appellation leaves doubt", () => {
    expect(hint({ appellation: "Barolo", name: "Chinato" })).toBeNull();
    expect(hint({ appellation: "Barolo", name: "Bianco" })).toBeNull();
    expect(hint({ appellation: "Pauillac", grapes: ["Sauvignon Blanc"] })).toBeNull();
    // a grape that is not in our list is no reason: the appellation's own rules decide which may be in it
    expect(hint({ appellation: "Pauillac", grapes: ["Merlot", "Onbekend"] })).toBe("red");
  });

  it("every appellation in the list is a place we know, and settles its kind", () => {
    const places = allPlaces();
    for (const [name, kind] of APPELLATION_KINDS) {
      expect([name, places.has(name), placeKey(name)]).toEqual([name, true, name]);
      expect([name, hint({ appellation: name })]).toEqual([name, kind]);
    }
  });
});
