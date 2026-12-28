import { beforeEach, describe, expect, it, vi } from "vitest";
import { batchFiles } from "./batch-files";

/** The phone's disk, as expo-file-system sees it: what is in each file, and whether moving works. */
const disk = vi.hoisted(() => ({
  files: new Map<string, Uint8Array>(),
  folders: new Set<string>(),
  moves: true,
}));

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
      if (!this.exists) throw new Error("not there");
      disk.files.delete(this.uri);
    }
    async move(to: File, options?: { overwrite?: boolean }) {
      if (!disk.moves) throw new Error("disk full");
      if (to.exists && !options?.overwrite) throw new Error("already there");
      disk.files.set(to.uri, disk.files.get(this.uri)!);
      disk.files.delete(this.uri);
    }
  }
  return { Directory, File, Paths: { document: { uri: "Documents" } } };
});

const bytes = (...n: number[]) => new Uint8Array(n);

beforeEach(() => {
  disk.files.clear();
  disk.folders.clear();
  disk.moves = true;
});

describe("the kept batch's files", () => {
  it("lie in the app's Documents, which iOS does not empty, those of one environment apart", async () => {
    const files = batchFiles("staging");
    expect(await files.list()).toEqual([]);
    await files.write("a.full", bytes(1));
    await batchFiles("production").write("b.full", bytes(2));
    expect([...disk.files.keys()]).toEqual([
      "Documents/BulkScan/staging.a.full",
      "Documents/BulkScan/production.b.full",
    ]);
    expect(await files.list()).toEqual(["a.full"]);
    expect(await files.read("a.full")).toEqual(bytes(1));
    expect(await files.read("b.full")).toBeNull();
  });

  it("replace the old one only when the new one is whole, and never list a half one", async () => {
    const files = batchFiles("staging");
    await files.write("batch", bytes(1));
    disk.moves = false;
    await expect(files.write("batch", bytes(2))).rejects.toThrow("disk full");
    expect(await files.read("batch")).toEqual(bytes(1));
    expect(await files.list()).toEqual(["batch"]);
    disk.moves = true;
    await files.write("batch", bytes(3)); // over what the failed one left
    expect(await files.read("batch")).toEqual(bytes(3));
    expect(disk.files.size).toBe(1);
  });

  it("go one by one, or all at once with what a kill halfway left; deleting nothing is fine", async () => {
    const files = batchFiles("staging");
    await files.clear();
    await files.write("a.full", bytes(1));
    await files.write("a.small", bytes(1));
    await files.delete("a.full");
    await files.delete("a.full");
    expect(await files.list()).toEqual(["a.small"]);
    disk.moves = false;
    await files.write("batch", bytes(2)).catch(() => undefined);
    await files.clear();
    expect(disk.files.size).toBe(0);
  });
});
