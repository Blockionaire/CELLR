import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/log", () => ({ logError: vi.fn() }));

const USER = "0b6f2c1e-6a1d-4f7e-9a3b-2c4d5e6f7a8b";
const OTHER = "9c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f";

/** A stand-in bucket: files by full path; folders are entries without an id, as Storage lists them. */
function bucket(paths: string[], fail: { list?: boolean; remove?: boolean } = {}) {
  const files = new Set(paths);
  const listed: string[] = [];
  const removals: string[][] = [];
  return {
    files,
    listed,
    removals,
    async list(path: string, options: { limit: number; offset: number }) {
      listed.push(path);
      if (fail.list) return { data: null, error: { message: "list down" } };
      const prefix = path === "" ? "" : `${path}/`;
      const names = new Map<string, string | null>();
      for (const f of [...files].sort()) {
        if (!f.startsWith(prefix)) continue;
        const [first, ...rest] = f.slice(prefix.length).split("/");
        names.set(first!, rest.length ? null : `id-${f}`);
      }
      const data = [...names]
        .slice(options.offset, options.offset + options.limit)
        .map(([name, id]) => ({ name, id }));
      return { data, error: null };
    },
    async remove(gone: string[]) {
      removals.push(gone);
      if (fail.remove) return { error: { message: "remove down" } };
      for (const p of gone) files.delete(p);
      return { error: null };
    },
  };
}

const rpc = vi.fn(async () => ({ data: [] as unknown, error: null as unknown }));
let current = bucket([]);
const from = vi.fn(() => current);
/** Table reads and deletes, as the service role makes them: every call is kept, a step can be made to fail. */
const tables = {
  submissions: [] as Array<{ user_id: string; art_id: string | null }>,
  art: new Set<string>(),
  calls: [] as string[],
  fail: {} as { read?: { code?: string; message?: string }; remove?: boolean },
};
function table(name: string) {
  const filters: Array<(r: Record<string, unknown>) => boolean> = [];
  const q = {
    select: () => q,
    delete: () => {
      tables.calls.push(`delete ${name}`);
      return q;
    },
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
    not: (column: string) => (filters.push((r) => r[column] != null), q),
    in: (_column: string, vs: unknown[]) => {
      if (name !== "wine_bottle_art") return q;
      tables.calls.push(`ids ${vs.join(",")}`);
      if (tables.fail.remove) return Promise.resolve({ error: { message: "down" } });
      for (const v of vs) tables.art.delete(String(v));
      return Promise.resolve({ error: null });
    },
    then: (done: (r: unknown) => unknown) => {
      tables.calls.push(`read ${name}`);
      if (tables.fail.read)
        return Promise.resolve({ data: null, error: tables.fail.read }).then(done);
      const rows = tables.submissions.filter((r) => filters.every((ok) => ok(r)));
      return Promise.resolve({ data: rows.map((r) => ({ art_id: r.art_id })), error: null }).then(
        done,
      );
    },
  };
  return q;
}
vi.mock("./client", () => ({
  createServiceClient: () => ({ rpc, storage: { from }, from: (name: string) => table(name) }),
}));

const { purgeBottlePhotos, removeBottleArtOf, sweepPhotoFolder } = await import("./bottle-library");

describe("sweeping a person's own photo folder", () => {
  it("removes every file in it, with or without a row, and nothing of anyone else", async () => {
    const store = bucket([`${USER}/a.jpg`, `${USER}/b.jpg`, `${OTHER}/c.jpg`, "stray.jpg"]);
    expect(await sweepPhotoFolder(store, USER)).toBe(2);
    expect([...store.files].sort()).toEqual([`${OTHER}/c.jpg`, "stray.jpg"].sort());
    // only that folder was ever listed, and every path removed is inside it
    expect(new Set(store.listed)).toEqual(new Set([USER]));
    expect(store.removals.flat().every((p) => p.startsWith(`${USER}/`))).toBe(true);
  });

  it("pages through a large folder until it is empty", async () => {
    const many = Array.from({ length: 250 }, (_, i) => `${USER}/${String(i).padStart(3, "0")}.jpg`);
    const store = bucket([...many, `${OTHER}/keep.jpg`]);
    expect(await sweepPhotoFolder(store, USER)).toBe(250);
    expect([...store.files]).toEqual([`${OTHER}/keep.jpg`]);
    expect(store.removals.map((r) => r.length)).toEqual([100, 100, 50]);
  });

  it.each(["", "/", "..", `${USER}/..`, `${USER}/`, "not-a-uuid", `${USER} `, "%"])(
    "does nothing at all for an id that is not a plain UUID (%j): the bucket's root is never listed",
    async (id) => {
      const store = bucket([`${USER}/a.jpg`, "stray.jpg"]);
      expect(await sweepPhotoFolder(store, id)).toBe(0);
      expect(store.listed).toEqual([]);
      expect(store.removals).toEqual([]);
    },
  );

  it("leaves folders inside it alone, and names that could point elsewhere", async () => {
    const store = bucket([`${USER}/a.jpg`, `${USER}/deeper/x.jpg`]);
    expect(await sweepPhotoFolder(store, USER)).toBe(1);
    expect([...store.files]).toEqual([`${USER}/deeper/x.jpg`]);
    const odd = {
      list: async () => ({
        data: [
          { name: "../other/x.jpg", id: "1" },
          { name: "..", id: "2" },
          { name: "", id: "3" },
        ],
        error: null,
      }),
      remove: vi.fn(async () => ({ error: null })),
    };
    expect(await sweepPhotoFolder(odd, USER)).toBe(0);
    expect(odd.remove).not.toHaveBeenCalled();
  });

  it("stops quietly when listing or removing fails, and when a removal changes nothing", async () => {
    const noList = bucket([`${USER}/a.jpg`], { list: true });
    await expect(sweepPhotoFolder(noList, USER)).resolves.toBe(0);
    expect(noList.removals).toEqual([]);
    const noRemove = bucket([`${USER}/a.jpg`], { remove: true });
    await expect(sweepPhotoFolder(noRemove, USER)).resolves.toBe(0);
    expect(noRemove.removals).toHaveLength(1);
    // a store that reports success but keeps the files: the loop still ends
    const stuck = {
      list: noRemove.list.bind(bucket([`${USER}/a.jpg`])),
      remove: async () => ({ error: null }),
    };
    await expect(sweepPhotoFolder(stuck, USER)).resolves.toBe(200);
  });
});

describe("purging a person's bottle photos before their account goes", () => {
  it("removes the files the rows name, then whatever else is in the folder", async () => {
    current = bucket([`${USER}/row.jpg`, `${USER}/orphan.jpg`, `${OTHER}/theirs.jpg`]);
    rpc.mockResolvedValueOnce({ data: [`${USER}/row.jpg`, `${OTHER}/theirs.jpg`], error: null });
    await purgeBottlePhotos(USER);
    expect(rpc).toHaveBeenCalledWith("bottle_photo_paths_of", { p_user: USER });
    expect(from).toHaveBeenCalledWith("bottle-submissions");
    // a path of someone else that a row named is not removed either (the existing rule)
    expect([...current.files]).toEqual([`${OTHER}/theirs.jpg`]);
  });

  it("sweeps the folder even when the rows cannot be read (the database step is missing)", async () => {
    current = bucket([`${USER}/orphan.jpg`]);
    rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } });
    await purgeBottlePhotos(USER);
    expect(current.files.size).toBe(0);
  });

  it("does not fail the purge when the sweep cannot list", async () => {
    current = bucket([`${USER}/orphan.jpg`], { list: true });
    await expect(purgeBottlePhotos(USER)).resolves.toBeUndefined();
    expect(current.files.size).toBe(1);
  });
});

describe("removing the pictures made from a person's photos before their account goes", () => {
  const reset = () => {
    tables.submissions = [
      { user_id: USER, art_id: "art-1" },
      { user_id: USER, art_id: "art-1" },
      { user_id: USER, art_id: "art-2" },
      { user_id: USER, art_id: null },
      { user_id: OTHER, art_id: "art-3" },
    ];
    tables.art = new Set(["art-1", "art-2", "art-3"]);
    tables.calls = [];
    tables.fail = {};
  };

  it("deletes every picture one of their photos was used for, once each, and nobody else's", async () => {
    reset();
    await removeBottleArtOf(USER);
    expect([...tables.art]).toEqual(["art-3"]);
    expect(tables.calls).toEqual([
      "read bottle_photo_submissions",
      "delete wine_bottle_art",
      "ids art-1,art-2",
    ]);
  });

  it("does nothing when none of their photos became a picture", async () => {
    reset();
    await removeBottleArtOf(OTHER + "-none");
    expect(tables.calls).toEqual(["read bottle_photo_submissions"]);
    expect(tables.art.size).toBe(3);
  });

  it("stops the deletion when the pictures cannot be read or deleted, so it can be finished later", async () => {
    reset();
    tables.fail.read = { code: "57014", message: "timeout" };
    await expect(removeBottleArtOf(USER)).rejects.toMatchObject({ code: "57014" });
    reset();
    tables.fail.remove = true;
    await expect(removeBottleArtOf(USER)).rejects.toMatchObject({ message: "down" });
    expect(tables.art.size).toBe(3);
    // the next try finishes it
    tables.fail = {};
    await removeBottleArtOf(USER);
    expect([...tables.art]).toEqual(["art-3"]);
  });

  it("has nothing to remove while the library's tables are not there", async () => {
    reset();
    tables.fail.read = { code: "42P01", message: "missing" };
    await expect(removeBottleArtOf(USER)).resolves.toBeUndefined();
  });
});
