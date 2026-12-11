import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Banner } from "./banner";
import { buttonStyles } from "./button";
import { Card, cardStyles } from "./card";
import { ChipGroup } from "./chip-group";
import { cn } from "./cn";
import { Menu } from "./menu";
import { duration } from "./motion";
import { PageHeader } from "./page-header";
import { ProgressBar, ProgressRing, ProgressSteps } from "./progress";
import { RollingNumber } from "./rolling-number";
import { SectionHeader } from "./section-header";
import { WineGridSkeleton } from "./skeletons";
import { StatTile } from "./stat-tile";
import { StatusPill } from "./status-pill";
import { Timeline, TimelineGroup, TimelineItem } from "./timeline";
import { Tooltip } from "./tooltip";

/**
 * Design System 2.0 (Redesign 2.0, phase 1b), as the server draws it: what each new primitive promises a screen
 * reader and a keyboard, and that the new tokens are additions (nothing that existed merges differently).
 */
const tokens = readFileSync(new URL("../app/design-system-2.css", import.meta.url), "utf8");
const globals = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const tag = (html: string, pattern: RegExp) => pattern.exec(html)?.[0] ?? "";

describe("tokens 2.0 are additions", () => {
  it("no custom property of globals.css is defined again", () => {
    const names = (css: string) =>
      new Set([...css.matchAll(/^\s*(--[a-z0-9-]+)\s*:/gm)].map((m) => m[1]!));
    const before = names(globals);
    // `--shadow-floating: var(--shadow-floating)` and its kind are the @theme aliases of the new tokens themselves
    const again = [...names(tokens)].filter((name) => before.has(name));
    expect(again).toEqual([]);
  });

  it("the durations in CSS and in ui/motion.ts are the same three", () => {
    for (const [name, seconds] of Object.entries(duration))
      expect(tokens).toContain(`--dur-${name}: ${Math.round(seconds * 1000)}ms;`);
  });

  it("the new names merge as what they are; an existing class list merges as it always did", () => {
    expect(cn("text-ink text-small", "text-micro")).toBe("text-ink text-micro");
    expect(cn("rounded-card", "rounded-tile")).toBe("rounded-tile");
    expect(cn("p-card-sm", "p-0")).toBe("p-0");
    expect(cn("duration-150", "duration-quick")).toBe("duration-quick");
    // not taught on purpose: teaching it would change how existing screens' classes merge
    expect(cn("shadow-raised", "shadow-floating")).toBe("shadow-raised shadow-floating");
  });
});

describe("Card", () => {
  it("is raised by default, as cards are today", () => {
    const html = renderToStaticMarkup(<Card>Wine</Card>);
    expect(html).toContain("shadow-raised");
    expect(html).toContain("rounded-card");
  });

  it("a tile or a ghost lies flat: no shadow class at all, rather than one overruling another", () => {
    expect(cardStyles({ variant: "tile" })).not.toContain("shadow");
    expect(cardStyles({ variant: "ghost" })).not.toContain("shadow");
    expect(cardStyles({ variant: "tile", elevation: "floating" })).toContain("shadow-floating");
  });

  it("gives a link or a button the same recipe, and takes one elevation", () => {
    const classes = cardStyles({
      elevation: "floating",
      interactive: true,
      className: "text-left",
    });
    expect(classes).toContain("shadow-floating");
    expect(classes).not.toContain("shadow-raised");
    expect(classes).toContain("text-left");
  });
});

describe("StatusPill and Banner", () => {
  it("the word is the state; the dot is decoration", () => {
    const html = renderToStaticMarkup(<StatusPill tone="ready">Drink now</StatusPill>);
    expect(html).toContain("Drink now");
    expect(html).toMatch(/<span aria-hidden="true"[^>]*bg-ready/);
    expect(renderToStaticMarkup(<StatusPill dot={false}>x</StatusPill>)).not.toContain(
      "aria-hidden",
    );
  });

  it("a banner is announced politely, and assertively only when it is urgent", () => {
    expect(renderToStaticMarkup(<Banner title="Saved" />)).toContain('role="status"');
    expect(renderToStaticMarkup(<Banner title="Not saved" tone="danger" urgent />)).toContain(
      'role="alert"',
    );
  });

  it("the button that dismisses a banner has a name and a full-size target", () => {
    const html = renderToStaticMarkup(
      <Banner title="x" onDismiss={() => {}} dismissLabel="Dismiss" />,
    );
    const button = tag(html, /<button[^>]*>/);
    expect(button).toContain('aria-label="Dismiss"');
    expect(button).toContain("size-11");
  });
});

describe("Progress", () => {
  it("says what is counted and how far, and never more than everything", () => {
    const bar = tag(
      renderToStaticMarkup(<ProgressBar label="Rack A" value={60} max={48} valueText="Full" />),
      /<div role="progressbar"[^>]*>/,
    );
    expect(bar).toContain('aria-label="Rack A"');
    expect(bar).toContain('aria-valuemax="48"');
    expect(bar).toContain('aria-valuenow="48"');
    expect(bar).toContain('aria-valuetext="Full"');
  });

  it("with a caption the label is written out once for the eye and not read twice", () => {
    const html = renderToStaticMarkup(
      <ProgressBar caption label="Rack A" value={38} max={48} valueText="38 of 48" />,
    );
    expect(html).toMatch(/<p aria-hidden="true"[^>]*>.*Rack A.*38 of 48/);
    expect(html.match(/role="progressbar"/g)).toHaveLength(1);
  });

  it("a ring is a progress bar too", () => {
    const html = renderToStaticMarkup(<ProgressRing label="Filled" value={1} max={4} />);
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="1"');
  });

  it("steps name the one you are on", () => {
    const html = renderToStaticMarkup(
      <ProgressSteps label="Adding a bottle" steps={["Photo", "Check", "Place"]} current={1} />,
    );
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(tag(html, /<li aria-current="step"[^>]*>.*?<\/li>/)).toContain("Check");
    // every step keeps its name for a screen reader, also where the eye only gets a number
    for (const step of ["Photo", "Check", "Place"]) expect(html).toContain(step);
  });
});

describe("Timeline, SectionHeader, StatTile", () => {
  it("a timeline is a named list of lists", () => {
    const html = renderToStaticMarkup(
      <Timeline label="History">
        <TimelineGroup title="This year">
          <TimelineItem title="Opened" meta="14 March" />
          <TimelineItem title="Moved" />
        </TimelineGroup>
      </Timeline>,
    );
    expect(html).toMatch(/^<ol aria-label="History"/);
    expect(html).toContain("<h3");
    expect(html.match(/<li/g)).toHaveLength(3);
  });

  it("a section header is a real heading at the level asked for", () => {
    expect(renderToStaticMarkup(<SectionHeader title="Ready to open" count={12} />)).toMatch(
      /<h2[^>]*>Ready to open.*12/,
    );
    expect(renderToStaticMarkup(<SectionHeader as="h3" title="x" />)).toContain("<h3");
  });

  it("a stat tile says its label, its number and what changed, in words", () => {
    const html = renderToStaticMarkup(
      <StatTile
        label="Bottles"
        value="86"
        unit="bottles"
        delta={{ text: "+6", direction: "up", period: "this month" }}
      />,
    );
    for (const word of ["Bottles", "86", "+6", "this month"]) expect(html).toContain(word);
  });

  it("the big figure keeps its colour beside its size", () => {
    const html = renderToStaticMarkup(<StatTile size="lg" label="x" value="1" />);
    expect(html).toMatch(/class="[^"]*text-ink[^"]*text-hero"/);
  });
});

describe("RollingNumber", () => {
  const html = renderToStaticMarkup(<RollingNumber value={1248} locale="en" />);

  it("is read as one number, not as columns of digits", () => {
    expect(html).toContain('<span class="sr-only">1,248</span>');
    expect(html).toMatch(/<span aria-hidden="true"/);
  });

  it("stands at its value when the server draws it: nothing counts up from zero to look busy", () => {
    // the four digit strips are moved to 1, 2, 4 and 8
    const moved = [...html.matchAll(/translateY\(-(\d+)%\)/g)].map((m) => m[1]);
    expect(moved).toEqual(["10", "20", "40", "80"]);
  });

  it("takes a formatter for money and units", () => {
    const money = renderToStaticMarkup(<RollingNumber value={12} format={(v) => `€ ${v}`} />);
    expect(money).toContain('<span class="sr-only">€ 12</span>');
  });
});

describe("ChipGroup", () => {
  const html = renderToStaticMarkup(
    <ChipGroup
      label="Wine type"
      value={["white"]}
      onChange={() => {}}
      clearLabel="All"
      options={[
        { value: "red", label: "Red", count: 48 },
        { value: "white", label: "White", count: 21 },
      ]}
    />,
  );

  it("is one named group with one tab stop: the chosen chip", () => {
    expect(html).toMatch(/^<div role="group" aria-label="Wine type"/);
    const chips = html.match(/<button[^>]*data-chip[^>]*>/g)!;
    expect(chips).toHaveLength(2);
    expect(chips[0]).toContain('tabindex="-1"');
    expect(chips[0]).toContain('aria-pressed="false"');
    expect(chips[1]).toContain('tabindex="0"');
    expect(chips[1]).toContain('aria-pressed="true"');
  });

  it("a count is read with its label, and clearing is a named button", () => {
    expect(html).toContain('<span class="sr-only">, 48</span>');
    expect(html).toContain('aria-label="All"');
  });
});

describe("Menu and Tooltip", () => {
  it("a menu button says it opens a menu, and which", () => {
    const html = renderToStaticMarkup(
      <Menu
        label="More actions"
        items={[
          { key: "a", label: "Share", onSelect: () => {} },
          { key: "b", label: "Move", onSelect: () => {}, disabled: true },
        ]}
      >
        ⋯
      </Menu>,
    );
    const button = tag(html, /<button[^>]*aria-haspopup="menu"[^>]*>/);
    expect(button).toContain('aria-label="More actions"');
    expect(button).toContain('aria-expanded="false"');
    const id = /aria-controls="([^"]+)"/.exec(button)![1]!;
    expect(html).toContain(`id="${id}"`);
    expect(html).toContain('role="menu"');
    const items = html.match(/<button[^>]*role="menuitem"[^>]*>/g)!;
    expect(items).toHaveLength(2);
    expect(items[1]).toContain("disabled");
  });

  it("a tooltip describes its trigger whether or not it shows, and injects no stylesheet", () => {
    const html = renderToStaticMarkup(
      <Tooltip content="Add to favourites">
        <button type="button" aria-label="Favourite" />
      </Tooltip>,
    );
    const id = /aria-describedby="([^"]+)"/.exec(html)![1]!;
    expect(html).toMatch(new RegExp(`<span id="${id}" role="tooltip" popover="manual"`));
    expect(html).toContain("Add to favourites");
    expect(html).not.toContain("<style");
  });
});

describe("existing primitives: what is new is opt-in", () => {
  it("a page header is as tall as before unless asked to be compact", () => {
    const before = renderToStaticMarkup(<PageHeader title="Cellar" />);
    expect(before).toContain("pt-8");
    expect(renderToStaticMarkup(<PageHeader title="Cellar" compact />)).toContain("pt-5");
  });

  it("the default button is unchanged; tonal and icon are new variants", () => {
    const plain = buttonStyles();
    expect(plain).toContain("bg-accent ");
    expect(plain).toContain("h-12");
    expect(plain).not.toContain("size-11");
    const icon = buttonStyles({ variant: "tonal", size: "icon" });
    expect(icon).toContain("size-11");
    expect(icon).toContain("bg-accent/10");
  });

  it("a skeleton preset is announced once, by name", () => {
    const html = renderToStaticMarkup(<WineGridSkeleton label="Loading your cellar" count={2} />);
    expect(html).toMatch(/^<div role="status" aria-label="Loading your cellar"/);
  });
});
