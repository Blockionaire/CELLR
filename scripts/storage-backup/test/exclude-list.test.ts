import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runBackup } from "../src/backup";
import { UsageError } from "../src/errors";
import { parseExcludeList } from "../src/exclude-list";
import { objectId } from "../src/paths";
import { runRestore } from "../src/restore";
import { bytes, clock, fakeKey, logger, makeClient, REF, TARGET_REF, tempDir } from "./helpers";
import { MockStorage } from "./mock-storage";

describe("restore --exclude-list (the privacy ledger's exclusions, BACKUP-RECOVERY §7.6)", () => {
  let source: MockStorage;
  let target: MockStorage;
  beforeEach(async () => {
    source = await new MockStorage().start();
    target = await new MockStorage().start();
    target.key = fakeKey("secret", "targetkey00000000000");
  });
  afterEach(async () => {
    await source.stop();
    await target.stop();
  });

  it("parses one [bucket, key] per line and refuses anything else", () => {
    const set = parseExcludeList('["user-avatars","u1/a.jpg"]\n\n["bottle-images","h/b c.jpg"]\n');
    expect([...set]).toEqual([
      objectId("user-avatars", "u1/a.jpg"),
      objectId("bottle-images", "h/b c.jpg"),
    ]);
    expect(() => parseExcludeList("user-avatars/u1/a.jpg")).toThrow(UsageError);
    expect(() => parseExcludeList('["only-one"]')).toThrow(UsageError);
  });

  it("never brings back a listed object, and says how many were left out", async () => {
    source.addBucket("bottle-images");
    source.put("bottle-images", "h1/keep.jpg", bytes(1));
    source.put("bottle-images", "h1/deleted.jpg", bytes(2));
    const backup = await runBackup({
      client: makeClient(source),
      outRoot: await tempDir(),
      projectRef: REF,
      concurrency: 2,
      md5Policy: "strict",
      logger,
      now: clock(),
    });
    expect(backup.exitCode).toBe(0);
    const r = await runRestore({
      dir: backup.dir,
      client: makeClient(target, { ref: TARGET_REF, mode: "restore", allowUpsert: false }),
      target: { origin: target.origin, projectRef: TARGET_REF, isLoopback: true },
      execute: true,
      onExisting: "skip",
      concurrency: 2,
      reportRoot: await tempDir("cellr-restore-reports-"),
      logger,
      now: clock(Date.UTC(2026, 10, 17)),
      excludeList: parseExcludeList('["bottle-images","h1/deleted.jpg"]\n'),
    });
    expect(r.exitCode).toBe(0);
    expect(target.get("bottle-images", "h1/keep.jpg")).toBeTruthy();
    expect(target.get("bottle-images", "h1/deleted.jpg")).toBeUndefined();
    expect(r.notes.join("\n")).toMatch(/1 object\(s\) of the backup are on the exclusion list/);
  });
});
