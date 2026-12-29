import { beforeEach, describe, expect, it, vi } from "vitest";
import { imageCache, limitPictures } from "./image-cache";
import { createLabelPictures } from "./label-pictures";
import { pictureSource } from "../features/cellar/image-source";

/** The phone: its files with when each was written, and the picture cache as SDWebImage keeps it. */
const phone = vi.hoisted(() => ({
  files: new Map<string, { size: number; at: number }>(),
  asked: [] as { url: string; headers: Record<string, string> }[],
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
    get exists() {
      return phone.files.has(this.uri);
    }
    get size() {
      return phone.files.get(this.uri)?.size ?? 0;
    }
    get lastModified() {
      return phone.files.get(this.uri)?.at ?? null;
    }
    delete() {
      phone.files.delete(this.uri);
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
      "https://cellr.test/api/v1/bottle-art/art-1",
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

  it("one that was only downloaded goes with a wipe, and at the next start", async () => {
    for (const clean of [() => imageCache.clear(), async () => limitPictures()]) {
      await pictures().download(LABEL, signal);
      expect(phone.files.size).toBe(1);
      await clean();
      expect(phone.files.size).toBe(0);
    }
  });
});
