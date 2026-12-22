import { describe, expect, it } from "vitest";
import { fakeFiles } from "../test/fakes";
import { createPhotoFileRegistry } from "./photo-files";

describe("the photo file registry", () => {
  it("deletes a photo and its small copy when the scan ends", async () => {
    const disk = fakeFiles(["file:///c/p.jpg", "file:///c/t.jpg", "file:///c/other.jpg"]);
    const registry = createPhotoFileRegistry(disk.fs);
    registry.add("file:///c/p.jpg");
    registry.add("file:///c/t.jpg");
    await registry.forget({
      uri: "file:///c/p.jpg",
      thumbUri: "file:///c/t.jpg",
      width: 1,
      height: 1,
    });
    expect([...disk.files]).toEqual(["file:///c/other.jpg"]); // only its own files
    expect(registry.pending()).toEqual([]);
  });

  it("never throws when a file cannot be deleted, and keeps it for the next wipe", async () => {
    const disk = fakeFiles(["file:///c/p.jpg"]);
    const registry = createPhotoFileRegistry(disk.fs);
    registry.add("file:///c/p.jpg");
    disk.failing.delete = true;
    await expect(registry.forget(["file:///c/p.jpg"])).resolves.toBeUndefined();
    expect(registry.pending()).toEqual(["file:///c/p.jpg"]);
  });

  it("a wipe deletes every registered file and the modules' folders, and says when something stayed", async () => {
    const disk = fakeFiles([
      "file:///c/ImagePicker/unregistered.jpg",
      "file:///c/ImageManipulator/a.jpg",
    ]);
    const registry = createPhotoFileRegistry(disk.fs);
    registry.add("file:///c/ImageManipulator/a.jpg");
    await registry.wipe();
    expect(disk.files.size).toBe(0);

    registry.add("file:///c/b.jpg");
    disk.files.add("file:///c/b.jpg");
    disk.failing.delete = true;
    await expect(registry.wipe()).rejects.toThrow("2 photo file(s) were not deleted");
  });
});
