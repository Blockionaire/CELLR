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
      /write\.run\(async \(\) => \{ const run = await moveEach\(.*?movedNotes\.add\(scope\.key, vintageId, \{ steps: run\.moved, place \}\);/,
    );
    expect(many).toContain(
      "if (focused) return movedNotes.hear(scope, vintageId, (notes) => tellMoved(notes));",
    );
    // Undo reads the places first
    expect(many).toContain("planBack(await fetchRacks(api), steps)");
  });
});

describe("the review's points", () => {
  it("opens the move screen, a place or a wine once per visit from 'Where is it?', from every part of it", () => {
    expect(where.match(/useOpenOnce\(\)/g)).toHaveLength(1);
    // no way out of the screen but these three, each through that one
    const ways = where.slice(
      where.indexOf("const to: Ways"),
      where.indexOf("const screenReader = "),
    );
    expect(ways.match(/openOnce\(\(\) =>/g)).toHaveLength(3);
    expect(where.match(/router\.(push|back)\(/g)).toHaveLength(
      ways.match(/router\.(push|back)\(/g)!.length,
    );
    expect(where).toContain("onHold={(bottle) => to.move(bottle.bottleId)}");
    expect(where).toContain("onMove={(bottle) => to.move(bottle.bottleId)}");
    expect(where).toContain("onPress={() => onMove(bottle.bottleId)}");
  });

  it("has Move off, and runs one Undo, while moved bottles are on their way back", () => {
    expect(many).toContain("const off = held || movingBack;");
    expect(many).toContain("if (goingBack.current) return;");
    expect(many).toMatch(/finally \{ goingBack\.current = false; setMovingBack\(false\); \}/);
    expect(wine).toContain(
      'disabled={puttingBack || many.movingBack} icon="arrow.up.and.down.and.arrow.left.and.right"',
    );
    expect(wine).toMatch(
      /disabled=\{puttingBack \|\| many\.movingBack\} kind="quiet" label=\{tBulk\("select"\)\}/,
    );
  });

  it("names the size in the rows to tick and on both move screens", () => {
    expect(wine).toContain("size={many.sizeOf(bottle)}");
    expect(many).toContain(": text, size, price]"); // read out as well
    expect(moveMany).toContain("{sizes ? <Text>{sizes}</Text> : null}");
    expect(move).toContain("{size ? <Text>{size}</Text> : null}");
  });

  it("keeps a take-out that may have gone through when its sheet is closed, and goes on with it first", () => {
    expect(many).toMatch(
      /const still = heldTaking\(now\.these, now\.run\); setUnsure\(still && \{ \.\.\.now, \.\.\.still \}\);/,
    );
    expect(many).toContain("if (unsure) return setTaking(unsure);");
    expect(many).toContain('tMany("held", { where: whereText(text, waits) })');
  });

  it("says that the chosen ones wait for that one, and leaves them chosen when it is settled", () => {
    expect(many).toContain('waiting > 0 ? <Text>{tMany("first", { count: waiting })}</Text>');
    expect(many).toContain("if (notAskedYet(chosen, now.these).length === 0) setSelecting(false);");
    // closing the sheet and its Undo both end the choosing that way
    expect(many.match(/doneChoosing\(now\);/g)).toHaveLength(2);
  });

  it("counts a late answer as moved when the places say so, before the next tap can move that bottle again", () => {
    expect(moveMany).toMatch(
      /if \(open && view && arrived\(view, open\.step\)\) \{.*?setMoved\(\(all\) => new Set\(\[\.\.\.all, step\.bottleId\]\)\);/,
    );
    expect(moveMany).toMatch(/if \(late\) movedNotes\.add\(scopeKey, late\.vintageId,/);
  });
});

describe("several at once", () => {
  it("ticks whole rows, and the bar does it to the ticked ones only", () => {
    expect(many).toContain('accessibilityRole="checkbox"');
    expect(many).toContain("accessibilityState={{ checked: ticked }}");
    expect(many).toContain("const chosen = bottles.filter((b) => ticked.has(b.id));");
    expect(many.match(/disabled=\{count === 0 \|\| off\}/g)).toHaveLength(2);
    expect(wine).toContain("{many.selecting ? ( many.bar ) : (");
  });

  it("fetches the cellar once for all of them, and holds the sheet while they are on their way", () => {
    expect(many).toContain("writes.takeOut(bottle, now.reason, uncertain, true)");
    expect(many).toContain("locked={busy}");
  });
});
