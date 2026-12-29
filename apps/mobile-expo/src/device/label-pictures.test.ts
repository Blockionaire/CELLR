import { beforeEach, describe, expect, it, vi } from "vitest";
import { imageCache, limitPictures, PICTURES_AFTER, PICTURES_AT_MOST } from "./image-cache";
import { createLabelPictures } from "./label-pictures";
import { pictureSource } from "../features/cellar/image-source";

/** The phone: its files with when each was written, and the picture cache as SDWebImage keeps it. */
const phone = vi.hoisted(() => ({
  files: new Map<string, { size: number; at: number }>(),
  asked: [] as { url: string; headers: Record<string, string> }[],
  /** iOS lists a folder's files with `/private` before them, or without. */
  listed: "" as "" | "/private",
  dates: 0,
  cachePath: (key: string) => `/Library/Caches/pictures/${key.replaceAll(":", "_")}`,
  failing: false,
}));
vi.mock("expo-file-system", () => {
  class Directory {
    readonly uri: string;
    constructor(parent: { uri: string }, name: string) {
      this.uri = `${parent.uri}/${name}`;
    }
    get exists() {
      return [...phone.files.keys()].some((uri) => uri.startsWith(this.uri));
    }
    create() {}
    list() {
      return [...phone.files.keys()]
        .filter((uri) => uri.startsWith(`${this.uri}/`))
        .map((uri) => new File(uri.replace("file://", `file://${phone.listed}`)));
    }
    delete() {
      for (const uri of [...phone.files.keys()])
        if (uri.startsWith(this.uri)) phone.files.delete(uri);
    }
  }
  class File {
    readonly uri: string;
    constructor(at: string | { uri: string }, name?: string) {
      this.uri = typeof at === "string" ? at : `${at.uri}/${name}`;
    }
    private get path() {
      return this.uri.replace("file:///private/", "file:///");
    }
    get exists() {
      return phone.files.has(this.path);
    }
    get parentDirectory() {
      const cut = this.uri.lastIndexOf("/");
      return new Directory(
        { uri: this.uri.slice(0, this.uri.lastIndexOf("/", cut - 1)) },
        this.uri.slice(this.uri.lastIndexOf("/", cut - 1) + 1, cut),
      );
    }
    get size() {
      return phone.files.get(this.path)?.size ?? 0;
    }
    get lastModified() {
      phone.dates += 1;
      return phone.files.get(this.path)?.at ?? null;
    }
    delete() {
      phone.files.delete(this.path);
    }
    static async downloadFileAsync(
      url: string,
      to: File,
      { headers }: { headers: Record<string, string> },
    ) {
      phone.asked.push({ url, headers });
      phone.files.set(to.uri, { size: 31_000, at: Date.now() });
      return to;
    }
  }
  return { Directory, File, Paths: { cache: { uri: "file:///Library/Caches" } } };
});
vi.mock("expo-image", () => ({
  Image: {
    configureCache: vi.fn(),
    clearMemoryCache: async () => true,
    clearDiskCache: async () => true,
    getCachePathAsync: async (key: string) =>
      phone.files.has(`file://${phone.cachePath(key)}`) ? phone.cachePath(key) : null,
    writeToCacheAsync: async (from: string, key: string) => {
      const file = phone.files.get(from);
      if (!file || phone.failing) throw new Error("cannot read it");
      phone.files.set(`file://${phone.cachePath(key)}`, { size: file.size, at: Date.now() });
    },
  },
}));

const pictures = (person: string | null = "user-a") =>
  createLabelPictures({
    baseUrl: "https://cellr.test",
    session: { accessToken: async () => "token", person: () => person },
  });
const { signal } = new AbortController();
const LABEL = { kind: "label", id: "photo-1" } as const;

beforeEach(() => {
  phone.files.clear();
  phone.asked.length = 0;
  phone.failing = false;
  phone.listed = "";
  phone.dates = 0;
  vi.useFakeTimers({ now: 1_000 });
  return () => vi.useRealTimers();
});

describe("a label picture for without internet", () => {
  it("is fetched small, as this person, and lies under the key the screens ask for", async () => {
    const of = pictures();
    expect(await of.find(LABEL)).toBeNull();
    await of.download(LABEL, signal);
    expect(await of.find(LABEL)).toBeNull(); // not in the cache before it is stored
    expect(await of.store(LABEL)).toBe(31_000);
    expect(phone.asked).toEqual([
      {
        url: "https://cellr.test/api/v1/images/photo-1?size=thumb",
        headers: expect.objectContaining({
          authorization: "Bearer token",
          "x-cellr-person": "user-a",
        }) as unknown,
      },
    ]);
    expect([...phone.files.keys()]).toEqual([
      "file:///Library/Caches/pictures/image_photo-1_thumb",
    ]);
    expect(await of.find(LABEL)).toEqual({ bytes: 31_000, at: 1_000 });
  });

  it("of the shared library lies under the key the screens ask for as well", async () => {
    const of = pictures();
    const bottle = { kind: "bottle", id: "art-1" } as const;
    await of.download(bottle, signal);
    await of.store(bottle);
    expect(phone.asked.map(({ url }) => url)).toEqual([
      "https://cellr.test/api/v1/bottle-art/art-1?size=small",
    ]);
    const { cacheKey } = pictureSource(
      { image: null, art: { id: "art-1", width: 300, height: 900 } },
      "thumb",
      "https://cellr.test",
      { value: "", person: "user-a", saved: true },
    )!;
    expect([...phone.files.keys()]).toEqual([`file://${phone.cachePath(cacheKey)}`]);
    expect(await of.find(bottle)).toEqual({ bytes: 31_000, at: 1_000 });
    expect(await of.find(LABEL)).toBeNull();
  });

  it("counts as new again without being fetched", async () => {
    const of = pictures();
    await of.download(LABEL, signal);
    await of.store(LABEL);
    vi.setSystemTime(9_000);
    await of.renew(LABEL);
    expect(await of.find(LABEL)).toEqual({ bytes: 31_000, at: 9_000 });
    expect(phone.asked).toHaveLength(1);
  });

  it("is not asked for without a session, and leaves no file behind when it cannot be stored", async () => {
    await expect(pictures(null).download(LABEL, signal)).rejects.toThrow("session ended");
    expect(phone.asked).toEqual([]);
    const of = pictures();
    await of.download(LABEL, signal);
    phone.failing = true;
    await expect(of.store(LABEL)).rejects.toThrow();
    expect(phone.files.size).toBe(0);
  });

  describe("when all pictures together take too much", () => {
    const MB = 1024 * 1024;
    const file = (key: string) => `file://${phone.cachePath(key)}`;
    const put = (key: string, mb: number, at: number) =>
      phone.files.set(file(key), { size: mb * MB, at });
    const keep = [
      { kind: "label", id: "l1" },
      { kind: "bottle", id: "b1" },
      { kind: "bottle", id: "b2" },
    ] as const;
    const there = () => [...phone.files.keys()].map((uri) => uri.split("/").at(-1)).sort();

    it.each(["", "/private"] as const)(
      "drops what is not of this cellar first, the oldest first, and no more than needed; the folder listed as '%s/…'",
      async (listed) => {
        phone.listed = listed;
        put("image:l1:thumb", 1, 1); // the oldest of all
        put("art:b1:small", 40, 2);
        put("art:b2:small", 30, 3);
        put("art:b1", 40, 4); // the picture itself, seen on the wine's page
        put("image:l1:photo", 30, 5);
        put("art:new", 20, 6);
        await pictures().makeRoom(keep);
        // 161 MB: without the 40 it is still above what is left over, without the next 30 it is not
        expect(PICTURES_AFTER / MB).toBe(120);
        expect(there()).toEqual(["art_b1_small", "art_b2_small", "art_new", "image_l1_thumb"]);
      },
    );

    it.each(["", "/private"] as const)(
      "then this cellar's bottle pictures from the last one back, and never a label; listed as '%s/…'",
      async (listed) => {
        phone.listed = listed;
        put("image:l1:thumb", 50, 1);
        put("art:b1:small", 60, 2);
        put("art:b2:small", 60, 3);
        await pictures().makeRoom(keep);
        expect(there()).toEqual(["art_b1_small", "image_l1_thumb"]);
      },
    );

    it("reads each file's date once, and lets a finger on the screen go before it while it drops many", async () => {
      put("image:l1:thumb", 1, 1);
      for (let i = 0; i < 200; i += 1) put(`art:elsewhere-${i}`, 1, 2 + i);
      let left = 0;
      const counts: number[] = [];
      const look = () => {
        counts.push(phone.files.size);
        if (left === 0) setTimeout(look, 0);
      };
      look();
      const done = pictures()
        .makeRoom(keep)
        .then(() => (left = phone.files.size));
      await vi.advanceTimersByTimeAsync(1000);
      await done;
      expect([left, phone.dates]).toEqual([120, 201]);
      const steps = counts.slice(1).map((count, i) => counts[i]! - count);
      expect(Math.max(...steps)).toBeLessThanOrEqual(10);
    });

    it("leaves everything within the bound, and labels even above it", async () => {
      put("image:l1:thumb", 1, 1);
      put("art:elsewhere", PICTURES_AT_MOST / MB - 1, 2);
      await pictures().makeRoom(keep);
      expect(there()).toHaveLength(2);
      phone.files.clear();
      put("image:l1:thumb", 200, 1);
      await pictures().makeRoom(keep);
      expect(there()).toEqual(["image_l1_thumb"]);
    });
  });

  it("one that was only downloaded goes with a wipe, and at the next start", async () => {
    for (const clean of [() => imageCache.clear(), async () => limitPictures()]) {
      await pictures().download(LABEL, signal);
      expect(phone.files.size).toBe(1);
      await clean();
      expect(phone.files.size).toBe(0);
    }
  });
});
