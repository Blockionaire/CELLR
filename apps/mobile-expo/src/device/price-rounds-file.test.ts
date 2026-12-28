import { expect, it, vi } from "vitest";
import { priceRoundsFile } from "./price-rounds-file";

/** The app's caches directory, as expo-file-system sees it. */
const disk = vi.hoisted(() => ({ files: new Map<string, string>() }));

vi.mock("expo-file-system", () => {
  class File {
    readonly uri: string;
    constructor(dir: { uri: string }, name: string) {
      this.uri = `${dir.uri}/${name}`;
    }
    get exists() {
      return disk.files.has(this.uri);
    }
    textSync() {
      const text = disk.files.get(this.uri);
      if (text === undefined) throw new Error("no such file");
      return text;
    }
    writeSync(text: string) {
      disk.files.set(this.uri, text);
    }
    delete() {
      if (!disk.files.delete(this.uri)) throw new Error("no such file");
    }
  }
  return { File, Paths: { cache: { uri: "caches" }, document: { uri: "documents" } } };
});

it("is nothing at first, keeps the last text at once, and is gone after a wipe, also twice", () => {
  expect(priceRoundsFile.read()).toBeNull();
  priceRoundsFile.write("one");
  priceRoundsFile.write("two");
  expect(priceRoundsFile.read()).toBe("two");
  expect([...disk.files.keys()]).toEqual(["caches/cellr-prices.json"]);
  priceRoundsFile.remove();
  priceRoundsFile.remove();
  expect(priceRoundsFile.read()).toBeNull();
});
