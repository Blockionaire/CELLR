import { describe, expect, it, vi } from "vitest";
import {
  isPhotoPath,
  purgeExpiredRaws,
  sweepOrphanPhotos,
  type MaintenanceDb,
  type RetentionReport,
} from "./bottle-photo-maintenance";

// Everything here runs against a stand-in bucket and a stand-in database. Real Supabase Storage is not exercised.

const A = "0b6f2c1e-6a1d-4f7e-9a3b-2c4d5e6f7a8b";
const B = "9c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const NOW = new Date("2026-12-02T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

/** A stand-in bucket: files by full path with their creation time; folders are listed without an id, as Storage does. */
function bucket(
  files: Record<string, string | null>,
  fail: { list?: string | true; remove?: boolean } = {},
) {
  const kept = new Map(Object.entries(files));
  const removals: string[][] = [];
  return {
    kept,
    removals,
    async list(path: string, options: { limit: number; offset: number }) {
      if (fail.list === true || fail.list === path)
        return { data: null, error: { message: "list down" } };
      const prefix = path === "" ? "" : `${path}/`;
      const names = new Map<string, { id: string | null; created_at: string | null }>();
      for (const [f, created] of [...kept].sort(([x], [y]) => x.localeCompare(y))) {
        if (!f.startsWith(prefix)) continue;
        const [first, ...rest] = f.slice(prefix.length).split("/");
        names.set(
          first!,
          rest.length ? { id: null, created_at: null } : { id: f, created_at: created },
        );
      }
      const data = [...names]
        .slice(options.offset, options.offset + options.limit)
        .map(([name, v]) => ({ name, ...v }));
      return { data, error: null };
    },
    async remove(gone: string[]) {
      removals.push(gone);
      if (fail.remove) return { error: { message: "remove down" } };
      for (const p of gone) kept.delete(p);
      return { error: null };
    },
  };
}

const NO_REPORT: RetentionReport = {
  configured: { rejectedDays: null, publishedDays: null },
  due: { rejected: 0, published: 0, photos: 0 },
  preview: { rejected: 0, published: 0, photos: 0 },
};

function database(named: Record<string, string[] | null>, more: Partial<MaintenanceDb> = {}) {
  return {
    namedPaths: vi.fn(async (user: string) => named[user] ?? null),
    retentionReport: vi.fn(async () => NO_REPORT),
    purgeRaws: vi.fn(async () => ({ enabled: false, purged: 0, paths: [] as string[] })),
    ...more,
  } satisfies MaintenanceDb;
}

describe("a path where the app stores a photo", () => {
  it("is a person's folder and one plain file name, nothing else", () => {
    expect(isPhotoPath(`${A}/x.jpg`)).toBe(true);
    for (const odd of ["x.jpg", `${A}/`, `${A}/a/b.jpg`, `${A}/..`, "../x.jpg", `nobody/x.jpg`, ""])
      expect(isPhotoPath(odd)).toBe(false);
  });
});

describe("sweeping files no row names", () => {
  const files = {
    [`${A}/row.jpg`]: hoursAgo(500),
    [`${A}/orphan-old.jpg`]: hoursAgo(30),
    [`${A}/orphan-new.jpg`]: hoursAgo(2),
    [`${B}/theirs.jpg`]: hoursAgo(900),
  };
  const named = { [A]: [`${A}/row.jpg`], [B]: [`${B}/theirs.jpg`] };

  it("a dry run counts and removes nothing", async () => {
    const store = bucket(files);
    const result = await sweepOrphanPhotos(store, database(named), { now: NOW });
    expect(result).toMatchObject({
      applied: false,
      folders: 2,
      skipped: 0,
      files: 4,
      orphans: 1,
      young: 1,
      removed: 0,
      errors: [],
    });
    expect(store.removals).toEqual([]);
    expect(store.kept.size).toBe(4);
  });

  it("with apply: only the file without a row that is past the grace period goes", async () => {
    const store = bucket(files);
    const result = await sweepOrphanPhotos(store, database(named), { now: NOW, apply: true });
    expect(result).toMatchObject({ applied: true, orphans: 1, young: 1, removed: 1 });
    expect([...store.kept.keys()].sort()).toEqual(
      [`${A}/row.jpg`, `${A}/orphan-new.jpg`, `${B}/theirs.jpg`].sort(),
    );
  });

  it("a longer grace period keeps more; one under an hour is refused outright", async () => {
    const store = bucket(files);
    expect(
      (await sweepOrphanPhotos(store, database(named), { now: NOW, apply: true, graceHours: 48 }))
        .removed,
    ).toBe(0);
    await expect(
      sweepOrphanPhotos(store, database(named), { now: NOW, apply: true, graceHours: 0 }),
    ).rejects.toThrow(/grace period/);
    expect(store.kept.size).toBe(4);
  });

  it("a folder whose rows cannot be read is skipped whole: nothing in it is removed", async () => {
    const store = bucket(files);
    const result = await sweepOrphanPhotos(store, database({ [B]: named[B] }), {
      now: NOW,
      apply: true,
    });
    expect(result).toMatchObject({ folders: 2, skipped: 1, removed: 0 });
    expect(result.errors).toHaveLength(1);
    expect(store.kept.size).toBe(4);
  });

  it("the same when asking the database throws", async () => {
    const store = bucket(files);
    const db = database(named, {
      namedPaths: vi.fn(async () => {
        throw new Error("db down");
      }),
    });
    expect(await sweepOrphanPhotos(store, db, { now: NOW, apply: true })).toMatchObject({
      skipped: 2,
      removed: 0,
    });
    expect(store.removals).toEqual([]);
  });

  it("a file that gained a row between the look and the removal stays", async () => {
    const store = bucket(files);
    const namedPaths = vi
      .fn<MaintenanceDb["namedPaths"]>()
      .mockImplementation(async (user) => named[user as keyof typeof named] ?? null);
    // person A: first answer without the file, second answer (right before removing) with it
    namedPaths.mockResolvedValueOnce([`${A}/row.jpg`]);
    namedPaths.mockResolvedValueOnce([`${A}/row.jpg`, `${A}/orphan-old.jpg`]);
    const result = await sweepOrphanPhotos(store, database(named, { namedPaths }), {
      now: NOW,
      apply: true,
    });
    expect(result).toMatchObject({ orphans: 1, removed: 0 });
    expect(store.kept.has(`${A}/orphan-old.jpg`)).toBe(true);
  });

  it("keeps a file without a creation time, a file in a deeper folder, and anything outside a person's folder", async () => {
    const store = bucket({
      [`${A}/undated.jpg`]: null,
      [`${A}/deeper/x.jpg`]: hoursAgo(900),
      "stray.jpg": hoursAgo(900),
      "not-a-person/x.jpg": hoursAgo(900),
    });
    const result = await sweepOrphanPhotos(store, database({ [A]: [], "not-a-person": [] }), {
      now: NOW,
      apply: true,
    });
    expect(result).toMatchObject({ folders: 2, skipped: 1, orphans: 0, young: 1, removed: 0 });
    expect(store.kept.size).toBe(4);
  });

  it("stops and says so when the bucket, or one folder, cannot be listed", async () => {
    const none = await sweepOrphanPhotos(bucket(files, { list: true }), database(named), {
      now: NOW,
      apply: true,
    });
    expect(none).toMatchObject({ folders: 0, removed: 0 });
    expect(none.errors).toHaveLength(1);
    const store = bucket(files, { list: A });
    const one = await sweepOrphanPhotos(store, database(named), { now: NOW, apply: true });
    expect(one).toMatchObject({ folders: 2, skipped: 1, removed: 0 });
    expect(store.kept.size).toBe(4);
  });

  it("a removal that fails is reported and counted as not removed", async () => {
    const store = bucket(files, { remove: true });
    const result = await sweepOrphanPhotos(store, database(named), { now: NOW, apply: true });
    expect(result).toMatchObject({ orphans: 1, removed: 0 });
    expect(result.errors).toHaveLength(1);
  });

  it("pages through a large folder", async () => {
    const many = Object.fromEntries(
      Array.from({ length: 230 }, (_, i) => [
        `${A}/${String(i).padStart(3, "0")}.jpg`,
        hoursAgo(50),
      ]),
    );
    const store = bucket(many);
    const result = await sweepOrphanPhotos(store, database({ [A]: [`${A}/000.jpg`] }), {
      now: NOW,
      apply: true,
    });
    expect(result).toMatchObject({ files: 230, orphans: 229, removed: 229 });
    expect([...store.kept.keys()]).toEqual([`${A}/000.jpg`]);
    expect(store.removals.map((r) => r.length)).toEqual([100, 100, 29]);
  });
});

describe("the retention purge of raw photos", () => {
  const due: RetentionReport = {
    configured: { rejectedDays: 90, publishedDays: null },
    due: { rejected: 2, published: 0, photos: 3 },
    preview: { rejected: 0, published: 0, photos: 0 },
  };

  it("as shipped (no period set): reports, and never purges, even with apply", async () => {
    const store = bucket({ [`${A}/a.jpg`]: hoursAgo(9000) });
    const db = database({});
    const result = await purgeExpiredRaws(store, db, { apply: true });
    expect(result).toMatchObject({ applied: true, enabled: false, purged: 0, filesRemoved: 0 });
    expect(db.purgeRaws).not.toHaveBeenCalled();
    expect(store.removals).toEqual([]);
  });

  it("a dry run with a period set: says what is due and changes nothing", async () => {
    const store = bucket({ [`${A}/a.jpg`]: hoursAgo(9000) });
    const db = database({}, { retentionReport: vi.fn(async () => due) });
    const result = await purgeExpiredRaws(store, db);
    expect(result).toMatchObject({ applied: false, enabled: true, due: due.due, purged: 0 });
    expect(db.purgeRaws).not.toHaveBeenCalled();
    expect(store.kept.size).toBe(1);
  });

  it("a preview asks about periods without setting them, and without purging", async () => {
    const retentionReport = vi.fn(async () => ({
      ...NO_REPORT,
      preview: { rejected: 4, published: 1, photos: 9 },
    }));
    const db = database({}, { retentionReport });
    const result = await purgeExpiredRaws(bucket({}), db, {
      apply: true,
      preview: { rejectedDays: 90, publishedDays: 30 },
    });
    expect(retentionReport).toHaveBeenCalledWith(90, 30);
    expect(result).toMatchObject({ enabled: false, purged: 0, preview: { photos: 9 } });
    expect(db.purgeRaws).not.toHaveBeenCalled();
  });

  it("with apply and a period set: the database goes first, then exactly the files it named", async () => {
    const store = bucket({
      [`${A}/a.jpg`]: hoursAgo(9000),
      [`${A}/b.jpg`]: hoursAgo(9000),
      [`${B}/keep.jpg`]: hoursAgo(9000),
    });
    const purgeRaws = vi
      .fn<MaintenanceDb["purgeRaws"]>()
      .mockResolvedValueOnce({ enabled: true, purged: 2, paths: [`${A}/a.jpg`, `${A}/b.jpg`] })
      .mockResolvedValue({ enabled: true, purged: 0, paths: [] });
    const db = database({}, { retentionReport: vi.fn(async () => due), purgeRaws });
    const result = await purgeExpiredRaws(store, db, { apply: true, batch: 10 });
    expect(result).toMatchObject({ purged: 2, filesRemoved: 2, filesLeft: 0, errors: [] });
    expect(purgeRaws).toHaveBeenCalledWith(10);
    expect([...store.kept.keys()]).toEqual([`${B}/keep.jpg`]);
  });

  it("files that cannot be removed are counted as left (the sweep takes them), not as removed", async () => {
    const store = bucket({ [`${A}/a.jpg`]: hoursAgo(9000) }, { remove: true });
    const purgeRaws = vi
      .fn<MaintenanceDb["purgeRaws"]>()
      .mockResolvedValueOnce({ enabled: true, purged: 1, paths: [`${A}/a.jpg`] })
      .mockResolvedValue({ enabled: true, purged: 0, paths: [] });
    const db = database({}, { retentionReport: vi.fn(async () => due), purgeRaws });
    const result = await purgeExpiredRaws(store, db, { apply: true });
    expect(result).toMatchObject({ purged: 1, filesRemoved: 0, filesLeft: 1 });
    expect(result.errors).toHaveLength(1);
  });

  it("never removes a path that is not a photo file, whatever the database answers", async () => {
    const store = bucket({ "stray.jpg": hoursAgo(9000), [`${A}/a.jpg`]: hoursAgo(9000) });
    const purgeRaws = vi
      .fn<MaintenanceDb["purgeRaws"]>()
      .mockResolvedValueOnce({
        enabled: true,
        purged: 1,
        paths: ["stray.jpg", `${A}/../${B}/x.jpg`, `${A}/a.jpg`],
      })
      .mockResolvedValue({ enabled: true, purged: 0, paths: [] });
    const db = database({}, { retentionReport: vi.fn(async () => due), purgeRaws });
    const result = await purgeExpiredRaws(store, db, { apply: true });
    expect(store.removals).toEqual([[`${A}/a.jpg`]]);
    expect(result.errors).toHaveLength(1);
  });

  it("ends after a bounded number of batches, and when the report cannot be read does nothing", async () => {
    const purgeRaws = vi.fn(async () => ({ enabled: true, purged: 1, paths: [] as string[] }));
    const db = database({}, { retentionReport: vi.fn(async () => due), purgeRaws });
    await purgeExpiredRaws(bucket({}), db, { apply: true, maxBatches: 3 });
    expect(purgeRaws).toHaveBeenCalledTimes(3);
    const blind = database({}, { retentionReport: vi.fn(async () => null) });
    const result = await purgeExpiredRaws(bucket({}), blind, { apply: true });
    expect(result).toMatchObject({ enabled: false, purged: 0 });
    expect(blind.purgeRaws).not.toHaveBeenCalled();
    expect(result.errors).toHaveLength(1);
  });
});
