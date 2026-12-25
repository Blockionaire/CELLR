import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { createAvatarService } = await import("./avatar");
type Repo = Parameters<typeof createAvatarService>[0];

/** A tiny but well-formed JPEG of the given size (header, tables, one scan): what the browser would send. */
function jpeg(w: number, h: number, padTo = 0): Uint8Array {
  const segment = (marker: number, data: number[]) => [
    0xff,
    marker,
    (data.length + 2) >> 8,
    (data.length + 2) & 0xff,
    ...data,
  ];
  const parts = [
    [0xff, 0xd8],
    segment(0xc0, [8, h >> 8, h & 0xff, w >> 8, w & 0xff, 3, 1, 0x22, 0, 2, 0x11, 0, 3, 0x11, 0]),
    segment(0xdb, new Array(65).fill(1)),
    [0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0],
    new Array(Math.max(0, padTo - 120)).fill(0x12),
    [0x12, 0x34, 0xff, 0xd9],
  ];
  return Uint8Array.from(parts.flat());
}

function fake(me = "me", others: Record<string, string | null> = {}) {
  const state = {
    paths: new Map<string, string | null>([[me, null], ...Object.entries(others)]),
    files: new Map<string, Uint8Array>(),
    removed: [] as string[],
    listed: [] as string[],
    failSet: false,
    failRemove: false,
    /** The database has 0089: a change of photo lists the photo that is gone (its trigger), in `dbList`. */
    db0089: false,
    dbList: [] as string[],
  };
  const repo: Repo = {
    async getPath(id) {
      return state.paths.get(id) ?? null;
    },
    async setPath(id, path) {
      if (state.failSet) throw new Error("db down");
      if (id !== me) return false; // RLS: only my own profile
      const old = state.paths.get(id) ?? null;
      state.paths.set(id, path);
      if (state.db0089 && old && old !== path && !state.dbList.includes(old))
        state.dbList.push(old);
      return true;
    },
    async upload(path, bytes) {
      if (!path.startsWith(`${me}/`)) throw new Error("storage policy: not your folder");
      state.files.set(path, bytes);
    },
    async download(path) {
      return state.files.get(path) ?? null;
    },
    async remove(paths) {
      if (state.failRemove) throw new Error("storage down");
      for (const p of paths) {
        state.removed.push(p);
        state.files.delete(p);
      }
    },
    async listUnassigned(path) {
      state.listed.push(path);
    },
    async settleListed() {
      if (!state.db0089) return false;
      const paths = state.dbList.filter((p) => p !== state.paths.get(me));
      try {
        if (paths.length) await repo.remove(paths); // a file already gone is no error, as in storage
        state.dbList = state.dbList.filter((p) => !paths.includes(p));
      } catch {
        // stays listed
      }
      return true;
    },
  };
  return { service: createAvatarService(repo, me), state };
}

describe("a profile photo", () => {
  it("is kept under my own folder, with a fresh name, and served back", async () => {
    const { service, state } = fake();
    await service.set(jpeg(512, 512));
    const path = state.paths.get("me")!;
    expect(path).toMatch(/^me\/[0-9a-f-]{36}\.jpg$/);
    expect((await service.file("me")).byteLength).toBeGreaterThan(0);
  });

  it("replacing it removes the old file; removing it goes back to the initials and deletes the file", async () => {
    const { service, state } = fake();
    await service.set(jpeg(512, 512));
    const first = state.paths.get("me")!;
    await service.set(jpeg(400, 400));
    const second = state.paths.get("me")!;
    expect(second).not.toBe(first);
    expect(state.removed).toEqual([first]);
    await service.remove();
    expect(state.paths.get("me")).toBeNull();
    expect(state.removed).toEqual([first, second]);
    await expect(service.file("me")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("refuses what is not a JPEG, too large a file, too large or too small a picture", async () => {
    const { service, state } = fake();
    await expect(service.set(new TextEncoder().encode("<svg/>"))).rejects.toMatchObject({
      code: "UPLOAD_REJECTED",
    });
    await expect(service.set(jpeg(512, 512, 600 * 1024))).rejects.toMatchObject({
      code: "UPLOAD_REJECTED",
      message: "That photo is too large. Try a smaller one.",
    });
    await expect(service.set(jpeg(4000, 3000))).rejects.toMatchObject({ code: "UPLOAD_REJECTED" });
    await expect(service.set(jpeg(20, 20))).rejects.toMatchObject({ code: "UPLOAD_REJECTED" });
    expect(state.files.size).toBe(0);
    expect(state.paths.get("me")).toBeNull();
  });

  it("when the profile can't be pointed at the new photo, the uploaded file goes again", async () => {
    const { service, state } = fake();
    state.failSet = true;
    await expect(service.set(jpeg(512, 512))).rejects.toThrow();
    expect(state.files.size).toBe(0);
    expect(state.listed).toEqual([]);
  });

  it("refused while my account is being deleted: the upload goes again, and the photo I had stays named", async () => {
    const { service, state } = fake();
    await service.set(jpeg(512, 512));
    const first = state.paths.get("me")!;
    state.failSet = true;
    await expect(service.set(jpeg(400, 400))).rejects.toThrow();
    expect(state.paths.get("me")).toBe(first);
    expect([...state.files.keys()]).toEqual([first]);
    expect(state.listed).toEqual([]);
  });

  it("when the upload can't be removed either, it is listed to go with my account", async () => {
    const { service, state } = fake();
    state.failSet = true;
    state.failRemove = true;
    await expect(service.set(jpeg(512, 512))).rejects.toThrow("db down");
    expect(state.listed).toHaveLength(1);
    expect(state.listed[0]).toMatch(/^me\/[0-9a-f-]{36}\.jpg$/);
    expect(state.files.has(state.listed[0]!)).toBe(true);
  });

  it("a replaced or removed photo whose file can't be removed is listed too, and the change still stands", async () => {
    const { service, state } = fake();
    await service.set(jpeg(512, 512));
    const first = state.paths.get("me")!;
    state.failRemove = true;
    await service.set(jpeg(400, 400));
    const second = state.paths.get("me")!;
    expect(second).not.toBe(first);
    expect(state.listed).toEqual([first]);
    await service.remove();
    expect(state.paths.get("me")).toBeNull();
    expect(state.listed).toEqual([first, second]);
  });

  it("someone I can't see, or a path outside their own folder, is simply not found", async () => {
    const { service } = fake("me", { stranger: null, sneaky: "me/elsewhere.jpg" });
    await expect(service.file("stranger")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(service.file("sneaky")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("deleting my account takes my photo out of storage", async () => {
    const { service, state } = fake();
    await service.set(jpeg(512, 512));
    const path = state.paths.get("me")!;
    await service.purge();
    expect(state.removed).toContain(path);
  });
});

describe("a profile photo, with migration 0089 (the database lists the photo that is gone)", () => {
  it("replacing or removing it: the server removes the listed file and crosses it off, never the one on my profile", async () => {
    const { service, state } = fake();
    state.db0089 = true;
    await service.set(jpeg(512, 512));
    const first = state.paths.get("me")!;
    await service.set(jpeg(400, 400));
    const second = state.paths.get("me")!;
    expect(state.removed).toEqual([first]);
    expect(state.dbList).toEqual([]);
    await service.remove();
    expect(state.removed).toEqual([first, second]);
    expect(state.dbList).toEqual([]);
    expect(state.listed).toEqual([]);
  });

  it("when the removal fails, the file stays on the database's list, and the next change removes it", async () => {
    const { service, state } = fake();
    state.db0089 = true;
    await service.set(jpeg(512, 512));
    const first = state.paths.get("me")!;
    state.failRemove = true;
    await service.set(jpeg(400, 400));
    const second = state.paths.get("me")!;
    expect(state.dbList).toEqual([first]);
    expect(state.listed).toEqual([]);
    state.failRemove = false;
    await service.remove();
    expect(state.removed).toEqual([first, second]);
    expect(state.dbList).toEqual([]);
  });

  it("what an older server left listed (its file already removed) is crossed off at my next change", async () => {
    const { service, state } = fake();
    state.db0089 = true;
    state.dbList = ["me/left-by-an-older-server.jpg"];
    await service.set(jpeg(512, 512));
    expect(state.dbList).toEqual([]);
  });
});
