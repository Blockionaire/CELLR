import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The empty spot that is tapped, as the screens are wired (they are not drawn in these tests): both ways in open the
 * one sheet, and nothing is offered where nothing can be done. The rules themselves are fill-spot.test.ts, and what a
 * tap does is fill-spot-flow.test.ts.
 */
const read = (...path: string[]) =>
  readFileSync(join(__dirname, "..", ...path), "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\s+/g, " ");
const sheet = read("places", "fill-spot-sheet.tsx");
const plan = read("places", "floor-plan.tsx");
const racks = read("cellar", "cellar-racks.tsx");
const place = read("places", "place-screen.tsx");
const add = read("add", "add-screen.tsx");

describe("the ways in", () => {
  it("are the empty spots of the racks view, and of a place's own map and list", () => {
    expect(racks).toContain("onFree={fill ? (cell) => fill(unit.id, cell) : undefined}");
    expect(racks).toContain("onFree={onFree}");
    expect(place).toContain("canTap={(cell) => cell.bottle !== null || fill !== undefined}");
    expect(place).toContain("onFree={fill ? tapFree : undefined}");
    for (const page of [racks, place]) expect(page).toContain("{sheet}");
  });

  it("are press areas only where a spot is big enough, and never under VoiceOver's one button", () => {
    expect(plan).toContain("const whole = screenReader || layout.size < TAP_CELL;");
    expect(plan).toMatch(/\{whole \? null : shelves\.map\(.*?\) : onFree \? \( <FreeSpot/);
    expect(plan).toContain(
      '!whole && onFree && unit.free > 0 ? ` ${t("mobile.places.fill.tapHint")}`',
    );
  });

  it("wait for a drag that is still being saved", () => {
    expect(place).toMatch(
      /const tapFree = .*?if \(drag\.dragging\(\)\) return;.*?if \(write\.busy\)/,
    );
  });
});

describe("the sheet", () => {
  it("offers nothing for a spot that is taken or gone, or without a connection", () => {
    expect(sheet).toContain("sheetShows(now, { offline: off !== null, tried })");
    const [before, offered] = sheet.split('if (shows.kind === "choose") {');
    expect(before).not.toContain("<Row");
    expect(before).not.toContain("<Button");
    expect(offered).toContain("<Row");
  });

  it("stays while a bottle is on its way", () => {
    expect(sheet).toContain("locked={write.busy}");
    expect(sheet).toContain("disabled={write.busy}");
  });

  it("asks the cellar's list and the wines' pages only as far as the sizes need them", () => {
    expect(sheet).toContain("const asksList = sizesToAsk(unplaced, undefined).list;");
    expect(sheet).toContain("enabled: enabled && asksList,");
    expect(sheet).toContain("const ids = sizesToAsk(unplaced, listed).pages;");
  });

  it("opens adding by hand only once it is gone, with the spot", () => {
    expect(sheet).toMatch(/onGone=\{\(\) => \{ if \(!adding\) return;.*?pathname: "\/add"/);
    expect(add).toContain("spot={spotOfAdd(params)}");
    expect(add).toContain("useState(() => startWhere(spot))");
  });
});
