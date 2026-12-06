import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import {
  GATHERINGS,
  pourNeedFor,
  stockOutcome,
  stockVerdict,
  wineStock,
  type CellarItem,
  type PourNeed,
  type WineStock,
} from "@cellr/domain";
import en from "../../../../messages/en.json";
import nl from "../../../../messages/nl.json";
import { stockLines } from "../stock-lines";
import {
  formatsWords,
  freeWords,
  needWords,
  plannerChanged,
  plannerReach,
  plannerReachStart,
  plannerStart,
  plannerValues,
  plannerView,
  QuantityPlanner,
  refusal,
  verdictWords,
} from "./quantity-planner";

/**
 * THE QUANTITY PLANNER (blueprint §4.3): every state in both languages, and the proof that what it shows for any
 * people × glasses × stock is what the domain counts (`pourNeedFor`, and the one verdict choice `stockOutcome`).
 */

const messages = { en, nl };
const t = {
  en: createTranslator({ locale: "en", messages: en, namespace: "sommelier" }),
  nl: createTranslator({ locale: "nl", messages: nl, namespace: "sommelier" }),
};
const render = (node: ReactElement, locale: "en" | "nl" = "nl") =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={messages[locale]} timeZone="UTC">
      {node}
    </NextIntlClientProvider>,
  );
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const at = (html: string, testId: string) =>
  new RegExp(`data-testid="${testId}"[^>]*>([^<]*)<`).exec(html)?.[1] ?? null;

/** A wine's stock as the app counts it, from what the cellar holds. */
const stockOf = (
  count: number,
  over: {
    formats?: CellarItem["formats"];
    reserved?: number;
    reservedFormats?: Array<{ ml: number; count: number }>;
  } = {},
): WineStock =>
  wineStock({
    vintageId: "70000001-0000-4000-8000-000000000000",
    count,
    ...(over.formats ? { formats: over.formats } : {}),
    ...(over.reserved
      ? {
          reserved: {
            count: over.reserved,
            title: "Jubileum",
            on: null,
            ...(over.reservedFormats ? { formats: over.reservedFormats } : {}),
          },
        }
      : {}),
  } as CellarItem);

const STOCKS: Record<string, WineStock> = {
  none: stockOf(0),
  one: stockOf(1),
  six: stockOf(6),
  "six, two reserved": stockOf(6, { reserved: 2 }),
  "all reserved": stockOf(2, { reserved: 2 }),
  "three halves": stockOf(3, { formats: [{ ml: 375, count: 3 }] }),
  "two magnums": stockOf(2, { formats: [{ ml: 1500, count: 2 }] }),
  "magnum and two bottles": stockOf(3, {
    formats: [
      { ml: 1500, count: 1 },
      { ml: 750, count: 2 },
    ],
  }),
  "other sizes (50 cl, 3 l)": stockOf(5, {
    formats: [
      { ml: 3000, count: 1 },
      { ml: 500, count: 4 },
    ],
  }),
  "reserved, size known": stockOf(3, {
    formats: [
      { ml: 1500, count: 1 },
      { ml: 750, count: 2 },
    ],
    reserved: 1,
    reservedFormats: [{ ml: 750, count: 1 }],
  }),
  "reserved, size unknown": stockOf(3, {
    formats: [
      { ml: 1500, count: 1 },
      { ml: 750, count: 2 },
    ],
    reserved: 1,
  }),
  "halves and magnums, two reserved, size unknown": stockOf(7, {
    formats: [
      { ml: 1500, count: 2 },
      { ml: 750, count: 2 },
      { ml: 375, count: 3 },
    ],
    reserved: 2,
  }),
};
const need = (guests: number, glassesEach: number | null = null) =>
  pourNeedFor({ guests, glassesEach, gathering: "dinner" });
const nlNumber = (n: number) => new Intl.NumberFormat("nl").format(n);
/** The verdict line of the stock answer's own text for the same need, as drawn with the switch on (PR #181). */
const verdictLine = (stock: WineStock, n: PourNeed, locale: "en" | "nl") => {
  const lines = stockLines(
    { v: 1, wine: stock, candidates: [], need: n, enough: stockVerdict(stock, n) },
    [],
    t[locale],
    { possibly: true },
  );
  // After "have", the sizes, the need: the verdict, and only for short a closing suggestion.
  const e = stockVerdict(stock, n);
  return lines[lines.length - (e.verdict === "short" ? 2 : 1)]!;
};

describe("the planner shows the domain's numbers, for every people × glasses × stock", () => {
  const people = [...Array.from({ length: 30 }, (_, i) => i + 1), 47, 120, 500];
  const glasses = [null, ...Array.from({ length: 24 }, (_, i) => (i + 1) / 2)];

  it("the stocks cover halves, magnums, other sizes and reserved bottles of known and unknown size", () => {
    expect(STOCKS["three halves"]!.standardFreeExact).toBe(1.5);
    expect(STOCKS["reserved, size known"]!.reservedFormats).toEqual([{ ml: 750, count: 1 }]);
    expect(STOCKS["reserved, size known"]!.standardFreeMax).toBeUndefined();
    expect(STOCKS["reserved, size unknown"]!.standardFreeMax).toBe(3);
    expect(STOCKS["all reserved"]!.free).toBe(0);
  });

  it.each(Object.entries(STOCKS))("%s", (_name, stock) => {
    let cases = 0;
    const kinds = new Set<string>();
    for (const gathering of GATHERINGS)
      for (const guests of people)
        for (const glassesEach of glasses) {
          const values = { guests, glassesEach, gathering };
          const view = plannerView(stock, values);
          const domainNeed = pourNeedFor(values);
          const domain = stockOutcome(stock, domainNeed);
          // The need, the verdict and its amounts are the domain's own, untouched: one verdict choice.
          expect(view).toEqual({ need: domainNeed, ...domain });
          // And the words carry exactly those numbers, in the stock answer's own wording.
          const words = verdictWords(stock, view.need, t.nl);
          const bottles = (n: number) => `${nlNumber(n)} ${n === 1 ? "fles" : "flessen"}`;
          expect(words).toBe(
            domain.outcome === "short"
              ? `${bottles(domain.short)} te weinig`
              : domain.outcome === "possiblyShort"
                ? `Mogelijk ${bottles(domain.short)} te weinig`
                : domain.outcome === "exact"
                  ? "Precies genoeg"
                  : `Ruim genoeg: ${nlNumber(domain.spare)} over`,
          );
          // One verdict, one wording: the answer's own line for the same need starts the same way.
          expect(verdictLine(stock, view.need, "nl").startsWith(words.split(":")[0]!)).toBe(true);
          expect(needWords(view.need, t.nl)).toBe(
            `${bottles(domainNeed.bottles)} van 75 cl nodig (6 glazen per fles)`,
          );
          // The values a need is held as give the same need back (what "reset" relies on).
          expect(pourNeedFor(plannerValues(view.need))).toEqual(view.need);
          kinds.add(stock.free === 0 ? "none-free" : view.outcome);
          cases++;
        }
    expect(cases).toBe(GATHERINGS.length * people.length * glasses.length);
    // Each stock is seen short and (unless nothing is free) enough.
    if (stock.free === 0) expect([...kinds]).toEqual(["none-free"]);
    else
      expect(
        (kinds.has("more") || kinds.has("exact")) &&
          (kinds.has("short") || kinds.has("possiblyShort")),
      ).toBe(true);
  });

  it("in English too, the planner's verdict starts the answer's own line", () => {
    for (const stock of Object.values(STOCKS))
      for (const guests of [1, 2, 4, 6, 8, 12, 14, 20])
        for (const glassesEach of [null, 1, 2.5]) {
          const n = need(guests, glassesEach);
          const words = verdictWords(stock, n, t.en);
          expect(verdictLine(stock, n, "en").startsWith(words.split(":")[0]!)).toBe(true);
        }
    expect(verdictWords(STOCKS["six"]!, need(8), t.en)).toBe("More than enough: 2 to spare");
    expect(verdictWords(STOCKS["six"]!, need(12), t.en)).toBe("Exactly enough");
    expect(verdictWords(STOCKS["six"]!, need(14), t.en)).toBe("1 bottle short");
  });

  it("'possibly short' occurs, and only where the size of a reserved bottle is not recorded", () => {
    for (const [name, stock] of Object.entries(STOCKS)) {
      const seen = people.some(
        (guests) => plannerView(stock, plannerValues(need(guests))).outcome === "possiblyShort",
      );
      expect(seen, name).toBe(stock.standardFreeMax !== undefined);
    }
  });
});

describe("the planner's states", () => {
  const planner = (stock: WineStock, asked = need(6), locale: "en" | "nl" = "nl") =>
    render(
      <QuantityPlanner stock={stock} asked={asked} wineName="Antinori Tignanello 2018" open />,
      locale,
    );

  it("short, exactly enough, more than enough: the stock answer's own words", () => {
    expect(at(planner(STOCKS["six"]!, need(14)), "interactive-verdict")).toBe("1 fles te weinig");
    expect(at(planner(STOCKS["six"]!, need(12)), "interactive-verdict")).toBe("Precies genoeg");
    expect(at(planner(STOCKS["six"]!, need(8)), "interactive-verdict")).toBe("Ruim genoeg: 2 over");
    expect(at(planner(STOCKS["six"]!, need(14), "en"), "interactive-verdict")).toBe(
      "1 bottle short",
    );
    expect(at(planner(STOCKS["six"]!, need(12), "en"), "interactive-verdict")).toBe(
      "Exactly enough",
    );
    expect(at(planner(STOCKS["six"]!, need(8), "en"), "interactive-verdict")).toBe(
      "More than enough: 2 to spare",
    );
    expect(at(planner(STOCKS["three halves"]!, need(2)), "interactive-verdict")).toBe(
      "Ruim genoeg: 0,5 over",
    );
    expect(at(planner(STOCKS["three halves"]!, need(4)), "interactive-verdict")).toBe(
      "0,5 flessen te weinig",
    );
  });

  it("possibly short: the reserved bottle's size is not recorded and the most that may be free would do", () => {
    const stock = STOCKS["reserved, size unknown"]!;
    expect(at(planner(stock), "interactive-verdict")).toBe("Mogelijk 1 fles te weinig");
    expect(at(planner(stock, need(6), "en"), "interactive-verdict")).toBe(
      "Possibly 1 bottle short",
    );
    // Beyond the most that may be free it is plainly short.
    expect(at(planner(stock, need(8)), "interactive-verdict")).toBe("2 flessen te weinig");
    // Beside the need, in its unit: the range, and the cautious number counted with.
    expect(at(planner(stock), "interactive-free")).toBe(
      "Omgerekend 2 tot 3 × 75 cl vrij om te openen; ik reken voorzichtig met 2",
    );
    expect(at(planner(stock), "interactive-formats")).toBe(
      "3 flessen: 1 magnum (150 cl), 2 × 75 cl; 2 vrij om te openen. 1 gereserveerd, formaat onbekend.",
    );
    expect(at(planner(stock, need(6), "en"), "interactive-free")).toBe(
      "Equal to 2 to 3 × 75 cl free to open; I count cautiously with 2",
    );
  });

  it("numbers are written as the locale writes them: Dutch decimals with a comma", () => {
    const odd = stockOf(6, {
      formats: [
        { ml: 3000, count: 2 },
        { ml: 500, count: 4 },
      ],
      reserved: 2,
    });
    expect(odd.standardFreeMax).toBeDefined();
    const nlFree = at(planner(odd), "interactive-free")!;
    expect(nlFree).toMatch(/^Omgerekend \d+(,\d+)? tot \d+(,\d+)? × 75 cl/);
    expect(nlFree).not.toMatch(/\d\.\d/);
    expect(at(planner(STOCKS["other sizes (50 cl, 3 l)"]!), "interactive-free")).toBe(
      "Omgerekend 6,67 × 75 cl vrij om te openen",
    );
    expect(
      at(planner(STOCKS["other sizes (50 cl, 3 l)"]!, need(6), "en"), "interactive-free"),
    ).toBe("Equal to 6.67 × 75 cl free to open");
  });

  it("the verdict comes first, in the display serif with tabular figures; then the controls, the need, the stock", () => {
    const html = planner(STOCKS["six"]!);
    const said = text(html);
    const order = [
      "Ruim genoeg: 3 over",
      "Personen",
      "Glazen per persoon",
      "3 flessen van 75 cl nodig (6 glazen per fles)",
      "6 flessen vrij om te openen",
    ];
    const places = order.map((words) => said.indexOf(words));
    expect(places.every((p) => p >= 0)).toBe(true);
    expect([...places].sort((a, b) => a - b)).toEqual(places);
    expect(html).toMatch(
      /<p class="[^"]*font-display[^"]*tnum[^"]*"><span[^>]*data-testid="interactive-verdict"/,
    );
    expect(at(html, "interactive-need")).toBe("3 flessen van 75 cl nodig (6 glazen per fles)");
    expect(at(planner(STOCKS["six"]!, need(6), "en"), "interactive-need")).toBe(
      "3 bottles of 75 cl needed (6 glasses per bottle)",
    );
    expect(at(planner(STOCKS["one"]!, need(1, 2), "en"), "interactive-need")).toBe(
      "1 bottle of 75 cl needed (6 glasses per bottle)",
    );
  });

  it("beside the need, what is free in its unit; the bottles themselves second, only when not every bottle is 75 cl", () => {
    const plain = planner(STOCKS["six, two reserved"]!);
    expect(at(plain, "interactive-free")).toBe("4 flessen vrij om te openen");
    expect(plain).not.toContain("interactive-formats");
    expect(text(plain)).not.toContain("mgerekend");
    const mixed = planner(STOCKS["magnum and two bottles"]!);
    expect(at(mixed, "interactive-free")).toBe("Omgerekend 4 × 75 cl vrij om te openen");
    expect(at(mixed, "interactive-formats")).toBe(
      "3 flessen: 1 magnum (150 cl), 2 × 75 cl; 3 vrij om te openen.",
    );
    // The 75 cl line sits right under the need, the bottles after it.
    const said = text(mixed);
    expect(said.indexOf("nodig (6 glazen")).toBeLessThan(said.indexOf("Omgerekend 4"));
    expect(said.indexOf("Omgerekend 4")).toBeLessThan(said.indexOf("3 flessen: 1 magnum"));
    expect(at(planner(STOCKS["three halves"]!, need(6), "en"), "interactive-free")).toBe(
      "Equal to 1.5 × 75 cl free to open",
    );
    expect(at(planner(STOCKS["three halves"]!, need(6), "en"), "interactive-formats")).toBe(
      "3 bottles: 3 half bottles (37.5 cl); 3 free to open.",
    );
    // A reserved bottle of a known size: what is free is exact, and what is reserved is said.
    const known = planner(STOCKS["reserved, size known"]!);
    expect(at(known, "interactive-free")).toBe("Omgerekend 3 × 75 cl vrij om te openen");
    expect(at(known, "interactive-formats")).toBe(
      "3 flessen: 1 magnum (150 cl), 2 × 75 cl; 2 vrij om te openen. Gereserveerd: 1 × 75 cl.",
    );
    expect(formatsWords(STOCKS["six"]!, t.nl)).toBeNull();
    expect(freeWords(STOCKS["one"]!, t.en)).toBe("1 bottle free to open");
  });

  it("nothing free to open: the verdict as the answer words it, the need, and that none is free", () => {
    for (const stock of [STOCKS["none"]!, STOCKS["all reserved"]!]) {
      const html = planner(stock);
      expect(at(html, "interactive-verdict")).toBe("3 flessen te weinig");
      expect(at(html, "interactive-need")).toBe("3 flessen van 75 cl nodig (6 glazen per fles)");
      expect(at(html, "interactive-free")).toBe("Geen flessen vrij");
    }
    expect(at(planner(STOCKS["none"]!, need(6), "en"), "interactive-free")).toBe("No bottles free");
  });

  it("the controls: a slider, − and +, and a number field each; people 1–500, glasses 0.5–12 by halves", () => {
    const html = planner(STOCKS["six"]!);
    const ranges = html.match(/<input type="range"[^>]*>/g)!;
    expect(ranges).toHaveLength(2);
    expect(ranges[0]).toContain('min="1"');
    expect(ranges[0]).toContain('max="24"');
    expect(ranges[0]).toContain('value="6"');
    expect(ranges[0]).toContain('aria-valuetext="6 personen"');
    expect(ranges[1]).toContain('min="0.5"');
    expect(ranges[1]).toContain('max="12"');
    expect(ranges[1]).toContain('step="0.5"');
    expect(ranges[1]).toContain('value="3"');
    expect(ranges[1]).toContain('aria-valuetext="3 glazen per persoon"');
    expect(html.match(/<input type="text"[^>]*>/g)).toHaveLength(2);
    for (const name of ["Personen: Minder", "Personen: Meer"])
      expect(html).toContain(`aria-label="${name}"`);
    // Each step button is 44 px (size-11).
    for (const button of html.match(/<button[^>]*aria-label="[^"]*: (?:Minder|Meer)"[^>]*>/g)!)
      expect(button).toContain("size-11");
  });

  it("the slider reaches as far as a larger number of people that was asked", () => {
    const html = planner(STOCKS["six"]!, need(40));
    expect(html.match(/<input type="range"[^>]*>/g)![0]).toContain('max="40"');
    expect(at(html, "interactive-verdict")).toBe("14 flessen te weinig");
  });

  it("glasses by the rule of thumb are marked as that; the person's own number is not", () => {
    expect(text(planner(STOCKS["six"]!))).toContain("Glazen per persoon · vuistregel");
    expect(text(planner(STOCKS["six"]!, need(6), "en"))).toContain("Glasses each · rule of thumb");
    const stated = planner(STOCKS["six"]!, need(6, 2));
    expect(text(stated)).not.toContain("vuistregel");
    expect(stated.match(/<input type="range"[^>]*>/g)![1]).toContain('value="2"');
    expect(at(stated, "interactive-need")).toBe("2 flessen van 75 cl nodig (6 glazen per fles)");
  });

  it("as asked, nothing is called changed and there is nothing to reset", () => {
    const html = planner(STOCKS["six"]!);
    expect(html).not.toContain("interactive-planner-changed");
    expect(html).not.toContain("interactive-planner-reset");
    expect(html).not.toContain("interactive-planner-notice");
    expect(html).not.toContain("interactive-planner-start");
  });

  it("no number of people named: it starts at a few at dinner by the rule of thumb, and says so", () => {
    expect(plannerStart(null)).toEqual({ guests: 4, glassesEach: null, gathering: "dinner" });
    expect(plannerStart(need(9, 2))).toEqual({ guests: 9, glassesEach: 2, gathering: "dinner" });
    const html = render(<QuantityPlanner stock={STOCKS["six"]!} asked={null} wineName="x" open />);
    expect(at(html, "interactive-planner-start")).toBe(
      "Nog geen aantal genoemd: begonnen bij 4 personen",
    );
    expect(at(html, "interactive-verdict")).toBe("Ruim genoeg: 4 over");
    const english = render(
      <QuantityPlanner stock={STOCKS["six"]!} asked={null} wineName="x" open />,
      "en",
    );
    expect(at(english, "interactive-planner-start")).toBe(
      "No number named yet: started at 4 people",
    );
  });

  it("a number named that it does not start from: the start is said plainly, never 'no number named'", () => {
    for (const [locale, line] of [
      ["nl", "Begonnen bij 4 personen"],
      ["en", "Started at 4 people"],
    ] as const)
      expect(
        at(
          render(
            <QuantityPlanner stock={STOCKS["six"]!} asked={null} named wineName="x" open />,
            locale,
          ),
          "interactive-planner-start",
        ),
      ).toBe(line);
  });

  it("is not a live region, is named after the wine, and shut it draws nothing", () => {
    const html = planner(STOCKS["six"]!);
    const section = /<section[^>]*>/.exec(html)![0];
    expect(section).toContain('aria-live="off"');
    expect(section).toContain('aria-label="Genoeg voor je gasten? Antinori Tignanello 2018"');
    const shut = render(
      <QuantityPlanner stock={STOCKS["six"]!} asked={need(6)} wineName="x" open={false} />,
    );
    expect(shut).toContain(' hidden=""');
    expect(text(shut).trim()).toBe("");
  });

  it("leaves no raw message key, in either language", () => {
    for (const locale of ["nl", "en"] as const)
      for (const stock of Object.values(STOCKS))
        expect(planner(stock, need(6), locale)).not.toContain("interactive.planner");
  });
});

describe("the planner's changes, as the controls make them", () => {
  it("is changed only when the people or the glasses counted with differ from the answer's own", () => {
    const start = plannerStart(need(6));
    expect(plannerChanged(start, start)).toBe(false);
    expect(plannerChanged(start, { ...start, guests: 7 })).toBe(true);
    expect(plannerChanged(start, { ...start, glassesEach: 2.5 })).toBe(true);
    // Glasses moved and set back to the rule's number: the same need, not a change.
    expect(plannerChanged(start, { ...start, glassesEach: need(6).glassesEach })).toBe(false);
    expect(plannerChanged(start, plannerStart(need(6)))).toBe(false);
  });

  it("the people slider's top grows to the largest number counted with, and stays there until reset", () => {
    expect(plannerReachStart(plannerStart(need(6)))).toBe(24);
    expect(plannerReachStart(plannerStart(need(40)))).toBe(40);
    let reach = plannerReachStart(plannerStart(need(6)));
    for (const guests of [100, 99, 40, 20]) reach = plannerReach(reach, guests);
    // Typed 100, then down: the top stays 100, so the handle does not jump under the finger.
    expect(reach).toBe(100);
  });

  it("a typed number outside the range, not whole, or off the step is refused (the last number kept); no number is ignored", () => {
    const people = { min: 1, max: 500, step: 1 };
    const glasses = { min: 0.5, max: 12, step: 0.5 };
    expect(refusal("600", people, "nl")).toEqual({ kind: "range", typed: 600 });
    expect(refusal("501", people, "nl")).toEqual({ kind: "range", typed: 501 });
    expect(refusal("0", people, "nl")).toEqual({ kind: "range", typed: 0 });
    // A Dutch thousand is a thousand, never one.
    expect(refusal("1.000", people, "nl")).toEqual({ kind: "range", typed: 1000 });
    expect(refusal("1,000", people, "en")).toEqual({ kind: "range", typed: 1000 });
    expect(refusal("1,5", people, "nl")).toEqual({ kind: "whole", typed: 1.5 });
    expect(refusal("20", glasses, "nl")).toEqual({ kind: "range", typed: 20 });
    expect(refusal("0,25", glasses, "nl")).toEqual({ kind: "range", typed: 0.25 });
    expect(refusal("2,3", glasses, "nl")).toEqual({ kind: "step", typed: 2.3 });
    for (const ok of ["12", "1,5", "0,5"]) expect(refusal(ok, glasses, "nl")).toBeNull();
    for (const ok of ["6", "500", "1"]) expect(refusal(ok, people, "nl")).toBeNull();
    for (const none of ["", "zes", "-3"]) expect(refusal(none, people, "nl")).toBeNull();
  });

  it("says a refused number with the number still counted with, in both languages", () => {
    const notice = { label: "Personen", min: 1, max: 500, typed: 1000, held: 6 };
    expect(t.nl("interactive.planner.outOfRange", notice)).toBe(
      "Personen: 1 tot 500. 1.000 valt daarbuiten; ik houd 6 aan.",
    );
    expect(
      t.en("interactive.planner.outOfRange", {
        ...notice,
        label: "Glasses each",
        min: 0.5,
        max: 12,
        typed: 20,
        held: 2.5,
      }),
    ).toBe("Glasses each: 0.5 to 12. 20 is outside that; I keep 2.5.");
    expect(
      t.nl("interactive.planner.notWhole", { label: "Personen", typed: 1.5, held: 6, step: 1 }),
    ).toBe("Personen: alleen hele aantallen. 1,5 kan niet; ik houd 6 aan.");
    expect(
      t.en("interactive.planner.notWhole", { label: "People", typed: 1.5, held: 6, step: 1 }),
    ).toBe("People: whole numbers only. 1.5 is not one; I keep 6.");
    expect(
      t.nl("interactive.planner.offStep", {
        label: "Glazen per persoon",
        typed: 2.3,
        held: 3,
        step: 0.5,
      }),
    ).toBe("Glazen per persoon: in stappen van 0,5. 2,3 kan niet; ik houd 3 aan.");
    expect(
      t.en("interactive.planner.offStep", {
        label: "Glasses each",
        typed: 2.3,
        held: 3,
        step: 0.5,
      }),
    ).toBe("Glasses each: in steps of 0.5. 2.3 is not one; I keep 3.");
  });

  it("changed, and the way back, in both languages", () => {
    expect(t.nl("interactive.planner.changed", { guests: 6 })).toBe(
      "Aangepast · je vraag: 6 personen",
    );
    expect(t.en("interactive.planner.changed", { guests: 1 })).toBe(
      "Changed · your question: 1 person",
    );
    expect(t.nl("interactive.planner.reset")).toBe("Herstel");
    expect(t.en("interactive.planner.reset")).toBe("Reset");
  });
});
