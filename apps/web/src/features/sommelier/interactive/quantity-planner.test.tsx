import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import {
  GATHERINGS,
  pourNeedFor,
  stockOutcome,
  wineStock,
  type CellarItem,
  type WineStock,
} from "@cellr/domain";
import en from "../../../../messages/en.json";
import nl from "../../../../messages/nl.json";
import {
  formatsWords,
  freeWords,
  needWords,
  plannerChanged,
  plannerStart,
  plannerValues,
  plannerView,
  QuantityPlanner,
  typedOutside,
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
          expect(view).toEqual({ need: domainNeed, ...domain, noneFree: stock.free === 0 });
          // Nothing free to open is only worded apart; the domain calls it short.
          if (view.noneFree) expect(domain.outcome).toBe("short");
          // And the words carry exactly those numbers.
          const words = verdictWords(stock, view.need, t.nl);
          const bottles = (n: number) => `${nlNumber(n)} ${n === 1 ? "fles" : "flessen"}`;
          expect(words).toBe(
            view.noneFree
              ? "Geen flessen vrij"
              : domain.outcome === "short"
                ? `Te weinig: ${bottles(domain.short)}`
                : domain.outcome === "possiblyShort"
                  ? `Mogelijk ${bottles(domain.short)} te weinig`
                  : domain.outcome === "exact"
                    ? "Precies genoeg"
                    : `Genoeg, ${nlNumber(domain.spare)} over`,
          );
          expect(needWords(view.need, t.nl)).toBe(
            `${bottles(domainNeed.bottles)} van 75 cl nodig (6 glazen per fles)`,
          );
          // The values a need is held as give the same need back (what "reset" relies on).
          expect(pourNeedFor(plannerValues(view.need))).toEqual(view.need);
          kinds.add(view.noneFree ? "none-free" : view.outcome);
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

  it("short, exactly enough, enough with some to spare", () => {
    expect(at(planner(STOCKS["six"]!, need(14)), "interactive-verdict")).toBe("Te weinig: 1 fles");
    expect(at(planner(STOCKS["six"]!, need(12)), "interactive-verdict")).toBe("Precies genoeg");
    expect(at(planner(STOCKS["six"]!, need(8)), "interactive-verdict")).toBe("Genoeg, 2 over");
    expect(at(planner(STOCKS["six"]!, need(14), "en"), "interactive-verdict")).toBe(
      "1 bottle short",
    );
    expect(at(planner(STOCKS["six"]!, need(12), "en"), "interactive-verdict")).toBe("Just enough");
    expect(at(planner(STOCKS["six"]!, need(8), "en"), "interactive-verdict")).toBe(
      "Enough, 2 to spare",
    );
    expect(at(planner(STOCKS["three halves"]!, need(2)), "interactive-verdict")).toBe(
      "Genoeg, 0,5 over",
    );
    expect(at(planner(STOCKS["three halves"]!, need(4)), "interactive-verdict")).toBe(
      "Te weinig: 0,5 flessen",
    );
  });

  it("possibly short: the reserved bottle's size is not recorded and the most that may be free would do", () => {
    const stock = STOCKS["reserved, size unknown"]!;
    expect(at(planner(stock), "interactive-verdict")).toBe("Mogelijk 1 fles te weinig");
    expect(at(planner(stock, need(6), "en"), "interactive-verdict")).toBe(
      "Possibly 1 bottle short",
    );
    // Beyond the most that may be free it is plainly short.
    expect(at(planner(stock, need(8)), "interactive-verdict")).toBe("Te weinig: 2 flessen");
    // The range is the stock answer's own line.
    expect(at(planner(stock), "interactive-formats")).toBe(
      "Formaten: 1 magnum (150 cl), 2 × 75 cl; omgerekend 4 flessen van 75 cl. 1 gereserveerd (formaat onbekend): vrij 2 tot 3 flessen van 75 cl; ik reken voorzichtig met 2.",
    );
  });

  it("the verdict comes first, in the display serif with tabular figures; then the controls, the need, the stock", () => {
    const html = planner(STOCKS["six"]!);
    const said = text(html);
    const order = [
      "Genoeg, 3 over",
      "Personen",
      "Glazen per persoon",
      "3 flessen van 75 cl nodig (6 glazen per fles)",
      "6 vrij om te openen",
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

  it("the stock line; the sizes and their 75 cl equivalent only when not every bottle is 75 cl", () => {
    const plain = planner(STOCKS["six, two reserved"]!);
    expect(at(plain, "interactive-free")).toBe("4 vrij om te openen");
    expect(plain).not.toContain("interactive-formats");
    expect(plain).not.toContain("omgerekend");
    const mixed = planner(STOCKS["magnum and two bottles"]!);
    expect(at(mixed, "interactive-free")).toBe("3 vrij om te openen");
    expect(at(mixed, "interactive-formats")).toBe(
      "1 magnum (150 cl), 2 × 75 cl · omgerekend 4 × 75 cl vrij",
    );
    expect(at(planner(STOCKS["three halves"]!, need(6), "en"), "interactive-formats")).toBe(
      "3 half bottles (37.5 cl) · equal to 1.5 × 75 cl free",
    );
    expect(at(planner(STOCKS["other sizes (50 cl, 3 l)"]!), "interactive-formats")).toBe(
      "1 × 300 cl, 4 × 50 cl · omgerekend 6,67 × 75 cl vrij",
    );
    // A reserved bottle of a known size: what is free is exact.
    expect(at(planner(STOCKS["reserved, size known"]!), "interactive-formats")).toBe(
      "1 magnum (150 cl), 2 × 75 cl · omgerekend 3 × 75 cl vrij",
    );
    expect(formatsWords(STOCKS["six"]!, t.nl)).toBeNull();
    expect(freeWords(STOCKS["one"]!, t.en)).toBe("1 free to open");
  });

  it("nothing free to open: said as that, with the need still shown", () => {
    for (const stock of [STOCKS["none"]!, STOCKS["all reserved"]!]) {
      const html = planner(stock);
      expect(at(html, "interactive-verdict")).toBe("Geen flessen vrij");
      expect(at(html, "interactive-need")).toBe("3 flessen van 75 cl nodig (6 glazen per fles)");
      expect(html).not.toContain("interactive-free");
      expect(text(html)).not.toContain("Te weinig");
    }
    expect(at(planner(STOCKS["none"]!, need(6), "en"), "interactive-verdict")).toBe(
      "No bottles free",
    );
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
    expect(at(html, "interactive-verdict")).toBe("Te weinig: 14 flessen");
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
    expect(at(html, "interactive-verdict")).toBe("Genoeg, 4 over");
    const english = render(
      <QuantityPlanner stock={STOCKS["six"]!} asked={null} wineName="x" open />,
      "en",
    );
    expect(at(english, "interactive-planner-start")).toBe(
      "No number named yet: started at 4 people",
    );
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
  it("is changed when the people or the glasses differ from where it started; reset is that start", () => {
    const start = plannerStart(need(6));
    expect(plannerChanged(start, start)).toBe(false);
    expect(plannerChanged(start, { ...start, guests: 7 })).toBe(true);
    // Touching the glasses makes them the person's own, even at the rule's number.
    expect(plannerChanged(start, { ...start, glassesEach: 3 })).toBe(true);
    expect(plannerChanged(start, plannerStart(need(6)))).toBe(false);
  });

  it("a number typed outside what a control reaches is caught (and the last number kept); no number is ignored", () => {
    expect(typedOutside("600", 1, 500)).toBe(600);
    expect(typedOutside("0", 1, 500)).toBe(0);
    expect(typedOutside("20", 0.5, 12)).toBe(20);
    expect(typedOutside("0,25", 0.5, 12)).toBe(0.25);
    expect(typedOutside("12", 0.5, 12)).toBeNull();
    expect(typedOutside("1,5", 0.5, 12)).toBeNull();
    expect(typedOutside("", 1, 500)).toBeNull();
    expect(typedOutside("zes", 1, 500)).toBeNull();
  });

  it("says a refused number with the number still counted with, in both languages", () => {
    const notice = { label: "Personen", min: 1, max: 500, typed: 600, held: 6 };
    expect(t.nl("interactive.planner.outOfRange", notice)).toBe(
      "Personen: 1 tot 500. 600 valt daarbuiten; ik houd 6 aan.",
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
