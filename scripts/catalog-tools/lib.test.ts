import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import {
  assertSafeTarget,
  assertTargetIdentity,
  isEntryPoint,
  isRehearsalRef,
  parseArgs,
  percentile,
  PRODUCTION_PROJECT_REFS,
  shuffled,
} from "./lib";
import { approvedTargets } from "./target";

const STAGING = "abcdefghijklmnopqrst";
const approved = { staging_project_refs: [STAGING] };
const PROD = PRODUCTION_PROJECT_REFS[0]!;

describe("where the catalog tools may connect", () => {
  it("local databases are allowed (the pilot workflow)", () => {
    expect(
      assertSafeTarget("postgresql://postgres@127.0.0.1:54997/postgres", {}, approved),
    ).toEqual({ local: true, ref: null });
    expect(assertSafeTarget("postgresql://u@localhost/db", {}, approved).local).toBe(true);
  });
  it("a remote database needs an approved staging project ref that the URL itself names", () => {
    expect(() => assertSafeTarget("postgresql://u@db.example.org/db", {}, approved)).toThrow(
      /local databases only/,
    );
    expect(
      assertSafeTarget(
        `postgresql://postgres@db.${STAGING}.supabase.co:5432/postgres`,
        { "staging-project": STAGING },
        approved,
      ),
    ).toEqual({ local: false, ref: STAGING });
    expect(
      assertSafeTarget(
        `postgresql://postgres.${STAGING}@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`,
        { "staging-project": STAGING },
        approved,
      ).ref,
    ).toBe(STAGING);
  });
  it("refuses query parameters that would override the URL's host or user (only sslmode is accepted)", () => {
    const base = `postgresql://postgres@db.${STAGING}.supabase.co:5432/postgres`;
    const args = { "staging-project": STAGING };
    expect(() => assertSafeTarget(`${base}?host=evil.example`, args, approved)).toThrow(
      /may not carry host/,
    );
    expect(() => assertSafeTarget(`${base}?user=postgres.x`, args, approved)).toThrow(
      /may not carry user/,
    );
    expect(assertSafeTarget(`${base}?sslmode=require`, args, approved)).toEqual({
      local: false,
      ref: STAGING,
    });
  });
  it("refuses a staging ref that is not approved, or a URL of another project", () => {
    expect(() =>
      assertSafeTarget(
        "postgresql://postgres@db.zzzzzzzzzzzzzzzzzzzz.supabase.co/postgres",
        { "staging-project": "zzzzzzzzzzzzzzzzzzzz" },
        approved,
      ),
    ).toThrow(/not an approved staging project/);
    expect(() =>
      assertSafeTarget(
        "postgresql://postgres@db.yyyyyyyyyyyyyyyyyyyy.supabase.co/postgres",
        { "staging-project": STAGING },
        approved,
      ),
    ).toThrow(/does not belong to the project named/);
    expect(() =>
      assertSafeTarget(
        "postgresql://postgres@staging.example.org/db",
        { "staging-project": STAGING },
        approved,
      ),
    ).toThrow(/does not belong to the project named/);
  });
  it("a refusal names no host and no project ref (the staging workflow's run logs are public)", () => {
    const other = "yyyyyyyyyyyyyyyyyyyy";
    const refusals: Array<[string, Record<string, string>]> = [
      // no project named; a project that is not approved; an approved project's name with another project's address
      [`postgresql://postgres@db.${other}.supabase.co/postgres`, {}],
      [`postgresql://postgres@db.${other}.supabase.co/postgres`, { "staging-project": other }],
      [`postgresql://postgres@db.${other}.supabase.co/postgres`, { "staging-project": STAGING }],
      [`postgresql://postgres.${other}@aws-0-eu.pooler.supabase.com/postgres`, {}],
    ];
    for (const [url, args] of refusals) {
      let message = "";
      try {
        assertSafeTarget(url, args, approved);
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message, url).not.toBe("");
      for (const secret of [other, STAGING, "supabase.co", "supabase.com"])
        expect(message, url).not.toContain(secret);
    }
  });
  it("always refuses the production project, whatever the flags or the approved list say", () => {
    const evil = { staging_project_refs: [STAGING, PROD] };
    expect(() =>
      assertSafeTarget(
        `postgresql://postgres@db.${PROD}.supabase.co/postgres`,
        { "staging-project": PROD },
        evil,
      ),
    ).toThrow(/production/);
    expect(() =>
      assertSafeTarget(
        `postgresql://postgres.${PROD}@aws-0-eu-central-1.pooler.supabase.com/postgres`,
        { "staging-project": STAGING },
        evil,
      ),
    ).toThrow(/production/);
    expect(() =>
      assertSafeTarget(
        `postgresql://postgres@db.${PROD}.supabase.co/postgres`,
        { "allow-remote-staging": true },
        evil,
      ),
    ).toThrow(/production/);
  });
  it("the old --allow-remote-staging flag is refused", () => {
    expect(() =>
      assertSafeTarget(
        "postgresql://u@db.example.org/db",
        { "allow-remote-staging": true },
        approved,
      ),
    ).toThrow(/no longer accepted/);
  });
  it("the committed approved list never contains production", () => {
    for (const ref of approvedTargets().staging_project_refs)
      expect(PRODUCTION_PROJECT_REFS).not.toContain(ref);
  });
  it("the committed list holds cellr-staging only, never the owner's other project (2026-11-21)", () => {
    expect(approvedTargets().staging_project_refs).toEqual(["konxmgdjdewpknfqvsuq"]);
    expect(approvedTargets().staging_project_refs).not.toContain("dqwkbtsstvakcvlnwvwk");
  });
  it("cellr-staging is reached only by a URL of that very project", () => {
    const ref = "konxmgdjdewpknfqvsuq";
    const args = { "staging-project": ref };
    const pooler = `postgresql://postgres.${ref}:x@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`;
    expect(assertSafeTarget(pooler, args, approvedTargets())).toEqual({ local: false, ref });
    expect(
      assertSafeTarget(
        `postgresql://postgres:x@db.${ref}.supabase.co:5432/postgres`,
        args,
        approvedTargets(),
      ),
    ).toEqual({ local: false, ref });
    const other =
      "postgresql://postgres.dqwkbtsstvakcvlnwvwk:x@aws-0-eu-central-1.pooler.supabase.com:5432/postgres";
    expect(() => assertSafeTarget(other, args, approvedTargets())).toThrow(/does not belong/);
    const prod = `postgresql://postgres.${PROD}:x@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`;
    expect(() => assertSafeTarget(prod, args, approvedTargets())).toThrow(/production/);
  });
});

describe("what the target database says it is", () => {
  const says = (environment: string, project_ref: string | null = null) =>
    ({
      query: async () => ({ rows: [{ id: { environment, project_ref } }], rowCount: 1 }),
    }) as unknown as Client;
  const local = { local: true, ref: null };
  const remote = { local: false, ref: STAGING };
  const OTHER = "other0000000000000000";
  it("refuses a database that says it is production (an unmarked one does)", async () => {
    await expect(assertTargetIdentity(says("production"), local, approved)).rejects.toThrow(
      /production/,
    );
    await expect(
      assertTargetIdentity(says("production", STAGING), remote, approved),
    ).rejects.toThrow(/production/);
    // whatever it calls itself, the production project's ref is production
    for (const target of [local, remote])
      await expect(
        assertTargetIdentity(says("staging", PROD), target, {
          staging_project_refs: [STAGING, PROD],
        }),
      ).rejects.toThrow(/production/);
  });
  it("accepts a local pilot database", async () => {
    await expect(assertTargetIdentity(says("pilot"), local, approved)).resolves.toBe("pilot");
  });
  it("a local address that answers as staging is a tunnel: only to an approved staging project", async () => {
    await expect(assertTargetIdentity(says("staging", STAGING), local, approved)).resolves.toBe(
      "staging",
    );
    await expect(assertTargetIdentity(says("staging", OTHER), local, approved)).rejects.toThrow(
      /not an approved one/,
    );
    await expect(assertTargetIdentity(says("staging"), local, approved)).rejects.toThrow(
      /not an approved one/,
    );
    await expect(assertTargetIdentity(says("acceptance"), local, approved)).rejects.toThrow(
      /unexpected environment/,
    );
  });
  it("the staging rehearsals' throwaway databases keep working; a hosted-shaped ref does not pass as one", async () => {
    // the refs the rehearsal scripts mark a temporary local cluster with
    for (const ref of ["localrehearsal004b", "locallwin004c", "localratings"]) {
      expect(isRehearsalRef(ref), ref).toBe(true);
      await expect(assertTargetIdentity(says("staging", ref), local, approved)).resolves.toBe(
        "staging",
      );
      // never from a remote address: there the URL must name the approved project
      await expect(assertTargetIdentity(says("staging", ref), remote, approved)).rejects.toThrow(
        /not the approved staging project/,
      );
    }
    // twenty lower-case letters is a hosted project's ref, whatever it starts with
    for (const ref of ["localabcdefghijklmno", OTHER, "notlocal", "local-x"])
      expect(isRehearsalRef(ref), ref).toBe(false);
    await expect(
      assertTargetIdentity(says("staging", "localabcdefghijklmno"), local, approved),
    ).rejects.toThrow(/not an approved one/);
  });
  it("a remote database must say it is staging AND the approved project", async () => {
    await expect(assertTargetIdentity(says("staging", STAGING), remote, approved)).resolves.toBe(
      "staging",
    );
    await expect(assertTargetIdentity(says("pilot", STAGING), remote, approved)).rejects.toThrow(
      /not the approved staging project/,
    );
    await expect(assertTargetIdentity(says("staging", OTHER), remote, approved)).rejects.toThrow(
      /not the approved staging project/,
    );
  });
  it("names no project ref in a refusal", async () => {
    for (const [env, ref, target] of [
      ["staging", OTHER, local],
      ["staging", OTHER, remote],
      ["pilot", STAGING, remote],
    ] as const) {
      const error = await assertTargetIdentity(says(env, ref), target, approved).catch(
        (e: Error) => e,
      );
      expect(String(error)).not.toMatch(new RegExp(`${OTHER}|${STAGING}`));
    }
  });
});

describe("the staging guard's own output", () => {
  it("names no project ref when it says go", () => {
    const source = readFileSync(new URL("./staging-guard.ts", import.meta.url), "utf8");
    const go = source.split("\n").filter((line) => line.includes("console.log("));
    expect(go.length).toBeGreaterThan(0);
    for (const line of go) expect(line).not.toMatch(/\$\{ref\}/);
  });
});

describe("imports never manage provider rights", () => {
  const source = readFileSync(new URL("./import.ts", import.meta.url), "utf8");
  it("the importer calls no provider registration or rights function and writes no provider row", () => {
    expect(source).not.toMatch(
      /catalog_provider_register|admin_catalog_provider_rights|catalog_provider_upsert/,
    );
    expect(source).not.toMatch(/(insert into|update)\s+public\.catalog_providers/i);
  });
  it("the importer does not accept a scope option", () => {
    expect(source).toMatch(/--search-scope is not an import option/);
  });
});

describe("helpers", () => {
  it("parse flags and values", () => {
    expect(parseArgs(["--db", "x", "--apply", "--limit", "5"])).toEqual({
      db: "x",
      apply: true,
      limit: "5",
    });
  });
  it("percentiles are nearest-rank", () => {
    const xs = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(xs, 50)).toBe(50);
    expect(percentile(xs, 95)).toBe(95);
    expect(percentile([7], 99)).toBe(7);
  });
  it("shuffle is deterministic per seed and keeps every item", () => {
    expect(shuffled([1, 2, 3, 4, 5], 1)).toEqual(shuffled([1, 2, 3, 4, 5], 1));
    expect([...shuffled([1, 2, 3, 4, 5], 2)].sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("isEntryPoint: the script this process was started with", () => {
  const file = path.resolve("review-seed.ts");
  const url = pathToFileURL(file).href;
  it("matches the started script, given as an absolute or a relative path, on every platform", () => {
    // on Windows the path has backslashes and a drive letter: splitting it on "/" never matched
    expect(isEntryPoint(url, file)).toBe(true);
    expect(isEntryPoint(url, "review-seed.ts")).toBe(true);
    expect(isEntryPoint(url, `.${path.sep}review-seed.ts`)).toBe(true);
  });
  it("matches nothing else: another script, a name that merely ends the same way, no script", () => {
    expect(isEntryPoint(url, path.resolve("staging-guard.ts"))).toBe(false);
    expect(isEntryPoint(pathToFileURL(path.resolve("old-review-seed.ts")).href, file)).toBe(false);
    expect(isEntryPoint(url, path.resolve("elsewhere", "review-seed.ts"))).toBe(false);
    expect(isEntryPoint(url, undefined)).toBe(false);
    expect(isEntryPoint(url, "")).toBe(false);
  });
  it("is what the staging guard and the review seed start with", () => {
    for (const name of ["staging-guard.ts", "review-seed.ts"]) {
      const source = readFileSync(new URL(`./${name}`, import.meta.url), "utf8");
      expect(source, name).toMatch(/^if \(isEntryPoint\(import\.meta\.url\)\) \{$/m);
      expect(source, name).not.toMatch(/argv\[1\]\.split\("\/"\)/);
    }
  });
});
