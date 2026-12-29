import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../../../messages/en.json";
import nl from "../../../../messages/nl.json";
import { cardOf, item, SERVING } from "./cards.fixtures";
import { MiniWineCard } from "./mini-wine-card";
import { ServingCard } from "./serving-card";

/**
 * THE MINI WINE CARD (blueprint §4.1), in every state: collapsed and open, with and without a picture, a window, a
 * place, reserved bottles and serving facts. It shows what its two props hold and nothing else, and its header is
 * one button with nothing to press inside it.
 */

const messages = { en, nl };
const render = (node: ReactElement, locale: "en" | "nl" = "nl") =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={messages[locale]} timeZone="UTC">
      {node}
    </NextIntlClientProvider>,
  );
const text = (html: string) =>
  html
    .replace(/<svg[\s\S]*?<\/svg>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
/** The header: the heading and the button in it. */
const header = (html: string) => /<h3[^>]*>(<button[\s\S]*?<\/button>)<\/h3>/.exec(html)![1]!;
/** What names the button and what describes it: the text of the elements its aria ids point at (not read: dots). */
const aria = (html: string) => {
  const button = header(html);
  const named = /aria-labelledby="([^"]+)"/.exec(button)![1]!.split(" ");
  const described = /aria-describedby="([^"]+)"/.exec(button)![1]!;
  const own = (id: string) => new RegExp(`id="${id}"[^>]*>([^<]*)<`).exec(button)![1]!;
  const from = button.lastIndexOf("<", button.indexOf(`id="${described}"`));
  return {
    name: named.map(own).join(" "),
    description: text(
      button.slice(from).replace(/<span aria-hidden="true"[^>]*>[^<]*<\/span>/g, ""),
    ),
  };
};
/** The panel's opening tag, by the id the button controls. */
const panel = (html: string) => {
  const id = /aria-controls="([^"]+)"/.exec(header(html))![1]!;
  return new RegExp(`<div[^>]*id="${id}"[^>]*>`).exec(html)![0];
};

const TIGNANELLO = item({
  reserved: { count: 1, title: "Jubileum", on: null },
  unplaced: 1,
  art: { id: "0a1b2c3d-0000-4000-8000-00000000a471", width: 600, height: 1800 },
});
const full = cardOf(TIGNANELLO, SERVING);

describe("collapsed", () => {
  const html = render(<MiniWineCard {...full} first />);

  it("is a heading with one real button that names its panel, which is hidden", () => {
    const button = header(html);
    expect(button).toMatch(/^<button type="button" aria-expanded="false" aria-controls="[^"]+"/);
    expect(panel(html)).toContain(' hidden=""');
    expect(html.match(/<h3/g)).toHaveLength(1);
  });

  it("says producer, wine, vintage, the counted bottles with the reserved ones, and the phase", () => {
    expect(text(header(html))).toBe(
      "Antinori · 2018 Tignanello · 3 flessen · 2 vrij · 1 gereserveerd Op zijn best",
    );
    expect(text(header(render(<MiniWineCard {...full} first />, "en")))).toBe(
      "Antinori · 2018 Tignanello · 3 bottles · 2 free · 1 reserved At its best",
    );
  });

  it("the button is named by the wine alone; the figures and the phase describe it", () => {
    expect(aria(html)).toEqual({
      name: "Antinori Tignanello 2018",
      description: "3 flessen · 2 vrij 1 gereserveerd Op zijn best",
    });
    expect(aria(render(<MiniWineCard {...full} first />, "en")).name).toBe(
      "Antinori Tignanello 2018",
    );
  });

  it("the vintage is outside the name's two lines, and a separator never starts a line", () => {
    expect(header(html)).toMatch(/<span id="[^"]+" class="line-clamp-2[^"]*">Tignanello<\/span>/);
    expect(header(html)).toMatch(/<span id="[^"]+" class="tnum shrink-0[^"]*">2018<\/span>/);
    expect(header(html).indexOf(">2018<")).toBeLessThan(header(html).indexOf(">Tignanello<"));
    // Every figure is one unwrappable piece that starts with its dot; the row is shifted so a line's first dot is
    // clipped away.
    expect(header(html)).toMatch(/overflow-hidden[^"]*"><span class="-ml-4 flex flex-wrap">/);
    expect(
      header(html).match(/<span class="whitespace-nowrap"><span aria-hidden="true"/g),
    ).toHaveLength(2);
  });

  it("has nothing to press inside the button: no link and no second button", () => {
    for (const locale of ["nl", "en"] as const) {
      const inner = header(render(<MiniWineCard {...full} first />, locale)).replace(
        /^<button[^>]*>/,
        "",
      );
      expect(inner).not.toMatch(/<a[\s>]/);
      expect(inner).not.toMatch(/<button[\s>]/);
      expect(inner).not.toMatch(/<(input|select|textarea)[\s>]/);
      // Nothing but phrasing content in a button.
      expect(inner).not.toMatch(/<(div|p|ul|ol|h\d)[\s>]/);
    }
  });

  it("'take this bottle': the first card's footer outside the panel, the others' secondary button inside it", () => {
    const pick = `href="/cellar/${TIGNANELLO.vintageId}?pick=1"`;
    const panelEnd = (h: string) => h.lastIndexOf("</div></div></div>");
    expect(html.split(pick)).toHaveLength(2);
    expect(html.indexOf(pick)).toBeGreaterThan(panelEnd(html));
    expect(html).toMatch(
      /class="[^"]*bg-accent[^"]*"[^>]*\?pick=1"|\?pick=1"[^>]*class="[^"]*bg-accent/,
    );
    expect(header(html)).not.toContain("pick=1");
    const other = render(<MiniWineCard {...full} first={false} />);
    expect(other.split(pick)).toHaveLength(2);
    // Inside the (hidden) panel, after the way to the wine, and not the primary button.
    expect(other.indexOf(pick)).toBeGreaterThan(other.indexOf(panel(other)));
    expect(other.indexOf(pick)).toBeGreaterThan(other.indexOf('data-testid="interactive-view"'));
    expect(other.indexOf(pick)).toBeLessThan(panelEnd(other));
    expect(header(other)).not.toContain("pick=1");
    expect(other).not.toContain("bg-accent text-accent-ink");
  });

  it("is not a live region of its own", () => {
    expect(html).toContain('aria-live="off"');
    expect(html).not.toMatch(/aria-live="(polite|assertive)"/);
  });
});

describe("open", () => {
  it("starts open when asked, each card on its own", () => {
    const html = render(
      <>
        <MiniWineCard {...full} first defaultOpen />
        <MiniWineCard {...full} first={false} />
      </>,
    );
    expect(html.match(/aria-expanded="true"/g)).toHaveLength(1);
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(1);
    const ids = [...html.matchAll(/aria-controls="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(2);
  });

  it("holds type and origin, what the answer lays out in it, where it lies and the way to the wine", () => {
    const html = render(
      <MiniWineCard {...full} first defaultOpen>
        <p data-testid="laid-out">het drinkvenster</p>
        <ServingCard serving={full.wine.serving!} />
      </MiniWineCard>,
    );
    expect(panel(html)).not.toContain(' hidden=""');
    const said = text(html);
    expect(said).toContain("Rood · Tuscany, Italië");
    expect(said).toContain("het drinkvenster");
    expect(said).toContain("Temperatuur ongeveer 16–18 °C");
    expect(said).toContain("Ligt in Wijnkast, Rek A");
    expect(said).toContain("1 fles zonder plek");
    expect(html).toContain(`href="/cellar/${TIGNANELLO.vintageId}?where=1"`);
    expect(html).toContain(`href="/cellar/${TIGNANELLO.vintageId}"`);
    expect(said).toContain("Bekijk wijn : Antinori Tignanello 2018");
    // In the order: origin, the laid-out parts, the place, the wine.
    const at = (s: string) => html.indexOf(s);
    expect(at("interactive-origin")).toBeLessThan(at("laid-out"));
    expect(at("laid-out")).toBeLessThan(at("interactive-where"));
    expect(at("interactive-where")).toBeLessThan(at("interactive-view"));
  });

  it("says what the reserved bottles are kept for, as today's card does", () => {
    const html = render(<MiniWineCard {...full} first defaultOpen />);
    expect(html).toContain('data-testid="reserved-note"');
    expect(text(html)).toContain("1 van 3 bewaard voor Jubileum");
    expect(text(render(<MiniWineCard {...full} first defaultOpen />, "en"))).toContain("Jubileum");
    expect(render(<MiniWineCard {...cardOf(item({}))} first defaultOpen />)).not.toContain(
      "reserved-note",
    );
  });

  it("says it in English, and leaves no raw key in either language", () => {
    const english = text(render(<MiniWineCard {...full} first defaultOpen />, "en"));
    for (const line of [
      "Red · Tuscany, Italy",
      "In Wijnkast, Rek A",
      "1 bottle without a place",
      "View wine : Antinori Tignanello 2018",
      "Take this bottle",
    ])
      expect(english).toContain(line);
    for (const locale of ["nl", "en"] as const)
      for (const card of [full, cardOf(item({ places: [], unplaced: 3 }))])
        expect(text(render(<MiniWineCard {...card} first />, locale))).not.toMatch(
          /interactive\.|sommelier\.|wineTypes\./,
        );
  });
});

describe("what is missing is left out, never made up", () => {
  it("the picture: the library's 2D picture, else the label photo, else the drawn bottle on its stage", () => {
    const art = render(<MiniWineCard {...full} first />);
    expect(art).toContain(
      'src="/api/v1/bottle-art/0a1b2c3d-0000-4000-8000-00000000a471?size=small"',
    );
    expect(art.match(/data-art="true"/g)).toHaveLength(1);

    const photo = render(
      <MiniWineCard
        {...cardOf(
          item({
            image: {
              id: "11111111-0000-4000-8000-000000000000",
              blurColor: null,
              width: 4,
              height: 3,
            },
          }),
        )}
        first
      />,
    );
    expect(photo).toContain('data-photo="true"');
    expect(photo).not.toContain("data-art");

    const drawn = render(<MiniWineCard {...cardOf(item())} first />);
    expect(drawn).not.toContain("data-art");
    expect(drawn).not.toContain("data-photo");
    expect(drawn).toContain("bg-stage-red");
    expect(drawn).toContain('viewBox="0 0 100 320"');
    // Decoration: the name is written beside it, and it never takes the tap.
    expect(drawn).toMatch(/<div aria-hidden="true" class="[^"]*pointer-events-none/);
  });

  it("no reserved bottles: only the bottles and how many are free", () => {
    const html = render(<MiniWineCard {...cardOf(item({ count: 1 }))} first />);
    expect(text(header(html))).toBe("Antinori · 2018 Tignanello · 1 fles · 1 vrij Op zijn best");
    expect(html).not.toContain("interactive-reserved");
    expect(html).not.toContain("gereserveerd");
  });

  it("all bottles reserved: none is free, and it says so in numbers", () => {
    const html = render(
      <MiniWineCard
        {...cardOf(item({ count: 2, reserved: { count: 2, title: "Kerst", on: null } }))}
        first
      />,
    );
    expect(text(header(html))).toContain("2 flessen · 0 vrij · 2 gereserveerd");
    expect(aria(html).description).toBe("2 flessen · 0 vrij 2 gereserveerd Op zijn best");
  });

  it("no window: no pill, and no year is written anywhere", () => {
    const unknown = cardOf(
      item({
        year: null,
        drink: {
          source: "none",
          reliable: false,
          uncertain: true,
          phase: "unknown",
          from: null,
          until: null,
          urgency: 0,
          yearsUntilOpen: null,
          yearsLeft: null,
          position: null,
        } as never,
      }),
    );
    expect(unknown.wine.drink.phase).toBe("unknown");
    const html = render(<MiniWineCard {...unknown} first />);
    expect(text(header(html))).toBe("Antinori · NV Tignanello · 3 flessen · 3 vrij");
    expect(html).not.toContain("rounded-full px-3 py-1");
    expect(text(html)).not.toMatch(/\b(19|20)\d\d\b/);
  });

  it("no serving facts: no serving card and no line about it (the answer decides what is said)", () => {
    const none = cardOf(item());
    expect(none.wine.serving).toBeNull();
    for (const locale of ["nl", "en"] as const) {
      const html = render(<MiniWineCard {...none} first defaultOpen />, locale);
      expect(html).not.toContain("interactive-serving");
      expect(html).not.toContain("interactive-noserve");
      expect(text(html)).not.toContain("°C");
      expect(text(html)).not.toMatch(/serveer|serving/i);
    }
  });

  it("no place: 'no place yet' as words, with no link to 'where is it?'", () => {
    const loose = cardOf(item({ places: [], unplaced: 3 }));
    const html = render(<MiniWineCard {...loose} first defaultOpen />);
    expect(html).not.toContain("where=1");
    expect(html).toMatch(
      /<p data-testid="interactive-where"[^>]*>(<svg[\s\S]*?<\/svg>)?Nog geen plek<\/p>/,
    );
    expect(text(html)).not.toContain("Ligt in");
    expect(text(render(<MiniWineCard {...loose} first />, "en"))).toContain("No place yet");
  });

  it("no region or country: the type alone", () => {
    const html = render(
      <MiniWineCard {...cardOf(item({ region: null, countryCode: null, type: "white" }))} first />,
    );
    expect(html).toMatch(
      /data-testid="interactive-origin"[^>]*>(<span[^>]*>[^<]*<\/span>)?Wit<\/p>/,
    );
  });

  it("the numbers are the part's, whatever the answer's card says", () => {
    const { bottle, wine } = cardOf(item());
    const html = render(
      <MiniWineCard
        bottle={{ ...bottle, count: 99, places: ["Elders"], drinkPhase: "past" }}
        wine={{ ...wine, stock: { ...wine.stock, bottles: 5, free: 4, reserved: 1 } }}
        first
      />,
    );
    expect(text(header(html))).toBe(
      "Antinori · 2018 Tignanello · 5 flessen · 4 vrij · 1 gereserveerd Op zijn best",
    );
    expect(text(html)).not.toContain("99");
    expect(text(html)).not.toContain("Elders");
  });
});
