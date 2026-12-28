import { beforeEach, describe, expect, it, vi } from "vitest";
import { savedCopyFiles } from "./saved-copy-file";

/** The phone's disk, as expo-file-system sees it: what is in each file, and whether moving works. */
const disk = vi.hoisted(() => ({
  files: new Map<string, Uint8Array>(),
  folders: new Set<string>(),
  moves: true,
}));

vi.mock("expo-crypto", () => ({}));
vi.mock("expo-file-system", () => {
  class Directory {
    readonly uri: string;
    constructor(parent: { uri: string }, name: string) {
      this.uri = `${parent.uri}/${name}`;
    }
    get exists() {
      return disk.folders.has(this.uri);
    }
    create() {
      disk.folders.add(this.uri);
    }
    list() {
      return [...disk.files.keys()]
        .filter((uri) => uri.startsWith(`${this.uri}/`))
        .map((uri) => new File(this, uri.slice(this.uri.length + 1)));
    }
    delete() {
      disk.folders.delete(this.uri);
      for (const uri of [...disk.files.keys()])
        if (uri.startsWith(`${this.uri}/`)) disk.files.delete(uri);
    }
  }
  class File {
    readonly uri: string;
    constructor(
      dir: { uri: string },
      readonly name: string,
    ) {
      this.uri = `${dir.uri}/${name}`;
    }
    get exists() {
      return disk.files.has(this.uri);
    }
    create() {
      if (this.exists) throw new Error("already there");
      disk.files.set(this.uri, new Uint8Array());
    }
    write(bytes: Uint8Array) {
      disk.files.set(this.uri, bytes);
    }
    async bytes() {
      return disk.files.get(this.uri)!;
    }
    delete() {
      disk.files.delete(this.uri);
    }
    async move(to: File, options?: { overwrite?: boolean }) {
      if (!disk.moves) throw new Error("disk full");
      if (to.exists && !options?.overwrite) throw new Error("already there");
      disk.files.set(to.uri, disk.files.get(this.uri)!);
      disk.files.delete(this.uri);
    }
  }
  return { Directory, File, Paths: { cache: { uri: "Library/Caches" } } };
});

const bytes = (...n: number[]) => new Uint8Array(n);

beforeEach(() => {
  disk.files.clear();
  disk.folders.clear();
  disk.moves = true;
});

describe("the saved copy's files", () => {
  it("lies in the app's caches, which iOS leaves out of every back-up, one for each environment", async () => {
    await savedCopyFiles("staging").write("list", bytes(1));
    await savedCopyFiles("production").write("list", bytes(2));
    expect([...disk.files.keys()]).toEqual([
      "Library/Caches/SavedCellar/staging.list.bin",
      "Library/Caches/SavedCellar/production.list.bin",
    ]);
    expect(await savedCopyFiles("staging").read("list")).toEqual(bytes(1));
  });

  it("replaces the old one only when the new one is whole", async () => {
    const file = savedCopyFiles("staging");
    await file.write("list", bytes(1));
    disk.moves = false;
    await expect(file.write("list", bytes(2))).rejects.toThrow("disk full");
    expect(await file.read("list")).toEqual(bytes(1));
    disk.moves = true;
    await file.write("list", bytes(3)); // over what the failed one left
    expect(await file.read("list")).toEqual(bytes(3));
    expect(disk.files.size).toBe(1);
  });

  it("is deleted with all that a write halfway left, and deleting nothing is fine", async () => {
    const file = savedCopyFiles("staging");
    await file.write("list", bytes(1));
    disk.moves = false;
    await file.write("list", bytes(2)).catch(() => undefined);
    await file.delete();
    expect(disk.files.size).toBe(0);
    expect(await file.read("list")).toBeNull();
    await file.delete();
  });

  it("keeps only what is named, and no file of an older version of the app", async () => {
    const files = savedCopyFiles("staging");
    await files.keepOnly([]); // nothing there yet
    await savedCopyFiles("production").write("list", bytes(9));
    for (const name of ["list", "index", "pages-1", "pages-2"]) await files.write(name, bytes(1));
    for (const old of ["staging.bin", "staging.new"])
      disk.files.set(`Library/Caches/SavedCellar/${old}`, bytes(7));
    await files.keepOnly(["list", "index", "pages-2"]);
    expect([...disk.files.keys()].map((uri) => uri.split("/").at(-1))).toEqual([
      "production.list.bin",
      "staging.list.bin",
      "staging.index.bin",
      "staging.pages-2.bin",
    ]);
  });
});
