import { describe, expect, it, vi } from "vitest";
import type { TakenFile } from "../../scan/flow";
import {
  createFinder,
  createOnce,
  createWays,
  framePlan,
  heightFor,
  inFront,
  LEFT_MS,
  previewFrame,
  SHOT_MS,
  showsCamera,
  START_MS,
} from "./viewfinder-model";

const FILE: TakenFile = { uri: "file:///cache/Camera/1.jpg", width: 2000, height: 4000 };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function setup(allowed: boolean | (() => Promise<boolean>) = true) {
  const timers: { run: () => void; ms: number; off: boolean }[] = [];
  const camera = {
    allowed: vi.fn((_ask: boolean) =>
      typeof allowed === "boolean" ? Promise.resolve(allowed) : allowed(),
    ),
    discard: vi.fn(async (_file: TakenFile) => undefined),
  };
  const finder = createFinder({
    camera,
    later: (run, ms) => {
      const timer = { run, ms, off: false };
      timers.push(timer);
      return () => {
        timer.off = true;
      };
    },
  });
  /** Lets every timer of this length still wanted run out. */
  const pass = (ms: number) => {
    for (const timer of timers.splice(0)) if (!timer.off && timer.ms === ms) timer.run();
  };
  const live = async () => {
    finder.here(true);
    await finder.open();
    finder.ready(finder.get().attempt);
  };
  return { finder, camera, pass, live };
}

describe("the camera's permission", () => {
  it("is asked for when the viewfinder opens, and not before", async () => {
    const { finder, camera } = setup();
    expect(camera.allowed).not.toHaveBeenCalled();
    finder.here(true); // the app in front: no reason to ask
    expect(camera.allowed).not.toHaveBeenCalled();
    await finder.open();
    expect(camera.allowed).toHaveBeenCalledExactlyOnceWith(true);
    expect(finder.get().phase).toBe("starting");
  });

  it("refused: said so, and coming back from Settings looks again without asking", async () => {
    const { finder, camera } = setup(false);
    await finder.open();
    expect(finder.get().phase).toBe("refused");
    camera.allowed.mockResolvedValue(true);
    finder.here(false);
    finder.here(true);
    await vi.waitFor(() => expect(finder.get().phase).toBe("starting"));
    expect(camera.allowed).toHaveBeenLastCalledWith(false);
  });

  it("an answer after the scanner was left starts nothing", async () => {
    const answer = deferred<boolean>();
    const { finder } = setup(() => answer.promise);
    const opening = finder.open();
    finder.close();
    answer.resolve(true);
    await opening;
    expect(finder.get()).toMatchObject({ phase: "asking", attempt: 0 });
  });
});

describe("the camera", () => {
  it("is live once its view says so; the word of an earlier view counts for nothing", async () => {
    const { finder, pass } = setup();
    await finder.open();
    finder.ready(0);
    expect(finder.get().phase).toBe("starting");
    finder.ready(1);
    expect(finder.get().phase).toBe("live");
    pass(START_MS);
    expect(finder.get().phase).toBe("live");
    finder.broken(0);
    expect(finder.get().phase).toBe("live");
  });

  it("goes when the viewfinder is no longer in front, and the shutter does nothing until the next one is ready", async () => {
    const { finder, live } = setup();
    const take = vi.fn(async () => FILE);
    await live();
    expect(showsCamera(finder.get(), true)).toBe(true);

    finder.here(false);
    expect(showsCamera(finder.get(), false)).toBe(false);
    expect(finder.get()).toMatchObject({ phase: "starting", attempt: 2 });
    expect(await finder.shoot(take)).toBeNull();
    finder.ready(1); // the view that went, still talking
    expect(finder.get().phase).toBe("starting");

    finder.here(true); // back: a new view, which starts
    expect(showsCamera(finder.get(), true)).toBe(true);
    expect(finder.get()).toMatchObject({ phase: "starting", attempt: 2 });
    expect(await finder.shoot(take)).toBeNull();
    expect(take).not.toHaveBeenCalled();

    finder.ready(2);
    expect(await finder.shoot(take)).toEqual(FILE);
  });

  it("is not blamed for being silent while it is away, only once it is back", async () => {
    const { finder, live, pass } = setup();
    await live();
    finder.here(false);
    pass(START_MS);
    expect(finder.get().phase).toBe("starting");
    finder.here(true);
    pass(START_MS);
    expect(finder.get().phase).toBe("failed");
  });

  it("begins again when the scanner is opened again, whatever it was when it was left", async () => {
    const { finder, live } = setup();
    await live();
    finder.close();
    expect(showsCamera(finder.get(), true)).toBe(false);
    await finder.open();
    finder.here(true);
    expect(finder.get()).toMatchObject({ phase: "starting", attempt: 2 });
  });

  it("has failed when it reports a fault or stays silent, and can be tried again", async () => {
    const { finder, pass, live } = setup();
    finder.here(true);
    await finder.open();
    pass(START_MS);
    expect(finder.get().phase).toBe("failed");
    finder.retry();
    await vi.waitFor(() => expect(finder.get()).toMatchObject({ phase: "starting", attempt: 2 }));
    await live();
    finder.broken(finder.get().attempt);
    expect(finder.get().phase).toBe("failed");
  });

  it("has its light only while live, and puts it out when the viewfinder is no longer in front", async () => {
    const { finder, live } = setup();
    finder.toggleLight();
    expect(finder.get().light).toBe(false);
    await live();
    finder.toggleLight();
    expect(finder.get().light).toBe(true);
    finder.here(false);
    expect(finder.get().light).toBe(false);
    finder.toggleLight();
    finder.close();
    expect(finder.get().light).toBe(false);
  });
});

describe("a photo", () => {
  it("is taken one at a time, and only with a live camera", async () => {
    const { finder, live } = setup();
    const take = vi.fn(async () => FILE);
    expect(await finder.shoot(take)).toBeNull();
    await live();
    const first = deferred<TakenFile>();
    const shot = finder.shoot(() => first.promise);
    expect(finder.get().shooting).toBe(true);
    expect(await finder.shoot(take)).toBeNull();
    expect(take).not.toHaveBeenCalled();
    first.resolve(FILE);
    expect(await shot).toEqual(FILE);
    expect(finder.get()).toMatchObject({ shooting: false, phase: "live", attempt: 1 });
    expect(await finder.shoot(take)).toEqual(FILE);
  });

  it("is waited for before the viewfinder is left on purpose", async () => {
    const { finder, live } = setup();
    await live();
    await finder.settled(); // nothing to wait for
    const shot = deferred<TakenFile>();
    void finder.shoot(() => shot.promise);
    let left = false;
    const leaving = finder.settled().then(() => (left = true));
    await Promise.resolve();
    expect(left).toBe(false);
    shot.resolve(FILE);
    await leaving;
    expect(left).toBe(true);
  });

  it("that fails starts the camera afresh, so the next one can be taken", async () => {
    const { finder, live } = setup();
    await live();
    await expect(finder.shoot(() => Promise.reject(new Error("no")))).rejects.toThrow("no");
    expect(finder.get()).toMatchObject({ phase: "starting", attempt: 2, shooting: false });
  });

  it("that never comes is given up, and its file deleted should it still come", async () => {
    const { finder, camera, live, pass } = setup();
    await live();
    const late = deferred<TakenFile>();
    const shot = finder.shoot(() => late.promise);
    pass(SHOT_MS);
    await expect(shot).rejects.toThrow("gave no photo");
    expect(finder.get()).toMatchObject({ phase: "starting", shooting: false });
    late.resolve(FILE);
    await vi.waitFor(() => expect(camera.discard).toHaveBeenCalledWith(FILE));
  });

  it("taken just before the scanner was left is still handed over: the scan decides", async () => {
    const { finder, live } = setup();
    await live();
    const shot = deferred<TakenFile>();
    const taking = finder.shoot(() => shot.promise);
    finder.close();
    shot.resolve(FILE);
    expect(await taking).toEqual(FILE);
    expect(finder.get().attempt).toBe(1);
  });
});

describe("a photo while something comes over the viewfinder", () => {
  const AT = { focused: true, active: true, paused: false, shooting: false };

  it("the camera stays for the photo inside it, and goes after it", () => {
    expect(inFront(AT)).toBe(true);
    expect(inFront({ ...AT, paused: true })).toBe(false);
    expect(inFront({ ...AT, active: false })).toBe(false);
    expect(inFront({ ...AT, paused: true, shooting: true })).toBe(true);
    expect(inFront({ ...AT, active: false, shooting: true })).toBe(true);
    // another screen in front ends it: nothing is kept on behind it
    expect(inFront({ ...AT, focused: false, shooting: true })).toBe(false);
  });

  it("a camera iOS may have paused under it is not trusted with the next one", async () => {
    const { finder, live } = setup();
    await live();
    const shot = deferred<TakenFile>();
    const taking = finder.shoot(() => shot.promise);
    finder.interrupted();
    shot.resolve(FILE);
    expect(await taking).toEqual(FILE);
    expect(finder.get()).toMatchObject({ phase: "starting", attempt: 2, shooting: false });
    // the photo's own view was that one: the next is not started again
    finder.ready(2);
    expect(await finder.shoot(async () => FILE)).toEqual(FILE);
    expect(finder.get().attempt).toBe(2);
  });

  /** The screen, as it tells the finder what it draws (viewfinder.tsx): the app's state, and which views it mounts. */
  function drawn(finder: ReturnType<typeof setup>["finder"]) {
    let active = true;
    const views: number[] = [];
    const draw = () => {
      const { shooting, attempt } = finder.get();
      const front = inFront({ focused: true, active, paused: false, shooting });
      if (showsCamera(finder.get(), front)) {
        if (views.at(-1) !== attempt) views.push(attempt);
        finder.shown(attempt);
      }
      finder.here(front);
    };
    return {
      views,
      draw,
      app(state: "active" | "inactive" | "background") {
        active = state === "active";
        if (!active) finder.interrupted();
        draw();
      },
    };
  }

  it("one absence is one new view: inactive, background, active", async () => {
    const { finder, live, pass } = setup();
    await live();
    const screen = drawn(finder);
    screen.draw();
    for (const [away, attempt] of [
      [1, 2],
      [2, 3],
    ] as const) {
      screen.app("inactive");
      expect(finder.get(), `absence ${away}`).toMatchObject({ phase: "starting", attempt });
      screen.app("background");
      screen.app("inactive");
      pass(START_MS); // away for long: it has not failed
      expect(finder.get(), `absence ${away}`).toMatchObject({ phase: "starting", attempt });
      screen.app("active");
      expect(finder.get(), `absence ${away}`).toMatchObject({ phase: "starting", attempt });
      finder.ready(attempt);
      expect(finder.get().phase).toBe("live");
    }
    expect(screen.views).toEqual([1, 2, 3]);
  });

  it("nor more than one when it leaves again before the new view is ready", async () => {
    const { finder, live } = setup();
    await live();
    const screen = drawn(finder);
    screen.draw();
    screen.app("inactive");
    screen.app("active"); // view 2 is on the screen, and starts
    screen.app("inactive");
    screen.app("background");
    screen.app("active");
    expect(screen.views).toEqual([1, 2, 3]);
    finder.ready(2); // the word of the one that went
    expect(finder.get()).toMatchObject({ phase: "starting", attempt: 3 });
  });

  it.each(["while away", "once back"])(
    "one absence during a photo is one new view too, after the photo (out %s)",
    async (out) => {
      const { finder, live } = setup();
      await live();
      const screen = drawn(finder);
      screen.draw();
      const shot = deferred<TakenFile>();
      const taking = finder.shoot(() => shot.promise);
      screen.draw();
      const photo = async () => {
        shot.resolve(FILE);
        expect(await taking).toEqual(FILE);
        screen.draw();
      };
      screen.app("inactive");
      screen.app("background");
      expect(finder.get()).toMatchObject({ phase: "live", attempt: 1, shooting: true });
      if (out === "while away") await photo();
      screen.app("active");
      if (out === "once back") await photo();
      expect(finder.get()).toMatchObject({ phase: "starting", attempt: 2, shooting: false });
      expect(screen.views).toEqual([1, 2]);
      finder.ready(2);
      expect(await finder.shoot(async () => FILE)).toEqual(FILE);
    },
  );

  it("away and back before anything is drawn: a new view all the same, and no photo before it is ready", async () => {
    const { finder, live, pass } = setup();
    await live();
    finder.interrupted(); // `here` is never told
    expect(finder.get()).toMatchObject({ phase: "starting", attempt: 2, light: false });
    const take = vi.fn(async () => FILE);
    expect(await finder.shoot(take)).toBeNull();
    finder.ready(1); // the old view's word
    expect(await finder.shoot(take)).toBeNull();
    expect(take).not.toHaveBeenCalled();
    finder.ready(2);
    expect(await finder.shoot(take)).toEqual(FILE);
    // and one that never comes has failed, as any other
    finder.interrupted();
    pass(START_MS);
    expect(finder.get().phase).toBe("failed");
  });

  it("asks nothing and starts nothing when the app leaves for the question itself, or for Settings", async () => {
    const { finder, camera } = setup(false);
    finder.here(true);
    const opening = finder.open();
    finder.interrupted();
    expect(finder.get()).toMatchObject({ phase: "asking", attempt: 0 });
    await opening;
    finder.interrupted();
    expect(finder.get()).toMatchObject({ phase: "refused", attempt: 0 });
    expect(camera.allowed).toHaveBeenCalledTimes(1);
  });
});

describe("the live picture", () => {
  it("fills the viewfinder in the photo's own shape, so no photo is cut", () => {
    for (const finder of [
      { width: 353, height: 520 },
      { width: 353, height: 380 },
      { width: 400, height: 410 },
    ]) {
      const frame = previewFrame(finder);
      expect(frame.width / frame.height).toBeCloseTo(3 / 4);
      expect(frame.width).toBeGreaterThanOrEqual(finder.width);
      expect(frame.height).toBeGreaterThanOrEqual(finder.height);
      expect(frame.left + frame.width / 2).toBeCloseTo(finder.width / 2);
      expect(frame.top + frame.height / 2).toBeCloseTo(finder.height / 2);
    }
  });
});

describe("the frame", () => {
  const least = { top: 76, foot: 116, lifted: 184 };

  it("takes the web's parts of a high viewfinder, and keeps clear of the buttons in a low one", () => {
    const high = framePlan(1000, least);
    expect(high.top).toBeCloseTo(160);
    expect(high.foot).toBeCloseTo(280);
    expect(high.lifted).toBeCloseTo(380);
    expect(framePlan(380, least)).toEqual({ ...least });
  });

  it("is given the height its words need, with and without a tray, and no more", () => {
    for (const words of [40, 180, 320, 700])
      for (const tray of [false, true]) {
        const room = (height: number) => {
          const at = framePlan(height, least);
          return height - at.top - (tray ? at.lifted : at.foot);
        };
        const height = heightFor(words, least, tray);
        expect(room(height)).toBeGreaterThanOrEqual(words - 0.001);
        expect(room(height - 2)).toBeLessThan(words);
      }
  });
});

describe("one at a time", () => {
  it("a second start does nothing until the first is over, also when that failed", async () => {
    const once = createOnce();
    const first = deferred<void>();
    const work = vi.fn(() => first.promise);
    const running = once(work);
    await once(work);
    expect(work).toHaveBeenCalledTimes(1);
    first.reject(new Error("no"));
    await expect(running).rejects.toThrow("no");
    await once(async () => void work.mockClear());
    expect(work).not.toHaveBeenCalled();
  });
});

describe("the ways out of the viewfinder", () => {
  /** The guard, on a screen that a way out leaves (or not: `stays`). */
  function guard() {
    const at = { front: true };
    const due: (() => void)[] = [];
    const ways = createWays({
      inFront: () => at.front,
      later: (run, ms) => {
        expect(ms).toBe(LEFT_MS);
        due.push(run);
      },
    });
    return { ways, at, settle: () => due.splice(0).forEach((run) => run()) };
  }

  /** A photo inside the camera, and the three buttons of the screen. */
  async function shooting() {
    const { finder, live } = setup();
    await live();
    const shot = deferred<TakenFile>();
    const taken = finder.shoot(() => shot.promise);
    const { ways } = guard();
    const went: string[] = [];
    const tap = (way: "close" | "byHand" | "review") =>
      ways.take(way, () => void went.push(way), finder.settled);
    const out = async () => {
      shot.resolve(FILE);
      await taken;
    };
    return { ways, went, tap, out };
  }

  it.each([
    ["close", "review"],
    ["byHand", "review"],
    ["review", "close"],
    ["review", "byHand"],
    ["close", "byHand"],
    ["close", "close"],
  ] as const)("%s, then %s before the photo is out: only the first is taken", async (one, two) => {
    const { ways, went, tap, out } = await shooting();
    const taps = [tap(one), tap(two)];
    expect(ways.get()).toBe(one); // the second did not take its place, nor its spinner
    expect(went).toEqual([]);
    await out();
    await Promise.all(taps);
    expect(went).toEqual([one]);
  });

  it("after the list every way is open again; the scanner is left once", async () => {
    const { ways, went, tap, out } = await shooting();
    await out();
    await tap("review");
    expect(ways.get()).toBeNull();
    await tap("close");
    await tap("close");
    await tap("review"); // while the screen slides away
    expect(went).toEqual(["review", "close"]);
  });

  it("a way out that failed can be tapped again, and its button no longer waits", async () => {
    const { ways } = guard();
    const told = vi.fn();
    ways.subscribe(told);
    await expect(ways.take("close", () => Promise.reject(new Error("no")))).rejects.toThrow("no");
    expect(ways.get()).toBeNull();
    expect(told).toHaveBeenCalledTimes(2);
    const go = vi.fn();
    await ways.take("byHand", go);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("a way out that came to nothing under another screen opens them once the scanner is in front again", async () => {
    const { ways, at, settle } = guard();
    const go = vi.fn();
    await ways.take("close", go);
    ways.back(); // in front, and still within its time: it may be going
    expect(ways.get()).toBe("close");
    at.front = false; // another screen covers it across the deadline
    settle();
    expect(ways.get()).toBe("close");
    ways.back(); // said too early: it is not in front yet
    expect(ways.get()).toBe("close");
    at.front = true;
    ways.back();
    expect(ways.get()).toBeNull();

    // and the next way has its own time again
    await ways.take("byHand", go);
    ways.back();
    expect(ways.get()).toBe("byHand");
    expect(go).toHaveBeenCalledTimes(2);
  });

  it("a way out that came to nothing, without a word, opens them again; not while the scanner slides away", async () => {
    const { ways, at, settle } = guard();
    const back = vi.fn();
    await ways.take("close", back); // refused: the scanner is still in front
    await ways.take("close", back);
    expect(back).toHaveBeenCalledTimes(1); // it might still be going
    settle();
    expect(ways.get()).toBeNull();
    await ways.take("close", () => {
      back();
      at.front = false;
    });
    settle();
    await ways.take("byHand", back);
    expect(back).toHaveBeenCalledTimes(2);
    expect(ways.get()).toBe("close");
  });
});
