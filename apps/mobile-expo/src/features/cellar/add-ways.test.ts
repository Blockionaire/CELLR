import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createTranslator } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { catalog } from "../../i18n/catalog";
import { LOCALES } from "../../i18n/locale";
import { MIN_TOUCH } from "../../ui/tokens";
import { ADD_ROOM, ADD_TOP, ADD_WAYS, besideFrom, STRIP, stripFrom } from "./add-ways";

const src = (...path: string[]) => join(__dirname, "..", "..", ...path);
const read = (...path: string[]) => readFileSync(src(...path), "utf8").replace(/\r\n/g, "\n");

describe("the ways to add from the Cellar", () => {
  it("are the scanner, by hand, several in a row and the import, each a page the app has", () => {
    expect(ADD_WAYS.map((way) => way.to)).toEqual(["/scan", "/add", "/scan-batch", "/import"]);
    for (const { to } of ADD_WAYS) expect(existsSync(src("app", `${to}.tsx`)), to).toBe(true);
  });

  it.each(LOCALES)("%s: have words", (locale) => {
    const t = createTranslator({ locale, messages: catalog[locale] }) as (key: string) => string;
    for (const key of ["racks.addBottle", ...ADD_WAYS.flatMap((way) => [way.title, way.body])])
      expect(t(key), key).not.toBe(key);
  });
});

describe("the search beside the plus", () => {
  it("makes room from the moment its field would come under the plus, not before", () => {
    const rest = 230;
    // the field's top stands ADD_TOP into the bar, which is `rest` from the top of the page
    const fieldTop = (scrolled: number) => rest - scrolled + ADD_TOP;
    const plusFoot = ADD_TOP + MIN_TOUCH;
    expect(fieldTop(besideFrom(rest))).toBeGreaterThanOrEqual(plusFoot);
    expect(fieldTop(besideFrom(rest))).toBeLessThan(plusFoot + 2 * ADD_TOP);
    expect(ADD_ROOM).toBeGreaterThan(MIN_TOUCH);
    expect(besideFrom(20)).toBe(0);
  });
});

describe("the strip behind the plus", () => {
  it("is there before anything under the title comes under the plus", () => {
    const title = 92;
    const plusFoot = ADD_TOP + MIN_TOUCH;
    // what follows the title begins at its foot
    expect(title - stripFrom(title)).toBeGreaterThanOrEqual(plusFoot);
    expect(STRIP).toBeGreaterThanOrEqual(plusFoot);
    expect(stripFrom(40)).toBe(0);
  });

  it("gives way to the search exactly as that comes up: no gap to tap between the two", () => {
    const rest = 230;
    for (const scrolled of [rest - STRIP, rest - 30, rest - 1, rest]) {
      const stripFoot = STRIP - Math.max(0, scrolled - (rest - STRIP));
      expect(rest - scrolled).toBe(stripFoot);
    }
  });
});

/** Read from the source: a screen cannot be drawn in these tests. */
describe("the plus on screen", () => {
  const screen = read("features", "cellar", "cellar-screen.tsx");
  const add = read("features", "cellar", "add-wines.tsx");

  it("stands over every view of a cellar with wines: the list and grid, the racks and 3D", () => {
    for (const view of ["<Animated.FlatList", "<CellarRacksPage", "<Cellar3DPage"])
      expect(screen, view).toMatch(new RegExp(`<UnderPlus [^>]*>\\s+${view}\\b`));
    expect(screen.match(/<UnderPlus /g)).toHaveLength(3);
    // the search takes the strip's place, where there is one
    expect(screen).toMatch(/<UnderPlus \{\.\.\.under\} search=\{rest\}>\s+<Animated\.FlatList/);
  });

  it("has one sheet around all views, which stays when the page under it becomes another one", () => {
    expect(screen.match(/<WithAdd /g)).toHaveLength(1);
    expect(screen).toMatch(/<WithAdd key=\{context\.scope\}>\s+\{\(openAdd\) => <CellarList/);
    expect(add.match(/<Sheet\b/g)).toHaveLength(1);
  });

  it("knows how far every page is scrolled, and starts at the top on another one", () => {
    for (const page of ["cellar-racks.tsx", "cellar-3d.tsx"])
      expect(read("features", "cellar", page), page).toMatch(
        /<Animated\.ScrollView[\s\S]{0,300}?onScroll=\{onScroll\}/,
      );
    expect(screen).toContain("useLayoutEffect(() => scrolled.setValue(0), [page, scrolled]);");
    // the card of a bottle taken out in 3D does not end up under the strip
    expect(read("features", "cellar", "cellar-3d.tsx")).toContain("w.offset + STRIP");
  });

  it("is the only one: the 3D page has no button of its own to add with", () => {
    const page = read("features", "cellar", "cellar-3d.tsx");
    expect(page).not.toContain('"/add"');
    expect(page).not.toContain('t("racks.addBottle")');
  });

  it("needs a connection, and so does each way in its sheet", () => {
    expect(add).toContain("useOffReason(true)");
    expect(add).toContain("disabled={off}");
    expect(add).toMatch(/<ListRow\s+needsConnection/);
  });

  it("opens the page once the sheet has gone: iOS shows no scanner over a sheet on its way down", () => {
    expect(add.match(/router\.push/g)).toHaveLength(1);
    expect(add).toMatch(/const gone = \(\) => \{[^}]*router\.push\(next\);/);
    expect(add).toContain("onGone={gone}");
    expect(read("ui", "sheet.tsx")).toContain("onDismiss={onGone}");
  });
});
