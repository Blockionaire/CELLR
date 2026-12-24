import { describe, expect, it, vi } from "vitest";
import type { TakenFile } from "../../scan/flow";
import { createFinder, SHOT_MS, START_MS } from "./viewfinder-model";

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

  it("has failed when it reports a fault or stays silent, and can be tried again", async () => {
    const { finder, pass, live } = setup();
    await finder.open();
    pass(START_MS);
    expect(finder.get().phase).toBe("failed");
    finder.retry();
    await vi.waitFor(() => expect(finder.get()).toMatchObject({ phase: "starting", attempt: 2 }));
    await live();
    finder.broken(finder.get().attempt);
    expect(finder.get().phase).toBe("failed");
  });

  it("has its time to start only while in front: away from the app it has not failed", async () => {
    const { finder, pass } = setup();
    await finder.open();
    finder.here(false);
    pass(START_MS);
    expect(finder.get().phase).toBe("starting");
    finder.here(true);
    expect(finder.get().attempt).toBe(1); // the same camera goes on
    pass(START_MS);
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
