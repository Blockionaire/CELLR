import { describe, expect, it } from "vitest";
import { LOCALES } from "./languages";
import { languageOfProfile, languageOfText } from "./profile-language";

const profile = (summary: string, tasting = "", aging = "") => ({
  summary,
  style: "",
  tasting,
  aging,
});

describe("the language a profile is written in", () => {
  it("English, also full of French names", () => {
    expect(
      languageOfProfile(
        profile(
          "A structured Pauillac from Château de la Fiction, one of the classic estates of the Médoc.",
          "Cassis, cedar and graphite, with firm tannins and a long finish.",
          "Drinks well from 2028 and keeps for twenty years.",
        ),
      ),
    ).toBe("en");
  });

  it("Dutch, also full of French and Italian names", () => {
    expect(
      languageOfProfile(
        profile(
          "Een krachtige Pauillac van Château de la Fiction, uit het hart van de Médoc.",
          "Cassis, cederhout en grafiet, met stevige tannines en een lange afdronk.",
          "Op dronk vanaf 2028; bewaart twintig jaar.",
        ),
      ),
    ).toBe("nl");
    expect(
      languageOfProfile(
        profile(
          "Een frisse Vermentino di Gallura van de Cantina del Finto, met een zilte toets.",
          "Citroen, venkel en amandel. Droog, met levendige zuren.",
        ),
      ),
    ).toBe("nl");
  });

  it("a short Dutch one with the words it shares with English", () => {
    expect(
      languageOfProfile(
        profile(
          "Soepele rode wijn uit de Languedoc, met rijp fruit door de warme zomer.",
          "Kersen, pruimen of bramen, en een zachte afdronk.",
          "Drink hem nu of bewaar hem nog een jaar of drie.",
        ),
      ),
    ).toBe("nl");
    // few words, of which most are "of", "drink" and "door"
    expect(
      languageOfText(
        "Drink nu of later, bij lam of wild. Zacht door rijping op hout, met wat kruiden, nog jong.",
      ),
    ).toBe("nl");
  });

  it("a short English one, also with a word that is Dutch as well, or a French place in it", () => {
    expect(
      languageOfProfile(
        profile(
          "A supple red of the Languedoc that met with praise, from the lieu-dit Les Fictions.",
          "Cherry, plum or blackberry, with a soft finish.",
          "Drink now, or keep it for a year or three.",
        ),
      ),
    ).toBe("en");
  });

  it.each([
    ["a place, not a sentence", "Lieu-dit Le Clos, lieu-dit La Porte, lieu-dit Les Fictions"],
    ["words of both languages only", "Drink of drink. Door of door, of drink."],
    ["names only", "Château de la Fiction, Pauillac, Bordeaux, Cabernet Sauvignon, Merlot"],
    ["nothing", ""],
    ["one word that could be either", "Drink now."],
    ["both at once", "The wine is good with lamb and the like. Het is een wijn met dit en dat."],
    [
      "a language CELLR does not write",
      "Un vin de garde aux tanins fermes, avec une belle longueur.",
    ],
    ["German", "Ein kräftiger Wein mit festen Tanninen, der noch zehn Jahre reifen kann."],
  ])("is not guessed: %s", (_, text) => {
    expect(languageOfText(text)).toBeNull();
  });

  it("every language CELLR speaks can be told", () => {
    const sentence: Record<(typeof LOCALES)[number], string> = {
      en: "This is the wine for a long evening, with depth and a finish that lasts.",
      nl: "Dit is een wijn voor een lange avond, met diepte en een afdronk die blijft.",
    };
    for (const locale of LOCALES) expect(languageOfText(sentence[locale])).toBe(locale);
  });
});
