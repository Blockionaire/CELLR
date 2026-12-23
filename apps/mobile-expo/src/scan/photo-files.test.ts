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

  describe("at every start: what a killed launch left behind", () => {
    const LEFT = "file:///c/ImagePicker/left.jpg";
    const LOOSE = "file:///c/loose.jpeg";
    const KEPT = "file:///c/ImageManipulator/kept.jpg";
    const NOW = "file:///c/ImageManipulator/now.jpg";

    it("deletes it in the background, but never a file of this launch or one a keeper still wants", async () => {
      const disk = fakeFiles([LEFT, LOOSE, KEPT, NOW, "file:///c/cellr-cleaned"]);
      const registry = createPhotoFileRegistry(disk.fs);
      registry.keep(() => [KEPT]);
      registry.add(NOW); // registered by this launch (a photo taken at once)
      const sweeping = registry.sweep();
      // the start goes on: nothing is deleted before the app has had its turn
      expect(disk.files.size).toBe(5);
      const later = "file:///c/ImagePicker/later.jpg";
      disk.files.add(later); // a photo of this launch, made after the list was taken
      await sweeping;
      expect([...disk.files].sort()).toEqual([KEPT, NOW, "file:///c/cellr-cleaned", later].sort());
      expect(registry.pending()).toEqual([NOW]);
    });

    it("a keeper is asked right before each file, and one that cannot say keeps everything", async () => {
      const disk = fakeFiles([LEFT, KEPT]);
      const registry = createPhotoFileRegistry(disk.fs);
      const stop = registry.keep(() => {
        throw new Error("not ready");
      });
      await registry.sweep();
      expect(disk.files.size).toBe(2);
      stop();
      await registry.sweep();
      expect(disk.files.size).toBe(0);
    });

    it("fails without a word, and the next start tries again", async () => {
      const disk = fakeFiles([LEFT]);
      const registry = createPhotoFileRegistry(disk.fs);
      disk.failing.list = true;
      await expect(registry.sweep()).resolves.toBeUndefined();
      disk.failing.list = false;
      disk.failing.delete = true;
      await expect(registry.sweep()).resolves.toBeUndefined();
      expect([...disk.files]).toEqual([LEFT]);
      // the next start
      disk.failing.delete = false;
      await createPhotoFileRegistry(disk.fs).sweep();
      expect(disk.files.size).toBe(0);
    });
  });
});
