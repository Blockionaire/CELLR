import { describe, expect, it } from "vitest";
import { PROJECT_REF, refsOfDbUrl } from "../src/target";

const A = "abcdefghijklmnopqrst";
const B = "bcdefghijklmnopqrstu";

describe("the restored project's ref (hold --project-ref, review run 19 m-a)", () => {
  it("is 20 lowercase letters and digits", () => {
    expect(PROJECT_REF.test(A)).toBe(true);
    for (const bad of ["", "abc", `${A}x`, A.toUpperCase(), "abcdefghij-lmnopqrst"])
      expect(PROJECT_REF.test(bad), bad).toBe(false);
  });
  it("is read from a direct or a pooler connection string, so a typo in --project-ref is caught", () => {
    expect(refsOfDbUrl(`postgresql://postgres:x@db.${A}.supabase.co:5432/postgres`)).toEqual([A]);
    expect(
      refsOfDbUrl(
        `postgresql://postgres.${A}:x@aws-0-eu-central-1.pooler.supabase.com:6543/postgres`,
      ),
    ).toEqual([A]);
    // a host and a user that name two projects: both are returned, and hold refuses whichever it is given
    expect(
      refsOfDbUrl(`postgresql://postgres.${B}:x@db.${A}.supabase.co:5432/postgres`).sort(),
    ).toEqual([A, B].sort());
  });
  it("names nothing for a local database or an unreadable string", () => {
    expect(refsOfDbUrl("postgresql://postgres:x@127.0.0.1:54322/postgres")).toEqual([]);
    expect(refsOfDbUrl("not a url")).toEqual([]);
  });
});
