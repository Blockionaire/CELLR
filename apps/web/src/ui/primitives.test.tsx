import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Disclosure, disclosureTransition } from "./disclosure";
import { spring } from "./motion";
import { parseNumber, Range, sliderMaxFor, snapToStep } from "./range";

/** The two primitives of the interactive answer, as the server draws them (the repo's way of testing markup). */

describe("Disclosure", () => {
  const closed = renderToStaticMarkup(
    <Disclosure summary="Tignanello" heading="h3" aside={<a href="#wine">View wine</a>}>
      <p>Serve at 17 °C</p>
    </Disclosure>,
  );
  const open = renderToStaticMarkup(
    <Disclosure summary="Tignanello" defaultOpen>
      <p>Serve at 17 °C</p>
    </Disclosure>,
  );

  it("is a real button that says whether its panel is open, and which panel", () => {
    const button = /<button[^>]*>/.exec(closed)![0];
    expect(button).toContain('type="button"');
    expect(button).toContain('aria-expanded="false"');
    const controls = /aria-controls="([^"]+)"/.exec(button)![1]!;
    expect(closed).toContain(`id="${controls}"`);
    expect(/<button[^>]*>/.exec(open)![0]).toContain('aria-expanded="true"');
  });

  it("closed, the panel is hidden; open, it is not", () => {
    expect(/<div id="[^"]+"[^>]*>/.exec(closed)![0]).toContain(' hidden=""');
    expect(/<div id="[^"]+"[^>]*>/.exec(open)![0]).not.toContain(' hidden=""');
    // The content is in the document either way: opening makes no request.
    expect(closed).toContain("Serve at 17 °C");
  });

  it("closed, nothing in the panel can be reached: it is inert as well as hidden", () => {
    expect(/<div id="[^"]+"[^>]*>/.exec(closed)![0]).toContain(' inert=""');
    expect(/<div id="[^"]+"[^>]*>/.exec(open)![0]).not.toContain("inert");
  });

  it("reduced motion: the same element as the server drew, moved without a duration", () => {
    // One element whatever the browser prefers (the server cannot know): nothing to mismatch when it comes to life,
    // and an opened panel is never left with the closed panel's height and opacity.
    expect(disclosureTransition(true)).toEqual({ duration: 0 });
    expect(disclosureTransition(false)).toBe(spring.glide);
    expect(open).not.toMatch(/height:\s*0|opacity:\s*0/);
  });

  it("reduced motion is not guessed on the server: what is drawn first is the same for every browser", () => {
    // A browser that prefers reduced motion: the first draw still answers "no", as the server did (so the two match
    // when it comes to life); its real answer follows once it has.
    const asked = vi.fn(() => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    vi.stubGlobal("window", {
      matchMedia: asked,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    try {
      const again = renderToStaticMarkup(
        <Disclosure summary="Tignanello" heading="h3" aside={<a href="#wine">View wine</a>}>
          <p>Serve at 17 °C</p>
        </Disclosure>,
      );
      expect(again).toBe(closed);
      expect(asked).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("the button is the heading's content, and a link beside it is its sibling, never inside it", () => {
    expect(closed).toMatch(/<h3[^>]*><button/);
    const button = /<button[\s\S]*?<\/button>/.exec(closed)![0];
    expect(button).toContain("Tignanello");
    expect(button).not.toContain("<a ");
    expect(closed).toContain('<a href="#wine">View wine</a>');
    expect(open).not.toContain("<h3");
  });

  it("the button is at least 44 px to the touch", () => {
    expect(/<button[^>]*class="([^"]*)"/.exec(closed)![1]).toContain("min-h-11");
  });

  it("the parent may keep its state, and name its panel", () => {
    const html = renderToStaticMarkup(
      <Disclosure summary="x" open id="planner-1" onOpenChange={() => {}}>
        y
      </Disclosure>,
    );
    expect(html).toContain('aria-controls="planner-1"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('id="planner-1"');
  });

  it("part of the summary may name the button and the rest describe it; left out, the summary names it", () => {
    const html = renderToStaticMarkup(
      <Disclosure
        summary={
          <>
            <span id="n">Tignanello</span> <span id="d">3 flessen</span>
          </>
        }
        labelledBy="n"
        describedBy="d"
      >
        y
      </Disclosure>,
    );
    expect(html).toMatch(/<button[^>]*aria-labelledby="n" aria-describedby="d"/);
    expect(closed).not.toMatch(/aria-labelledby|aria-describedby/);
  });
});

describe("Range", () => {
  const html = renderToStaticMarkup(
    <Range
      label="People"
      value={6}
      onChange={() => {}}
      min={1}
      max={24}
      inputMax={500}
      decreaseLabel="Fewer"
      increaseLabel="More"
      valueText={(v) => `${v} people`}
      locale="en"
    />,
  );

  it("is one named group with a native slider, two step buttons and a number field", () => {
    expect(html).toMatch(/<div role="group" aria-labelledby="([^"]+)" aria-live="off"/);
    const slider = /<input type="range"[^>]*>/.exec(html)![0];
    expect(slider).toContain('min="1"');
    expect(slider).toContain('max="24"');
    expect(slider).toContain('step="1"');
    expect(slider).toContain('value="6"');
    expect(slider).toContain('aria-valuetext="6 people"');
    expect(html).toContain('aria-label="People: Fewer"');
    expect(html).toContain('aria-label="People: More"');
    const field = /<input type="text"[^>]*>/.exec(html)![0];
    expect(field).toContain('inputMode="numeric"');
    expect(field).toContain('value="6"');
    // The group and the slider carry the label; the number field has a name of its own.
    const label = /aria-labelledby="([^"]+)"/.exec(html)![1]!;
    expect(html.split(`aria-labelledby="${label}"`)).toHaveLength(3);
    expect(slider).toContain(`aria-labelledby="${label}"`);
    expect(field).toContain('aria-label="People (1–500)"');
    expect(field).not.toContain("aria-labelledby");
    expect(html).toContain(`<span id="${label}"`);
  });

  it("every control is at least 44 px to the touch", () => {
    for (const control of html.match(/<(?:button|input)[^>]*>/g)!)
      expect(control, control).toMatch(/\b(?:size-11|h-11)\b/);
  });

  it("is laid out by its own width: the field moves up beside the label below 20rem; the order stays −, slider, +, field", () => {
    // The group is the container its layout asks (`@container`), so the planner's width decides, not the screen's.
    expect(html).toMatch(/<div role="group"[^>]*class="[^"]*@container/);
    // Narrow: the field on the label's row, at its right; from 20rem: the fourth column of the controls' row.
    const field = /<input type="text"[^>]*>/.exec(html)![0];
    expect(field).toMatch(/\brow-start-1\b.*\bjustify-self-end\b/);
    expect(field).toMatch(/@min-\[20rem\]:row-start-2/);
    expect(field).toMatch(/@min-\[20rem\]:col-start-4/);
    // The label leaves the field its room on the shared row.
    expect(html).toMatch(/<span id="[^"]+" class="[^"]*pr-\[4\.5rem\][^"]*@min-\[20rem\]:pr-0/);
    // What the keyboard and a screen reader meet is unchanged: −, slider, +, field.
    const order = [...html.matchAll(/<(button|input) type="(button|range|text)"/g)].map(
      (m) => m[2],
    );
    expect(order).toEqual(["button", "range", "button", "text"]);
  });

  it("a typed value beyond the slider's top makes the slider reach it", () => {
    const grown = renderToStaticMarkup(
      <Range
        label="People"
        value={120}
        onChange={() => {}}
        min={1}
        max={24}
        inputMax={500}
        decreaseLabel="Fewer"
        increaseLabel="More"
      />,
    );
    expect(/<input type="range"[^>]*>/.exec(grown)![0]).toContain('max="120"');
    expect(sliderMaxFor(6, 24, 500)).toBe(24);
    expect(sliderMaxFor(120, 24, 500)).toBe(120);
    expect(sliderMaxFor(900, 24, 500)).toBe(500);
    expect(sliderMaxFor(30, 24)).toBe(24);
  });

  it("the ends switch their step button off", () => {
    const at = (value: number) =>
      renderToStaticMarkup(
        <Range
          label="Glasses"
          value={value}
          onChange={() => {}}
          min={0.5}
          max={12}
          step={0.5}
          decreaseLabel="Fewer"
          increaseLabel="More"
          locale="nl"
        />,
      );
    expect(/<button[^>]*aria-label="Glasses: Fewer"[^>]*>/.exec(at(0.5))![0]).toContain(
      ' disabled=""',
    );
    expect(/<button[^>]*aria-label="Glasses: More"[^>]*>/.exec(at(0.5))![0]).not.toContain(
      ' disabled=""',
    );
    expect(/<button[^>]*aria-label="Glasses: More"[^>]*>/.exec(at(12))![0]).toContain(
      ' disabled=""',
    );
    // Half glasses: a decimal keyboard, and the number as the language writes it.
    const field = /<input type="text"[^>]*>/.exec(at(1.5))![0];
    expect(field).toContain('inputMode="decimal"');
    expect(field).toContain('value="1,5"');
  });

  it("a value is held to the range and to whole steps", () => {
    expect(snapToStep(0, 1, 500)).toBe(1);
    expect(snapToStep(9999, 1, 500)).toBe(500);
    expect(snapToStep(6.4, 1, 500)).toBe(6);
    expect(snapToStep(1.3, 0.5, 12, 0.5)).toBe(1.5);
    expect(snapToStep(0.1 + 0.2, 0, 1, 0.1)).toBe(0.3);
    expect(snapToStep(13, 0.5, 12, 0.5)).toBe(12);
    expect(snapToStep(Number.NaN, 1, 500)).toBe(1);
  });

  it("reads a typed number with a comma or a point, and nothing that is not a number", () => {
    expect(parseNumber("6")).toBe(6);
    expect(parseNumber(" 1,5 ")).toBe(1.5);
    expect(parseNumber("1.5")).toBe(1.5);
    expect(parseNumber("12.")).toBe(12);
    for (const text of ["", "abc", "-3", "1e3", "1,2,3", "∞"]) expect(parseNumber(text)).toBeNull();
  });

  it("with a locale, a number written with its thousands separator is thousands, never one", () => {
    expect(parseNumber("1.000", "nl")).toBe(1000);
    expect(parseNumber("12.500", "nl")).toBe(12500);
    expect(parseNumber("1,000", "en")).toBe(1000);
    // The decimal separator stays a decimal separator.
    expect(parseNumber("1,5", "nl")).toBe(1.5);
    expect(parseNumber("1.5", "nl")).toBe(1.5);
    expect(parseNumber("1.5", "en")).toBe(1.5);
    expect(parseNumber("1.000", "en")).toBe(1);
    expect(parseNumber("1,000", "nl")).toBe(1);
    // Without a locale: as before.
    expect(parseNumber("1.000")).toBe(1);
  });

  it("the number field can be described by a message and marked invalid while it is", () => {
    const field = (invalid: boolean) =>
      /<input type="text"[^>]*>/.exec(
        renderToStaticMarkup(
          <Range
            label="People"
            value={6}
            onChange={() => {}}
            min={1}
            max={24}
            decreaseLabel="Fewer"
            increaseLabel="More"
            describedBy="notice"
            invalid={invalid}
          />,
        ),
      )![0];
    expect(field(true)).toContain('aria-describedby="notice"');
    expect(field(true)).toContain('aria-invalid="true"');
    expect(field(false)).not.toContain("aria-invalid");
    expect(/<input type="text"[^>]*>/.exec(html)![0]).not.toContain("aria-describedby");
  });
});
