import type { PlacedBottle, RackUnit } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { createLandings } from "../../api/landings";
import { MOST_MOVING, NO_CHANGE, QUIET, rackChange, RackMotion } from "./arrivals";

const bottle = (bottleId: string, row: number | null, col: number | null): PlacedBottle => ({
  bottleId,
  vintageId: `v-${bottleId}`,
  producer: "Producer",
  wineName: "Wine",
  type: "red",
  year: 2019,
  region: null,
  countryCode: null,
  row,
  col,
  image: null,
});

const unit = (bottles: PlacedBottle[], id = "rack"): RackUnit =>
  ({ id, label: "Rack", rows: 3, cols: 3, bottles }) as unknown as RackUnit;

describe("what changed in a place", () => {
  it("is nothing for the same reading, a reading of the same bottles, or another place", () => {
    const a = unit([bottle("1", 1, 1)]);
    expect(rackChange(a, a)).toBe(NO_CHANGE);
    expect(rackChange(a, unit([bottle("1", 1, 1)]))).toBe(NO_CHANGE);
    expect(rackChange(a, unit([bottle("2", 2, 2)], "other"))).toBe(NO_CHANGE);
  });

  it("is a bottle settling where it came into the place", () => {
    const change = rackChange(
      unit([bottle("1", 1, 1)]),
      unit([bottle("1", 1, 1), bottle("2", 2, 3)]),
    );
    expect([...change.arrived]).toEqual(["2:3"]);
    expect(change.left.size).toBe(0);
  });

  it("is a bottle lifting away from the spot it left the place from", () => {
    const change = rackChange(
      unit([bottle("1", 1, 1), bottle("2", 3, 2)]),
      unit([bottle("1", 1, 1)]),
    );
    expect([...change.left]).toEqual([["3:2", "red"]]);
    expect(change.arrived.size).toBe(0);
  });

  it("is nothing for a bottle that only moved within the place (a drag shows that itself)", () => {
    expect(rackChange(unit([bottle("1", 1, 1)]), unit([bottle("1", 2, 2)]))).toBe(NO_CHANGE);
  });

  it("lets nothing lift away from a spot another bottle took at once", () => {
    const change = rackChange(unit([bottle("1", 1, 1)]), unit([bottle("2", 1, 1)]));
    expect([...change.arrived]).toEqual(["1:1"]);
    expect(change.left.size).toBe(0);
  });

  it("ignores bottles without a spot", () => {
    expect(rackChange(unit([]), unit([bottle("1", null, null)]))).toBe(NO_CHANGE);
  });
});

describe("a map's motion, reading by reading", () => {
  const on = { shown: true, dropped: () => false };

  it("moves a spot once for its change, and never again for a later one into it", () => {
    // placed by a tap at 2:3, dragged on to 1:1, then a bottle dragged back into 2:3, then one moved there by the list
    const motion = new RackMotion(unit([bottle("a", 3, 3)]));
    const placed = motion.read(unit([bottle("a", 3, 3), bottle("b", 2, 3)]), on);
    expect([...placed.what.arrived]).toEqual(["2:3"]);
    expect(placed.tick).toBe(true);
    // every later reading replaces the marks: the map holds QUIET, so 2:3 is marked no more
    expect(motion.read(unit([bottle("a", 3, 3), bottle("b", 1, 1)]), on)).toBe(QUIET);
    expect(motion.read(unit([bottle("a", 2, 3), bottle("b", 1, 1)]), on)).toBe(QUIET);
    expect(motion.read(unit([bottle("a", 3, 3), bottle("b", 2, 3)]), on)).toBe(QUIET);
  });

  it("leaves a bottle a drag let go to the drag, however soon its glide ended (Reduce Motion)", () => {
    const dropped = new Set(["b"]);
    const motion = new RackMotion(unit([bottle("a", 1, 1)]));
    const read = motion.read(unit([bottle("a", 1, 1), bottle("b", 2, 2)]), {
      shown: true,
      dropped: (id) => dropped.delete(id),
    });
    expect(read).toBe(QUIET); // no settle, and no second tick
    expect(dropped.size).toBe(0); // asked once
  });

  it("moves and ticks for nothing while the map is not on screen, and does not catch up later", () => {
    const motion = new RackMotion(unit([]));
    expect(motion.read(unit([bottle("b", 2, 2)]), { ...on, shown: false })).toBe(QUIET);
    expect(motion.read(unit([bottle("b", 2, 2)]), on)).toBe(QUIET);
  });

  it("only ticks when a whole batch comes in at once", () => {
    const many = Array.from({ length: MOST_MOVING + 1 }, (_, i) =>
      bottle(`n${i}`, 1 + Math.floor(i / 5), 1 + (i % 5)),
    );
    const motion = new RackMotion(unit([]));
    const read = motion.read(unit(many), on);
    expect(read.what).toBe(NO_CHANGE);
    expect(read.tick).toBe(true);
  });

  it("marks each change with a turn of its own", () => {
    const motion = new RackMotion(unit([]));
    const first = motion.read(unit([bottle("a", 1, 1)]), on);
    const second = motion.read(unit([bottle("a", 1, 1), bottle("b", 2, 2)]), on);
    expect(second.turn).toBeGreaterThan(first.turn);
    expect(first.turn).toBeGreaterThan(0);
  });
});

describe("the marks a map shows", () => {
  const on = { shown: true, dropped: () => false };

  it("are the last moving reading's, until a quiet reading or forget, and each change is told", () => {
    const motion = new RackMotion(unit([]));
    let told = 0;
    const stop = motion.subscribe(() => (told += 1));
    motion.read(unit([bottle("a", 1, 1)]), on);
    expect([...motion.current().what.arrived]).toEqual(["1:1"]);
    expect(told).toBe(1);
    motion.read(unit([bottle("a", 2, 2)]), on); // a drag within the place
    expect(motion.current()).toBe(QUIET);
    expect(told).toBe(2);
    motion.read(unit([bottle("a", 2, 2)]), on); // quiet stays quiet: nobody is told
    expect(told).toBe(2);
    motion.read(unit([bottle("a", 2, 2), bottle("b", 3, 3)]), on);
    motion.forget();
    expect(motion.current()).toBe(QUIET);
    expect(told).toBe(4);
    stop();
  });
});

describe("a bottle this phone just put in the place", () => {
  const off = { shown: false, dropped: () => false };

  it("settles in when the map is next shown, once, though the map was away when it came", () => {
    const landed = createLandings(() => 0);
    const motion = new RackMotion(unit([bottle("a", 1, 1)]));
    const take = (ids: string[]) => landed.take(ids);
    landed.note(["b"]);
    // it came while another screen was on top: nothing moves there
    expect(motion.read(unit([bottle("a", 1, 1), bottle("b", 2, 2)]), off)).toBe(QUIET);
    // shown again: it settles in now
    const shown = { shown: true, dropped: () => false, landed: take };
    expect([
      ...motion.read(unit([bottle("a", 1, 1), bottle("b", 2, 2)]), shown).what.arrived,
    ]).toEqual(["2:2"]);
    // and never again
    expect(motion.read(unit([bottle("a", 1, 1), bottle("b", 2, 2)]), shown)).toBe(QUIET);
  });

  it("let go by a drag is the drag's to show, though the drag's own move noted it", () => {
    const landed = createLandings(() => 0);
    const motion = new RackMotion(unit([]));
    landed.note(["d"]);
    // asking the drag ends its claim (drag.tsx, landed): it is asked once per reading, not once per question
    const claims = new Set(["d"]);
    const read = motion.read(unit([bottle("d", 1, 1)]), {
      shown: true,
      dropped: (id) => claims.delete(id),
      landed: (ids) => landed.take(ids),
    });
    expect(read).toBe(QUIET);
  });
});
