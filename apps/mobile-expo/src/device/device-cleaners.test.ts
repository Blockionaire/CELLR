import { describe, expect, it, vi } from "vitest";
import { Image } from "expo-image";
import { imageCache } from "./image-cache";
import { isLoosePhoto, photoFileSystem } from "./photo-file-system";

vi.mock("expo-image", () => ({
  Image: { clearMemoryCache: vi.fn(async () => true), clearDiskCache: vi.fn(async () => true) },
}));

const deleted: string[] = [];
const present = new Set([
  "file:///cache/p.jpg",
  "cache/ImagePicker",
  "cache/ImagePicker/nested",
  "cache/Camera",
  "cache/DataExport",
  "cache/Labels3D",
  "cache",
]);
vi.mock("expo-file-system", () => {
  class Entry {
    readonly uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((p) => (typeof p === "string" ? p : p.uri)).join("/");
    }
    get exists() {
      return present.has(this.uri);
    }
    get name() {
      return this.uri.split("/").pop() ?? "";
    }
    delete() {
      deleted.push(this.uri);
    }
  }
  class MockFile extends Entry {}
  class MockDirectory extends Entry {
    // The cache directory itself: a picker original lying loose (after a kill), a file that is no photo, and
    // expo-image's own folder, whose name ends like a photo's would not matter: it is a folder.
    list() {
      if (this.uri === "cache/ImagePicker")
        return [
          new MockFile("cache/ImagePicker/left.jpg"),
          new MockDirectory("cache/ImagePicker/nested"),
        ];
      if (this.uri === "cache/ImagePicker/nested")
        return [new MockFile("cache/ImagePicker/nested/deeper.png")];
      if (this.uri === "cache/Camera") return [new MockFile("cache/Camera/shot.jpg")];
      if (this.uri === "cache/DataExport") return [new MockFile("cache/DataExport/mine.json")];
      if (this.uri === "cache/Labels3D") return [new MockFile("cache/Labels3D/label-photo.jpg")];
      if (this.uri !== "cache") return [];
      return [
        new MockFile("cache/2F1A-original.jpeg"),
        new MockFile("cache/cellr-cleaned"),
        new MockDirectory("cache/com.hackemist.SDImageCache.png"),
      ];
    }
  }
  return { File: MockFile, Directory: MockDirectory, Paths: { cache: { uri: "cache" } } };
});

describe("the device's cleaners", () => {
  it("clear expo-image's memory and disk caches", async () => {
    await imageCache.clear();
    expect(Image.clearMemoryCache).toHaveBeenCalledTimes(1);
    expect(Image.clearDiskCache).toHaveBeenCalledTimes(1);
  });

  it("delete a photo file, the modules', the export's and the 3D labels' folders, and a photo lying loose in the app's cache", () => {
    photoFileSystem.deleteFile("file:///cache/p.jpg");
    photoFileSystem.deleteFile("file:///cache/gone.jpg");
    photoFileSystem.deleteModuleFolders();
    // The loose original only memory knew of is found by its kind; the marker and folders are left alone.
    expect(deleted).toEqual([
      "file:///cache/p.jpg",
      "cache/ImagePicker",
      "cache/Camera",
      "cache/DataExport",
      "cache/Labels3D",
      "cache/2F1A-original.jpeg",
    ]);
  });

  it("list what a killed launch may have left: the modules' folders (nested too), the export, the 3D labels and loose photos", () => {
    // ImageManipulator is not there: nothing is listed for it, and nothing fails
    expect(photoFileSystem.listPhotoFiles()).toEqual([
      "cache/ImagePicker/left.jpg",
      "cache/ImagePicker/nested/deeper.png",
      "cache/Camera/shot.jpg",
      "cache/DataExport/mine.json",
      "cache/Labels3D/label-photo.jpg",
      "cache/2F1A-original.jpeg",
    ]);
  });

  it("knows a photo file by its name: JPEG, PNG or HEIC, in any case", () => {
    for (const name of ["a.jpg", "b.JPEG", "c.png", "d.heic", "e.HEIF"])
      expect(isLoosePhoto(name)).toBe(true);
    for (const name of ["cellr-cleaned", "notes.txt", "jpg", "a.jpg.tmp"])
      expect(isLoosePhoto(name)).toBe(false);
  });
});
