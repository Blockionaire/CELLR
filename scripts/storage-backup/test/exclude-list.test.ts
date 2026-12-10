import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runBackup } from "../src/backup";
import { UsageError } from "../src/errors";
import { parseExcludeList } from "../src/exclude-list";
import { objectId } from "../src/paths";
import { runRestore } from "../src/restore";
import { bytes, clock, fakeKey, logger, makeClient, REF, TARGET_REF, tempDir } from "./helpers";
import { MockStorage } from "./mock-storage";

const here = path.dirname(fileURLToPath(import.meta.url));
function cli(args: string[], env: Record<string, string>): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", path.join(here, "..", "cli.ts"), ...args],
      {
        cwd: path.join(here, ".."),
        env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...env },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let out = "";
    child.stdout.on("data", (d: Buffer) => (out += d.toString()));
    child.stderr.on("data", (d: Buffer) => (out += d.toString()));
    child.on("close", (code) => resolve({ code: code ?? -1, out }));
  });
}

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

  it("--only-rows-at-target and --exclude-list in ONE run (BACKUP-RECOVERY §7 step 4c): a dry run, then --execute --fill-missing", async () => {
    // the backup: four photos of one household
    source.addBucket("bottle-images");
    for (const [i, k] of ["keep", "excluded-with-row", "no-row", "excluded-no-row"].entries())
      source.put("bottle-images", `h1/${k}.jpg`, bytes(i + 1));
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
    // the restored database after the replays: a row (without its file) for keep.jpg only; the replays removed the
    // rows of no-row.jpg and of both files the ledger says were deleted
    target.addBucket("bottle-images");
    target.put("bottle-images", "h1/keep.jpg", bytes(1), { metadataOnly: true });
    const list = path.join(await tempDir(), "exclude.jsonl");
    await writeFile(
      list,
      '["bottle-images","h1/excluded-with-row.jpg"]\n["bottle-images","h1/excluded-no-row.jpg"]\n',
    );
    const reports = await tempDir("cellr-restore-reports-");
    const args = [
      "restore",
      backup.dir,
      "--url",
      target.origin,
      "--project-ref",
      TARGET_REF,
      "--only-rows-at-target",
      "--exclude-list",
      list,
      "--report-dir",
      reports,
    ];
    const env = { CELLR_RESTORE_SERVICE_KEY: target.key };
    const writes = () =>
      target.requests.filter((q) => q.method !== "GET" && !q.path.includes("/list/")).length;

    // without --fill-missing the dry run asks for attention (rows without a file); with it, it is clean
    const plain = await cli(args, env);
    expect(plain.out).toMatch(/RESULT: DRY RUN \(attention needed\)/);
    expect(plain.code).toBe(1);
    const dry = await cli([...args, "--fill-missing"], env);
    expect(dry.out).toMatch(/RESULT: DRY RUN {2}report/);
    expect(dry.code).toBe(0);
    expect(writes()).toBe(0);
    expect(target.get("bottle-images", "h1/keep.jpg")?.metadataOnly).toBe(true);

    const run = await cli([...args, "--execute", "--fill-missing"], env);
    expect(run.out).toMatch(/RESULT: VERIFIED/);
    expect(run.code).toBe(0);
    // kept: filled and read back
    expect(target.get("bottle-images", "h1/keep.jpg")?.metadataOnly).toBeFalsy();
    expect(target.get("bottle-images", "h1/keep.jpg")?.bytes.equals(bytes(1))).toBe(true);
    // excluded, and without a row: neither comes back
    for (const k of ["excluded-with-row", "no-row", "excluded-no-row"])
      expect(target.get("bottle-images", `h1/${k}.jpg`)).toBeUndefined();
    expect(target.count()).toBe(1);
    const reportOf = async (out: string) =>
      JSON.parse(
        await readFile(path.join(out.match(/report: (\S+)/)![1]!, "restore-report.json"), "utf8"),
      ) as {
        execute: boolean;
        onlyRowsAtTarget: boolean;
        excludeList: boolean;
        excluded: number;
        totals: Record<string, number>;
        items: { key: string; outcome: string }[];
        problems: string[];
      };
    // what the ledger's storage-done step reads (BACKUP-RECOVERY §7.6 step 8)
    const report = await reportOf(run.out);
    expect(report).toMatchObject({
      execute: true,
      onlyRowsAtTarget: true,
      excludeList: true,
      excluded: 2,
      totals: { filled: 1, restored: 0, "skipped-no-row": 1 },
      problems: [],
    });
    expect(report.items.map((i) => i.key).sort()).toEqual(["h1/keep.jpg", "h1/no-row.jpg"]);

    // a row for a file the ledger says was deleted (a replay that did not run): only the list keeps the file away,
    // and the run FAILS, naming it, so the step is never recorded as done
    target.put("bottle-images", "h1/excluded-with-row.jpg", bytes(2), { metadataOnly: true });
    const failed = await cli([...args, "--execute", "--fill-missing"], env);
    expect(failed.out).toMatch(/RESULT: FAILED/);
    expect(failed.code).toBe(1);
    expect(failed.out).toMatch(
      /excluded-with-row\.jpg: a row at the target for a file on the exclusion list/,
    );
    expect(target.get("bottle-images", "h1/excluded-with-row.jpg")?.metadataOnly).toBe(true);
    expect(target.get("bottle-images", "h1/no-row.jpg")).toBeUndefined();
  });
});
