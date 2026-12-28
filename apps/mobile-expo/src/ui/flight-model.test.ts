import { describe, expect, it } from "vitest";
import {
  CAP_MS,
  cardWay,
  createFlights,
  CROSS_OVER,
  PARK_MS,
  pictureWay,
  WAIT_MS,
  type Range,
  type Rect,
  type Timers,
} from "./flight-model";

/** Timers that run only when told to, by the clock. */
function clock() {
  let now = 0;
  let id = 0;
  const due = new Map<number, { at: number; run: () => void }>();
  const timers: Timers = {
    set(run, ms) {
      due.set(++id, { at: now + ms, run });
      return id;
    },
    clear(handle) {
      due.delete(handle as number);
    },
  };
  const pass = (ms: number) => {
    const until = now + ms;
    for (;;) {
      const next = [...due.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > until) break;
      due.delete(next[0]);
      now = next[1].at;
      next[1].run();
    }
    now = until;
  };
  return { timers, pass, pending: () => due.size };
}

const card: Rect = { x: 20, y: 400, width: 160, height: 200 };
const stage: Rect = { x: 99, y: 120, width: 192, height: 280 };
const place: Rect = { x: 100, y: 118, width: 192, height: 280 };

function setUp() {
  const time = clock();
  const flights = createFlights<string>(time.timers);
  const unmount = flights.mount("card-1");
  return { time, flights, unmount };
}

/** What an Animated interpolation gives for `p`, as React Native computes it. */
function at(range: Range, p: number): number {
  const { inputRange: i, outputRange: o, extrapolate } = range;
  const clamp = extrapolate === "clamp";
  if (p <= i[0]!) return clamp ? o[0]! : o[0]! + ((p - i[0]!) / (i[1]! - i[0]!)) * (o[1]! - o[0]!);
  const last = i.length - 1;
  if (p >= i[last]!)
    return clamp
      ? o[last]!
      : o[last]! + ((p - i[last]!) / (i[last]! - i[last - 1]!)) * (o[last]! - o[last - 1]!);
  for (let k = 1; k < i.length; k++)
    if (p <= i[k]!)
      return o[k - 1]! + ((p - i[k - 1]!) / (i[k]! - i[k - 1]!)) * (o[k]! - o[k - 1]!);
  return o[last]!;
}

describe("a picture's flight from its card to its page", () => {
  it("lifts off where the card is, hiding the card's own picture, and waits for its page", () => {
    const { flights } = setUp();
    flights.launch("v1", "card-1", card, "faces");
    expect(flights.get()).toMatchObject({
      phase: "waiting",
      stops: [card],
      legs: 0,
      direction: "in",
    });
    expect(flights.hidesCard("card-1")).toBe(true);
    expect(flights.hidesCard("card-2")).toBe(false);
    // the page hides its picture until the flight is there
    expect(flights.hidesPicture("v1")).toBe(true);
    expect(flights.hidesPicture("v2")).toBe(false);
  });

  it("flies to the page's picture once it shows, then fades over it, and is gone", () => {
    const { flights } = setUp();
    const id = flights.launch("v1", "card-1", card, "faces")!;
    expect(flights.arrive("v1", stage, "picture")).toBe(true);
    expect(flights.get()).toMatchObject({ phase: "flying", stops: [card, stage], legs: 1 });
    flights.done(id, 1);
    expect(flights.get()?.phase).toBe("fading");
    // the page's own picture shows beneath it now, and the card's again on the page left behind
    expect(flights.hidesPicture("v1")).toBe(false);
    expect(flights.hidesCard("card-1")).toBe(false);
    flights.gone(id);
    expect(flights.get()).toBeNull();
  });

  it("gives up where it is when the page never shows its picture in time", () => {
    const { flights, time } = setUp();
    flights.launch("v1", "card-1", card, "faces");
    time.pass(WAIT_MS - 1);
    expect(flights.get()?.phase).toBe("waiting");
    time.pass(1);
    expect(flights.get()?.phase).toBe("fading");
    expect(flights.hidesPicture("v1")).toBe(false);
    // a picture that shows after that is the page's own: nothing flies to it
    expect(flights.arrive("v1", stage, "picture")).toBe(false);
  });

  it("waits on the place a loading page keeps for it, then goes on to the picture once it is there", () => {
    const { flights, time } = setUp();
    const id = flights.launch("v1", "card-1", card, "faces")!;
    flights.arrive("v1", place, "place");
    flights.done(id, 1);
    expect(flights.get()?.phase).toBe("parked");
    expect(flights.hidesPicture("v1")).toBe(true);
    time.pass(PARK_MS - 10);
    expect(flights.arrive("v1", stage, "picture")).toBe(true);
    expect(flights.get()).toMatchObject({ phase: "flying", stops: [card, place, stage], legs: 2 });
    // the first leg's end is no longer news
    flights.done(id, 1);
    expect(flights.get()?.phase).toBe("flying");
    flights.done(id, 2);
    expect(flights.get()?.phase).toBe("fading");
  });

  it("goes straight on when the picture shows while it is still on its way to the place", () => {
    const { flights } = setUp();
    const id = flights.launch("v1", "card-1", card, "faces")!;
    flights.arrive("v1", place, "place");
    expect(flights.arrive("v1", stage, "picture")).toBe(true);
    flights.done(id, 1);
    expect(flights.get()).toMatchObject({ phase: "flying", stops: [card, place, stage], legs: 2 });
  });

  it("fades on the place when the page is still loading after PARK_MS", () => {
    const { flights, time } = setUp();
    const id = flights.launch("v1", "card-1", card, "faces")!;
    flights.arrive("v1", place, "place");
    flights.done(id, 1);
    time.pass(PARK_MS);
    expect(flights.get()?.phase).toBe("fading");
  });

  it("takes no notice of another page, another place, a page laid out again, or a view not laid out", () => {
    const { flights } = setUp();
    const id = flights.launch("v1", "card-1", card, "faces")!;
    expect(flights.arrive("v2", stage, "picture")).toBe(false);
    expect(flights.arrive("v1", { x: 0, y: 0, width: 0, height: 0 }, "picture")).toBe(false);
    flights.arrive("v1", stage, "picture");
    expect(flights.arrive("v1", place, "picture")).toBe(false);
    expect(flights.get()?.stops).toEqual([card, stage]);
    flights.done(id + 1, 1);
    flights.done(id, 2);
    expect(flights.get()?.phase).toBe("flying");
  });

  it("starts nothing from a card that is not laid out", () => {
    const { flights } = setUp();
    expect(flights.launch("v1", "card-1", { x: 0, y: 0, width: 0, height: 0 }, "faces")).toBeNull();
    expect(flights.get()).toBeNull();
  });
});

describe("nothing stays behind", () => {
  it("is gone at once when the page is left while the picture is on its way, and hides nothing", () => {
    for (const phase of ["waiting", "flying", "parked"] as const) {
      const { flights } = setUp();
      const id = flights.launch("v1", "card-1", card, "faces")!;
      if (phase !== "waiting") flights.arrive("v1", place, "place");
      if (phase === "parked") flights.done(id, 1);
      expect(flights.get()?.phase).toBe(phase);
      flights.leave("v1");
      expect(flights.get()).toBeNull();
      expect(flights.hidesCard("card-1")).toBe(false);
      expect(flights.hidesPicture("v1")).toBe(false);
    }
  });

  it("fades at once where it is when the page could not be loaded, instead of hovering over its message", () => {
    for (const phase of ["waiting", "flying", "parked"] as const) {
      const { flights, time } = setUp();
      const id = flights.launch("v1", "card-1", card, "faces")!;
      if (phase !== "waiting") flights.arrive("v1", place, "place");
      if (phase === "parked") flights.done(id, 1);
      flights.giveUp("v2"); // another page's failure is not this flight's
      expect(flights.get()?.phase).toBe(phase);
      flights.giveUp("v1");
      expect(flights.get()?.phase).toBe("fading");
      expect(flights.hidesCard("card-1")).toBe(false);
      expect(flights.hidesPicture("v1")).toBe(false);
      flights.gone(id);
      expect(flights.get()).toBeNull();
      expect(time.pending()).toBe(0);
    }
  });

  it("is replaced by the next card's flight, with no timer of the first left to touch it", () => {
    const { flights, time } = setUp();
    flights.mount("card-2");
    flights.launch("v1", "card-1", card, "first");
    time.pass(WAIT_MS - 100);
    const second = flights.launch("v2", "card-2", card, "second")!;
    time.pass(150);
    expect(flights.get()).toMatchObject({ id: second, phase: "waiting", faces: "second" });
    expect(flights.hidesCard("card-1")).toBe(false);
  });

  it("never lasts longer than CAP_MS, whatever the page does", () => {
    const { flights, time } = setUp();
    const id = flights.launch("v1", "card-1", card, "faces")!;
    flights.arrive("v1", place, "place");
    // the animation's end never comes (the app went to the background, say)
    time.pass(CAP_MS);
    expect(flights.get()).toBeNull();
    flights.done(id, 1);
    flights.gone(id);
    expect(flights.get()).toBeNull();
    expect(time.pending()).toBe(0);
  });

  it("leaves no timer running once it is over", () => {
    const { flights, time } = setUp();
    const id = flights.launch("v1", "card-1", card, "faces")!;
    flights.arrive("v1", stage, "picture");
    flights.done(id, 1);
    flights.gone(id);
    expect(time.pending()).toBe(0);
  });
});

describe("back home to the card, by the page's back button", () => {
  function landed() {
    const set = setUp();
    const id = set.flights.launch("v1", "card-1", card, "faces")!;
    set.flights.arrive("v1", stage, "picture");
    set.flights.done(id, 1);
    set.flights.gone(id);
    return set;
  }

  it("flies from the page's picture to where its card was, hiding both until it is there", () => {
    const { flights } = landed();
    expect(flights.back("v1", stage)).toBe(true);
    const flight = flights.get()!;
    expect(flight).toMatchObject({
      direction: "out",
      phase: "flying",
      stops: [card, stage],
      legs: 1,
    });
    expect(flights.hidesCard("card-1")).toBe(true);
    expect(flights.hidesPicture("v1")).toBe(true);
    // leaving the page does not stop it: it is on its way to the card
    flights.leave("v1");
    expect(flights.get()).not.toBeNull();
    flights.done(flight.id, 1);
    expect(flights.get()).toBeNull();
    expect(flights.hidesCard("card-1")).toBe(false);
  });

  it("does not fly when the card is no longer there, or the page was not opened from a card", () => {
    const { flights, unmount } = landed();
    expect(flights.back("v2", stage)).toBe(false);
    unmount();
    expect(flights.back("v1", stage)).toBe(false);
  });

  it("does not fly while the picture is still on its way in", () => {
    const { flights } = setUp();
    flights.launch("v1", "card-1", card, "faces");
    flights.arrive("v1", stage, "picture");
    expect(flights.back("v1", stage)).toBe(false);
    expect(flights.get()?.direction).toBe("in");
  });

  it("forgets the way back once the page is left, so a page opened later some other way never flies to the old card", () => {
    const { flights } = landed();
    // left by a swipe (no flight), or covered by another page
    flights.leave("v1");
    // the same wine opened again from History, a scan or the 3D cellar: no card, so its back button does not fly
    expect(flights.back("v1", stage)).toBe(false);
    expect(flights.get()).toBeNull();
  });

  it("flies home once: the next time back needs a card that opened the page again", () => {
    const { flights } = landed();
    expect(flights.back("v1", stage)).toBe(true);
    flights.done(flights.get()!.id, 1);
    expect(flights.back("v1", stage)).toBe(false);
  });
});

describe("the way, in numbers", () => {
  it("brings the page's picture from the card's place and size to its own, at one scale", () => {
    const way = pictureWay([card, stage]);
    // at the card: its centre on the card's, as tall as the card
    expect(at(way.x, 0)).toBeCloseTo(card.x + card.width / 2 - (stage.x + stage.width / 2), 6);
    expect(at(way.y, 0)).toBeCloseTo(card.y + card.height / 2 - (stage.y + stage.height / 2), 6);
    expect(at(way.scale, 0)).toBeCloseTo(card.height / stage.height, 6);
    // in place at the end
    expect([at(way.x, 1), at(way.y, 1), at(way.scale, 1)]).toEqual([0, 0, 1]);
    // the spring's overshoot goes on a hair past it, and is not cut off
    expect(at(way.y, 1.05)).not.toBe(0);
  });

  it("goes on from a place to the picture without a jump", () => {
    const way = pictureWay([card, place, stage]);
    expect(at(way.x, 1)).toBeCloseTo(place.x - stage.x, 6);
    expect(at(way.y, 1)).toBeCloseTo(place.y - stage.y, 6);
    expect([at(way.x, 2), at(way.y, 2), at(way.scale, 2)]).toEqual([0, 0, 1]);
  });

  it("crosses the two pictures over in the first part of the way, as the web's 260 of 420 ms", () => {
    const picture = pictureWay([card, stage]);
    const leaving = cardWay(card, stage);
    expect(CROSS_OVER).toBeCloseTo(260 / 420, 6);
    expect([at(picture.opacity, 0), at(leaving.opacity, 0)]).toEqual([0, 1]);
    expect([at(picture.opacity, CROSS_OVER), at(leaving.opacity, CROSS_OVER)]).toEqual([1, 0]);
    expect([at(picture.opacity, 2), at(leaving.opacity, -1)]).toEqual([1, 1]);
  });

  it("takes the card's picture towards the page's place and size, from its own", () => {
    const way = cardWay(card, stage);
    expect([at(way.x, 0), at(way.y, 0), at(way.scale, 0)]).toEqual([0, 0, 1]);
    expect(at(way.scale, 1)).toBeCloseTo(stage.height / card.height, 6);
    expect(at(way.x, 1)).toBeCloseTo(stage.x + stage.width / 2 - (card.x + card.width / 2), 6);
  });
});
