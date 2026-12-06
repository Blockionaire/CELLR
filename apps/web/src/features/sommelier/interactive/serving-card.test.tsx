import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../../../messages/en.json";
import nl from "../../../../messages/nl.json";
import { SERVING, type Serving } from "./cards.fixtures";
import { ServingCard, servingBasis, servingCells, servingSteps } from "./serving-card";

/**
 * THE SERVING CARD (blueprint §4.4): a fiche of at most four cells and the same facts as steps. Every value is the
 * annotation's own; a fact that is not there is a cell and a step that are not there.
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
    .replace(/\s+/g, " ")
    .trim();
/** Each cell: its id, caption, value as read (with its hedge) and what it rests on. */
const cellsOf = (html: string) =>
  html
    .split(/(?=<div data-cell=)/)
    .slice(1)
    .map((cell) => [
      /data-cell="(\w+)"/.exec(cell)![1]!,
      text(/<dt[^>]*>([^<]*)<\/dt>/.exec(cell)![1]!),
      text(cell.slice(cell.indexOf("</dt>"), cell.indexOf("data-basis"))).replace(/ <span$/, ""),
      text(/data-basis="true"[^>]*>([^<]*)</.exec(cell)![1]!),
    ]);
const stepsOf = (html: string) =>
  [
    ...html.matchAll(
      /data-step="(\w+)"><button type="button" aria-pressed="(\w+)"[\s\S]*?<\/button>/g,
    ),
  ].map((m) => [m[1], m[2], text(m[0].replace(/^[^>]*>/, ""))]);

const PROFILE: Serving = { ...SERVING, basis: "profile", tier: "wine" as Serving["tier"] };

describe("the fiche", () => {
  it("four cells in serving order, each with its caption, its value (hedged as the cards hedge it) and its basis", () => {
    expect(cellsOf(render(<ServingCard serving={SERVING} />))).toEqual([
      ["temperature", "Temperatuur", "ongeveer 16–18 °C", "vuistregel"],
      ["chill", "Koelen", "ongeveer 20 min", "in de koelkast vanaf kamertemperatuur · vuistregel"],
      ["decant", "Decanteren", "ongeveer 60 min", "lucht geven · vuistregel"],
      ["glass", "Glas", "groot rodewijnglas", "vuistregel"],
    ]);
    expect(cellsOf(render(<ServingCard serving={PROFILE} />, "en"))).toEqual([
      ["temperature", "Temperature", "16–18 °C", "from the wine's profile"],
      ["chill", "Chilling", "about 20 min", "in the fridge from room temperature · rule of thumb"],
      ["decant", "Decanting", "about 60 min", "to let it breathe · from the wine's profile"],
      ["glass", "Glass", "large red-wine glass", "rule of thumb"],
    ]);
  });

  it("only the temperature and the decanting can rest on the wine's profile; glass and fridge are the rule's", () => {
    // packages/domain experiences/serving.ts (`servingAdvice`): `basis` covers the temperature and the decanting;
    // the glass always comes from the rule for the type and structure, and the fridge minutes are always reckoned
    // roughly from the temperature. So a profile never stands under the glass or the chilling.
    for (const decant of [
      { kind: "air", minutes: 45 },
      { kind: "no", minutes: 0 },
    ] as const) {
      const basis = Object.fromEntries(
        servingCells({ ...PROFILE, decant }, t.nl).map((c) => [c.id, c.basis]),
      );
      expect(basis).toEqual({
        temperature: "uit het wijnprofiel",
        chill: "vuistregel",
        decant: "uit het wijnprofiel",
        glass: "vuistregel",
      });
    }
    expect(servingCells({ ...PROFILE, fridgeMinutes: 0 }, t.en)[1]).toMatchObject({
      value: "not needed",
      about: null,
      basis: "rule of thumb",
    });
    // Stated by the profile: the temperature plainly; the minutes of air and in the fridge stay "about".
    expect(servingCells(PROFILE, t.nl).map((c) => c.about)).toEqual([
      null,
      "ongeveer",
      "ongeveer",
      null,
    ]);
    expect(servingCells(SERVING, t.nl).map((c) => c.about)).toEqual([
      "ongeveer",
      "ongeveer",
      "ongeveer",
      null,
    ]);
  });

  it("the values are the annotation's numbers, for any numbers", () => {
    for (const [min, max, fridge, air] of [
      [6, 8, 150, 15],
      [10, 12, 90, 30],
      [17, 19, 5, 120],
    ] as const) {
      const serving: Serving = {
        ...SERVING,
        tempC: { min, max },
        fridgeMinutes: fridge,
        decant: { kind: "air", minutes: air },
      };
      const values = cellsOf(render(<ServingCard serving={serving} />)).map((c) => c[2]);
      expect(values).toEqual([
        `ongeveer ${min}–${max} °C`,
        `ongeveer ${fridge} min`,
        `ongeveer ${air} min`,
        "groot rodewijnglas",
      ]);
      const said = text(render(<ServingCard serving={serving} />));
      // No other number than the facts' (and the steps' own numbering).
      const numbers = (said.match(/\d+/g) ?? []).map(Number);
      for (const n of numbers) expect([min, max, fridge, air, 1, 2, 3, 4]).toContain(n);
    }
  });

  it("one temperature from the wine's own profile is one number; a rule of thumb stays a range", () => {
    const one = { ...PROFILE, tempC: { min: 17, max: 17 } };
    expect(servingCells(one, t.nl)[0]!.value).toBe("17 °C");
    expect(servingCells({ ...one, basis: "style" }, t.nl)[0]!.value).toBe("17–17 °C");
    expect(servingBasis(one, t.nl)).toBe("uit het wijnprofiel");
  });

  it("no chilling and every kind of decanting, as fixed words", () => {
    expect(servingCells({ ...SERVING, fridgeMinutes: 0 }, t.nl)[1]).toMatchObject({
      id: "chill",
      value: "hoeft niet",
      note: null,
    });
    const decant = (kind: NonNullable<Serving["decant"]>["kind"], locale: "nl" | "en") =>
      servingCells({ ...SERVING, decant: { kind, minutes: 0 } }, t[locale])[2]!;
    expect(decant("no", "nl")).toMatchObject({ value: "hoeft niet", note: null });
    expect(decant("sediment", "nl")).toMatchObject({ value: "van het depot", note: null });
    expect(decant("optional", "nl")).toMatchObject({ value: "mag, hoeft niet", note: null });
    expect(decant("no", "en").value).toBe("not needed");
    expect(decant("sediment", "en").value).toBe("off the sediment");
    expect(decant("optional", "en").value).toBe("optional");
    // A decanting that is not timed never shows its minutes.
    expect(
      text(
        render(<ServingCard serving={{ ...SERVING, decant: { kind: "sediment", minutes: 45 } }} />),
      ),
    ).not.toContain("45");
  });

  it("nothing known about decanting (the colour only): no such cell, no such step, and the basis says colour", () => {
    const colour = { ...SERVING, decant: null };
    const html = render(<ServingCard serving={colour} />);
    expect(cellsOf(html).map((c) => c[0])).toEqual(["temperature", "chill", "glass"]);
    expect(cellsOf(html).map((c) => c[3])).toEqual([
      "vuistregel voor de kleur",
      "in de koelkast vanaf kamertemperatuur · vuistregel",
      "vuistregel",
    ]);
    expect(stepsOf(html).map((s) => s[0])).toEqual(["chill", "glass", "temperature"]);
    expect(text(html)).not.toMatch(/decant/i);
    expect(text(render(<ServingCard serving={colour} />, "en"))).not.toMatch(/decant|carafe/i);
  });

  it("every glass has its name in both languages", () => {
    for (const glass of [
      "flute-or-tulip",
      "white",
      "large-white",
      "red",
      "large-red",
      "small",
    ] as const)
      for (const locale of ["nl", "en"] as const) {
        const said = text(render(<ServingCard serving={{ ...SERVING, glass }} />, locale));
        expect(said).not.toMatch(/annotate\.|interactive\./);
        expect(said).toContain(servingCells({ ...SERVING, glass }, t[locale]).at(-1)!.value);
      }
  });
});

describe("the steps", () => {
  it("the same facts in the order they are done, each a button that is not pressed", () => {
    expect(stepsOf(render(<ServingCard serving={SERVING} />))).toEqual([
      ["chill", "false", "1 ongeveer 20 min in de koelkast vanaf kamertemperatuur"],
      ["decant", "false", "2 decanteer ongeveer 60 min"],
      ["glass", "false", "3 Schenk in een groot rodewijnglas"],
      ["temperature", "false", "4 Serveer op ongeveer 16–18 °C"],
    ]);
    expect(stepsOf(render(<ServingCard serving={PROFILE} />, "en")).map((s) => s[2])).toEqual([
      "1 about 20 min in the fridge from room temperature",
      "2 decant about 60 min",
      "3 Pour into a large red-wine glass",
      "4 Serve at 16–18 °C",
    ]);
  });

  it("a fact that asks for nothing is not a step", () => {
    const easy: Serving = { ...SERVING, fridgeMinutes: 0, decant: { kind: "no", minutes: 0 } };
    expect(servingSteps(easy, t.nl).map((s) => s.id)).toEqual(["glass", "temperature"]);
    expect(stepsOf(render(<ServingCard serving={easy} />)).map((s) => s[2])).toEqual([
      "1 Schenk in een groot rodewijnglas",
      "2 Serveer op ongeveer 16–18 °C",
    ]);
    expect(
      servingSteps({ ...SERVING, decant: { kind: "sediment", minutes: 0 } }, t.nl)[1]!.text,
    ).toBe("kort voor het serveren voorzichtig van het depot decanteren");
    // A carafe that is optional is said in the fiche, not given as a step to do.
    expect(
      servingSteps({ ...SERVING, decant: { kind: "optional", minutes: 30 } }, t.en).map(
        (s) => s.id,
      ),
    ).toEqual(["chill", "glass", "temperature"]);
  });

  it("the step's number is decoration; the list gives the order", () => {
    const html = render(<ServingCard serving={SERVING} />);
    expect(html).toMatch(/<ol[^>]*>/);
    expect(html.match(/<span aria-hidden="true"[^>]*>\d<\/span>/g)).toHaveLength(4);
  });
});

describe("the card", () => {
  it("is a named section; whether it is the question's subject is marked, not reworded", () => {
    const plain = render(<ServingCard serving={SERVING} />);
    const asked = render(<ServingCard serving={SERVING} emphasis />);
    expect(plain).toMatch(
      /^<section data-testid="interactive-serving" data-emphasis="false" aria-label="Serveren"/,
    );
    expect(asked).toContain('data-emphasis="true"');
    expect(text(asked)).toBe(text(plain));
  });

  it("holds no link, no input and no live region", () => {
    const html = render(<ServingCard serving={SERVING} />);
    expect(html).not.toMatch(/<a[\s>]|<input|aria-live|role="status"|role="timer"/);
  });
});
