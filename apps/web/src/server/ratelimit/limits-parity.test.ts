import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LIMITS } from "./service";

const MIGRATIONS = fileURLToPath(new URL("../../../../../supabase/migrations/", import.meta.url));
/** Only a `create [or replace] function` statement defines it; a later grant or revoke on it does not. */
const DEFINES = /^\s*create\s+(?:or\s+replace\s+)?function\s+private\.app_rate_limits\(\)/im;

/** The rows of private.app_rate_limits() as the latest migration that defines it writes them. */
function databaseLimits() {
  const defining = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(path.join(MIGRATIONS, f), "utf8"))
    .filter((sql) => DEFINES.test(sql));
  const sql = defining.at(-1);
  if (!sql) throw new Error("no migration defines private.app_rate_limits()");
  const body =
    new RegExp(`${DEFINES.source}[\\s\\S]*?\\$\\$([\\s\\S]*?)\\$\\$`, "im").exec(sql)?.[1] ?? "";
  return [...body.matchAll(/\('([a-z_]+)',\s*(\d+),\s*(\d+)\)/g)].map((m) => ({
    bucket: m[1] ?? "",
    limit: Number(m[2]),
    windowSeconds: Number(m[3]),
  }));
}

describe("app budgets", () => {
  it("every LIMITS bucket has the same budget and window in the database, and nothing more", () => {
    const byBucket = (a: { bucket: string }, b: { bucket: string }) =>
      a.bucket.localeCompare(b.bucket);
    const app = Object.values(LIMITS)
      .map(({ bucket, limit, windowSeconds }) => ({ bucket, limit, windowSeconds }))
      .sort(byBucket);
    expect(databaseLimits().sort(byBucket)).toEqual(app);
  });

  it("takes only a definition as the defining migration, not a later grant or revoke", () => {
    expect(DEFINES.test("create function private.app_rate_limits()\n  returns table")).toBe(true);
    expect(DEFINES.test("create or replace function private.app_rate_limits() returns")).toBe(true);
    expect(
      DEFINES.test("revoke all on function private.app_rate_limits() from public, anon;"),
    ).toBe(false);
    expect(
      DEFINES.test("grant execute on function private.app_rate_limits() to service_role;"),
    ).toBe(false);
  });
});
