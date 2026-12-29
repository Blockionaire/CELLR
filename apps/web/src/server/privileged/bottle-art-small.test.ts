import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminSession } from "@/server/admin/access";
import type { Db } from "@/server/db/clients";
import { createBottleLibraryRepository } from "@/server/bottle-library/repository";

/** The small versions of bottle pictures (20270118000099): made once, added beside the picture, served in its place. */
vi.mock("server-only", () => ({}));
vi.mock("@/server/log", () => ({ logError: vi.fn() }));
vi.mock("@/server/admin/access", () => ({ assertAdmin: vi.fn() }));

interface Art {
  id: string;
  wine_id: string;
  path: string;
  small_path: string | null;
  content_type: string;
}
/** One table, one bucket, and a wine; what the server asks of them and no more. */
const db = {
  art: [] as Art[],
  files: new Map<string, string>(),
  status: "canonical",
  /** A database without the step: every question that names the column fails. */
  old: false,
  refuses: false,
  /** The next change of a row gets no answer. */
  drops: false,
};
const missing = { code: "42703", message: "column wine_bottle_art.small_path does not exist" };

const table = (name: string) => {
  const tests: ((row: Art) => boolean)[] = [];
  let columns = "";
  let change: Partial<Art> | null = null;
  let most = Infinity;
  const run = () => {
    if (db.old && (change?.small_path || columns.includes("small_path") || tests.length > 1))
      return { data: null, count: null, error: missing };
    if (change && db.drops) {
      db.drops = false;
      return { data: null, count: null, error: { code: "", message: "fetch failed" } };
    }
    const all = db.art
      .filter((row) => tests.every((t) => t(row)))
      .sort((a, b) => a.id.localeCompare(b.id));
    const data = all.slice(0, most).map((row) => ({ ...row }));
    if (change) for (const row of all) Object.assign(row, change);
    return { data, count: all.length, error: null };
  };
  const query = {
    select: (what: string) => ((columns ||= what), query),
    update: (to: Partial<Art>) => ((change = to), query),
    eq: (key: keyof Art, value: unknown) => (tests.push((r) => r[key] === value), query),
    is: (key: keyof Art, value: null) => {
      if (db.old) columns = "small_path";
      tests.push((r) => r[key] === value);
      return query;
    },
    gt: (key: keyof Art, value: string) => (tests.push((r) => String(r[key]) > value), query),
    order: () => query,
    limit: (n: number) => ((most = n), query),
    maybeSingle: async () => {
      if (name === "wines") return { data: { status: db.status }, error: null };
      const { data, error } = run();
      return { data: data?.[0] ?? null, error };
    },
    then: (done: (r: ReturnType<typeof run>) => unknown) => Promise.resolve(run()).then(done),
  };
  return query;
};
const client = {
  from: table,
  rpc: vi.fn(async (_fn: string, args: Record<string, string>) => {
    db.art.push({
      id: "new",
      wine_id: args.p_wine!,
      path: args.p_path!,
      small_path: null,
      content_type: args.p_type!,
    });
    return { data: "new", error: null };
  }),
  storage: {
    from: () => ({
      upload: async (path: string, bytes: Uint8Array) => {
        if (db.refuses && path.endsWith(".webp")) return { error: { message: "mime type" } };
        db.files.set(path, new TextDecoder().decode(bytes));
        return { error: null };
      },
      download: async (path: string) =>
        db.files.has(path)
          ? { data: new Blob([db.files.get(path)!]), error: null }
          : { data: null, error: { message: "not found" } },
      remove: async (paths: string[]) => {
        for (const path of paths) db.files.delete(path);
        return { error: null };
      },
    }),
  },
};
vi.mock("./client", () => ({ createServiceClient: () => client }));
const { addBottleArt, makeMissingSmallArt } = await import("./bottle-library");

const session = { userId: "admin" } as AdminSession;
const bytes = (text: string) => new TextEncoder().encode(text);
const text = (b: Uint8Array) => new TextDecoder().decode(b);
const small = async (picture: Uint8Array) =>
  text(picture) === "odd" ? null : bytes(`small ${text(picture)}`);
const later = () => Date.now() + 60_000;
const put = (id: string, content = id) => {
  db.art.push({
    id,
    wine_id: "w",
    path: `w/${id}.png`,
    small_path: null,
    content_type: "image/png",
  });
  db.files.set(`w/${id}.png`, content);
};
const smallOf = (id: string) => db.files.get(db.art.find((a) => a.id === id)?.small_path ?? "");

beforeEach(() => {
  db.art.length = 0;
  db.files.clear();
  db.status = "canonical";
  db.old = db.refuses = db.drops = false;
});

describe("at the upload", () => {
  const picture = { bytes: bytes("a"), type: "image/png" as const, width: 600, height: 1800 };

  it("the small version is kept beside the picture, in its wine's folder", async () => {
    expect(await addBottleArt(session, "w", picture, "", bytes("small a"))).toBe("new");
    expect(db.art[0]!.small_path).toBe("w/new-small.webp");
    expect([...db.files.values()].sort()).toEqual(["a", "small a"]);
  });

  it.each(["refuses", "old"] as const)(
    "is as good when the small one cannot be kept (%s), and leaves no file without a row",
    async (why) => {
      // before the step the bucket refuses the file as well: both come with it
      db[why] = db.refuses = true;
      expect(await addBottleArt(session, "w", picture, "", bytes("small a"))).toBe("new");
      expect(db.art[0]!.small_path).toBeNull();
      expect([...db.files.values()]).toEqual(["a"]);
    },
  );
});

describe("for the pictures from before", () => {
  it("makes the missing ones a few at a time, goes on after the last, and passes by one that cannot be made", async () => {
    for (const id of ["a", "b", "c", "d"]) put(id, id === "b" ? "odd" : id);
    const first = await makeMissingSmallArt(session, small, {
      after: null,
      limit: 2,
      deadline: later(),
    });
    expect(first).toEqual({ made: 1, failed: 1, left: 2, next: "b" });
    expect(
      await makeMissingSmallArt(session, small, { after: "b", limit: 2, deadline: later() }),
    ).toEqual({ made: 2, failed: 0, left: 0, next: null });
    expect(["a", "b", "c", "d"].map(smallOf)).toEqual(["small a", undefined, "small c", "small d"]);
    // the pictures themselves are as they were, and a second time there is only the odd one
    expect(db.files.get("w/a.png")).toBe("a");
    expect(await makeMissingSmallArt(session, small, { after: null, deadline: later() })).toEqual({
      made: 0,
      failed: 1,
      left: 0,
      next: null,
    });
  });

  it("counts one that another admin made at the same moment for neither, and leaves its file", async () => {
    put("a");
    put("b");
    const other = async (picture: Uint8Array) => {
      const row = db.art.find((a) => a.id === text(picture))!;
      if (row.id === "a") {
        row.small_path = "w/a-small.webp";
        db.files.set("w/a-small.webp", "small a");
      }
      return small(picture);
    };
    expect(await makeMissingSmallArt(session, other, { after: null, deadline: later() })).toEqual({
      made: 1,
      failed: 0,
      left: 0,
      next: null,
    });
    expect([smallOf("a"), smallOf("b")]).toEqual(["small a", "small b"]);
  });

  it("writes over a file that was stored and never recorded, and removes it when its picture is gone", async () => {
    put("a");
    db.drops = true;
    const run = () => makeMissingSmallArt(session, small, { after: null, deadline: later() });
    expect(await run()).toMatchObject({ made: 0, failed: 1 });
    expect([...db.files.keys()]).toEqual(["w/a.png", "w/a-small.webp"]);
    expect(await run()).toMatchObject({ made: 1, failed: 0 });
    expect([...db.files.keys()]).toEqual(["w/a.png", "w/a-small.webp"]);
    put("b");
    const gone = async (picture: Uint8Array) => {
      db.art.splice(1, 1);
      db.files.delete("w/b.png");
      return small(picture);
    };
    expect(await makeMissingSmallArt(session, gone, { after: null, deadline: later() })).toEqual({
      made: 0,
      failed: 0,
      left: 0,
      next: null,
    });
    expect([...db.files.keys()]).toEqual(["w/a.png", "w/a-small.webp"]);
  });

  it("begins none after its deadline, and says where to go on", async () => {
    put("a");
    expect(await makeMissingSmallArt(session, small, { after: null, deadline: 0 })).toEqual({
      made: 0,
      failed: 0,
      left: 1,
      next: null,
    });
    expect(db.files.size).toBe(1);
  });

  it("says so when the database step is not taken", async () => {
    put("a");
    db.old = true;
    expect(await makeMissingSmallArt(session, small, { after: null, deadline: later() })).toBe(
      "missing",
    );
  });
});

describe("served", () => {
  const file = async (size: "full" | "small") => {
    const found = await createBottleLibraryRepository(client as unknown as Db, {} as never).artFile(
      "a",
      size,
    );
    return found && { ...found, bytes: text(found.bytes) };
  };

  it("is the small one when asked for, and the picture itself otherwise", async () => {
    put("a");
    db.art[0]!.small_path = "w/a-small.webp";
    db.files.set("w/a-small.webp", "small a");
    expect(await file("small")).toEqual({
      bytes: "small a",
      type: "image/webp",
      shared: true,
      asAsked: true,
    });
    expect(await file("full")).toMatchObject({ bytes: "a", type: "image/png", asAsked: true });
    db.status = "provisional";
    expect(await file("small")).toMatchObject({ bytes: "small a", shared: false });
  });

  it("falls back to the picture itself, said to be for now: none made, its file gone, or no such column", async () => {
    put("a");
    const itself = { bytes: "a", type: "image/png", shared: true, asAsked: false };
    expect(await file("small")).toEqual(itself);
    db.art[0]!.small_path = "w/gone.webp";
    expect(await file("small")).toEqual(itself);
    db.old = true;
    expect(await file("small")).toEqual(itself);
  });
});
