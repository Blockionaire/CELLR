import { describe, expect, it } from "vitest";
import { PROJECT_REF, projectOfDbUrl } from "../src/target";

const A = "abcdefghijklmnopqrst";
const B = "bcdefghijklmnopqrstu";
const refs = (s: string) => projectOfDbUrl(s).refs.sort();

describe("the restored project's ref (hold --project-ref, review runs 19 m-a and 20 n-1)", () => {
  it("is 20 lowercase letters and digits", () => {
    expect(PROJECT_REF.test(A)).toBe(true);
    for (const bad of ["", "abc", `${A}x`, A.toUpperCase(), "abcdefghij-lmnopqrst"])
      expect(PROJECT_REF.test(bad), bad).toBe(false);
  });

  it.each([
    ["a direct URL", `postgresql://postgres:x@db.${A}.supabase.co:5432/postgres`],
    ["the project host", `postgres://postgres:x@${A}.supabase.co:5432/postgres`],
    [
      "a pooler user",
      `postgresql://postgres.${A}:x@aws-0-eu-central-1.pooler.supabase.com:6543/postgres`,
    ],
    [
      "an UPPERCASE host",
      `postgresql://postgres:x@DB.${A.toUpperCase()}.SUPABASE.CO:5432/postgres`,
    ],
    ["a trailing-dot host", `postgresql://postgres:x@db.${A}.supabase.co.:5432/postgres`],
    ["the host in the query", `postgresql:///postgres?host=db.${A}.supabase.co&sslmode=require`],
    [
      "the user in the query",
      `postgresql://aws-0-eu-north-1.pooler.supabase.com:6543/postgres?user=postgres.${A}`,
    ],
    ["the keyword form", `host=db.${A}.supabase.co port=5432 user=postgres dbname=postgres`],
    [
      "the keyword form, quoted, pooler",
      `host='aws-0-eu-north-1.pooler.supabase.com' user='postgres.${A}' password='a b'`,
    ],
    [
      "an uppercase pooler user",
      `postgresql://POSTGRES.${A.toUpperCase()}:x@aws-0-eu-north-1.pooler.supabase.com/postgres`,
    ],
  ])("names the project in %s", (_, conn) => {
    expect(projectOfDbUrl(conn)).toEqual({ refs: [A], local: false });
  });

  it("a host and a user that name two projects: both, and hold refuses whichever it is given", () => {
    expect(refs(`postgresql://postgres.${B}:x@db.${A}.supabase.co:5432/postgres`)).toEqual(
      [A, B].sort(),
    );
    expect(refs(`postgresql:///postgres?host=db.${A}.supabase.co,db.${B}.supabase.co`)).toEqual(
      [A, B].sort(),
    );
  });

  it.each([
    ["a raw IP", "postgresql://postgres:x@203.0.113.5:5432/postgres"],
    ["an IPv6 address", "postgresql://postgres:x@[2001:db8::1]:5432/postgres"],
    ["a custom host name", "postgresql://postgres:x@restore.example.org:5432/postgres"],
    [
      "a pooler reached as plain postgres",
      "postgresql://postgres:x@aws-0-eu-north-1.pooler.supabase.com:6543/postgres",
    ],
    ["the query host of a custom name", "postgresql:///postgres?host=10.0.0.7"],
    ["the keyword form with a raw IP", "host=203.0.113.5 user=postgres dbname=postgres"],
    ["a loopback beside a remote host", "postgresql:///postgres?host=127.0.0.1,203.0.113.5"],
    ["a string it cannot read", "not a connection string"],
  ])("names no project and is not local for %s: hold needs --unchecked-url", (_, conn) => {
    expect(projectOfDbUrl(conn)).toEqual({ refs: [], local: false });
  });

  it.each([
    ["127.0.0.1", "postgresql://postgres@127.0.0.1:54322/postgres?sslmode=disable"],
    ["localhost", "postgresql://postgres:x@LOCALHOST.:54322/postgres"],
    ["::1", "postgresql://postgres:x@[::1]:54322/postgres"],
    ["a Unix socket", "postgresql:///postgres?host=/var/run/postgresql"],
    ["no host at all", "postgresql:///postgres"],
    ["the keyword form on loopback", "host=127.0.0.1 port=54322 dbname=postgres"],
    ["the keyword form without a host", "dbname=postgres user=postgres"],
  ])("is local for %s: nothing to cross-check", (_, conn) => {
    expect(projectOfDbUrl(conn)).toEqual({ refs: [], local: true });
  });
});
