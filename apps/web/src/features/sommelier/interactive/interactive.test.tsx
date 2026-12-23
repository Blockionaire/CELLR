import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import {
  drinkAnnotation,
  interactiveFor,
  pourNeedFor,
  stockAdvice,
  toSommelierBottle,
  whereAnnotation,
  type BottleAnnotation,
  type CellarItem,
  type InteractiveAnswer,
  type SommelierAnswer,
} from "@cellr/domain";
import en from "../../../../messages/en.json";
import nl from "../../../../messages/nl.json";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));

const { Answer } = await import("../sommelier-screen");
const { plainSentence } = await import("../plain-sentence");
const { countedWhen, interactivePart } = await import("./interactive-answer");
const { whyQuestion, AnswerActions } = await import("./answer-actions");
const { positionWords, windowWords, DrinkTimeline } = await import("./drink-timeline");
const { stockLine } = await import("./mini-wine-card");
const { formatsWords, freeWords, needWords, plannerValues, QuantityPlanner, verdictWords } =
  await import("./quantity-planner");
const { servingBasis, servingCells, ServingCard } = await import("./serving-card");

/**
 * THE INTERACTIVE DRAWING, PLAIN (PR A of Sommelier Interactive UX 1.0). The switch off, or an answer without a
 * sound part: the markup is today's, character for character. The switch on and a sound part: each wine as today's
 * card plus the app's counted lines. Every component has its empty state and never shows a value it was not given.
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
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");

const NOW = new Date("2026-12-01T12:00:00.000Z");
const wine = (n: number, over: Partial<CellarItem> = {}): CellarItem => ({
  vintageId: `7000000${n}-0000-4000-8000-000000000000`,
  wineId: `w${n}`,
  producer: `Producer ${n}`,
  wineName: `Wine ${n}`,
  type: "red",
  year: 2018,
  region: "Tuscany",
  countryCode: "IT",
  count: 1,
  places: ["Wijnkast"],
  unplaced: 0,
  image: null,
  favorite: false,
  rating: null,
  drink: {
    source: "ai",
    reliable: true,
    uncertain: false,
    phase: "peak",
    from: 2024,
    until: 2032,
    urgency: 5,
    yearsUntilOpen: null,
    yearsLeft: 6,
    position: 0.4,
  },
  ...over,
});
const TIGNANELLO = wine(1, {
  producer: "Antinori",
  wineName: "Tignanello",
  count: 3,
  reserved: { count: 1, title: "Jubileum", on: null },
  formats: [
    { ml: 1500, count: 1 },
    { ml: 750, count: 2 },
  ],
  places: ["Wijnkast", "Rek A"],
  unplaced: 1,
  art: { id: "0a1b2c3d-0000-4000-8000-00000000a471", width: 600, height: 1800 },
});
const BAROLO = wine(2, {
  producer: "G.D. Vajra",
  wineName: "Barolo Albe",
  year: 2019,
  count: 2,
  places: [],
  unplaced: 2,
  drink: {
    ...wine(0).drink,
    source: "estimate",
    reliable: false,
    from: 2027,
    until: 2040,
    phase: "young",
  },
});
const SERVING: NonNullable<BottleAnnotation["serving"]> = {
  tempC: { min: 16, max: 18 },
  fridgeMinutes: 20,
  decant: { kind: "air", minutes: 60 },
  glass: "large-red",
  basis: "style",
  tier: "appellation",
};
const annotations = (items: CellarItem[]): BottleAnnotation[] =>
  items.map((item) => ({
    vintageId: item.vintageId,
    drink: drinkAnnotation(item.drink),
    serving: SERVING,
    reserved: null,
    where: whereAnnotation(item),
  }));

const ADVICE: SommelierAnswer = {
  source: "ai",
  text: "Open de Tignanello, of de Barolo.",
  basic: null,
  bottles: [TIGNANELLO, BAROLO].map(toSommelierBottle),
  verdict: "match",
  buy: [],
  reason: null,
};
const partOf = (items: CellarItem[], withServing: boolean) =>
  interactiveFor(items, { annotations: withServing ? annotations(items) : null, now: NOW })!;
const need6 = pourNeedFor({ guests: 6, glassesEach: null, gathering: "dinner" });
const STOCK: SommelierAnswer = {
  source: "basic",
  text: null,
  basic: "facts",
  facts: null,
  bottles: [toSommelierBottle(TIGNANELLO)],
  reason: null,
  stock: stockAdvice({ kind: "wine", item: TIGNANELLO, from: "conversation" }, need6),
};
const TURN = { newest: true, askable: true, older: false, onAsk: () => {} };

describe("which drawing an answer gets", () => {
  const part = partOf([TIGNANELLO, BAROLO], false);
  const withPart: SommelierAnswer = { ...ADVICE, interactive: part };

  it("the switch off: today's markup, character for character, whatever the answer carries", () => {
    const today = render(<Answer answer={ADVICE} />);
    expect(render(<Answer answer={withPart} />)).toBe(today);
    expect(render(<Answer answer={withPart} interactive={null} />)).toBe(today);
    expect(today).not.toContain("interactive-");
    // With annotations too (the part `annotate`): the cards' own facts, as before.
    const annotated = { ...ADVICE, annotations: annotations([TIGNANELLO, BAROLO]) };
    expect(
      render(<Answer answer={{ ...annotated, interactive: partOf([TIGNANELLO, BAROLO], true) }} />),
    ).toBe(render(<Answer answer={annotated} />));
  });

  it("the switch on, but no part: today's markup (an older kept answer, a question back, a plan)", () => {
    const today = render(<Answer answer={ADVICE} />);
    expect(render(<Answer answer={ADVICE} interactive={TURN} />)).toBe(today);
    expect(render(<Answer answer={ADVICE} interactive={{ ...TURN, older: true }} />)).toBe(today);
  });

  it("the switch on, and a part that is not sound: today's markup, never unchecked data", () => {
    const today = render(<Answer answer={ADVICE} />);
    for (const broken of [
      { ...part, v: 2 },
      { ...part, wines: [] },
      { ...part, countedAt: "<script>" },
      { ...part, wines: [{ ...part.wines[0], stock: { bottles: "<b>9</b>" } }] },
      null,
      "yes",
    ]) {
      const answer = { ...ADVICE, interactive: broken } as unknown as SommelierAnswer;
      expect(interactivePart(answer)).toBeNull();
      expect(render(<Answer answer={answer} interactive={TURN} />)).toBe(today);
    }
  });

  it("a part about none of the answer's cards, or on a plan, is not drawn", () => {
    const other = partOf([wine(9)], false);
    expect(interactivePart({ ...ADVICE, interactive: other })).toBeNull();
    expect(interactivePart({ ...withPart, plan: { kind: "clarify" } as never })).toBeNull();
    expect(interactivePart(withPart)).toEqual(part);
    // Read once per answer object.
    expect(interactivePart(withPart)).toBe(interactivePart(withPart));
  });

  it("a kept (or older) interactive answer does not play its entrance again; a new one does (S2-33)", () => {
    expect(render(<Answer answer={withPart} interactive={TURN} />)).toContain('class="reveal');
    const kept = render(<Answer answer={withPart} interactive={{ ...TURN, older: true }} />);
    expect(kept).not.toContain("reveal");
    expect(kept).toContain("Open de Tignanello, of de Barolo.");
  });

  it("a card the part does not cover is drawn as before, beside the ones it does", () => {
    const one: SommelierAnswer = { ...ADVICE, interactive: partOf([TIGNANELLO], false) };
    const html = render(<Answer answer={one} interactive={TURN} />);
    expect(html.match(/data-testid="interactive-wine"/g)).toHaveLength(1);
    expect(html).toContain("Barolo Albe");
  });
});

describe("the plain drawing of an answer with cards", () => {
  const answer: SommelierAnswer = {
    ...ADVICE,
    annotations: annotations([TIGNANELLO, BAROLO]),
    interactive: partOf([TIGNANELLO, BAROLO], true),
  };
  const html = render(<Answer answer={answer} interactive={TURN} />);
  const said = text(html);

  it("keeps today's card for each wine: its name, the way to its page and 'take this bottle'", () => {
    expect(html.match(/data-testid="interactive-wine"/g)).toHaveLength(2);
    for (const item of [TIGNANELLO, BAROLO]) {
      expect(html).toContain(`href="/cellar/${item.vintageId}"`);
      expect(html).toContain(`href="/cellar/${item.vintageId}?pick=1"`);
    }
    expect(said).toContain("Open de Tignanello, of de Barolo.");
    expect(said).toContain("Pak deze fles");
  });

  it("shows the library's 2D picture when the wine has one", () => {
    expect(html).toContain("/api/v1/bottle-art/0a1b2c3d-0000-4000-8000-00000000a471");
    expect(html.match(/data-art="true"/g)).toHaveLength(1);
  });

  it("counted stock: the bottles and how many are free", () => {
    expect(said).toContain("3 flessen · 2 vrij");
    expect(said).toContain("2 flessen · 2 vrij");
  });

  it("where it lies is the link that opens 'where is it?'; a wine without a place has no such link", () => {
    expect(html).toContain(`href="/cellar/${TIGNANELLO.vintageId}?where=1"`);
    expect(said).toContain("Ligt in Wijnkast, Rek A");
    expect(said).toContain("1 fles zonder plek");
    expect(html).not.toContain(`href="/cellar/${BAROLO.vintageId}?where=1"`);
    expect(said).toContain("Nog geen plek");
  });

  it("the drinking window in words, with what it rests on and where this year lies", () => {
    expect(said).toContain("Geschat ±2024–2032 · AI-schatting uit het profiel");
    expect(said).toContain("Geschat ±2027–2040 · vuistregel voor de stijl");
    const year = new Date().getUTCFullYear();
    expect(said).toContain(positionWords(year, answer.interactive!.wines[0]!.drink, t.nl)!);
  });

  it("how to serve it, from the answer's own annotation, with its basis", () => {
    expect(html.match(/data-testid="interactive-serving"/g)).toHaveLength(2);
    expect(said).toContain("Temperatuur ongeveer 16–18 °C");
    expect(said).toContain("Koelen ongeveer 20 min in de koelkast vanaf kamertemperatuur");
    expect(said).toContain("Decanteren ongeveer 60 min");
    expect(said).toContain("Glas groot rodewijnglas");
    expect(said).toContain("vuistregel");
  });

  it("does not draw the cards' short facts a second time", () => {
    expect(html).not.toContain('data-testid="annotation"');
  });

  it("no planner is open; each card offers both actions, before the planner they open", () => {
    for (const planner of html.match(/<section[^>]*data-testid="interactive-planner"[^>]*>/g)!)
      expect(planner).toContain(' hidden=""');
    expect(html.match(/data-testid="interactive-enough"/g)).toHaveLength(2);
    expect(html.match(/data-testid="interactive-why"/g)).toHaveLength(2);
    for (const card of html.split('data-testid="interactive-wine"').slice(1)) {
      const enough = /<button[^>]*data-testid="interactive-enough"[^>]*>/.exec(card)![0];
      const planner = /<section id="([^"]+)"[^>]*data-testid="interactive-planner"/.exec(card)!;
      expect(enough).toContain(`aria-controls="${planner[1]}"`);
      expect(enough).toContain('aria-expanded="false"');
      expect(card.indexOf("interactive-actions")).toBeLessThan(planner.index);
    }
  });

  it("'why this wine?' only on the askable answer, only on the model's, and not while a question is on its way", () => {
    const why = (node: ReactElement) => render(node).match(/data-testid="interactive-why"/g);
    expect(
      why(
        <Answer
          answer={answer}
          interactive={{ ...TURN, newest: false, askable: false, older: true }}
        />,
      ),
    ).toBeNull();
    // Still offered when something came after it that is not a newer answer with cards (an error, a stock answer).
    expect(
      why(<Answer answer={answer} interactive={{ ...TURN, newest: false, older: true }} />),
    ).toHaveLength(2);
    expect(why(<Answer answer={answer} interactive={{ ...TURN, onAsk: undefined }} />)).toBeNull();
    expect(why(<Answer answer={{ ...answer, source: "basic" }} interactive={TURN} />)).toBeNull();
    // "Do I have enough?" is local: it stays on older answers too.
    expect(
      render(
        <Answer answer={answer} interactive={{ ...TURN, newest: false, older: true }} />,
      ).match(/data-testid="interactive-enough"/g),
    ).toHaveLength(2);
  });

  it("interactive containers are not live regions of their own; one status per card", () => {
    expect(html.match(/aria-live="off"/g)!.length).toBeGreaterThanOrEqual(2);
    expect(html.match(/role="status"/g)).toHaveLength(2);
    expect(html).not.toContain('aria-live="polite"');
    expect(html).not.toContain('aria-live="assertive"');
  });

  it("says it in English too, and leaves no raw key", () => {
    const english = text(render(<Answer answer={answer} interactive={TURN} />, "en"));
    for (const line of [
      "3 bottles · 2 free",
      "In Wijnkast, Rek A",
      "1 bottle without a place",
      "No place yet",
      "View wine",
      "Estimated ±2024–2032 · AI estimate from the profile",
      "Estimated ±2027–2040 · rule of thumb for the style",
      "Temperature about 16–18 °C",
      "rule of thumb",
    ])
      expect(english).toContain(line);
    for (const html of [english, said]) expect(html).not.toMatch(/interactive\.\w+\.\w+/);
  });

  it("without the answer's annotations there is no serving card at all (part `annotate` off)", () => {
    const bare: SommelierAnswer = { ...ADVICE, interactive: partOf([TIGNANELLO, BAROLO], false) };
    const plain = render(<Answer answer={bare} interactive={TURN} />);
    expect(plain).not.toContain("interactive-serving");
    expect(text(plain)).not.toContain("°C");
    expect(text(plain)).toContain("3 flessen · 2 vrij");
  });
});

describe("nothing today's card says is lost", () => {
  const draw = (
    items: CellarItem[],
    over: Partial<SommelierAnswer> = {},
    emphasis: "serving" | "keeping" | null = null,
  ) =>
    render(
      <Answer
        answer={{
          ...ADVICE,
          bottles: items.map(toSommelierBottle),
          annotations: annotations(items),
          interactive: partOf(items, true),
          ...over,
        }}
        emphasis={emphasis}
        interactive={TURN}
      />,
    );
  const noYears = wine(5, {
    drink: { ...wine(0).drink, source: "estimate", reliable: false, from: null, until: null },
  });
  const unknown = wine(6, {
    drink: { ...wine(0).drink, phase: "unknown", from: null, until: null },
  });

  it("the phase's advice sentence stays, in the card's own words", () => {
    const said = text(draw([TIGNANELLO, BAROLO]));
    expect(drinkAnnotation(TIGNANELLO.drink).advice).toBe("drink-now");
    expect(said).toContain("Nu op zijn best");
    expect(said).toContain(t.nl(`annotate.drink.${drinkAnnotation(BAROLO.drink).advice}` as never));
    expect(draw([TIGNANELLO, BAROLO]).match(/data-testid="interactive-advice"/g)).toHaveLength(2);
    expect(
      text(
        render(
          <Answer
            answer={{ ...ADVICE, interactive: partOf([TIGNANELLO, BAROLO], false) }}
            interactive={TURN}
          />,
          "en",
        ),
      ),
    ).toContain("At its best now");
  });

  it("a phase without years: its advice sentence, never 'no window known' beside it", () => {
    expect(drinkAnnotation(noYears.drink)).toMatchObject({ from: null, until: null });
    expect(drinkAnnotation(noYears.drink).advice).not.toBe("unknown");
    const html = draw([noYears]);
    expect(html).toContain('data-testid="interactive-advice"');
    expect(html).not.toContain('data-testid="interactive-window"');
    expect(text(html)).not.toContain("nog geen drinkvenster bekend");
  });

  it("nothing known about when to drink it: said once, and no advice is made up", () => {
    const html = draw([unknown]);
    expect(html).not.toContain('data-testid="interactive-advice"');
    expect(text(html)).toContain("Voor deze wijn is nog geen drinkvenster bekend");
  });

  it("asked how to serve a wine with too little known: the card's own sentence says so", () => {
    const bare = annotations([TIGNANELLO]).map((a) => ({ ...a, serving: null }));
    const none = {
      annotations: bare,
      interactive: interactiveFor([TIGNANELLO], { annotations: bare, now: NOW })!,
    };
    const line = "Te weinig bekend over deze wijn om te zeggen hoe je hem serveert";
    const asked = draw([TIGNANELLO], none, "serving");
    expect(text(asked)).toContain(line);
    // One serving node per card: the sentence, said once, and no other line about serving beside it.
    expect(text(asked).split(line)).toHaveLength(2);
    expect(asked).not.toContain("serveerkaart");
    expect(asked).not.toContain('data-testid="interactive-serving"');
    // Exactly when today's card says it: not for another question, and not without the app's facts (`annotate`).
    expect(text(draw([TIGNANELLO], none))).not.toContain(line);
    expect(text(draw([TIGNANELLO], none, "keeping"))).not.toContain(line);
    const unannotated: SommelierAnswer = { ...ADVICE, interactive: none.interactive };
    expect(
      text(render(<Answer answer={unannotated} emphasis="serving" interactive={TURN} />)),
    ).not.toContain(line);
    expect(text(draw([TIGNANELLO], {}, "serving"))).not.toContain(line);
  });

  it("a stock answer that may not be short says so once, in its lines and beside them", () => {
    const answer: SommelierAnswer = { ...STOCK, interactive: partOf([TIGNANELLO], false) };
    const said = text(render(<Answer answer={answer} interactive={TURN} />));
    expect(said).toContain(
      "Mogelijk 1 fles te weinig: 2 tot 3 vrij om te openen tegenover 3 nodig.",
    );
    expect(said).not.toContain("1 fles te weinig: 2 vrij om te openen");
    // The switch off: the lines of the stock answer as they were.
    const off = text(render(<Answer answer={answer} />));
    expect(off).toContain("1 fles te weinig: 2 vrij om te openen tegenover 3 nodig.");
    expect(off).not.toContain("Mogelijk");
  });
});

describe("the plain drawing of a stock answer", () => {
  const answer: SommelierAnswer = { ...STOCK, interactive: partOf([TIGNANELLO], false) };

  it("the newest turn, people stated: the planner is open, verdict first, counted by the domain", () => {
    const html = render(<Answer answer={answer} interactive={TURN} />);
    const planner = /<section[^>]*data-testid="interactive-planner"[\s\S]*?<\/section>/.exec(
      html,
    )![0];
    expect(planner).not.toContain(' hidden=""');
    const said = text(planner);
    // 2 to 3 free (the reserved bottle's size is not recorded), 3 needed: possibly short, said as such.
    expect(said).toContain("Mogelijk 1 fles te weinig");
    expect(said).toContain("3 flessen van 75 cl nodig (6 glazen per fles)");
    // Beside the need, in its unit: the range free to open, and the cautious number counted with.
    expect(said).toContain(
      "Omgerekend 2 tot 3 × 75 cl vrij om te openen; ik reken voorzichtig met 2",
    );
    expect(said).toContain("2 vrij om te openen. 1 gereserveerd, formaat onbekend.");
    // One verdict, one wording: the answer's own line says it the same way.
    expect(text(html)).toContain("Mogelijk 1 fles te weinig: 2 tot 3 vrij om te openen");
    expect(said.indexOf("Mogelijk")).toBeLessThan(said.indexOf("Personen"));
    expect(said.indexOf("Personen")).toBeLessThan(said.indexOf("3 flessen van 75 cl nodig"));
    // The answer's own counted lines are still the answer.
    expect(text(html)).toContain("Antinori Tignanello 2018: 3 flessen in je kelder");
  });

  it("an older turn, or no people stated: the planner stays shut", () => {
    const older = render(
      <Answer answer={answer} interactive={{ ...TURN, newest: false, older: true }} />,
    );
    expect(/<section[^>]*data-testid="interactive-planner"[^>]*>/.exec(older)![0]).toContain(
      ' hidden=""',
    );
    const counted: SommelierAnswer = {
      ...STOCK,
      stock: stockAdvice({ kind: "wine", item: TIGNANELLO, from: "conversation" }, null),
      interactive: partOf([TIGNANELLO], false),
    };
    const html = render(<Answer answer={counted} interactive={TURN} />);
    expect(/<section[^>]*data-testid="interactive-planner"[^>]*>/.exec(html)![0]).toContain(
      ' hidden=""',
    );
    expect(html).not.toContain("interactive-verdict");
  });

  it("compact: the lead and the conclusion in the planner's size, the facts between them secondary; the switch off as before", () => {
    const html = render(<Answer answer={answer} interactive={TURN} />);
    const paragraph = /<p class="([^"]*)"><span class="sr-only">[\s\S]*?<\/p>/.exec(html)!;
    // The paragraph itself no longer sets the display face: the lead is body text, the rest small.
    expect(paragraph[1]).not.toContain("text-title");
    const part = (id: string) =>
      new RegExp(`<span[^>]*data-testid="${id}"[^>]*>([\\s\\S]*?)<\\/span>`).exec(paragraph[0])!;
    const lead = part("stock-lead");
    expect(lead[0]).toContain("text-body font-semibold");
    expect(lead[1]).toBe(
      "Antinori Tignanello 2018: 3 flessen in je kelder, 1 gereserveerd, 2 vrij om te openen.",
    );
    // The reservation of unknown size limits what is free: in full ink, not secondary.
    const reserve = part("stock-reserve");
    expect(reserve[0]).toContain("text-ink");
    expect(reserve[0]).not.toContain("text-ink-2");
    expect(reserve[1]).toContain("1 gereserveerd (formaat onbekend)");
    const rest = part("stock-lines");
    expect(rest[0]).toContain("text-small");
    expect(rest[0]).toContain("text-ink-2");
    expect(rest[1]).toContain("Voor 6 personen");
    // The conclusion, a possible shortage here: as large and dark as the lead, marked beside it, never a footnote.
    const end = part("stock-conclusion");
    expect(end[0]).toContain("text-body font-semibold");
    expect(end[0]).not.toContain("text-ink-2");
    expect(end[0]).toContain("border-danger");
    expect(end[0]).toContain("data-short");
    expect(end[1]).toContain("Mogelijk 1 fles te weinig");
    // The same words, in the same order, as the plain sentence for this answer (the "possibly short" wording).
    expect([lead[1], reserve[1], rest[1], end[1]].join("\n")).toBe(
      plainSentence(answer, t.nl, { possibly: true }),
    );
    // Enough: the conclusion keeps its size and ink, without the shortage mark.
    const plenty: SommelierAnswer = {
      ...answer,
      stock: stockAdvice(
        { kind: "wine", item: TIGNANELLO, from: "conversation" },
        pourNeedFor({ guests: 1, glassesEach: null, gathering: "dinner" }),
      ),
    };
    const enough = new RegExp('<span[^>]*data-testid="stock-conclusion"[^>]*>').exec(
      render(<Answer answer={plenty} interactive={TURN} />),
    )![0];
    expect(enough).toContain("text-body font-semibold");
    expect(enough).not.toContain("border-danger");
    // The switch off, and a question asked back: the display face, as today.
    expect(render(<Answer answer={answer} />)).toContain(
      "whitespace-pre-wrap font-display text-title",
    );
    expect(render(<Answer answer={answer} />)).not.toContain("stock-lead");
  });

  it("a question asked back has no part and is drawn as before", () => {
    const which: SommelierAnswer = {
      ...STOCK,
      bottles: [TIGNANELLO, BAROLO].map(toSommelierBottle),
      stock: stockAdvice({ kind: "which", candidates: [TIGNANELLO, BAROLO] }, null),
    };
    expect(render(<Answer answer={which} interactive={TURN} />)).toBe(
      render(<Answer answer={which} />),
    );
  });
});

describe("the quantity planner's words are the domain's numbers", () => {
  const stockOf = (item: CellarItem) => partOf([item], false).wines[0]!.stock;
  const need = (guests: number, glassesEach: number | null = null) =>
    pourNeedFor({ guests, glassesEach, gathering: "dinner" });

  it("short, exactly enough, more than enough; possibly short only when it may still do", () => {
    const six = stockOf(wine(3, { count: 6, reserved: { count: 2, title: "x", on: null } }));
    expect(verdictWords(six, need(6), t.nl)).toBe("Ruim genoeg: 1 over");
    expect(verdictWords(six, need(8), t.nl)).toBe("Precies genoeg");
    expect(verdictWords(six, need(10), t.nl)).toBe("1 fles te weinig");
    expect(verdictWords(six, need(14), t.nl)).toBe("3 flessen te weinig");
    const unknown = stockOf(TIGNANELLO);
    expect(verdictWords(unknown, need(6), t.nl)).toBe("Mogelijk 1 fles te weinig");
    expect(verdictWords(unknown, need(8), t.nl)).toBe("2 flessen te weinig");
    expect(verdictWords(unknown, need(4), t.nl)).toBe("Precies genoeg");
    expect(verdictWords(six, need(6), t.en)).toBe("More than enough: 1 to spare");
    expect(verdictWords(six, need(10), t.en)).toBe("1 bottle short");
    expect(verdictWords(unknown, need(6), t.en)).toBe("Possibly 1 bottle short");
    expect(verdictWords(six, need(8), t.en)).toBe("Exactly enough");
  });

  it("the 75 cl line only when the sizes differ; none free is said", () => {
    expect(freeWords(stockOf(wine(3, { count: 6 })), t.nl)).toBe("6 flessen vrij om te openen");
    expect(freeWords(stockOf(wine(4, { count: 1 })), t.nl)).toBe("1 fles vrij om te openen");
    const halves = stockOf(wine(5, { count: 3, formats: [{ ml: 375, count: 3 }] }));
    expect(freeWords(halves, t.nl)).toBe("Omgerekend 1,5 × 75 cl vrij om te openen");
    expect(formatsWords(halves, t.nl)).toBe(
      "3 flessen: 3 halve flessen (37,5 cl); 3 vrij om te openen.",
    );
    expect(formatsWords(stockOf(wine(3, { count: 6 })), t.nl)).toBeNull();
    expect(freeWords(stockOf(wine(6, { count: 0 })), t.nl)).toBe("Geen flessen vrij");
    expect(
      freeWords(stockOf(wine(7, { count: 2, reserved: { count: 2, title: "x", on: null } })), t.en),
    ).toBe("No bottles free");
  });

  it("the need in 75 cl bottles, with the glasses a bottle pours", () => {
    expect(needWords(need(6), t.nl)).toBe("3 flessen van 75 cl nodig (6 glazen per fles)");
    expect(needWords(need(1, 2), t.nl)).toBe("1 fles van 75 cl nodig (6 glazen per fles)");
    expect(needWords(need(10, 1.5), t.en)).toBe("3 bottles of 75 cl needed (6 glasses per bottle)");
  });

  it("a need goes through its three numbers and comes back the same", () => {
    for (const n of [need(6), need(6, 2), need(10, 1.5), need(1, 0.5)])
      expect(pourNeedFor(plannerValues(n))).toEqual(n);
  });

  it("closed: nothing is drawn; no people named: it starts at a few, said to be a start", () => {
    const stock = stockOf(wine(3, { count: 6 }));
    const closed = render(
      <QuantityPlanner stock={stock} asked={need(6)} wineName="x" open={false} />,
    );
    expect(/<section[^>]*>/.exec(closed)![0]).toContain(' hidden=""');
    const none = render(<QuantityPlanner stock={stock} asked={null} wineName="x" open />);
    expect(closed).not.toContain("interactive-verdict");
    expect(text(none)).toContain("Nog geen aantal genoemd: begonnen bij 4 personen");
    expect(text(none)).toContain("Ruim genoeg: 4 over");
    expect(text(none)).toContain("6 flessen vrij om te openen");
    expect(/<section[^>]*>/.exec(none)![0]).toContain('aria-live="off"');
  });
});

describe("the drinking window in words", () => {
  const drink = (over: Partial<InteractiveAnswer["wines"][number]["drink"]>) => ({
    advice: "drink-now" as const,
    phase: "peak" as const,
    from: 2026,
    until: 2034,
    basis: "profile" as const,
    ...over,
  });

  it("always with its basis; only the household's own window is not called estimated", () => {
    expect(windowWords(drink({}), t.nl)).toBe("Geschat ±2026–2034 · AI-schatting uit het profiel");
    expect(windowWords(drink({ basis: "style" }), t.nl)).toBe(
      "Geschat ±2026–2034 · vuistregel voor de stijl",
    );
    expect(windowWords(drink({ basis: "own" }), t.nl)).toBe("2026–2034 · je eigen drinkvenster");
    expect(windowWords(drink({ basis: "style" }), t.en)).toBe(
      "Estimated ±2026–2034 · rule of thumb for the style",
    );
  });

  it("one year: that year only; none, or an unknown phase: that nothing is known", () => {
    expect(windowWords(drink({ until: null }), t.nl)).toBe(
      "Geschat vanaf ±2026 · AI-schatting uit het profiel",
    );
    expect(windowWords(drink({ from: null }), t.nl)).toBe(
      "Geschat tot ±2034 · AI-schatting uit het profiel",
    );
    const unknown = "Voor deze wijn is nog geen drinkvenster bekend";
    expect(windowWords(drink({ from: null, until: null }), t.nl)).toBe(unknown);
    expect(windowWords(drink({ phase: "unknown", advice: "unknown" }), t.nl)).toBe(unknown);
    expect(windowWords(drink({ from: null, until: null }), t.en)).toBe(
      "No drinking window is known for this wine yet",
    );
  });

  it("a year is before, within or after; nothing is said when it cannot be known", () => {
    expect(positionWords(2025, drink({}), t.nl)).toBe("2025: vóór het indicatieve venster");
    expect(positionWords(2031, drink({}), t.nl)).toBe("2031: binnen het indicatieve venster");
    expect(positionWords(2035, drink({}), t.nl)).toBe("2035: na het indicatieve venster");
    expect(positionWords(2031, drink({}), t.en)).toBe("2031: within the indicative window");
    expect(positionWords(2031, drink({ until: null }), t.nl)).toBeNull();
    expect(positionWords(2031, drink({ phase: "unknown" }), t.nl)).toBeNull();
  });

  it("a bar only with both years (the domain's rule), marked on the drawing", () => {
    const bar = (d: ReturnType<typeof drink>) =>
      /data-bar="(\w+)"/.exec(render(<DrinkTimeline drink={d} thisYear={2026} wineName="x" />))![1];
    expect(bar(drink({}))).toBe("true");
    expect(bar(drink({ until: null }))).toBe("false");
    expect(bar(drink({ from: null, until: null }))).toBe("false");
    expect(bar(drink({ phase: "unknown" }))).toBe("false");
    const none = render(
      <DrinkTimeline drink={drink({ from: null, until: null })} thisYear={2026} wineName="x" />,
    );
    expect(none).not.toContain("interactive-window-position");
    expect(none).not.toMatch(/\d{4}/);
  });
});

describe("the serving card's cells", () => {
  it("four cells in serving order, each a fixed wording of a fact", () => {
    expect(
      servingCells(SERVING, t.nl).map((c) => [c.id, c.label, c.about, c.value, c.note]),
    ).toEqual([
      ["temperature", "Temperatuur", "ongeveer", "16–18 °C", null],
      ["chill", "Koelen", "ongeveer", "20 min", "in de koelkast vanaf kamertemperatuur"],
      ["decant", "Decanteren", "ongeveer", "60 min", "lucht geven"],
      ["glass", "Glas", null, "groot rodewijnglas", null],
    ]);
    expect(servingBasis(SERVING, t.nl)).toBe("vuistregel");
  });

  it("a fact about the exact wine is stated plainly; nothing known about decanting: no such cell", () => {
    const exact = {
      ...SERVING,
      basis: "profile" as const,
      tempC: { min: 17, max: 17 },
      fridgeMinutes: 0,
    };
    expect(servingCells(exact, t.nl).map((c) => c.value)).toEqual([
      "17 °C",
      "hoeft niet",
      "60 min",
      "groot rodewijnglas",
    ]);
    expect(servingBasis(exact, t.nl)).toBe("uit het wijnprofiel");
    const colour = { ...SERVING, decant: null };
    expect(servingCells(colour, t.en).map((c) => c.id)).toEqual(["temperature", "chill", "glass"]);
    expect(servingBasis(colour, t.en)).toBe("rule of thumb for the colour");
    const html = render(<ServingCard serving={colour} />, "en");
    expect(html).not.toContain('data-cell="decant"');
    expect(text(html)).toContain("rule of thumb for the colour");
  });
});

describe("actions, and when an answer was counted", () => {
  it("'why this wine?' is a plain question that names the wine: producer, wine and vintage", () => {
    const bottle = toSommelierBottle(TIGNANELLO);
    expect(whyQuestion(bottle, t.nl)).toBe("Waarom raad je de Antinori Tignanello 2018 aan?");
    expect(whyQuestion(bottle, t.en)).toBe("Why do you recommend the Antinori Tignanello 2018?");
    expect(whyQuestion({ ...bottle, year: null }, t.en)).toBe(
      "Why do you recommend the Antinori Tignanello?",
    );
  });

  it("two plain buttons, each only with what it needs; never a pressed state, never a link", () => {
    const bottle = toSommelierBottle(TIGNANELLO);
    expect(render(<AnswerActions bottle={bottle} />)).toBe("");
    const both = render(
      <AnswerActions
        bottle={bottle}
        onEnough={() => {}}
        enoughControls="p1"
        enoughOpen
        onAsk={() => {}}
      />,
    );
    expect(both.match(/<button type="button"/g)).toHaveLength(2);
    expect(both).not.toContain("aria-pressed");
    expect(both).not.toContain("<a ");
    expect(both).toContain('role="group" aria-label="Verder met deze wijn"');
    expect(both).toContain('aria-expanded="true" aria-controls="p1"');
    // The "why" button says which question it sends: a description, not words of its own.
    const hint = /aria-describedby="([^"]+)"/.exec(both)![1];
    expect(both).toContain(
      `<span id="${hint}" hidden="">Stuurt de vraag: Waarom raad je de Antinori Tignanello 2018 aan?</span>`,
    );
    expect(text(both)).toContain("Heb ik genoeg? Waarom deze wijn?");
    const english = render(<AnswerActions bottle={bottle} onAsk={() => {}} />, "en");
    expect(english).not.toContain("interactive-enough");
    expect(text(english)).toContain("Why this wine?");
    expect(english).toContain(
      "Sends the question: Why do you recommend the Antinori Tignanello 2018?",
    );
  });

  it("the day and time an answer was counted, in the reader's language and time zone", () => {
    expect(countedWhen("2026-12-03T12:15:00.000Z", "nl", "Europe/Amsterdam")).toBe("3 dec, 13:15");
    expect(countedWhen("2026-12-03T12:15:00.000Z", "en", "UTC")).toMatch(/Dec 3, 12:15/);
    expect(countedWhen("yesterday", "nl")).toBeNull();
  });

  it("is drawn by the browser only (the server does not know the reader's time zone)", () => {
    const answer: SommelierAnswer = { ...ADVICE, interactive: partOf([TIGNANELLO], false) };
    const html = render(<Answer answer={answer} interactive={{ ...TURN, older: true }} />);
    expect(html).not.toContain("interactive-counted");
    // Its place is kept (an empty line, hidden from a screen reader): the answer does not move when the line comes.
    expect(html).toContain('<p aria-hidden="true" class="px-1 text-caption text-ink-2">\u00a0</p>');
  });

  it("keeps no place for a moment the browser could not show either", () => {
    const part = { ...partOf([TIGNANELLO], false), countedAt: "yesterday" };
    const html = render(
      <Answer answer={{ ...ADVICE, interactive: part }} interactive={{ ...TURN, older: true }} />,
    );
    expect(html).not.toContain('<p aria-hidden="true" class="px-1 text-caption text-ink-2">');
  });

  it("the stock line is the counted stock", () => {
    const [w] = partOf([wine(8, { count: 1 })], false).wines;
    expect(stockLine(w!, t.nl)).toBe("1 fles · 1 vrij");
    expect(stockLine(w!, t.en)).toBe("1 bottle · 1 free");
  });
});
