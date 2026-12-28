import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DomainError } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const {
  createAvatarService,
  createAvatarRepository,
  AVATAR_RESERVATION_MS,
  AvatarAssignmentUnknown,
  profileUpdateRefused,
} = await import("./avatar");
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
    failSet: false,
    failRemove: false,
    failUpload: false,
    /** The answer to the change of my profile's photo is lost: after the database committed it, or before. */
    loseAnswer: null as null | "after-commit" | "before-commit",
    /** My account's deletion runs: a reservation is refused (0089), and so is a new photo on my profile. */
    deleting: false,
    /** The database has 0089: a change of photo lists the photo that is gone (its trigger), in `dbList`. */
    db0089: false,
    dbList: [] as string[],
    /** Of `dbList`, the uploads reserved and not yet resolved (younger than 10 minutes). */
    reserved: new Set<string>(),
    /** What was listed when each upload was stored. */
    listedAtUpload: [] as string[][],
    /** Runs while an upload is stored: something that happens meanwhile, elsewhere. */
    duringUpload: () => {},
  };
  const repo: Repo = {
    async getPath(id) {
      return state.paths.get(id) ?? null;
    },
    async setPath(id, path) {
      const lost = () =>
        new AvatarAssignmentUnknown(new DomainError("INTERNAL", undefined, { retryable: true }));
      if (state.loseAnswer === "before-commit") throw lost();
      if (state.failSet) throw new Error("db down");
      if (state.deleting && path) throw new Error("account_deleting");
      if (id !== me) return false; // RLS: only my own profile
      const old = state.paths.get(id) ?? null;
      state.paths.set(id, path);
      if (state.db0089 && old && old !== path && !state.dbList.includes(old))
        state.dbList.push(old);
      // the reservation of the photo now on my profile is resolved in the same transaction
      if (state.db0089 && path && state.reserved.delete(path))
        state.dbList = state.dbList.filter((p) => p !== path);
      if (state.loseAnswer === "after-commit") throw lost();
      return true;
    },
    async upload(path, bytes) {
      if (!path.startsWith(`${me}/`)) throw new Error("storage policy: not your folder");
      state.listedAtUpload.push([...state.dbList]);
      state.duringUpload();
      if (state.failUpload) throw new Error("storage down");
      state.files.set(path, bytes);
    },
    async download(path) {
      return state.files.get(path) ?? null;
    },
    async remove(paths) {
      if (state.failRemove) throw new Error("storage down");
      // as storage: a file that is not there is no error, and only the files deleted are named
      const gone: string[] = [];
      for (const p of paths) {
        state.removed.push(p);
        if (state.files.delete(p)) gone.push(p);
      }
      return gone;
    },
    async reserve(path) {
      if (!state.db0089) return false;
      if (state.deleting) throw new DomainError("CONFLICT", "Your account is being deleted");
      state.dbList.push(path);
      state.reserved.add(path);
      return true;
    },
    async crossOff(paths) {
      state.dbList = state.dbList.filter((p) => !paths.includes(p));
      for (const p of paths) state.reserved.delete(p);
    },
    async settleListed() {
      if (!state.db0089) return false;
      // never another device's upload under way, nor the photo on my profile
      const paths = state.dbList.filter((p) => p !== state.paths.get(me) && !state.reserved.has(p));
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

  it("when the database refuses to point the profile at the new photo, the uploaded file goes again", async () => {
    const { service, state } = fake();
    state.failSet = true;
    await expect(service.set(jpeg(512, 512))).rejects.toThrow();
    expect(state.files.size).toBe(0);
    expect(state.dbList).toEqual([]);
  });

  it("refused while my account is being deleted: the upload goes again, and the photo I had stays named", async () => {
    const { service, state } = fake();
    await service.set(jpeg(512, 512));
    const first = state.paths.get("me")!;
    state.failSet = true;
    await expect(service.set(jpeg(400, 400))).rejects.toThrow();
    expect(state.paths.get("me")).toBe(first);
    expect([...state.files.keys()]).toEqual([first]);
  });

  it("a replaced or removed photo whose file can't be removed: the change still stands", async () => {
    const { service, state } = fake();
    await service.set(jpeg(512, 512));
    const first = state.paths.get("me")!;
    state.failRemove = true;
    await service.set(jpeg(400, 400));
    const second = state.paths.get("me")!;
    expect(second).not.toBe(first);
    await service.remove();
    expect(state.paths.get("me")).toBeNull();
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

  it("a new photo is reserved before it is stored, and the reservation goes when it is on my profile", async () => {
    const { service, state } = fake();
    state.db0089 = true;
    await service.set(jpeg(512, 512));
    const path = state.paths.get("me")!;
    expect(state.listedAtUpload).toEqual([[path]]);
    expect(state.dbList).toEqual([]);
    expect(state.reserved.size).toBe(0);
  });

  it("while my account is being deleted the reservation is refused, and nothing is stored", async () => {
    const { service, state } = fake();
    state.db0089 = true;
    await service.set(jpeg(512, 512));
    const first = state.paths.get("me")!;
    state.deleting = true;
    await expect(service.set(jpeg(400, 400))).rejects.toMatchObject({ code: "CONFLICT" });
    expect(state.listedAtUpload).toHaveLength(1);
    expect([...state.files.keys()]).toEqual([first]);
    expect(state.paths.get("me")).toBe(first);
  });

  it("the deletion begins during the upload, the photo is refused and its removal fails: it stays reserved, so the deletion waits", async () => {
    const { service, state } = fake();
    state.db0089 = true;
    // the reservation is in; while the file is stored the deletion begins (from now on a new photo is refused), and
    // storage then fails to remove it
    state.duringUpload = () => {
      state.deleting = true;
      state.failRemove = true;
    };
    await expect(service.set(jpeg(512, 512))).rejects.toThrow("account_deleting");
    const [path] = state.dbList;
    expect(path).toMatch(/^me\/[0-9a-f-]{36}\.jpg$/);
    expect(state.reserved.has(path!)).toBe(true); // the last check counts it: not ready
    expect(state.files.has(path!)).toBe(true);
    expect(state.paths.get("me")).toBeNull();
  });

  it("refused and removed: the reservation is crossed off at once, so the deletion need not wait", async () => {
    const { service, state } = fake();
    state.db0089 = true;
    state.duringUpload = () => {
      state.deleting = true;
    };
    await expect(service.set(jpeg(512, 512))).rejects.toThrow("account_deleting");
    expect(state.dbList).toEqual([]);
    expect(state.files.size).toBe(0);
  });

  it("an upload that fails with nothing stored: nothing is named removed, so the reservation stays its 10 minutes", async () => {
    const { service, state } = fake();
    state.db0089 = true;
    state.failUpload = true;
    await expect(service.set(jpeg(512, 512))).rejects.toThrow("storage down");
    const [path] = state.dbList;
    expect(state.removed).toEqual([path]); // the removal was tried
    expect(state.reserved.has(path!)).toBe(true); // but proves nothing: a deletion waits, a change of photo leaves it
  });

  it("storage answers 502 and still writes the file after the removal found nothing: the reservation stays, and the file goes later", async () => {
    const { service, state } = fake();
    state.db0089 = true;
    state.failUpload = true; // the answer is lost: a 502 after the body arrived
    await expect(service.set(jpeg(512, 512))).rejects.toThrow("storage down");
    const [path] = state.dbList;
    state.files.set(path!, new Uint8Array([1])); // storage completes the write after the removal
    // still reserved: the last check of a deletion is not ready, and a change of photo meanwhile leaves it
    expect(state.reserved.has(path!)).toBe(true);
    state.failUpload = false;
    await service.set(jpeg(400, 400));
    expect(state.files.has(path!)).toBe(true);
    // after its 10 minutes it is an ordinary listed file: the next change of photo removes what landed
    state.reserved.delete(path!);
    await service.set(jpeg(300, 300));
    expect(state.files.has(path!)).toBe(false);
    expect(state.dbList).not.toContain(path);
  });

  it("the photo goes on my profile and the answer is lost: nothing is removed, and the photo is simply mine", async () => {
    const { service, state } = fake();
    state.db0089 = true;
    await service.set(jpeg(512, 512));
    const first = state.paths.get("me")!;
    state.loseAnswer = "after-commit";
    await expect(service.set(jpeg(400, 400))).rejects.toMatchObject({ code: "INTERNAL" });
    const now = state.paths.get("me")!;
    expect(now).not.toBe(first);
    expect(state.files.has(now)).toBe(true); // the photo my profile names is there
    expect(state.removed).not.toContain(now);
    expect(state.reserved.has(now)).toBe(false); // resolved with the commit, in the same transaction
    expect(state.dbList).toEqual([first]); // the photo it replaced is listed by the database, for the next change
    state.loseAnswer = null;
    await service.set(jpeg(300, 300));
    expect(state.files.has(first)).toBe(false);
    expect(state.files.has(now)).toBe(false); // replaced in turn, and only then removed
  });

  it("the answer is lost and nothing was written: nothing is removed here, the reservation stays, and the file goes after its 10 minutes", async () => {
    const { service, state } = fake();
    state.db0089 = true;
    state.loseAnswer = "before-commit";
    await expect(service.set(jpeg(512, 512))).rejects.toMatchObject({ code: "INTERNAL" });
    const [path] = state.dbList;
    expect(state.paths.get("me")).toBeNull();
    expect(state.removed).toEqual([]); // not removed: the outcome was unknown
    expect(state.files.has(path!)).toBe(true);
    expect(state.reserved.has(path!)).toBe(true); // a deletion's last check waits for it
    state.loseAnswer = null;
    await service.set(jpeg(400, 400));
    expect(state.files.has(path!)).toBe(true); // still reserved: a change of photo leaves it
    state.reserved.delete(path!); // its 10 minutes are over
    await service.set(jpeg(300, 300));
    expect(state.files.has(path!)).toBe(false);
    expect(state.dbList).not.toContain(path);
  });

  it("taking the photo off and the answer is lost: nothing is removed, and the person is told it failed", async () => {
    const { service, state } = fake();
    state.db0089 = true;
    await service.set(jpeg(512, 512));
    const first = state.paths.get("me")!;
    state.loseAnswer = "after-commit";
    await expect(service.remove()).rejects.toMatchObject({ code: "INTERNAL" });
    expect(state.files.has(first)).toBe(true);
    expect(state.dbList).toEqual([first]); // listed by the database: the next change removes it
  });

  it("reserves for as long as migration 0089 does", () => {
    const sql = readFileSync(
      join(
        import.meta.dirname,
        "../../../../../supabase/migrations/20270108000089_account_avatar_and_wish_merge.sql",
      ),
      "utf8",
    );
    const minutes = Number(
      /values \('user-avatars', p_path, p_user, clock_timestamp\(\) \+ interval '(\d+) minutes'\)/.exec(
        sql,
      )?.[1],
    );
    expect(minutes * 60_000).toBe(AVATAR_RESERVATION_MS);
  });

  it("a change of photo never removes another device's upload under way", async () => {
    const { service, state } = fake();
    state.db0089 = true;
    await service.set(jpeg(512, 512));
    state.dbList.push("me/other-device.jpg");
    state.reserved.add("me/other-device.jpg");
    await service.remove();
    expect(state.removed).not.toContain("me/other-device.jpg");
    expect(state.dbList).toEqual(["me/other-device.jpg"]);
  });

  it("the upload route may run for far less than a reservation lasts", () => {
    const route = readFileSync(
      join(import.meta.dirname, "../../app/api/v1/me/avatar/route.ts"),
      "utf8",
    );
    const seconds = Number(/^export const maxDuration = (\d+);\r?$/m.exec(route)?.[1]);
    expect(seconds).toBeGreaterThan(0);
    expect(seconds * 1_000 * 5).toBeLessThanOrEqual(AVATAR_RESERVATION_MS);
  });
});

describe("the answer to putting a photo on my profile: a refusal, or unknown", () => {
  /** The repository over a database that answers the profile update with this error. */
  function answering(status: number, code: string) {
    const chain = {
      update: () => chain,
      eq: () => chain,
      select: () => chain,
      maybeSingle: () => Promise.resolve({ data: null, error: { code, message: "x" }, status }),
    };
    const db = { from: () => chain, storage: { from: () => ({}) } };
    return createAvatarRepository({ db } as unknown as Parameters<
      typeof createAvatarRepository
    >[0]);
  }

  it("only a refusal we know means nothing was committed", () => {
    for (const code of [
      "22023",
      "23505",
      "28000",
      "42501",
      "P0001",
      "40001",
      "40P01",
      "55P03",
      "57014",
    ])
      expect(profileUpdateRefused(400, code), code).toBe(true);
    for (const code of ["PGRST116", "PGRST204", "PGRST301"])
      expect(profileUpdateRefused(406, code), code).toBe(true);
    for (const code of [
      "08000",
      "08006",
      "08003",
      "40003",
      "57P01",
      "57P03",
      "53300",
      "58030",
      "XX000",
    ])
      expect(profileUpdateRefused(500, code), code).toBe(false);
    for (const code of [
      "PGRST000",
      "PGRST001",
      "PGRST002",
      "PGRST003",
      "PGRST999",
      "99999",
      "",
      "502",
    ])
      expect(profileUpdateRefused(503, code), code).toBe(false);
    // no answer at all: nothing is certain, whatever the code says
    expect(profileUpdateRefused(0, "42501")).toBe(false);
  });

  it("a known refusal is the refusal; a lost connection or 40003 is an unknown outcome, so the photo is kept reserved", async () => {
    await expect(answering(403, "42501").setPath("me", "me/a.jpg")).rejects.not.toBeInstanceOf(
      AvatarAssignmentUnknown,
    );
    await expect(answering(403, "42501").setPath("me", "me/a.jpg")).rejects.toBeInstanceOf(
      DomainError,
    );
    for (const code of ["08006", "40003", "57P01", "PGRST001"])
      await expect(answering(503, code).setPath("me", "me/a.jpg"), code).rejects.toBeInstanceOf(
        AvatarAssignmentUnknown,
      );
  });
});
