import { describe, expect, it } from "vitest";
import { labelMark, MARK_LINE, markWidth } from "./label-mark";

describe("the words on a drawn bottle's label", () => {
  it.each([
    // the whole name, on two lines where one is too short for it
    ["Domaine des Essais", "DOMAINE\nDES ESSAIS"],
    ["Domaine Leflaive", "DOMAINE\nLEFLAIVE"],
    ["Bodegas Vega Sicilia", "BODEGAS\nVEGA SICILIA"],
    ["Weingut Dr. Loosen", "WEINGUT\nDR. LOOSEN"],
    ["Opus One", "OPUS ONE"],
    ["Penfolds", "PENFOLDS"],
    ["Tenuta di Trinoro", "TENUTA\nDI TRINORO"],
    ["Quinta do Noval", "QUINTA\nDO NOVAL"],
    // too long with the word every house has: without it
    ["Château Léoville-Barton", "LÉOVILLE-\nBARTON"],
    ["Château de la Tour", "CHÂTEAU\nDE LA TOUR"],
    ["Domaine de la Romanée-Conti", "ROMANÉE-\nCONTI"],
    // still too long: the first words that fit, never ending on a small one
    ["Domaine de la Vougeraie des Grands Crus", "VOUGERAIE\nDES GRANDS"],
    ["Marchesi Antinori e Figli Toscana", "MARCHESI\nANTINORI"],
  ])("%s", (producer, mark) => {
    expect(labelMark(producer, "A wine")).toBe(mark);
  });

  it("takes the wine's name when there is no house, or one that says nothing", () => {
    expect(labelMark("", "Brunello di Montalcino")).toBe("BRUNELLO");
    expect(labelMark("de", "Solaia")).toBe("SOLAIA");
    expect(labelMark("", "")).toBe("");
    expect(labelMark(" - ", "des")).toBe("");
  });

  it("keeps one long word whole as far as it can", () => {
    expect(labelMark("Winzergenossen", "x")).toBe("WINZERGENOSSEN");
    expect(labelMark("Schloßkellereigesellschaft", "x").length).toBeLessThanOrEqual(18);
  });

  it("is as wide as its longest line, and wide letters count for more", () => {
    expect(markWidth("DOMAINE\nDES ESSAIS")).toBe(10);
    expect(markWidth("MOMMENHEIM")).toBeCloseTo(11.4);
    expect(markWidth("")).toBe(1);
  });

  it("is never only a small word, and every line can be read", () => {
    const small = "de des du di del della la le les da do dos van von der the".split(" ");
    const houses = ["", "Domaine ", "Château ", "Tenuta ", "Cantina ", "Weingut ", "The "];
    const names = [
      "Essais",
      "Vieux Télégraphe",
      "Terre Nere e Rosse",
      "Grandes Murailles Blanches",
    ];
    for (const house of houses)
      for (const one of small)
        for (const name of names) {
          const lines = labelMark(`${house}${one} ${name}`, "Wine").split("\n");
          expect(lines.length).toBeLessThanOrEqual(2);
          expect(
            lines
              .join(" ")
              .split(" ")
              .every((w) => small.includes(w.toLowerCase())),
          ).toBe(false);
          for (const line of lines) expect(line.length).toBeLessThanOrEqual(MARK_LINE);
          // no line ends on a word that belongs to the next one
          for (const line of lines)
            expect(small).not.toContain(line.toLowerCase().split(" ").at(-1));
        }
  });
});
