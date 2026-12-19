import { describe, expect, it, vi } from "vitest";
import { Image } from "expo-image";
import { imageCache } from "./image-cache";
import { photoFileSystem } from "./photo-file-system";

vi.mock("expo-image", () => ({
  Image: { clearMemoryCache: vi.fn(async () => true), clearDiskCache: vi.fn(async () => true) },
}));

const deleted: string[] = [];
const present = new Set(["file:///cache/p.jpg", "cache/ImagePicker"]);
vi.mock("expo-file-system", () => {
  class Entry {
    readonly uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((p) => (typeof p === "string" ? p : p.uri)).join("/");
    }
    get exists() {
      return present.has(this.uri);
    }
    delete() {
      deleted.push(this.uri);
    }
  }
  return { File: Entry, Directory: Entry, Paths: { cache: { uri: "cache" } } };
});

describe("the device's cleaners", () => {
  it("clear expo-image's memory and disk caches", async () => {
    await imageCache.clear();
    expect(Image.clearMemoryCache).toHaveBeenCalledTimes(1);
    expect(Image.clearDiskCache).toHaveBeenCalledTimes(1);
  });

  it("delete a photo file, and the two modules' folders in the app's own cache, when they are there", () => {
    photoFileSystem.deleteFile("file:///cache/p.jpg");
    photoFileSystem.deleteFile("file:///cache/gone.jpg");
    photoFileSystem.deleteModuleFolders();
    expect(deleted).toEqual(["file:///cache/p.jpg", "cache/ImagePicker"]);
  });
});
