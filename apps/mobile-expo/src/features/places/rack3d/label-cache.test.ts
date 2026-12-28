import { describe, expect, it } from "vitest";
import {
  createLabelLoader,
  evictFor,
  evictionPlan,
  LABEL_BUDGET,
  LABEL_TIMEOUT_MS,
  textureBytes,
  type WantedLabel,
} from "./label-cache";
import type { LabelPhoto, LabelSource } from "./label-photo";

const source = (id: string): LabelSource => ({
  uri: `https://api.example/api/v1/images/${id}?size=photo`,
  headers: { authorization: "Bearer t" },
  textured: false,
  name: `${id}-photo`,
});
const wanted = (bottleId: string, image = "img-1"): WantedLabel => ({
  key: `${bottleId}|${image}|photo`,
  bottleId,
  source: source(image),
});
const photoOf = (uri: string): LabelPhoto => ({ uri, width: 800, height: 1000, textured: false });

/** A loader with everything around it held by the test: downloads, files, the GPU and the clock. */
function rig(options: { upload?: (key: string) => boolean } = {}) {
  type Pending = {
    source: LabelSource;
    signal: AbortSignal;
    keep: (uri: string) => void;
    resolve: (photo: LabelPhoto) => void;
    reject: (error: Error) => void;
  };
  const requests: Pending[] = [];
  const registered = new Set<string>();
  const deleted: string[] = [];
  const onGpu = new Set<string>();
  /** Files the system purged from the cache. */
  const purged = new Set<string>();
  const uploads: string[] = [];
  let redraws = 0;
  const timers = new Map<number, () => void>();
  let nextTimer = 0;
  let files = 0;

  const loader = createLabelLoader({
    fetch: (src, signal, keep) =>
      new Promise<LabelPhoto>((resolve, reject) => {
        requests.push({ source: src, signal, keep, resolve, reject });
        signal.addEventListener("abort", () => reject(new Error("aborted")));
      }),
    files: {
      add: (uri) => void registered.add(uri),
      forget: async (uris) => {
        for (const uri of uris) {
          if (registered.delete(uri)) deleted.push(uri);
        }
      },
    },
    exists: (uri) => !purged.has(uri),
    has: (key) => onGpu.has(key),
    upload: (key) => {
      uploads.push(key);
      const ok = options.upload ? options.upload(key) : true;
      if (ok) onGpu.add(key);
      return ok;
    },
    uploaded: () => void (redraws += 1),
    setTimer: (run) => {
      nextTimer += 1;
      timers.set(nextTimer, run);
      return nextTimer;
    },
    clearTimer: (timer) => void timers.delete(timer as number),
  });

  /** The request makes its two files (the download and the texture's copy) and ends with the picture. */
  const arrive = async (i = requests.length - 1) => {
    const request = requests[i]!;
    const download = `file:///cache/Labels3D/${(files += 1)}.jpg`;
    const copy = `file:///cache/ImageManipulator/${files}.jpg`;
    request.keep(download);
    request.keep(copy);
    request.resolve(photoOf(copy));
    await settle();
  };
  const fail = async (i = requests.length - 1) => {
    requests[i]!.keep(`file:///cache/Labels3D/${(files += 1)}.jpg`);
    requests[i]!.reject(new Error("offline"));
    await settle();
  };
  const runTimers = async () => {
    for (const run of [...timers.values()]) run();
    await settle();
  };
  return {
    loader,
    requests,
    registered,
    deleted,
    onGpu,
    purged,
    uploads,
    timers,
    redraws: () => redraws,
    arrive,
    fail,
    runTimers,
  };
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("the label loader", () => {
  it("fetches the label of the bottle on display, puts it on the GPU and deletes both its files after", async () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    expect(r.requests).toHaveLength(1);
    await r.arrive();
    expect(r.uploads).toEqual(["b1|img-1|photo"]);
    expect(r.redraws()).toBe(1);
    expect(r.registered.size).toBe(0);
    expect(r.deleted).toHaveLength(2);
    expect(r.timers.size).toBe(0);
  });

  it("asks once for the same label, and not at all for one already on the GPU", async () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    r.loader.want(wanted("b1"));
    expect(r.requests).toHaveLength(1);
    await r.arrive();
    r.loader.want(null);
    r.loader.want(wanted("b1"));
    expect(r.requests).toHaveLength(1);
  });

  it("a replaced photo is another label: the old request is aborted and its late picture never shown", async () => {
    const r = rig();
    r.loader.want(wanted("b1", "old"));
    const old = r.requests[0]!;
    r.loader.want(wanted("b1", "new"));
    expect(old.signal.aborted).toBe(true);
    expect(r.requests).toHaveLength(2);
    // the old one's files, made after it was given up, still go
    old.keep("file:///cache/Labels3D/late.jpg");
    old.resolve(photoOf("file:///cache/ImageManipulator/late.jpg"));
    await settle();
    expect(r.uploads).toEqual([]);
    expect(r.registered.has("file:///cache/Labels3D/late.jpg")).toBe(false);
    await r.arrive(1);
    expect(r.uploads).toEqual(["b1|new|photo"]);
  });

  it("put back before the picture came: nothing goes on the GPU and the files go", async () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    r.requests[0]!.keep("file:///cache/Labels3D/a.jpg");
    r.loader.want(null);
    expect(r.requests[0]!.signal.aborted).toBe(true);
    await settle();
    expect(r.uploads).toEqual([]);
    expect(r.registered.size).toBe(0);
    expect(r.timers.size).toBe(0);
  });

  it("two bottles one after the other: only the second's picture is used", async () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    r.loader.want(wanted("b2"));
    await r.arrive(0);
    await r.arrive(1);
    expect(r.uploads).toEqual(["b2|img-1|photo"]);
    expect(r.registered.size).toBe(0);
  });

  it("a failed download keeps the drawn label and deletes what it made", async () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    await r.fail();
    expect(r.uploads).toEqual([]);
    expect(r.registered.size).toBe(0);
    expect(r.timers.size).toBe(0);
    // and it may be asked again
    r.loader.want(null);
    r.loader.want(wanted("b1"));
    expect(r.requests).toHaveLength(2);
  });

  it("a picture the GPU could not use, or an upload that throws, keeps the drawn label and deletes the files", async () => {
    const refused = rig({ upload: () => false });
    refused.loader.want(wanted("b1"));
    await refused.arrive();
    expect(refused.redraws()).toBe(0);
    expect(refused.registered.size).toBe(0);

    const thrown = rig({
      upload: () => {
        throw new Error("gl");
      },
    });
    thrown.loader.want(wanted("b1"));
    await thrown.arrive();
    expect(thrown.redraws()).toBe(0);
    expect(thrown.registered.size).toBe(0);
  });

  it("gives up after its time: aborted, files gone, the drawn label stays", async () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    r.requests[0]!.keep("file:///cache/Labels3D/slow.jpg");
    expect(LABEL_TIMEOUT_MS).toBeGreaterThan(0);
    await r.runTimers();
    expect(r.requests[0]!.signal.aborted).toBe(true);
    expect(r.registered.size).toBe(0);
    expect(r.uploads).toEqual([]);
  });

  it("in the background a picture waits with its files, and goes on the GPU when the view is active again", async () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    r.loader.setActive(false);
    await r.arrive();
    expect(r.uploads).toEqual([]);
    expect(r.registered.size).toBe(2);
    // however long the phone stays in the background
    await r.runTimers();
    expect(r.registered.size).toBe(2);
    r.loader.setActive(true);
    expect(r.uploads).toEqual(["b1|img-1|photo"]);
    await settle();
    expect(r.registered.size).toBe(0);
  });

  it("a waiting picture no longer wanted is thrown away with its files", async () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    r.loader.setActive(false);
    await r.arrive();
    r.loader.want(null);
    await settle();
    r.loader.setActive(true);
    expect(r.uploads).toEqual([]);
    expect(r.registered.size).toBe(0);
  });

  it("the token arriving late: no request without it, one as soon as it is there", () => {
    const r = rig();
    // the view wants nothing while there is no token (label-photo.ts, labelSource is null)
    r.loader.want(null);
    expect(r.requests).toHaveLength(0);
    r.loader.want(wanted("b1"));
    expect(r.requests).toHaveLength(1);
  });

  it("the view gone: the request stops, its files go, and nothing starts again", async () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    r.requests[0]!.keep("file:///cache/Labels3D/a.jpg");
    r.loader.dispose();
    expect(r.requests[0]!.signal.aborted).toBe(true);
    await settle();
    expect(r.registered.size).toBe(0);
    r.loader.want(wanted("b2"));
    expect(r.requests).toHaveLength(1);
  });
});

describe("the label loader, after the first review on main", () => {
  it("a waiting picture whose file the system purged is fetched again, never handed to the GPU", async () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    r.loader.setActive(false);
    await r.arrive();
    r.purged.add("file:///cache/ImageManipulator/1.jpg");
    r.loader.setActive(true);
    expect(r.uploads).toEqual([]);
    expect(r.requests).toHaveLength(2);
    await settle();
    // the first request's files are gone, the second one's picture goes up
    expect([...r.registered]).toEqual([]);
    await r.arrive(1);
    expect(r.uploads).toEqual(["b1|img-1|photo"]);
  });

  it("a failed request is tried once more when the view is active again, and not a third time", async () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    await r.fail();
    // still active: nothing yet
    r.loader.setActive(true);
    expect(r.requests).toHaveLength(1);
    r.loader.setActive(false);
    r.loader.setActive(true);
    expect(r.requests).toHaveLength(2);
    await r.fail(1);
    r.loader.setActive(false);
    r.loader.setActive(true);
    expect(r.requests).toHaveLength(2);
  });

  it("a request that ran out of time is tried once more on return too", async () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    await r.runTimers();
    r.loader.setActive(false);
    r.loader.setActive(true);
    expect(r.requests).toHaveLength(2);
    await r.arrive(1);
    expect(r.uploads).toEqual(["b1|img-1|photo"]);
  });

  it("no retry for a label no longer wanted", async () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    await r.fail();
    r.loader.want(null);
    r.loader.setActive(false);
    r.loader.setActive(true);
    expect(r.requests).toHaveLength(1);
  });

  it("a refreshed token is the same label: the request goes on", () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    r.loader.want({
      ...wanted("b1"),
      source: { ...source("img-1"), headers: { authorization: "Bearer t2" } },
    });
    expect(r.requests).toHaveLength(1);
    expect(r.requests[0]!.signal.aborted).toBe(false);
  });
});

describe("the label loader, after the review of #400", () => {
  const refreshed = (bottleId: string): WantedLabel => ({
    ...wanted(bottleId),
    source: { ...source("img-1"), headers: { authorization: "Bearer t2" } },
  });

  it("sends the newest token with its one retry, not the one stored when it failed", async () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    r.loader.want(refreshed("b1"));
    await r.fail();
    r.loader.setActive(false);
    r.loader.setActive(true);
    expect(r.requests).toHaveLength(2);
    expect(r.requests[1]!.source.headers).toEqual({ authorization: "Bearer t2" });
  });

  it("fetches a purged picture again with the newest token, and only once", async () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    r.loader.setActive(false);
    r.loader.want(refreshed("b1"));
    await r.arrive();
    r.purged.add("file:///cache/ImageManipulator/1.jpg");
    r.loader.setActive(true);
    expect(r.requests).toHaveLength(2);
    expect(r.requests[1]!.source.headers).toEqual({ authorization: "Bearer t2" });
    // in the background again, and purged again: no third request, nothing on the GPU, no file left
    r.loader.setActive(false);
    await r.arrive(1);
    r.purged.add("file:///cache/ImageManipulator/2.jpg");
    r.loader.setActive(true);
    expect(r.requests).toHaveLength(2);
    expect(r.uploads).toEqual([]);
    await settle();
    expect([...r.registered]).toEqual([]);
  });
});

describe("the label loader, after Astra's review of #397", () => {
  const renewed = (bottleId: string): WantedLabel => ({
    ...wanted(bottleId),
    source: { ...source("img-1"), headers: { authorization: "Bearer t2" } },
  });

  it("sends a request that failed on its old token again at once with the renewed one", async () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    r.loader.want(renewed("b1"));
    expect(r.requests).toHaveLength(1);
    await r.fail();
    // no waiting for the view to come back
    expect(r.requests).toHaveLength(2);
    expect(r.requests[1]!.source.headers).toEqual({ authorization: "Bearer t2" });
    await r.arrive(1);
    expect(r.uploads).toEqual(["b1|img-1|photo"]);
  });

  it("does the same for one that ran out of time, and the renewed request keeps its one retry", async () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    r.loader.want(renewed("b1"));
    await r.runTimers();
    expect(r.requests).toHaveLength(2);
    expect(r.requests[1]!.source.headers).toEqual({ authorization: "Bearer t2" });
    // the renewed one fails on its own token: tried once more on return, not at once
    await r.fail(1);
    expect(r.requests).toHaveLength(2);
    r.loader.setActive(false);
    r.loader.setActive(true);
    expect(r.requests).toHaveLength(3);
    await r.fail(2);
    r.loader.setActive(false);
    r.loader.setActive(true);
    expect(r.requests).toHaveLength(3);
  });

  it("is not sent again at once when the token is the one it was sent with", async () => {
    const r = rig();
    r.loader.want(wanted("b1"));
    r.loader.want(wanted("b1"));
    await r.fail();
    expect(r.requests).toHaveLength(1);
  });
});

describe("the label textures kept on the GPU", () => {
  it("are counted in bytes, with their mipmaps", () => {
    expect(textureBytes(1024, 1024)).toBe(Math.ceil((1024 * 1024 * 16) / 3));
    // a texture of the largest size, and the budget holds several of them, never hundreds of megabytes
    expect(LABEL_BUDGET / textureBytes(1024, 1024)).toBeGreaterThanOrEqual(4);
    expect(LABEL_BUDGET).toBeLessThanOrEqual(32 * 1024 * 1024);
  });

  it("make room before a new one, oldest first, never the one on display", () => {
    const mb = 1024 * 1024;
    const kept = [
      { key: "a", bytes: 6 * mb },
      { key: "b", bytes: 6 * mb },
      { key: "c", bytes: 6 * mb },
    ];
    expect(evictFor(kept, 6 * mb, 24 * mb, null)).toEqual([]);
    expect(evictFor(kept, 7 * mb, 24 * mb, null)).toEqual(["a"]);
    expect(evictFor(kept, 7 * mb, 24 * mb, "a")).toEqual(["b"]);
    expect(evictFor(kept, 20 * mb, 24 * mb, "b")).toEqual(["a", "c"]);
  });

  it("let a refused picture cost at most one older label: the rest go only once it is usable", () => {
    const mb = 1024 * 1024;
    const kept = [
      { key: "a", bytes: 6 * mb },
      { key: "b", bytes: 6 * mb },
      { key: "c", bytes: 6 * mb },
    ];
    expect(evictionPlan(kept, 20 * mb, 24 * mb, null)).toEqual({
      before: ["a"],
      after: ["b", "c"],
    });
    expect(evictionPlan(kept, 6 * mb, 24 * mb, null)).toEqual({ before: [], after: [] });
  });
});
