import { describe, expect, it } from "vitest";
import {
  cellarOf,
  fullPage,
  longestStretch,
  meOf,
  pageOf,
  placed,
  racksOf,
} from "../test/fake-copy";
import {
  bottlesMark,
  buildList,
  COPY_MAX_BYTES,
  serializeList,
  type SavedWine,
} from "./copy-format";
import { choose, isThere } from "./filler";
import {
  bytesOf,
  changeShelf,
  EMPTY_SHELF,
  FILE_BYTES,
  fileName,
  filesOf,
  isWhole,
  parseShelf,
  readWine,
  shelfBytes,
  type Shelf,
} from "./pages";

const NOW = 1_800_000_000_000;

const wineOf = (id: string, at = NOW, note = ""): SavedWine => ({
  page: { at, data: { ...pageOf(id), region: note } as never },
});

function disk() {
  const files = new Map<string, Uint8Array>();
  const count = { reads: 0, writes: 0 };
  const change = (
    shelf: Shelf,
    put: Record<string, SavedWine>,
    drop: string[] = [],
    maxBytes = 16 * 1024 * 1024,
  ) =>
    changeShelf({
      shelf,
      put: new Map(Object.entries(put)),
      drop: new Set(drop),
      maxBytes,
      read: async (name) => {
        count.reads += 1;
        return files.get(name) ?? null;
      },
      write: async (name, bytes) => {
        count.writes += 1;
        if (files.has(name)) throw new Error("a file is never changed");
        files.set(name, bytes);
      },
    });
  const read = (shelf: Shelf, id: string) =>
    readWine(shelf, id, async (name) => files.get(name) ?? null);
  return { files, count, change, read };
}

const many = (from: number, to: number, size: number, at = NOW) =>
  Object.fromEntries(
    Array.from({ length: to - from }, (_, i) => {
      const id = `v${from + i}`;
      return [id, wineOf(id, at + from + i, "Ü".repeat(size))];
    }),
  );
const text = (files: Map<string, Uint8Array>, shelf: Shelf) =>
  filesOf(shelf)
    .slice(1)
    .map((name) => new TextDecoder().decode(files.get(name)))
    .join("");

describe("the pages in their files", () => {
  it("gives back each wine by itself, also after others were changed, added and taken out", async () => {
    const { files, change, read } = disk();
    let shelf = await change(EMPTY_SHELF, { v1: wineOf("v1"), v2: wineOf("v2", NOW, "Été") });
    shelf = await change(shelf, { v1: wineOf("v1", NOW + 1, "new words"), v3: wineOf("v3") });
    shelf = await change(shelf, {}, ["v3"]);
    expect(await read(shelf, "v1")).toEqual(wineOf("v1", NOW + 1, "new words"));
    expect(await read(shelf, "v2")).toEqual(wineOf("v2", NOW, "Été"));
    expect(await read(shelf, "v3")).toBeNull();
    // what was replaced or taken out is in no file that counts
    expect(text(files, shelf)).not.toContain('"v3"');
    expect(text(files, shelf).match(/"vintageId":"v1"/g)).toHaveLength(1);
    expect(shelf.wines.get("v1")).toMatchObject({
      page: NOW + 1,
      insight: 0,
      extras: 0,
      bottles: bottlesMark(["v1-1"]),
    });
    expect(isWhole(shelf.wines.get("v1")!)).toBe(false);
  });

  it("the index comes back as it was written, and one that is not right is an empty shelf", async () => {
    const { change } = disk();
    const shelf = await change(EMPTY_SHELF, { v1: wineOf("v1") });
    expect(parseShelf(shelfBytes(shelf))).toEqual(shelf);
    const of = (value: unknown) => parseShelf(new TextEncoder().encode(JSON.stringify(value)));
    expect(parseShelf(null)).toBe(EMPTY_SHELF);
    expect(parseShelf(new TextEncoder().encode("{"))).toBe(EMPTY_SHELF);
    for (const bad of [
      null,
      { format: 1, next: 2, wines: [] },
      { format: 2, next: "2", wines: [] },
      { format: 2, next: 2, wines: [["v1", 1, 0, "x", 1, 1, 1, "a"]] },
      { format: 2, next: 2, wines: [["v1", 1, -4, 9, 1, 1, 1, "a"]] },
      { format: 2, next: 2, wines: [{}] },
    ])
      expect(of(bad).wines.size).toBe(0);
  });

  it("rewrites the files something goes from, not the others, and gathers small ones", async () => {
    const { count, change } = disk();
    let shelf = await change(EMPTY_SHELF, many(0, 300, 2000));
    const before = filesOf(shelf).length - 1;
    expect(before).toBeGreaterThan(2);
    Object.assign(count, { reads: 0, writes: 0 });
    shelf = await change(shelf, {}, ["v5"]);
    expect(count.reads).toBe(1);
    expect(count.writes).toBe(1);
    // a page visited now and then does not leave a file each
    for (let i = 1000; i < 1040; i += 1) shelf = await change(shelf, many(i, i + 1, 100));
    expect(filesOf(shelf).length - 1).toBeLessThanOrEqual(before + 1);
    expect(shelf.wines.size).toBe(339);
  });

  it("keeps within its size: the pages fetched longest ago go", async () => {
    const { files, change } = disk();
    const all = await change(EMPTY_SHELF, many(10, 20, 100));
    const most = bytesOf(all);
    const same = await change(all, {}, [], most);
    expect(same.wines.size).toBe(10);
    const less = await change(all, many(20, 22, 100), [], most);
    expect([...less.wines.keys()].sort()).toEqual(Object.keys(many(12, 22, 1)));
    const size = filesOf(less)
      .slice(1)
      .reduce((sum, name) => sum + files.get(name)!.length, 0);
    expect(size + shelfBytes(less).length).toBeLessThanOrEqual(most);
    for (const name of filesOf(less).slice(1))
      expect(files.get(name)!.length).toBeLessThanOrEqual(FILE_BYTES);
  });

  it("a file that is lost costs its own wines, not the rest", async () => {
    const { files, change, read } = disk();
    let shelf = await change(EMPTY_SHELF, many(0, 300, 2000));
    const lost = shelf.wines.get("v0")!.file;
    files.delete(fileName(lost));
    expect(await read(shelf, "v0")).toBeNull();
    const last = [...shelf.wines].find(([, kept]) => kept.file !== lost)![0];
    shelf = await change(shelf, {}, ["v0"]);
    expect([...shelf.wines.values()].some((kept) => kept.file === lost)).toBe(false);
    expect(await read(shelf, last)).not.toBeNull();
  });

  it("another wine's bytes are never shown as this one's", async () => {
    const { change, read } = disk();
    const shelf = await change(EMPTY_SHELF, { v1: wineOf("v1"), v2: wineOf("v2") });
    const wrong = new Map(shelf.wines).set("v1", shelf.wines.get("v2")!);
    expect(await read({ ...shelf, wines: wrong }, "v1")).toBeNull();
  });

  it("holds every page of 2,000 wines, and works in short stretches, so that a tap is never held up", async () => {
    const ids = Array.from(
      { length: 2_000 },
      (_, i) => `6f1c2f5e-0c7a-4d43-9a54-${String(i).padStart(12, "0")}`,
    );
    const { files, change } = disk();
    const wines = (from: number, to: number, at = NOW) =>
      Object.fromEntries(ids.slice(from, to).map((id) => [id, fullPage(id, at)]));
    let shelf = EMPTY_SHELF;
    for (let i = 0; i < ids.length; i += 50) shelf = await change(shelf, wines(i, i + 50));
    expect(shelf.wines.size).toBe(2_000);

    const cellar = cellarOf(...ids);
    for (const item of cellar.items) item.notes = ["Plums, tobacco. ".repeat(10)];
    const racks = racksOf(
      ids.flatMap((id) => [1, 2, 3].map((n) => placed(id, `${id}-${n}`, 1, n))),
    );
    const list = buildList({
      me: { at: NOW, data: meOf("user-a", "house-a") },
      householdId: "house-a",
      cellar: { at: NOW + 1, data: cellar },
      racks: { at: NOW + 1, data: racks },
    })!;
    const listBytes = (await serializeList(list))!.length;
    const total = listBytes + bytesOf(shelf);
    expect(total).toBeLessThan(COPY_MAX_BYTES);

    const work = (put: Record<string, SavedWine>, drop: string[]) => (pause: () => Promise<void>) =>
      changeShelf({
        shelf,
        put: new Map(Object.entries(put)),
        drop: new Set(drop),
        maxBytes: COPY_MAX_BYTES,
        read: async (name) => files.get(name) ?? null,
        write: async () => undefined,
        pause,
      });
    const view = {
      visit: {},
      householdId: "house-a",
      list,
      shelf,
      notBefore: new Map<string, number>(),
      due: new Map<string, number>(),
      room: COPY_MAX_BYTES - total,
    };
    const index = shelfBytes(shelf);
    const longest = {
      fifty: await longestStretch(work(wines(100, 150, NOW + 5), [])),
      // one wine out of every file: all of them are made again
      everyFile: await longestStretch(
        work(
          {},
          ids.filter((_, i) => i % 40 === 0),
        ),
      ),
      write: await longestStretch(async () => shelfBytes(shelf)),
      read: await longestStretch(async () => parseShelf(index)),
      choose: await longestStretch(async () =>
        choose(view, { wifi: true, now: NOW, asked: new Map() }),
      ),
      count: await longestStretch(async () => ids.filter((id) => isThere(view, id))),
    };
    if (process.env.MEASURE)
      console.log({
        ...longest,
        listBytes,
        total,
        files: files.size,
        inUse: filesOf(shelf).length,
      });
    expect(choose(view, { wifi: true, now: NOW, asked: new Map() })).toEqual({
      ids: [],
      full: false,
    });
    for (const ms of Object.values(longest)) expect(ms).toBeLessThan(50);
  });
});
