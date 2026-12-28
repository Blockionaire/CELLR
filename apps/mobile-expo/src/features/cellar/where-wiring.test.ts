import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * "Where is it?", moving from the wine's page and several bottles at once, as the screens are wired (they are not drawn
 * in these tests). The rules: wine-places.test.ts, take-many.test.ts, places/move-many.test.ts.
 */
const read = (...path: string[]) =>
  readFileSync(join(__dirname, "..", "..", ...path), "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\s+/g, " ");
const wine = read("features", "cellar", "wine-screen.tsx");
const where = read("features", "cellar", "where-screen.tsx");
const many = read("features", "cellar", "many-bottles.tsx");
const cellar = read("features", "cellar", "cellar-screen.tsx");
const basics = read("features", "cellar", "wine-basics.tsx");
const view3d = read("features", "places", "rack3d", "rack-3d-view.tsx");
const move = read("features", "places", "move-screen.tsx");
const moveMany = read("features", "places", "move-many-screen.tsx");

describe("where is it?", () => {
  it("opens from the glance tile, from a bottle's own row, and from a page that is only in the saved copy", () => {
    expect(wine).toContain('to: facts.placeDetail ? "where" : "bottles"');
    expect(wine).toContain("onPress={() => showWhere(bottle.id)}");
    for (const page of [wine, basics]) expect(page).toContain('pathname: "/where/[vintageId]"');
    expect(read("app", "_layout.tsx")).toContain('name="where/[vintageId]"');
  });

  it("opens as racks, or in 3D when the places were last looked at that way; never in 3D with VoiceOver", () => {
    expect(cellar).toContain('if (next === "racks" || next === "3d") looked(next);');
    expect(where).toContain("useState<PlaceLook>(lastLook)");
    expect(where).toContain('const look = screenReader ? "racks" : chosen;');
    // graphics that do not start: the racks, said, and not tried again on the next wine
    expect(where).toMatch(/onFailed=\{\(\) => \{ choose\("racks"\); setFailed3d\(true\); \}\}/);
  });

  it("lights the same bottles in both, and keeps the rings while another is taken out in 3D", () => {
    expect(where).toContain('({ kind: "bottles", ids: lit })');
    expect(where).toContain("highlight={highlight}");
    expect(where).toContain("lit={lit} loading=");
    expect(view3d).toContain("live.current.lit ? [...live.current.lit] : last ? [last] : []");
  });

  it("only reads: its one change is the move screen, off without a connection", () => {
    expect(where).not.toMatch(/moveBottleTo|usePlaceWrite|writes\./);
    expect(where).toMatch(
      /<Button needsConnection accessibilityHint=\{text\} kind="quiet" label=\{t\("vintage\.move"\)\}/,
    );
  });
});

describe("moving from the wine's page", () => {
  it("goes to the Places' own move screen: at once for the only bottle, else after choosing which", () => {
    expect(wine).toContain("detail.bottles.length > 1 ? pickSeveral() : many.move(detail.bottles)");
    expect(many).toContain('pathname: "/places/move"');
    expect(move).toContain("if (ids.length > 1) return <MoveMany");
    for (const screen of [move, moveMany]) expect(screen).toContain("<PlacePicker");
  });

  it("is told on the wine's page, with Undo, also when the person went back before the last one", () => {
    expect(moveMany).toMatch(
      /write\.run\(async \(\) => \{ const run = await moveEach\(.*?movedNotes\.add\(vintageId, \{ steps: run\.moved, place \}\);/,
    );
    expect(many).toContain(
      "if (focused) return movedNotes.hear(vintageId, (notes) => tellMoved(notes));",
    );
    // Undo reads the places first
    expect(many).toContain("planBack(await fetchRacks(api), steps)");
  });
});

describe("several at once", () => {
  it("ticks whole rows, and the bar does it to the ticked ones only", () => {
    expect(many).toContain('accessibilityRole="checkbox"');
    expect(many).toContain("accessibilityState={{ checked: ticked }}");
    expect(many).toContain("const chosen = bottles.filter((b) => ticked.has(b.id));");
    expect(many.match(/disabled=\{count === 0 \|\| held\}/g)).toHaveLength(2);
    expect(wine).toContain("{many.selecting ? ( many.bar ) : (");
  });

  it("fetches the cellar once for all of them, and holds the sheet while they are on their way", () => {
    expect(many).toContain("writes.takeOut(bottle, now.reason, uncertain, true)");
    expect(many).toContain("locked={busy}");
  });
});
