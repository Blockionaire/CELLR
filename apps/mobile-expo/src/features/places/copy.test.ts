import { FRIDGE_MODELS, fridgeModel, type PlacedBottle } from "@cellr/domain";
import { createTranslator, type IntlError } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/client";
import { SignedOutError } from "../../auth/tokens";
import { catalog } from "../../i18n/catalog";
import type { Locale } from "../../i18n/locale";
import {
  chosenLabel,
  errorText,
  fridgeNotes,
  problemText,
  sizesLine,
  sizeText,
  spotLabel,
  whereLabel,
  type Translate,
} from "./copy";
import { designOfFridge, setDimension } from "./place-design";

/** The real catalogue, failing on any missing or broken message, as the phone would show it. */
function translator(locale: Locale): Translate {
  const t = createTranslator({
    locale,
    messages: catalog[locale],
    onError: (error: IntlError) => {
      throw error;
    },
  });
  return t as unknown as Translate;
}
const en = translator("en");
const nl = translator("nl");

const bottle: PlacedBottle = {
  bottleId: "b1",
  vintageId: "v1",
  producer: "Domaine Fictif",
  wineName: "Cuvée Alpha",
  type: "red",
  year: 2019,
  region: null,
  countryCode: "FR",
  row: 2,
  col: 5,
  image: null,
};

describe("how big the bottles are that are moved", () => {
  const of = (...sizes: (number | undefined)[]) =>
    sizes.map((formatMl, i) =>
      formatMl === undefined ? { id: `b${i}` } : { id: `b${i}`, formatMl },
    );

  it("says nothing for ordinary bottles, and names a magnum by itself", () => {
    expect(sizesLine(en, of(750, 750))).toBeNull();
    expect(sizeText(en, 750)).toBeNull();
    expect(sizeText(en, 1500)).toBe("Size: 150 cl");
    expect(sizesLine(en, of(1500, 1500))).toBe("Size: 150 cl");
    expect(sizesLine(nl, of(375))).toBe("Inhoud: 37,5 cl");
  });

  it("names every size when they differ, in the order the bottles go", () => {
    expect(sizesLine(en, of(750, 750, 1500, 750))).toBe(
      "In this order: 2 of 75 cl, one of 150 cl, one of 75 cl.",
    );
    expect(sizesLine(nl, of(750, 750, 1500))).toBe(
      "In deze volgorde: 2 van 75 cl, één van 150 cl.",
    );
  });

  it("says that a size is not known, and never takes it for an ordinary one", () => {
    expect(sizeText(en, null)).toBe("Size not known");
    expect(sizesLine(en, of(undefined, undefined))).toBe("Size not known");
    expect(sizesLine(en, of(750, undefined))).toBe(
      "In this order: one of 75 cl, one of a size that is not known.",
    );
  });
});

describe("how far several came, in words", () => {
  it("counts one as one and more as more, in English and Dutch", () => {
    const some = (t: Translate, out: number) => t("mobile.cellar.many.some", { out, count: 3 });
    expect([0, 1, 2].map((n) => some(en, n))).toEqual([
      "0 of 3 are out of your cellar.",
      "1 of 3 is out of your cellar.",
      "2 of 3 are out of your cellar.",
    ]);
    expect(some(nl, 1)).toBe("1 van 3 is uit je kelder.");
    expect(some(nl, 2)).toBe("2 van 3 zijn uit je kelder.");
    const back = (t: Translate, n: number) =>
      t("mobile.cellar.many.backSome", { back: n, count: 3 });
    expect(back(en, 1)).toBe("1 of 3 is back where it was.");
    expect(back(en, 2)).toBe("2 of 3 are back where they were.");
    expect(back(nl, 1)).toBe("1 van 3 ligt weer waar hij lag.");
    expect(back(nl, 2)).toBe("2 van 3 liggen weer waar ze lagen.");
  });
});

describe("a bottle whose answer was lost, looked at again", () => {
  it("says what was seen just then, not that it is so", () => {
    const stays = (t: Translate) => t("mobile.cellar.many.stays");
    expect(stays(en)).toBe("We just looked: the bottle was still in your cellar.");
    expect(stays(nl)).toBe("We keken net: de fles stond nog in je kelder.");
    const notMoved = (t: Translate, count: number) => t("mobile.cellar.many.notMoved", { count });
    expect([1, 2].map((n) => notMoved(en, n))).toEqual([
      "We just looked: the bottle was not in the new place.",
      "We just looked: 2 bottles were not in the new place.",
    ]);
    expect([1, 2].map((n) => notMoved(nl, n))).toEqual([
      "We keken net: de fles lag niet op de nieuwe plek.",
      "We keken net: 2 flessen lagen niet op de nieuwe plek.",
    ]);
  });
});

describe("what VoiceOver reads for a spot", () => {
  it("says the shelf, the spot and whether it is free, in English and Dutch", () => {
    expect(spotLabel(en, { row: 2, col: 5, bottle: null })).toBe("Shelf 2, spot 5: free");
    expect(spotLabel(nl, { row: 2, col: 5, bottle: null })).toBe("Plank 2, plek 5: vrij");
  });

  it("names the wine on a taken spot", () => {
    expect(spotLabel(en, { row: 2, col: 5, bottle })).toBe(
      "Shelf 2, spot 5: Domaine Fictif · Cuvée Alpha 2019",
    );
    expect(spotLabel(nl, { row: 2, col: 5, bottle })).toBe(
      "Plank 2, plek 5: Domaine Fictif · Cuvée Alpha 2019",
    );
  });

  it("marks the spot of the bottle being moved", () => {
    expect(spotLabel(en, { row: 2, col: 5, bottle }, "b1")).toBe(
      "Shelf 2, spot 5: this bottle, now",
    );
    expect(spotLabel(en, { row: 2, col: 5, bottle }, "other")).toContain("Cuvée Alpha");
  });

  it("says that the bottle being placed goes to a chosen spot, and which one of several", () => {
    const at = { row: 2, col: 5 };
    expect(chosenLabel(en, at, 1, 1)).toBe("Shelf 2, spot 5: your bottle goes here");
    expect(chosenLabel(en, at, 2, 3)).toBe("Shelf 2, spot 5: bottle 2 of 3 goes here");
    expect(chosenLabel(nl, at, 1, 1)).toBe("Plank 2, plek 5: hier komt je fles");
    expect(chosenLabel(nl, at, 2, 3)).toBe("Plank 2, plek 5: hier komt fles 2 van 3");
  });

  it("says where a bottle is, or that it has no place", () => {
    expect(whereLabel(en, { unit: "Rack", row: 1, col: 3 })).toBe("Rack · shelf 1 · spot 3");
    expect(whereLabel(nl, null)).toBe("geen plek");
  });
});

describe("what a failure says", () => {
  it("translates the server's refusals the web knows: not the owner, bottles still in it, a taken spot", () => {
    const owner = new ApiError(
      "FORBIDDEN",
      "Only the household's owner can delete a place.",
      false,
    );
    expect(errorText(en, owner)).toBe("Only the household's owner can delete a place.");
    expect(errorText(nl, owner)).toBe(
      "Alleen de eigenaar van het huishouden kan een plek verwijderen.",
    );
    const full = new ApiError(
      "CONFLICT",
      "There are still bottles in it. Move them out first.",
      false,
    );
    expect(errorText(nl, full)).toBe("Er liggen nog flessen in. Haal ze er eerst uit.");
    const part = new ApiError(
      "CONFLICT",
      "There are still bottles in the part you're removing. Move them first.",
      false,
    );
    expect(errorText(nl, part)).not.toBe(part.serverMessage);
    expect(errorText(en, part)).toBe(part.serverMessage);
    const taken = new ApiError("CONFLICT", "That spot was just taken. Pick another.", false);
    expect(errorText(nl, taken)).toBe("Die plek is net bezet. Kies een andere.");
  });

  it("has the network's own sentence, and the code's for an answer without one", () => {
    expect(errorText(nl, new ApiError("NETWORK", "", true))).toBe(
      "We konden CELLR niet bereiken. Controleer je verbinding en probeer opnieuw.",
    );
    expect(errorText(en, new ApiError("FORBIDDEN", "", false))).toBe(
      "You don't have access to that.",
    );
    expect(errorText(en, new Error("bug"))).toBe(
      "Something went wrong on our side. Please try again.",
    );
  });

  it("keeps a server sentence it does not know as the server wrote it", () => {
    expect(errorText(nl, new ApiError("CONFLICT", "Something new from the server.", false))).toBe(
      "Something new from the server.",
    );
  });

  it("says nothing when the session ended: the screen is going away", () => {
    expect(errorText(en, new SignedOutError())).toBeNull();
  });

  it("words a check that failed on the phone", () => {
    expect(problemText(nl, { kind: "known", key: "giveName" })).toBe("Geef het een naam.");
    expect(problemText(en, { kind: "nameTaken", name: "Garage" })).toBe(
      "You already have a place called “Garage”. Give this one another name.",
    );
    expect(problemText(en, { kind: "invalid" })).toContain("doesn't look right");
  });
});

describe("the places' own words", () => {
  it("exist in both languages, the app's name filled in", () => {
    for (const t of [en, nl]) {
      for (const key of [
        "mobile.places.loading",
        "mobile.places.failed",
        "racks.manageTitle",
        "mobile.places.edit.wontFitHint",
        "mobile.places.view.map",
        "mobile.places.view.list",
        "mobile.places.picker.hint",
        "mobile.places.picker.notPlaced",
        "mobile.places.picker.full",
        "mobile.places.list.noneFree",
        "mobile.places.list.takenHint",
        "mobile.places.place.goneTitle",
        "mobile.places.edit.deleteNote",
        "mobile.places.move.reloadedTaken",
        "mobile.places.drag.offline",
        "mobile.places.drag.saving",
        "mobile.places.drag.unplacedHint",
        "racks.dragHint",
        "racks.unplacedNoSwap",
        "racks.unplacedTitle",
      ])
        expect(t(key)).not.toBe(key);
      expect(t("mobile.places.move.uncertain")).toContain("CELLR");
      expect(t("mobile.places.edit.uncertain")).toContain("CELLR");
      expect(t("mobile.places.drag.uncertain")).toContain("CELLR");
      expect(t("moveBottle.swapped", { a: "Alpha", b: "Beta" })).toMatch(/Alpha .+ Beta /);
      expect(t("mobile.places.edit.wontFitTitle", { count: 1 })).toMatch(/^1 (bottle|fles) /);
      expect(t("mobile.places.edit.wontFitTitle", { count: 3 })).toMatch(/^3 (bottles|flessen) /);
      expect(t("mobile.places.edit.wontFitBody", { count: 1 })).toMatch(/moved by itself|vanzelf/);
      expect(t("mobile.places.edit.wontFitMore", { count: 4 })).toContain("4");
      expect(t("mobile.places.place.size", { rows: 1, cols: 8 })).toMatch(/1 .+ 8 /);
      expect(t("mobile.places.list.free", { spots: "1–4, 6" })).toContain("1–4, 6");
    }
  });
});

describe("a wine fridge of the list", () => {
  const model = fridgeModel("haier-hws77gdau1")!;

  it("says what the maker states, how it became shelves, what to check and when it was read", () => {
    expect(fridgeNotes(en, model, designOfFridge(model), "en")).toEqual([
      "77 Bordeaux bottles of 0.75 l on 6 shelves, according to the maker. Wider bottles take more room.",
      "Here each row of bottles is a shelf of its own, from top to bottom.",
      "Some rows hold fewer bottles than there are spots here: row 10 holds 5, row 11 holds 4, row 12 holds 5.",
      "Check how many shelves yours has: the maker's page and manual don't agree.",
      "From the maker's own information, read on December 28, 2026. Compare it with your own fridge.",
    ]);
    expect(fridgeNotes(nl, model, designOfFridge(model), "nl")[2]).toContain(
      "op rij 10 passen er 5, op rij 11",
    );
    expect(fridgeNotes(nl, model, designOfFridge(model), "nl").at(-1)).toContain(
      "28 december 2026",
    );
  });

  it("stops explaining the shelves once they were changed", () => {
    const changed = setDimension(designOfFridge(model), "rows", 9).design;
    const notes = fridgeNotes(en, model, changed, "en");
    expect(notes).toContain("You've changed the layout since.");
    expect(notes.join(" ")).not.toContain("row 10");
  });

  it("has every line for every model in both languages", () => {
    for (const m of FRIDGE_MODELS)
      for (const [t, locale] of [
        [en, "en"],
        [nl, "nl"],
      ] as const)
        expect(fridgeNotes(t, m, designOfFridge(m), locale).length).toBeGreaterThanOrEqual(3);
  });
});

describe("finding a wine fridge", () => {
  it("counts what was found, also none, in both languages", () => {
    expect(en("mobile.places.fridge.found", { count: 0 })).toBe(
      "No fridge found. Set yours up yourself.",
    );
    expect(en("mobile.places.fridge.found", { count: 1 })).toBe("1 fridge found");
    expect(nl("mobile.places.fridge.found", { count: 6 })).toBe("6 kasten gevonden");
    expect(nl("mobile.places.fridge.detail", { bottles: 34, zones: 2 })).toBe(
      "34 flessen · 2 zones",
    );
  });
});
