import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as ImagePicker from "expo-image-picker";
import { ImageManipulator } from "expo-image-manipulator";
import { PermissionDeniedError } from "../scan/flow";
import { createPhotoFileRegistry } from "../scan/photo-files";
import { fakeFiles } from "../test/fakes";
import { createPlacer } from "../features/account/placing";
import {
  COPY_SECONDS,
  createCamera,
  type AskSquare,
  type DeviceCamera,
  type PlaceSquare,
} from "./camera";

vi.mock("expo-image-picker", () => ({
  requestCameraPermissionsAsync: vi.fn(async () => ({ granted: true })),
  getCameraPermissionsAsync: vi.fn(async () => ({ granted: false })),
  launchCameraAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
  CameraType: { front: "front", back: "back" },
}));

/** A stand-in manipulator that knows each file's size, and "writes" a scaled JPEG per save. */
const resizes: unknown[] = [];
const crops: unknown[] = [];
const sizes = new Map<string, { width: number; height: number }>();
vi.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg" },
  ImageManipulator: {
    manipulate: vi.fn((uri: string) => {
      let { width, height } = sizes.get(uri)!;
      const context = {
        resize: vi.fn((s: { width?: number; height?: number }) => {
          resizes.push(s);
          if (s.width) [width, height] = [s.width, Math.round((height * s.width) / width)];
          else if (s.height) [width, height] = [Math.round((width * s.height) / height), s.height];
          return context;
        }),
        crop: vi.fn((rect: { width: number; height: number }) => {
          crops.push(rect);
          ({ width, height } = rect);
          return context;
        }),
        renderAsync: vi.fn(async () => ({
          saveAsync: vi.fn(async (options: { format: string; compress: number }) => {
            const out = `file:///cache/ImageManipulator/${Math.max(width, height)}-${options.format}-${options.compress}.jpg`;
            sizes.set(out, { width, height });
            return { uri: out, width, height };
          }),
        })),
      };
      return context;
    }),
  },
}));

const ASSET = { uri: "file:///cache/ImagePicker/original.heic", width: 4032, height: 3024 };

beforeEach(() => {
  resizes.length = 0;
  crops.length = 0;
  sizes.clear();
  sizes.set(ASSET.uri, { width: ASSET.width, height: ASSET.height });
  vi.mocked(ImagePicker.launchCameraAsync).mockResolvedValue({
    canceled: false,
    assets: [ASSET as ImagePicker.ImagePickerAsset],
  });
});

describe("the camera", () => {
  it("makes the web's two JPEGs (1600 and 480 px), registers both, and deletes the original", async () => {
    const disk = fakeFiles([ASSET.uri]);
    const registry = createPhotoFileRegistry(disk.fs);
    const photo = await createCamera(registry).take("camera");

    expect(resizes).toEqual([{ width: 1600 }, { width: 480 }]);
    expect(photo).toEqual({
      uri: "file:///cache/ImageManipulator/1600-jpeg-0.8.jpg",
      width: 1600,
      height: 1200,
      thumbUri: "file:///cache/ImageManipulator/480-jpeg-0.7.jpg",
    });
    expect(registry.pending()).toEqual([photo!.uri, photo!.thumbUri]);
    expect(disk.files.has(ASSET.uri)).toBe(false);
    expect(ImagePicker.launchCameraAsync).toHaveBeenCalledWith(
      expect.objectContaining({ mediaTypes: ["images"], exif: false, base64: false }),
    );
    expect(vi.mocked(ImageManipulator.manipulate)).toHaveBeenCalledTimes(2);
  });

  it("answers null when the person cancels, and says so when the camera is refused (for Settings)", async () => {
    const registry = createPhotoFileRegistry(fakeFiles().fs);
    vi.mocked(ImagePicker.launchCameraAsync).mockResolvedValueOnce({
      canceled: true,
      assets: null,
    });
    expect(await createCamera(registry).take("camera")).toBeNull();

    vi.mocked(ImagePicker.launchCameraAsync).mockClear();
    vi.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValueOnce({
      granted: false,
    } as ImagePicker.CameraPermissionResponse);
    await expect(createCamera(registry).take("camera")).rejects.toBeInstanceOf(
      PermissionDeniedError,
    );
    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled(); // not opened when refused
    expect(registry.pending()).toEqual([]);
  });

  it("picks from the library without asking for the camera", async () => {
    const portrait = { uri: "file:///cache/ImagePicker/portrait.jpg", width: 1200, height: 1600 };
    sizes.set(portrait.uri, portrait);
    vi.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({
      canceled: false,
      assets: [portrait as ImagePicker.ImagePickerAsset],
    });
    vi.mocked(ImagePicker.requestCameraPermissionsAsync).mockClear();
    const photo = await createCamera(createPhotoFileRegistry(fakeFiles().fs)).take("library");
    expect(ImagePicker.requestCameraPermissionsAsync).not.toHaveBeenCalled();
    // Already 1600 on its long side: re-encoded as JPEG, not resized; the small copy by its height.
    expect(resizes).toEqual([{ height: 480 }]);
    expect(photo).toMatchObject({ width: 1200, height: 1600 });
  });

  it("deletes the original also when making the copies fails", async () => {
    const disk = fakeFiles([ASSET.uri]);
    const registry = createPhotoFileRegistry(disk.fs);
    vi.mocked(ImageManipulator.manipulate).mockImplementationOnce(() => {
      throw new Error("decode failed");
    });
    await expect(createCamera(registry).take("camera")).rejects.toThrow("decode failed");
    expect(disk.files.has(ASSET.uri)).toBe(false);
  });

  /** The manipulator as mocked above, for the calls a test does not change. */
  const realManipulate = () => vi.mocked(ImageManipulator.manipulate).getMockImplementation()!;

  it("deletes every file made so far when the small copy fails", async () => {
    const disk = fakeFiles([ASSET.uri]);
    const deleted: string[] = [];
    const deleteFile = disk.fs.deleteFile;
    disk.fs.deleteFile = (uri) => {
      deleted.push(uri);
      return deleteFile(uri);
    };
    const registry = createPhotoFileRegistry(disk.fs);
    vi.mocked(ImageManipulator.manipulate)
      .mockImplementationOnce(realManipulate())
      .mockImplementationOnce(() => {
        throw new Error("thumbnail failed");
      });

    await expect(createCamera(registry).take("camera")).rejects.toThrow("thumbnail failed");
    expect(deleted).toEqual([ASSET.uri, "file:///cache/ImageManipulator/1600-jpeg-0.8.jpg"]);
    expect(registry.pending()).toEqual([]);
  });

  it("a wipe while the copies are being made: they are deleted and no photo is handed over", async () => {
    const disk = fakeFiles([ASSET.uri]);
    const registry = createPhotoFileRegistry(disk.fs);
    const real = realManipulate();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    vi.mocked(ImageManipulator.manipulate)
      .mockImplementationOnce(real)
      .mockImplementationOnce((uri) => {
        const context = real(uri);
        const render = context.renderAsync.bind(context);
        context.renderAsync = async () => {
          await held; // the small copy is being made…
          return render();
        };
        return context;
      });

    const taking = createCamera(registry).take("camera");
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    expect(registry.pending()).toContain("file:///cache/ImageManipulator/1600-jpeg-0.8.jpg");
    await registry.wipe(); // …when the person signs out
    release();

    expect(await taking).toBeNull();
    expect(registry.pending()).toEqual([]); // the small copy, made after the wipe, too
  });
});

describe("a profile photo", () => {
  const PLACED = "file:///cache/ImageManipulator/2048-jpeg-0.9.jpg";
  const all: PlaceSquare = async ({ width, height }) => ({
    x: 0,
    y: 0,
    size: Math.min(width, height),
  });
  /** A page that stays. */
  const ask = (place: PlaceSquare): AskSquare => ({ place, left: () => false });

  it("is placed by the person on a copy, with the original already gone, and made one small square JPEG", async () => {
    const disk = fakeFiles([ASSET.uri]);
    const registry = createPhotoFileRegistry(disk.fs);
    const place = vi.fn<PlaceSquare>(async () => {
      expect([...disk.files].includes(ASSET.uri)).toBe(false);
      expect(registry.pending()).toEqual([PLACED]);
      return { x: 100, y: 20, size: 900 };
    });
    const photo = await createCamera(registry).takeSquare("camera", ask(place));

    expect(ImagePicker.launchCameraAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({ allowsEditing: false, exif: false, base64: false }),
    );
    expect(place).toHaveBeenCalledWith({ uri: PLACED, width: 2048, height: 1536 });
    expect(crops).toEqual([{ originX: 100, originY: 20, width: 900, height: 900 }]);
    expect(photo).toEqual({
      uri: "file:///cache/ImageManipulator/512-jpeg-0.85.jpg",
      width: 512,
      height: 512,
      thumbUri: null,
    });
    expect(registry.pending()).toEqual([photo!.uri]);
    expect(disk.files.has(ASSET.uri)).toBe(false);
  });

  it("leaves nothing when the person goes back instead of placing it", async () => {
    const disk = fakeFiles([ASSET.uri]);
    const registry = createPhotoFileRegistry(disk.fs);
    expect(
      await createCamera(registry).takeSquare(
        "camera",
        ask(async () => null),
      ),
    ).toBeNull();
    expect(crops).toEqual([]);
    expect(registry.pending()).toEqual([]);
  });

  it("is nobody's when they signed out while placing it", async () => {
    const registry = createPhotoFileRegistry(fakeFiles([ASSET.uri]).fs);
    const taking = createCamera(registry).takeSquare(
      "camera",
      ask(async (photo) => {
        await registry.wipe();
        return all(photo);
      }),
    );
    expect(await taking).toBeNull();
    expect(registry.pending()).toEqual([]);
  });

  it("is never made bigger, needs no permission from the library, and leaves nothing when it fails", async () => {
    const small = { uri: "file:///cache/ImagePicker/small.jpg", width: 300, height: 300 };
    sizes.set(small.uri, small);
    vi.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
      canceled: false,
      assets: [small as ImagePicker.ImagePickerAsset],
    });
    vi.mocked(ImagePicker.requestCameraPermissionsAsync).mockClear();
    const disk = fakeFiles([small.uri]);
    const registry = createPhotoFileRegistry(disk.fs);
    expect(await createCamera(registry).takeSquare("library", ask(all))).toMatchObject({
      width: 300,
    });
    expect(ImagePicker.requestCameraPermissionsAsync).not.toHaveBeenCalled();
    expect(resizes).toEqual([]);

    await registry.wipe();
    vi.mocked(ImageManipulator.manipulate).mockImplementationOnce(() => {
      throw new Error("decode failed");
    });
    await expect(createCamera(registry).takeSquare("library", ask(all))).rejects.toThrow(
      "decode failed",
    );
    expect(registry.pending()).toEqual([]);
  });

  /** The next copy waits until it is let go. */
  function holdNextCopy() {
    const real = vi.mocked(ImageManipulator.manipulate).getMockImplementation()!;
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    vi.mocked(ImageManipulator.manipulate).mockImplementationOnce((uri) => {
      const context = real(uri);
      const render = context.renderAsync.bind(context);
      context.renderAsync = async () => {
        await held;
        return render();
      };
      return context;
    });
    return release;
  }
  const settle = async () => {
    for (let i = 0; i < 40; i += 1) await Promise.resolve();
  };

  it("the page left while the copy is still being made: it is never shown, and nothing stays", async () => {
    const disk = fakeFiles([ASSET.uri]);
    const registry = createPhotoFileRegistry(disk.fs);
    const release = holdNextCopy();
    const shown = vi.fn();
    const placer = createPlacer(shown);
    const taking = createCamera(registry).takeSquare("camera", placer.begin());
    await settle();
    placer.leave(); // nothing has been asked yet
    release();
    expect(await taking).toBeNull();
    expect(shown).not.toHaveBeenCalled();
    expect(registry.pending()).toEqual([]);
  });

  it("signed out while the copy is still being made: the person is not asked, and nothing stays", async () => {
    const registry = createPhotoFileRegistry(fakeFiles([ASSET.uri]).fs);
    const release = holdNextCopy();
    const place = vi.fn(all);
    const taking = createCamera(registry).takeSquare("camera", ask(place));
    await settle();
    await registry.wipe();
    release();
    expect(await taking).toBeNull();
    expect(place).not.toHaveBeenCalled();
    expect(registry.pending()).toEqual([]);
  });

  it("does not hold up the scanner while the person places it", async () => {
    const registry = createPhotoFileRegistry(fakeFiles([ASSET.uri]).fs);
    const camera = createCamera(registry);
    let answer!: (crop: null) => void;
    const placing = camera.takeSquare(
      "camera",
      ask(() => new Promise((resolve) => (answer = resolve))),
    );
    await settle();
    expect(answer).toBeTypeOf("function"); // the person has it now, and takes their time
    expect(await camera.take("camera")).toMatchObject({ width: 1600 });
    answer(null);
    expect(await placing).toBeNull();
  });

  it("copies one photo at a time, and goes on after one that failed", async () => {
    const registry = createPhotoFileRegistry(fakeFiles([ASSET.uri]).fs);
    const camera = createCamera(registry);
    const release = holdNextCopy();
    const first = camera.takeSquare(
      "camera",
      ask(async () => null),
    );
    await settle();
    const calls = vi.mocked(ImageManipulator.manipulate).mock.calls.length;
    const second = camera.take("camera");
    await settle();
    expect(vi.mocked(ImageManipulator.manipulate).mock.calls.length).toBe(calls); // waits its turn
    vi.mocked(ImageManipulator.manipulate).mockImplementationOnce(() => {
      throw new Error("decode failed");
    });
    const failed = expect(second).rejects.toThrow("decode failed");
    release();
    expect(await first).toBeNull();
    await failed;
    expect(await camera.take("camera")).toMatchObject({ width: 1600 });
  });

  /** iOS is asking whether the camera may be used, until it is answered. */
  function permissionAsked() {
    let allow!: () => void;
    vi.mocked(ImagePicker.requestCameraPermissionsAsync).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          allow = () => resolve({ granted: true } as ImagePicker.CameraPermissionResponse);
        }),
    );
    vi.mocked(ImagePicker.launchCameraAsync).mockClear();
    return () => allow();
  }

  it("the page left while iOS asks for the permission: the camera does not open after “allow”", async () => {
    const registry = createPhotoFileRegistry(fakeFiles().fs);
    const allow = permissionAsked();
    const placer = createPlacer(vi.fn());
    const taking = createCamera(registry).takeSquare("camera", placer.begin());
    await settle();
    placer.leave();
    allow();
    expect(await taking).toBeNull();
    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
    expect(registry.pending()).toEqual([]);
  });

  it("signed out while iOS asks: it does not open either, for a label no more than for a profile photo", async () => {
    for (const take of [
      (camera: DeviceCamera) => camera.takeSquare("camera", ask(all)),
      (camera: DeviceCamera) => camera.take("camera"),
    ]) {
      const registry = createPhotoFileRegistry(fakeFiles().fs);
      const allow = permissionAsked();
      const taking = take(createCamera(registry));
      await settle();
      await registry.wipe();
      allow();
      expect(await taking).toBeNull();
      expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
    }
  });

  it("left or signed out while the camera is open: no copy is made, and the photo is deleted", async () => {
    for (const way of ["left", "signed out"] as const) {
      const disk = fakeFiles([ASSET.uri]);
      const registry = createPhotoFileRegistry(disk.fs);
      const placer = createPlacer(vi.fn());
      vi.mocked(ImagePicker.launchCameraAsync).mockImplementationOnce(async () => {
        if (way === "left") placer.leave();
        else await registry.wipe();
        disk.files.add(ASSET.uri); // written as the camera closes
        return { canceled: false, assets: [ASSET as ImagePicker.ImagePickerAsset] };
      });
      vi.mocked(ImageManipulator.manipulate).mockClear();
      expect(await createCamera(registry).takeSquare("camera", placer.begin()), way).toBeNull();
      expect(ImageManipulator.manipulate, way).not.toHaveBeenCalled();
      expect(disk.files.has(ASSET.uri), way).toBe(false);
      expect(registry.pending(), way).toEqual([]);
    }
  });
});

describe("a photo of the app's own viewfinder", () => {
  // the whole 4:3 photo (viewfinder-model.ts, `previewFrame`), as iOS's own camera gives it
  const SHOT = { uri: "file:///cache/Camera/shot.jpg", width: 3024, height: 4032 };
  beforeEach(() => sizes.set(SHOT.uri, SHOT));

  it("becomes the same two JPEGs, without iOS's camera, and its file is deleted", async () => {
    const disk = fakeFiles([SHOT.uri]);
    const registry = createPhotoFileRegistry(disk.fs);
    vi.mocked(ImagePicker.launchCameraAsync).mockClear();
    const made: number[] = [];
    const taken = () => made.push(resizes.length);
    const photo = await createCamera(registry).take({ shoot: async () => SHOT }, taken);

    expect(made).toEqual([0]); // told once there is a photo, before its copies
    expect(resizes).toEqual([{ height: 1600 }, { height: 480 }]);
    expect(photo).toMatchObject({ width: 1200, height: 1600 });
    expect(disk.files.has(SHOT.uri)).toBe(false);
    expect(registry.pending()).toEqual([photo!.uri, photo!.thumbUri]);
    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
  });

  it("is nothing when the viewfinder gave none", async () => {
    const registry = createPhotoFileRegistry(fakeFiles().fs);
    expect(await createCamera(registry).take({ shoot: async () => null })).toBeNull();
    expect(registry.pending()).toEqual([]);
  });

  it("waits as a file for the one before it: one full photo in memory at a time, in order", async () => {
    const second = { ...SHOT, uri: "file:///cache/Camera/second.jpg" };
    sizes.set(second.uri, second);
    const disk = fakeFiles([SHOT.uri, second.uri]);
    const registry = createPhotoFileRegistry(disk.fs);
    const camera = createCamera(registry);
    vi.mocked(ImageManipulator.manipulate).mockClear();
    const done: string[] = [];
    await Promise.all([
      camera.take({ shoot: async () => SHOT }).then(() => done.push("first")),
      camera.take({ shoot: async () => second }).then(() => done.push("second")),
    ]);
    const read = vi.mocked(ImageManipulator.manipulate).mock.calls.map(([uri]) => uri);
    expect(read.indexOf(second.uri)).toBe(2); // after both copies of the first
    expect(done).toEqual(["first", "second"]);
    expect(registry.pending()).not.toContain(second.uri);
  });

  describe("whose copies take too long", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    /** A first photo whose copy hangs until `release`, and a second one behind it. */
    function hanging() {
      const second = { ...SHOT, uri: "file:///cache/Camera/second.jpg" };
      sizes.set(second.uri, second);
      // under a name of its own, as the phone gives every file
      const late = "file:///cache/ImageManipulator/late.jpg";
      sizes.set(late, { width: 1200, height: 1600 });
      const disk = fakeFiles([SHOT.uri, second.uri]);
      const registry = createPhotoFileRegistry(disk.fs);
      const camera = createCamera(registry);
      const real = vi.mocked(ImageManipulator.manipulate).getMockImplementation()!;
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      vi.mocked(ImageManipulator.manipulate).mockClear();
      vi.mocked(ImageManipulator.manipulate).mockImplementationOnce((uri) => {
        const context = real(uri);
        const render = context.renderAsync.bind(context);
        context.renderAsync = async () => {
          await held;
          const image = await render();
          const save = image.saveAsync.bind(image);
          image.saveAsync = async (options) => ({
            ...(await save(options)),
            uri: late,
          });
          return image;
        };
        return context;
      });
      const told: string[] = [];
      const take = (shot: typeof SHOT, name: string) =>
        camera.take({ shoot: async () => shot }).then(
          (photo) => (told.push(`${name} made`), photo),
          () => void told.push(`${name} failed`),
        );
      return { registry, told, release, first: take(SHOT, "first"), next: take(second, "second") };
    }

    it("has failed; the next one is made, and a copy that comes later is deleted", async () => {
      const { registry, told, release, first, next } = hanging();
      await vi.advanceTimersByTimeAsync((COPY_SECONDS - 1) * 1_000);
      expect(told).toEqual([]);
      await vi.advanceTimersByTimeAsync(1_000);
      await first;
      const photo = await next;
      expect(told.sort()).toEqual(["first failed", "second made"]);
      expect(registry.pending()).toEqual([photo!.uri, photo!.thumbUri]);

      const opened = vi.mocked(ImageManipulator.manipulate).mock.calls.length;
      release();
      await vi.advanceTimersByTimeAsync(0);
      expect(registry.pending()).toEqual([photo!.uri, photo!.thumbUri]); // not the late one
      expect(ImageManipulator.manipulate).toHaveBeenCalledTimes(opened); // and no second copy of it
      expect(vi.getTimerCount()).toBe(0);
    });

    it("is not blamed for the time the app was away, and does not get it for free either", async () => {
      const { told, release, first, next } = hanging();
      await vi.advanceTimersByTimeAsync(5_000);
      // iOS stops everything: an hour passes on the clock, and on return one overdue timer runs
      vi.setSystemTime(Date.now() + 3_600_000);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(told).toEqual([]);
      release();
      await vi.advanceTimersByTimeAsync(0);
      await Promise.all([first, next]);
      expect(told.sort()).toEqual(["first made", "second made"]);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it("still waiting when the person signs out is deleted, and never opened", async () => {
    const second = { ...SHOT, uri: "file:///cache/Camera/second.jpg" };
    sizes.set(second.uri, second);
    const disk = fakeFiles([SHOT.uri, second.uri]);
    const registry = createPhotoFileRegistry(disk.fs);
    const camera = createCamera(registry);
    vi.mocked(ImageManipulator.manipulate).mockClear();
    const both = Promise.all([
      camera.take({ shoot: async () => SHOT }),
      camera.take({ shoot: async () => second }),
    ]);
    await Promise.resolve();
    await registry.wipe();
    expect(await both).toEqual([null, null]);
    expect(vi.mocked(ImageManipulator.manipulate)).not.toHaveBeenCalledWith(second.uri);
    expect(registry.pending()).toEqual([]);
    expect([...disk.files]).toEqual([]);
  });

  it("that came too late is deleted", async () => {
    const disk = fakeFiles([SHOT.uri]);
    const registry = createPhotoFileRegistry(disk.fs);
    await createCamera(registry).discard(SHOT);
    expect(disk.files.has(SHOT.uri)).toBe(false);
    expect(registry.pending()).toEqual([]);
  });

  it("whether the camera is allowed can be looked up without asking", async () => {
    const camera = createCamera(createPhotoFileRegistry(fakeFiles().fs));
    vi.mocked(ImagePicker.requestCameraPermissionsAsync).mockClear();
    expect(await camera.allowed(false)).toBe(false);
    expect(ImagePicker.requestCameraPermissionsAsync).not.toHaveBeenCalled();
    expect(await camera.allowed(true)).toBe(true);
  });
});
