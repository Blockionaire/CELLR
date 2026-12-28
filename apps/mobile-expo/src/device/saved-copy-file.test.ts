import { beforeEach, describe, expect, it, vi } from "vitest";
import { savedCopyFile } from "./saved-copy-file";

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
    delete() {
      disk.folders.delete(this.uri);
      for (const uri of [...disk.files.keys()])
        if (uri.startsWith(`${this.uri}/`)) disk.files.delete(uri);
    }
  }
  class File {
    readonly uri: string;
    constructor(dir: { uri: string }, name: string) {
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

describe("the saved copy's file", () => {
  it("lies in the app's caches, which iOS leaves out of every back-up, one for each environment", async () => {
    await savedCopyFile("staging").write(bytes(1));
    await savedCopyFile("production").write(bytes(2));
    expect([...disk.files.keys()]).toEqual([
      "Library/Caches/SavedCellar/staging.bin",
      "Library/Caches/SavedCellar/production.bin",
    ]);
    expect(await savedCopyFile("staging").read()).toEqual(bytes(1));
  });

  it("replaces the old one only when the new one is whole", async () => {
    const file = savedCopyFile("staging");
    await file.write(bytes(1));
    disk.moves = false;
    await expect(file.write(bytes(2))).rejects.toThrow("disk full");
    expect(await file.read()).toEqual(bytes(1));
    disk.moves = true;
    await file.write(bytes(3)); // over what the failed one left
    expect(await file.read()).toEqual(bytes(3));
    expect(disk.files.size).toBe(1);
  });

  it("is deleted with all that a write halfway left, and deleting nothing is fine", async () => {
    const file = savedCopyFile("staging");
    await file.write(bytes(1));
    disk.moves = false;
    await file.write(bytes(2)).catch(() => undefined);
    await file.delete();
    expect(disk.files.size).toBe(0);
    expect(await file.read()).toBeNull();
    await file.delete();
  });
});
