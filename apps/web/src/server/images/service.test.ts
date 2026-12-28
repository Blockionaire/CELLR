import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { DomainError, HOUSEHOLD_PHOTO_STORAGE } from "@cellr/domain";
import { createImageService } from "./service";
import type { ImageRepository, ImageRow, NewImage } from "./types";

const segment = (marker: number, body: number[] | string) => {
  const data = typeof body === "string" ? [...body].map((c) => c.charCodeAt(0)) : body;
  return [0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 0xff, ...data];
};
/** A photo with the structure of a real one, and a GPS position hidden in it. */
const photo = (w = 640, h = 480, extra: number[][] = [segment(0xe1, "Exif\0\0GPS 52.37N 4.89E")]) =>
  Uint8Array.from([
    0xff,
    0xd8,
    ...extra.flat(),
    ...segment(0xdb, new Array(65).fill(1)),
    ...segment(0xc0, [
      8,
      h >> 8,
      h & 0xff,
      w >> 8,
      w & 0xff,
      3,
      1,
      0x22,
      0,
      2,
      0x11,
      0,
      3,
      0x11,
      0,
    ]),
    ...[0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0],
    0x12,
    0x34,
    0xff,
    0xd9,
  ]);

vi.mock("@/server/log", () => ({ logError: vi.fn(), logWarn: vi.fn(), logInfo: vi.fn() }));

/**
 * `used`: what the household kept before these tests' files (their bytes are added), "missing" before migration 0095,
 * "throws" when the database does not answer.
 */
function fakeRepo(options: { failInsert?: boolean; used?: number | "missing" | "throws" } = {}) {
  const state = {
    files: new Map<string, Uint8Array>(),
    rows: [] as NewImage[],
    removed: [] as string[],
    textures: new Map<string, string | null>(),
  };
  const repo: ImageRepository = {
    async upload(path, bytes) {
      state.files.set(path, bytes);
    },
    async download(path) {
      return state.files.get(path) ?? null;
    },
    async remove(paths) {
      state.removed.push(...paths);
      for (const p of paths) state.files.delete(p);
    },
    async insertImage(row) {
      if (options.failInsert) throw new DomainError("INTERNAL");
      state.rows.push(row);
      return {
        id: `img${state.rows.length}`,
        side: row.side,
        photoPath: row.photoPath,
        thumbPath: row.thumbPath,
        texturePath: null,
        width: row.width,
        height: row.height,
        blurColor: row.blurColor,
      };
    },
    async setTexturePath(id, path) {
      if (!state.rows[Number(id.replace("img", "")) - 1]) return false;
      state.textures.set(id, path);
      return true;
    },
    async photoUse() {
      const used = options.used ?? 0;
      if (used === "throws") throw new Error("database down");
      if (used === "missing") return "missing";
      const files = [...state.files.values()];
      return { bytes: used + files.reduce((n, f) => n + f.length, 0), files: files.length };
    },
    async listPaths() {
      return [
        ...state.rows.flatMap((r) => (r.thumbPath ? [r.photoPath, r.thumbPath] : [r.photoPath])),
        ...[...state.textures.values()].flatMap((p) => (p ? [p] : [])),
      ];
    },
    async getImage(id): Promise<ImageRow | null> {
      const n = Number(id.replace("img", ""));
      const row = state.rows[n - 1];
      return row
        ? {
            id,
            side: row.side,
            photoPath: row.photoPath,
            thumbPath: row.thumbPath,
            texturePath: state.textures.get(id) ?? null,
            width: row.width,
            height: row.height,
            blurColor: row.blurColor,
          }
        : null;
    },
  };
  return { repo, state };
}

const household = async () => ({ id: "11111111-1111-4111-8111-111111111111", currency: "EUR" });

describe("keeping a label photo", () => {
  it("stores a clean copy under the household's own folder, and records its size", async () => {
    const { repo, state } = fakeRepo();
    const result = await createImageService(repo, household).upload({
      side: "front",
      photo: photo(),
      thumb: photo(300, 400),
      blurColor: "#A1B2C3",
    });
    expect(result).toEqual({
      id: "img1",
      side: "front",
      blurColor: "#a1b2c3",
      width: 640,
      height: 480,
    });
    const [row] = state.rows;
    expect(row!.photoPath).toMatch(
      /^11111111-1111-4111-8111-111111111111\/[0-9a-f-]{36}\/photo\.jpg$/,
    );
    expect(row!.thumbPath).toMatch(/\/thumb\.jpg$/);
    // Nothing the client wrote ends up in a path, and nothing hidden in the photo is kept.
    for (const bytes of state.files.values()) {
      const text = new TextDecoder("latin1").decode(bytes);
      expect(text).not.toContain("GPS");
      expect(text).not.toContain("Exif");
    }
  });

  it("fingerprints the cleaned photo it stores: the same picture always gives the same one", async () => {
    const { repo, state } = fakeRepo();
    const images = createImageService(repo, household);
    const prepared = images.prepare({ side: "front", photo: photo() });
    expect(prepared.fingerprint).toBe(createHash("sha256").update(prepared.photo).digest("hex"));
    await images.save(prepared, "hit");
    // The same picture with different hidden metadata is the same cleaned photo, so the same fingerprint.
    await images.upload({
      side: "front",
      photo: photo(640, 480, [segment(0xe1, "Exif\0\0other")]),
    });
    await images.upload({ side: "front", photo: photo(641, 480) });
    const [first, again, other] = state.rows;
    expect(first).toMatchObject({ fingerprint: prepared.fingerprint, cacheResult: "hit" });
    expect(again).toMatchObject({ fingerprint: prepared.fingerprint, cacheResult: null });
    expect(other!.fingerprint).not.toBe(prepared.fingerprint);
    expect(state.files.get(first!.photoPath)).toEqual(prepared.photo);
  });

  it("works without a small copy (the photo is then used for both)", async () => {
    const { repo, state } = fakeRepo();
    const service = createImageService(repo, household);
    const result = await service.upload({ side: "back", photo: photo() });
    expect(result).toMatchObject({ side: "back", blurColor: null });
    expect(state.rows[0]!.thumbPath).toBeNull();
    const thumb = await service.file(result.id, "thumb");
    const full = await service.file(result.id, "photo");
    expect(Buffer.from(thumb).equals(Buffer.from(full))).toBe(true);
  });

  it("ignores a colour that is not a colour instead of storing it", async () => {
    const { repo } = fakeRepo();
    const result = await createImageService(repo, household).upload({
      side: "front",
      photo: photo(),
      blurColor: "red; drop table",
    });
    expect(result.blurColor).toBeNull();
  });

  it("refuses what is not a JPEG, and a file that is too big, and keeps nothing", async () => {
    const { repo, state } = fakeRepo();
    const service = createImageService(repo, household);
    await expect(
      service.upload({ side: "front", photo: new TextEncoder().encode("<svg onload=alert(1)>") }),
    ).rejects.toMatchObject({ code: "UPLOAD_REJECTED" });
    await expect(
      service.upload({ side: "front", photo: photo(), thumb: new TextEncoder().encode("GIF89a") }),
    ).rejects.toMatchObject({ code: "UPLOAD_REJECTED" });
    const huge = new Uint8Array(3 * 1024 * 1024 + 1);
    huge.set([0xff, 0xd8, 0xff]);
    await expect(service.upload({ side: "front", photo: huge })).rejects.toMatchObject({
      code: "UPLOAD_REJECTED",
      message: "That photo is too large. Try a smaller one.",
    });
    expect(state.files.size).toBe(0);
    expect(state.rows).toHaveLength(0);
  });

  it("takes the files away again when the record cannot be made", async () => {
    const { repo, state } = fakeRepo({ failInsert: true });
    await expect(
      createImageService(repo, household).upload({
        side: "front",
        photo: photo(),
        thumb: photo(300, 400),
      }),
    ).rejects.toMatchObject({ code: "INTERNAL" });
    expect(state.removed).toHaveLength(2);
    expect(state.files.size).toBe(0);
  });

  it("says 'not found' for a photo that is not there or cannot be read", async () => {
    const { repo, state } = fakeRepo();
    const service = createImageService(repo, household);
    await expect(service.file("img9", "photo")).rejects.toMatchObject({ code: "NOT_FOUND" });
    const { id } = await service.upload({ side: "front", photo: photo() });
    state.files.clear(); // the file is gone from storage, or is not ours to read
    await expect(service.file(id, "photo")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("deleting a household's photos", () => {
  it("takes every file of the household out of storage", async () => {
    const { repo, state } = fakeRepo();
    const service = createImageService(repo, household);
    await service.upload({ side: "front", photo: photo(), thumb: photo(300, 400) });
    await service.upload({ side: "back", photo: photo() });
    expect(state.files.size).toBe(3);
    await service.purge("11111111-1111-4111-8111-111111111111");
    expect(state.files.size).toBe(0);
  });

  it("stops if storage refuses, so the delete can be tried again instead of orphaning the photos", async () => {
    const { repo } = fakeRepo();
    const failing: ImageRepository = {
      ...repo,
      remove: async () => {
        throw new Error("storage down");
      },
      listPaths: async () => ["a/b.jpg"],
    };
    await expect(createImageService(failing, household).purge("h")).rejects.toThrow("storage down");
  });
});

describe("the straightened label", () => {
  const uploaded = async () => {
    const fake = fakeRepo();
    const service = createImageService(fake.repo, household);
    const image = await service.upload({ side: "front", photo: photo() });
    return { ...fake, service, image };
  };

  it("is kept next to the photo, cleaned, and can be replaced", async () => {
    const { service, image, state } = await uploaded();
    const first = await service.setTexture(image.id, photo(300, 400));
    expect(first).toMatchObject({ id: image.id, texture: true });
    const path1 = state.textures.get(image.id)!;
    expect(path1).toMatch(
      /^11111111-1111-4111-8111-111111111111\/[0-9a-f-]+\/texture-[0-9a-f-]+\.jpg$/,
    );
    expect(state.files.has(path1)).toBe(true);

    const second = await service.setTexture(image.id, photo(300, 400));
    const path2 = state.textures.get(image.id)!;
    expect(path2).not.toBe(path1);
    // the same id, but another revision: a screen that keeps the old texture knows it changed
    expect(second.id).toBe(first.id);
    expect(second.textureRev).toMatch(/^[0-9a-f]{8}$/);
    expect(second.textureRev).not.toBe(first.textureRev);
    expect(state.files.has(path1)).toBe(false); // the old one is gone
    expect(state.files.has(path2)).toBe(true);
  });

  it("is served as the texture, and only when there is one", async () => {
    const { service, image } = await uploaded();
    await expect(service.file(image.id, "texture")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await service.setTexture(image.id, photo(300, 400));
    expect((await service.file(image.id, "texture")).byteLength).toBeGreaterThan(100);
  });

  it("refuses what isn't a picture and what isn't ours", async () => {
    const { service, image, state } = await uploaded();
    await expect(service.setTexture(image.id, new Uint8Array([1, 2, 3]))).rejects.toMatchObject({
      code: "UPLOAD_REJECTED",
    });
    expect(state.textures.size).toBe(0);
    await expect(service.setTexture("img99", photo())).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("can be taken away again, and goes with the household", async () => {
    const { service, image, state } = await uploaded();
    await service.setTexture(image.id, photo(300, 400));
    const path = state.textures.get(image.id)!;
    await service.purge("11111111-1111-4111-8111-111111111111");
    expect(state.removed).toContain(path);

    const again = await uploaded();
    await again.service.setTexture(again.image.id, photo(300, 400));
    await again.service.removeTexture(again.image.id);
    expect(again.state.textures.get(again.image.id)).toBeNull();
  });
});

describe("the household's photo storage (HOUSEHOLD_PHOTO_STORAGE, migration 0095)", () => {
  const LIMIT = HOUSEHOLD_PHOTO_STORAGE.bytes;
  const keep = (repo: ImageRepository) =>
    createImageService(repo, household).upload({
      side: "front",
      photo: photo(),
      thumb: photo(200, 150),
    });

  it("keeps a photo that fits", async () => {
    const { repo, state } = fakeRepo({ used: LIMIT - 10_000 });
    await keep(repo);
    expect(state.rows).toHaveLength(1);
  });
  it("refuses one that does not fit before anything is stored or recorded: STORAGE_FULL", async () => {
    const { repo, state } = fakeRepo({ used: LIMIT - 10 });
    await expect(keep(repo)).rejects.toMatchObject({ code: "STORAGE_FULL" });
    expect(state.files.size).toBe(0);
    expect(state.rows).toHaveLength(0);
    // ...and the same photo again is refused the same way: nothing half-kept to come back to
    await expect(keep(repo)).rejects.toMatchObject({ code: "STORAGE_FULL" });
  });
  it("never refuses a photo because the count cannot be read: before 0095, or a database that does not answer", async () => {
    for (const used of ["missing", "throws"] as const) {
      const { repo, state } = fakeRepo({ used });
      await keep(repo);
      expect(state.rows, used).toHaveLength(1);
    }
    const { logError } = await import("@/server/log");
    expect(logError).toHaveBeenCalledWith("photo_storage_unreadable", expect.any(Error));
  });
  it("a label straightened again replaces its texture even when full; a first texture needs room", async () => {
    const { repo, state } = fakeRepo({ used: 0 });
    const service = createImageService(repo, household);
    const image = await service.upload({ side: "front", photo: photo() });
    await service.setTexture(image.id, photo(300, 200));
    const full = fakeRepo({ used: LIMIT });
    // the same rows, now with a household that is full
    Object.assign(full.state, { rows: state.rows, textures: state.textures, files: state.files });
    const fullService = createImageService(full.repo, household);
    await expect(fullService.setTexture(image.id, photo(320, 200))).resolves.toMatchObject({
      texture: true,
    });
    full.state.textures.set(image.id, null);
    await expect(fullService.setTexture(image.id, photo(320, 200))).rejects.toMatchObject({
      code: "STORAGE_FULL",
    });
  });
  it("says how full it is: ok, a notice from 80%, full, or unknown", async () => {
    const state = async (used: number | "missing" | "throws") =>
      (await createImageService(fakeRepo({ used }).repo, household).storage()).state;
    expect(await state(0)).toBe("ok");
    expect(await state(LIMIT * 0.8 - 1)).toBe("ok");
    expect(await state(LIMIT * 0.8)).toBe("notice");
    expect(await state(LIMIT)).toBe("full");
    expect(await state("missing")).toBe("unknown");
    expect(await state("throws")).toBe("unknown");
    expect(await createImageService(fakeRepo({ used: 5 }).repo, household).storage()).toEqual({
      state: "ok",
      usedBytes: 5,
      limitBytes: LIMIT,
    });
  });
});
