import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import { drinkTimeline, timelineFraction, type InteractiveWine } from "@cellr/domain";
import en from "../../../../messages/en.json";
import nl from "../../../../messages/nl.json";
import { barPlace, DrinkTimeline } from "./drink-timeline";

/**
 * THE DRINKING-WINDOW TIMELINE (blueprint §4.2), every state, in both languages. The bar's span and every place on
 * it are the domain's (`drinkTimeline`, `timelineFraction`); the sentence is `windowPosition`'s. Nothing here is a
 * score, a peak or a forecast.
 */

const messages = { en, nl };
const render = (node: ReactElement, locale: "en" | "nl" = "nl") =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={messages[locale]} timeZone="UTC">
      {node}
    </NextIntlClientProvider>,
  );
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const tag = (html: string, testId: string) =>
  new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`).exec(html)?.[0] ?? null;

type Drink = InteractiveWine["drink"];
const drink = (over: Partial<Drink> = {}): Drink => ({
  advice: "drink-now",
  phase: "peak",
  from: 2026,
  until: 2034,
  basis: "profile",
  ...over,
});

describe("a window with both years: the bar", () => {
  const html = render(
    <DrinkTimeline drink={drink()} thisYear={2027} wineName="Antinori Tignanello 2018" />,
  );
  const span = drinkTimeline({ from: 2026, until: 2034 }, [2027])!;

  it("is a native slider over the domain's span, named after the wine, starting on the reader's year", () => {
    const range = tag(html, "interactive-window-range")!;
    expect(range).toContain('type="range"');
    expect(range).toContain(`min="${span.start}"`);
    expect(range).toContain(`max="${span.end}"`);
    expect(range).toContain('step="1"');
    expect(range).toContain('value="2027"');
    expect(range).toContain('aria-label="Jaar: Antinori Tignanello 2018"');
    // On the reader's own year the value says so.
    expect(range).toContain('aria-valuetext="2027: binnen het indicatieve venster (nu)"');
    expect(tag(html, "interactive-window")).toContain('data-bar="true"');
  });

  it("draws the window stretch and the 'now' tick where the domain puts them", () => {
    const from = barPlace(timelineFraction(2026, span)!);
    const until = barPlace(timelineFraction(2034, span)!);
    expect(tag(html, "interactive-window-stretch")).toContain(
      `left:${from};right:calc(100% - ${until})`,
    );
    expect(tag(html, "interactive-window-now")).toContain(
      `left:${barPlace(timelineFraction(2027, span)!)}`,
    );
    expect(html).toMatch(/data-testid="interactive-window-now-label"[^>]*>nu</);
    // The window's own years are written under the bar.
    expect(text(html)).toContain("2026");
    expect(text(html)).toContain("2034");
  });

  it("one hue: the bar is bronze on a neutral track, never the phase colours", () => {
    expect(tag(html, "interactive-window-stretch")).toContain("bg-bronze");
    expect(html).not.toMatch(/bg-(peak|young|ready|past|developing)/);
  });

  it("says the window with its basis, and where the year lies; nothing else", () => {
    const said = text(html);
    expect(said).toContain("Geschat ±2026–2034 · AI-schatting uit het profiel");
    expect(said).toContain("2027: binnen het indicatieve venster");
    expect(said).not.toMatch(/score|piek|peak|prognose|forecast|curve|%/i);
  });

  it("− and + step a year, 'Nu' goes back (and has nothing to do on the reader's own year)", () => {
    expect(tag(html, "interactive-window-earlier")).toContain('aria-label="Jaar: een jaar eerder"');
    expect(tag(html, "interactive-window-later")).toContain('aria-label="Jaar: een jaar later"');
    expect(tag(html, "interactive-window-earlier")).toContain("size-11");
    expect(tag(html, "interactive-window-later")).toContain("size-11");
    const now = tag(html, "interactive-window-to-now")!;
    expect(now).toContain('disabled=""');
    expect(now).toContain("min-h-11");
    expect(html).toMatch(/data-testid="interactive-window-to-now"[^>]*>Nu</);
  });

  it("leaves room between the 'now' label and the slider, so its focus ring never runs through the label", () => {
    const label =
      /<div class="([^"]*)" aria-hidden="true"><span data-testid="interactive-window-now-label"/.exec(
        html,
      );
    // The ring is 2 px wide, 2 px out (globals.css): 6 px of room.
    expect(label?.[1]).toContain("mb-1.5");
  });

  it("is not a live region of its own", () => {
    expect(tag(html, "interactive-window")).toContain('aria-live="off"');
  });

  it("in English, with the rule of thumb as its basis", () => {
    const html = render(
      <DrinkTimeline drink={drink({ basis: "style" })} thisYear={2040} wineName="x" />,
      "en",
    );
    const said = text(html);
    expect(said).toContain("Estimated ±2026–2034 · rule of thumb for the style");
    expect(said).toContain("2040: after the indicative window");
    expect(html).toMatch(/data-testid="interactive-window-now-label"[^>]*>now</);
    expect(tag(html, "interactive-window-earlier")).toContain('aria-label="Year: a year earlier"');
    expect(html).toMatch(/data-testid="interactive-window-to-now"[^>]*>Now</);
    expect(html).not.toContain("interactive.window");
  });

  it("before the window is said as before", () => {
    const html = render(<DrinkTimeline drink={drink()} thisYear={2024} wineName="x" />);
    expect(text(html)).toContain("2024: vóór het indicatieve venster");
  });

  it("the household's own window is not called estimated", () => {
    const html = render(
      <DrinkTimeline drink={drink({ basis: "own" })} thisYear={2027} wineName="x" />,
    );
    expect(text(html)).toContain("2026–2034 · je eigen drinkvenster");
    expect(text(html)).not.toContain("Geschat");
  });

  it("a reader's year too far from the window is left off the bar; the slider and the sentence name the same year", () => {
    const old = drink({ from: 1980, until: 1985, phase: "past", advice: "past-window" });
    const html = render(<DrinkTimeline drink={old} thisYear={2027} wineName="x" />);
    expect(html).not.toContain("interactive-window-now");
    const bar = drinkTimeline(old, [2027])!;
    // The handle rests at the bar's last year.
    const range = tag(html, "interactive-window-range")!;
    expect(range).toContain(`value="${bar.end}"`);
    expect(range).toContain(`aria-valuetext="${bar.end}: na het indicatieve venster"`);
    expect(text(html)).toContain(`${bar.end}: na het indicatieve venster`);
    expect(text(html)).not.toContain("2027:");
  });

  it("a short window far from now: its two years are written as one label", () => {
    const html = render(
      <DrinkTimeline drink={drink({ from: 2050, until: 2051 })} thisYear={2027} wineName="x" />,
    );
    expect(html).toContain(">2050–2051<");
    expect(html).not.toContain(">2050<");
  });
});

describe("without both years: words only", () => {
  const noControls = (html: string) => {
    expect(tag(html, "interactive-window")).toContain('data-bar="false"');
    expect(html).not.toContain('type="range"');
    expect(html).not.toContain("<button");
    expect(html).not.toContain("interactive-window-stretch");
  };

  it("only the first year: what is known, and only what that year proves", () => {
    const html = render(
      <DrinkTimeline drink={drink({ until: null })} thisYear={2024} wineName="x" />,
    );
    noControls(html);
    expect(text(html)).toContain("Geschat vanaf ±2026 · AI-schatting uit het profiel");
    expect(text(html)).toContain("2024: vóór het indicatieve venster");
    const within = render(
      <DrinkTimeline drink={drink({ until: null })} thisYear={2030} wineName="x" />,
    );
    expect(within).not.toContain("interactive-window-position");
  });

  it("only the last year", () => {
    const html = render(
      <DrinkTimeline drink={drink({ from: null, basis: "style" })} thisYear={2027} wineName="x" />,
      "en",
    );
    noControls(html);
    expect(text(html)).toContain("Estimated until ±2034 · rule of thumb for the style");
    expect(html).not.toContain("interactive-window-position");
  });

  it("the household's own window with one year is not called estimated", () => {
    const from = render(
      <DrinkTimeline drink={drink({ until: null, basis: "own" })} thisYear={2024} wineName="x" />,
    );
    expect(text(from)).toContain("Vanaf 2026 · je eigen drinkvenster");
    expect(text(from)).not.toContain("Geschat");
    const until = render(
      <DrinkTimeline drink={drink({ from: null, basis: "own" })} thisYear={2024} wineName="x" />,
      "en",
    );
    expect(text(until)).toContain("Until 2034 · your own drinking window");
    expect(text(until)).not.toContain("Estimated");
  });

  it("none, or a phase the app calls unknown: that nothing is known, and no year at all", () => {
    for (const d of [
      drink({ from: null, until: null }),
      drink({ phase: "unknown", advice: "unknown" }),
    ]) {
      const html = render(<DrinkTimeline drink={d} thisYear={2027} wineName="x" />);
      noControls(html);
      expect(text(html)).toContain("Voor deze wijn is nog geen drinkvenster bekend");
      expect(text(html)).not.toMatch(/\d{4}/);
      expect(html).not.toContain("interactive-window-position");
    }
    const html = render(
      <DrinkTimeline drink={drink({ from: null, until: null })} thisYear={2027} wineName="x" />,
      "en",
    );
    expect(text(html)).toContain("No drinking window is known for this wine yet");
  });
});
