import { describe, expect, it } from "vitest";
import type { AccountAvatarStore, AccountContentStore } from "@/server/privileged/account-content";
import { FILE_BATCH, removeAccountAvatar, removeAccountContent, STEP_LIMIT } from "./content";

/** A database with `steps` steps of work left, each freeing `filesPerStep` files, and a clock each call moves on. */
function fakeStore(steps: number, filesPerStep: number, msPerCall = 1) {
  let clock = 0;
  let left = steps;
  let freed = 0;
  const listed: string[] = [];
  const removed: string[] = [];
  const log: string[] = [];
  const tick = () => (clock += msPerCall);
  const store: AccountContentStore = {
    async step(_userId, limit) {
      tick();
      expect(limit).toBe(STEP_LIMIT);
      if (left === 0) return { done: true };
      left--;
      for (let i = 0; i < filesPerStep; i++) listed.push(`h/${freed++}.jpg`);
      log.push("step");
      return { done: false };
    },
    async takeFiles(_userId, limit) {
      tick();
      expect(limit).toBe(FILE_BATCH);
      return listed.slice(0, limit);
    },
    async removeFiles(paths) {
      tick();
      expect(paths.length).toBeLessThanOrEqual(100);
      removed.push(...paths);
    },
    async filesDone(_userId, paths) {
      tick();
      for (const p of paths) listed.splice(listed.indexOf(p), 1);
      log.push(`done ${paths.length}`);
    },
    async ready() {
      return { ready: left === 0 && listed.length === 0, stuck: [] };
    },
  };
  return { store, now: () => clock, removed, listed, log, left: () => left };
}

describe("taking a person's content out for their account deletion", () => {
  it("removes the files a step freed before the next step, and stops when the database says it is done", async () => {
    const db = fakeStore(2, 3);
    await expect(
      removeAccountContent(db.store, "me", { budgetMs: 1000, now: db.now }),
    ).resolves.toBe("done");
    expect(db.log).toEqual(["step", "done 3", "step", "done 3"]);
    expect(db.removed).toHaveLength(6);
    expect(db.listed).toEqual([]);
  });

  it("sends many files in batches and in storage calls of at most 100", async () => {
    const db = fakeStore(1, 1234);
    await expect(
      removeAccountContent(db.store, "me", { budgetMs: 10_000, now: db.now }),
    ).resolves.toBe("done");
    expect(db.log).toEqual(["step", ...Array<string>(12).fill("done 100"), "done 34"]);
    expect(new Set(db.removed).size).toBe(1234);
  });

  it("stops when its time is up, and the next try carries on where it stopped until everything is gone", async () => {
    const db = fakeStore(50, 2, 10);
    await expect(
      removeAccountContent(db.store, "me", { budgetMs: 100, now: db.now }),
    ).resolves.toBe("unfinished");
    const afterFirst = db.left();
    expect(afterFirst).toBeGreaterThan(0);
    expect(afterFirst).toBeLessThan(50); // it made progress
    let tries = 1;
    while (
      (await removeAccountContent(db.store, "me", { budgetMs: 100, now: db.now })) === "unfinished"
    )
      tries++;
    expect(tries).toBeGreaterThan(1);
    expect(db.left()).toBe(0);
    expect(db.listed).toEqual([]);
    expect(new Set(db.removed).size).toBe(100);
  });

  it("looks at its time between storage calls, so a large batch never runs far past it, and keeps what is left listed", async () => {
    const db = fakeStore(1, 500, 10);
    await expect(removeAccountContent(db.store, "me", { budgetMs: 45, now: db.now })).resolves.toBe(
      "unfinished",
    );
    expect(db.removed).toHaveLength(100); // one storage call, crossed off at once
    expect(db.listed).toHaveLength(400); // the rest still listed, for the next try
  });

  it("does not cross files off when storage refuses them: they stay listed for the next try", async () => {
    const db = fakeStore(1, 2);
    db.store.removeFiles = async () => {
      throw new Error("storage remove failed");
    };
    await expect(
      removeAccountContent(db.store, "me", { budgetMs: 1000, now: db.now }),
    ).rejects.toThrow("storage remove failed");
    expect(db.listed).toHaveLength(2);
  });
});

/** The database's list of profile-photo files for this person (0089), or none at all (`null`: before 0089). */
function fakeAvatars(listed: string[] | null) {
  const log: string[] = [];
  const store: AccountAvatarStore = {
    async take() {
      log.push("take");
      return listed === null ? null : [...listed];
    },
    async remove(paths) {
      log.push(`remove ${paths.length}`);
    },
    async done(_userId, paths) {
      for (const p of paths) listed!.splice(listed!.indexOf(p), 1);
      log.push(`done ${paths.length}`);
    },
  };
  return { store, log, listed: () => listed };
}

describe("taking a person's profile photo out for their account deletion", () => {
  it("removes every file the database listed, in storage calls of at most 100, and crosses each off", async () => {
    const files = Array.from({ length: 150 }, (_, i) => `me/${i}.jpg`);
    const db = fakeAvatars(files);
    let before = 0;
    await removeAccountAvatar(db.store, "me", async () => {
      before++;
    });
    expect(db.log).toEqual(["take", "remove 100", "done 100", "remove 50", "done 50"]);
    expect(db.listed()).toEqual([]);
    expect(before).toBe(0);
  });

  it("before migration 0089, or without the service role, removes the file the profile names, as before", async () => {
    let before = 0;
    const purge = async () => {
      before++;
    };
    await removeAccountAvatar(fakeAvatars(null).store, "me", purge);
    await removeAccountAvatar(null, "me", purge);
    expect(before).toBe(2);
  });

  it("keeps files listed when storage refuses them, and says so", async () => {
    const db = fakeAvatars(["me/a.jpg"]);
    db.store.remove = async () => {
      throw new Error("storage remove failed");
    };
    await expect(removeAccountAvatar(db.store, "me", async () => {})).rejects.toThrow(
      "storage remove failed",
    );
    expect(db.listed()).toEqual(["me/a.jpg"]);
  });
});
