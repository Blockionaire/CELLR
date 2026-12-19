import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LIMITS } from "./service";

const MIGRATIONS = fileURLToPath(new URL("../../../../../supabase/migrations/", import.meta.url));

/** The rows of private.app_rate_limits() as the latest migration that defines it writes them. */
function databaseLimits() {
  const defining = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(path.join(MIGRATIONS, f), "utf8"))
    .filter((sql) => /function private\.app_rate_limits\(\)/.test(sql));
  const sql = defining.at(-1);
  if (!sql) throw new Error("no migration defines private.app_rate_limits()");
  const body =
    /function private\.app_rate_limits\(\)[\s\S]*?\$\$([\s\S]*?)\$\$/.exec(sql)?.[1] ?? "";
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
});
