import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { removeOwnContent } = await import("./content");
type Repo = Parameters<typeof removeOwnContent>[0];

/**
 * A household as the database and storage hold it: photos with their files, the bottles that wear them, and notes.
 * Only what the person is allowed to see of it (their own photos) comes back from myImages, as row-level security and
 * the created_by filter make it.
 */
function household(photos: number, options: { refuseFilesOnce?: boolean } = {}) {
  const mine = Array.from({ length: photos }, (_, i) => ({
    id: `img-${String(i).padStart(3, "0")}`,
    paths: [`h/${i}.jpg`, `h/${i}.web.jpg`, ...(i % 2 ? [`h/${i}.texture.jpg`] : [])],
  }));
  const state = {
    rows: new Set(mine.map((m) => m.id)),
    files: new Set(mine.flatMap((m) => m.paths)),
    // bottle id → [front, back]
    bottles: new Map<string, [string | null, string | null]>([
      ["b-1", ["img-000", "img-001"]],
      ["b-2", ["theirs", null]],
    ]),
    notesCleared: 0,
    calls: [] as string[],
  };
  let refuse = options.refuseFilesOnce ?? false;
  const repo: Repo = {
    async myImages() {
      state.calls.push("list");
      return mine.filter((m) => state.rows.has(m.id));
    },
    async unlinkImages(_h, ids) {
      state.calls.push(`unlink ${ids.length}`);
      for (const [id, [front, back]] of state.bottles)
        state.bottles.set(id, [
          front && ids.includes(front) ? null : front,
          back && ids.includes(back) ? null : back,
        ]);
    },
    async removeFiles(paths) {
      state.calls.push(`files ${paths.length}`);
      if (refuse) {
        refuse = false;
        throw new Error("storage remove failed: down");
      }
      // a file that is already gone is no error, as in Storage
      for (const p of paths) state.files.delete(p);
    },
    async deleteImages(_h, ids) {
      state.calls.push(`rows ${ids.length}`);
      // the database refuses while a bottle still wears the photo (NO ACTION)
      for (const [front, back] of state.bottles.values())
        if ((front && ids.includes(front)) || (back && ids.includes(back)))
          throw new Error("still worn");
      for (const id of ids) state.rows.delete(id);
    },
    async clearNotes() {
      state.calls.push("notes");
      state.notesCleared++;
    },
  };
  return { repo, state };
}

describe("taking what is mine out of a household I share, before the account goes", () => {
  it("lets the bottles go of my photos, removes every file of them, then the photos, then my notes", async () => {
    const { repo, state } = household(3);
    await removeOwnContent(repo, "h");
    expect(state.calls).toEqual(["list", "unlink 3", "files 7", "rows 3", "notes"]);
    expect(state.rows.size).toBe(0);
    expect(state.files.size).toBe(0);
    // the bottle keeps nothing of mine and shows the normal fallback; someone else's photo is untouched
    expect(state.bottles.get("b-1")).toEqual([null, null]);
    expect(state.bottles.get("b-2")).toEqual(["theirs", null]);
  });

  it("works in parts, so a large household never makes one huge request", async () => {
    const { repo, state } = household(250);
    await removeOwnContent(repo, "h");
    expect(state.calls.filter((c) => c.startsWith("unlink"))).toEqual([
      "unlink 100",
      "unlink 100",
      "unlink 50",
    ]);
    expect(state.calls.filter((c) => c.startsWith("rows"))).toEqual([
      "rows 100",
      "rows 100",
      "rows 50",
    ]);
    expect(
      Math.max(...state.calls.filter((c) => c.startsWith("files")).map((c) => +c.slice(6))),
    ).toBe(100);
    expect(state.files.size).toBe(0);
  });

  it("stops when storage refuses, with every photo still findable, and the next try finishes it", async () => {
    const { repo, state } = household(3, { refuseFilesOnce: true });
    await expect(removeOwnContent(repo, "h")).rejects.toThrow("storage remove failed");
    // nothing that cannot be finished: the rows are still there to find the files by, and no bottle wears them
    expect(state.rows.size).toBe(3);
    expect(state.bottles.get("b-1")).toEqual([null, null]);
    expect(state.notesCleared).toBe(0);
    await removeOwnContent(repo, "h");
    expect(state.rows.size).toBe(0);
    expect(state.files.size).toBe(0);
    expect(state.notesCleared).toBe(1);
  });

  it("is harmless to run again once everything is gone", async () => {
    const { repo, state } = household(2);
    await removeOwnContent(repo, "h");
    state.calls.length = 0;
    await removeOwnContent(repo, "h");
    expect(state.calls).toEqual(["list", "notes"]);
  });
});
