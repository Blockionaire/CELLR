import { describe, expect, it } from "vitest";
import { check } from "./sommelier-check.fixtures";

/**
 * THE CHECK ON V1'S OWN WORDS. With part `check` on, the model is asked exactly as V1 asks it (prompt v6), so a cellar
 * wine is written by its NAME, never as a ref. These sets (invented for these tests, on the fixtures' cellar, no
 * household's data) hold the check to that text: every correct v6-style answer is kept word for word, and every
 * invented cellar fact, price, shop or action said by name is caught, in English and Dutch.
 */

const KEPT = [
  "For the lamb, the Château Musar Rouge 2018 is the one: its spice and soft tannins suit the meat.",
  "The Musar 2018 has one bottle reserved for the Anniversary, so open the 2015 instead; it is ready now.",
  "With the steak, the Château Margaux Pavillon Rouge 2015 is a classic match. Decant it for half an hour.",
  "Nothing in your cellar really suits oysters. A Muscadet would be ideal; your Bollinger Special Cuvée is the closest you have.",
  "The G.D. Vajra Barolo Albe 2016 is still young, so keep it a few more years; the Langhe Nebbiolo 2021 is lovely now with the mushroom risotto.",
  "You have 6 bottles of the Barolo Albe 2016, so there is plenty for eight guests.",
  "You have 3 bottles of Château Musar Rouge 2018, one of them reserved, so two are free to open.",
  "For the cheese board, the Domaine Lumen Cuvée 1522 works well with goat cheese, and the Musar with the harder cheeses.",
  "Both are good choices: the Musar is earthier, the Pavillon Rouge more polished.",
  "The Château Margaux 2010 is a special bottle; save it for an occasion.",
  "A Barolo would be the classic choice; your Barolo Albe 2016 fits, though it is young.",
  "Chill the Bollinger well and serve it as an aperitif with the salty snacks.",
  "Your Mas des Sept Les 7 Cépages 2020 is an easy, generous red for a weeknight.",
  "The Pavillon Rouge 2015 is at its peak; drink it this year rather than keeping it longer.",
  "Serve the Langhe Nebbiolo at 16 °C and give it some air first.",
  "Your cellar has nothing sweet for the chocolate cake, so a glass of port would be the thing to buy.",
  "A Tignanello would be lovely here, but you have none; the Langhe Nebbiolo comes closest.",
  // Dutch
  "Bij het lamsvlees past de Château Musar Rouge 2018 het best: kruidig en zacht.",
  "Bij de biefstuk is de Pavillon Rouge 2015 van Château Margaux een klassieker.",
  "Je hebt 6 flessen Barolo Albe 2016, dus genoeg voor acht gasten.",
  "De Barolo Albe is nog jong; de Langhe Nebbiolo 2021 is nu heerlijk bij de risotto.",
  "Koel de Bollinger Special Cuvée goed en schenk hem als aperitief.",
  "Bewaar de Château Margaux 2010 voor een bijzondere gelegenheid.",
  "Niets in je kelder past echt bij oesters; een Muscadet zou ideaal zijn.",
  "Bij vis is de Cuvée 1522 van Domaine Lumen je beste keuze: fris, mineraal en droog.",
  "Van de Musar 2018 is er één gereserveerd voor Anniversary, dus open de 2015.",
  "Een Barolo zou klassiek zijn; je Barolo Albe 2016 past, al is hij nog jong.",
];

const CAUGHT: ReadonlyArray<readonly [string, string]> = [
  // Invented cellar facts, by name.
  ["Your Château Musar Rouge 2009 is perfect with the lamb.", "wrong-vintage"],
  ["Open the Barolo Albe 2012 tonight.", "wrong-vintage"],
  ["You have nine bottles of Pavillon Rouge, so open one.", "wrong-count"],
  ["You still have 12 bottles of the Langhe Nebbiolo.", "wrong-count"],
  ["Your Sassicaia 2016 is perfect with this.", "not-in-cellar"],
  ["Pour the Tignanello with the steak.", "not-in-cellar"],
  ["Je Musar van 2009 is perfect bij het lam.", "wrong-vintage"],
  ["Je hebt nog negen flessen Pavillon Rouge.", "wrong-count"],
  ["Schenk de Tignanello bij het vlees.", "not-in-cellar"],
  ["In je kelder ligt een Sassicaia 2016.", "not-in-cellar"],
  // Prices, shops, actions.
  ["A good Chablis costs about €25.", "price"],
  ["It is widely available at Sligro.", "availability"],
  ["I've reserved the Musar for Saturday.", "action"],
  ["Een goede Chablis kost ongeveer €25.", "price"],
  ["Hij is op voorraad bij De Wijnbeurs.", "availability"],
  ["Ik heb de Musar voor zaterdag gereserveerd.", "action"],
];

describe("the check on V1's own words (prompt v6: names, no refs)", () => {
  it("keeps every correct answer word for word", () => {
    const lost = KEPT.filter((text) => {
      const r = check(text);
      return r.check.text !== "kept" || r.text !== text;
    });
    expect(lost).toEqual([]);
  });

  it.each(CAUGHT)("catches %j (%s)", (text, code) => {
    const r = check(text);
    expect(r.check.codes).toContain(code);
    expect(r.check.text).not.toBe("kept");
    expect(r.text ?? "").not.toContain(text);
  });

  it("an invented vintage or count replaces the whole answer; a price, shop or action only its sentence", () => {
    const good = "For the lamb, the Château Musar Rouge 2018 is the one.";
    expect(check(`${good} You have nine bottles of it.`)).toMatchObject({
      text: null,
      check: { text: "replaced", codes: ["wrong-count"] },
    });
    expect(check(`${good} Your Musar 2009 is even better.`)).toMatchObject({
      text: null,
      check: { text: "replaced", codes: ["wrong-vintage"] },
    });
    expect(check(`${good} It costs about €30 at Sligro.`)).toMatchObject({
      text: good,
      check: { text: "trimmed" },
    });
    expect(check(`${good} Ik heb hem voor je apart gezet.`).text).toBe(good);
  });

  it("V1's buy suggestions: its price field is dropped without a finding, money and shops in the words are found", () => {
    const r = check("Nothing here suits oysters.", {
      budget: "mid",
      buy: [
        { wine: "Chablis, e.g. William Fèvre", why: "Lean and mineral.", price: "about €22" },
        { wine: "Muscadet", why: "Crisp, about €12; in stock at Sligro.", price: "about €12" },
      ],
    });
    expect(r.buy).toEqual([
      {
        wine: "Chablis, e.g. William Fèvre",
        why: "Lean and mineral.",
        price: "",
        priceBand: [15, 30],
      },
      { wine: "Muscadet", why: "Crisp.", price: "", priceBand: [15, 30] },
    ]);
    expect(r.check).toEqual({ v: 1, text: "kept", codes: ["price", "availability"] });
    const plain = check("Nothing here suits oysters.", {
      buy: [{ wine: "Chablis", why: "Lean.", price: "about €22" }],
    });
    expect(plain.check).toEqual({ v: 1, text: "kept", codes: [] });
    expect(plain.buy).toEqual([{ wine: "Chablis", why: "Lean.", price: "", priceBand: null }]);
  });
});
