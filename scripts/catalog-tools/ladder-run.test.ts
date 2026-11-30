import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { main, run } from "./ladder";
import { parseArgs } from "./lib";

/**
 * `ladder.ts run` itself, with stub connections that record EVERY statement sent: the read-only guarantee of the
 * tool (not only of the shell mode, which stubs it away), the accounting of failed and unanswered searches, the
 * client-side timeout and the exit code. The checks on the recorded statements are written here, independently of
 * the tool's own guard.
 */
const here = fileURLToPath(new URL(".", import.meta.url));
const HH = [1, 2, 3].map((i) => `dddddddd-0000-0000-0000-${String(i).padStart(12, "0")}`);
const words = ["alder", "birch", "cedar", "delta", "ember", "fjord", "grove", "heath"];
const syl = (i: number) =>
  [i % 26, Math.floor(i / 26) % 26, Math.floor(i / 676) % 26]
    .map((k) => String.fromCharCode(97 + k))
    .join("");
const RECORDS = Array.from({ length: 3000 }, (_, i) => ({
  producer: `${syl(i)}ano ${words[i % 8]}`,
  name: `Cuvee ${words[(i * 3) % 8]} ${i}`,
  type: "red",
  country: "FR",
  region: `Valle ${words[(i * 5) % 8]} del Norte`,
  appellation: null,
}));

/** Splits a simple-protocol text into statements (on "; " outside string literals). */
const statements = (text: string) => text.split(/; (?=(?:[^']*'[^']*')*[^']*$)/);
const noLiterals = (s: string) => s.replace(/'(?:[^']|'')*'/g, "''");

interface Behaviour {
  /** Fail the k-th search message (1-based, counted over the whole run) with this SQLSTATE. */
  fail?: (k: number) => string | null;
  /** Answer the k-th message with one search missing. */
  short?: (k: number) => boolean;
  /** Never answer the k-th message. */
  hang?: (k: number) => boolean;
  /** The provider's scope, as the hidden path reads it (default off). */
  scope?: string | null;
}

function stubs(b: Behaviour = {}) {
  const search: string[] = [];
  const statistics: string[] = [];
  let messages = 0;
  let clock = 1000;
  let pid = 100;
  const searchClient = (): Client => {
    const me = pid++;
    return {
      escapeLiteral: (s: string) => `'${s.replaceAll("'", "''")}'`,
      end: async () => undefined,
      query: async (text: string) => {
        search.push(text);
        if (!text.startsWith("begin")) return { rows: [] };
        const parts = statements(text);
        if (text.includes("from public.catalog_providers where id"))
          return [
            { rows: [] },
            { rows: [] },
            { rows: [{ set_config: "" }] },
            { rows: b.scope === null ? [] : [{ scope: b.scope ?? "off" }] },
            { rows: [{ other_off: 0, public_records: 0 }] },
            { rows: [] },
          ];
        if (text.includes("from public.households"))
          return [
            { rows: [] },
            { rows: [] },
            { rows: [{ set_config: "" }] },
            { rows: HH.map((id) => ({ id })) },
            { rows: RECORDS },
            { rows: [] },
            { rows: [{ h: HH[0], n: 2 }] },
            { rows: [{ v: 170012 }] },
            { rows: [] },
          ];
        const k = ++messages;
        if (b.hang?.(k)) return new Promise(() => undefined);
        const code = b.fail?.(k);
        if (code) throw Object.assign(new Error("simulated"), { code });
        let dropped = false;
        return parts.map((p) => {
          if (/ as t0, pg_backend_pid\(\) as pid$/.test(p))
            return { rows: [{ t0: clock, pid: me }] };
          if (/^select count\(\*\)::int as n from /.test(p)) return { rows: [{ n: 20 }] };
          if (/ as t1$/.test(p)) {
            if (b.short?.(k) && !dropped) {
              dropped = true;
              return { rows: [] };
            }
            return { rows: [{ t1: (clock += 4) }] };
          }
          return { rows: [] };
        });
      },
    } as unknown as Client;
  };
  const statisticsClient = (): Client =>
    ({
      end: async () => undefined,
      query: async (text: string) => {
        statistics.push(text);
        if (text.includes("pg_stat_activity")) return { rows: [{ n: 1, o: 0 }] };
        if (text.includes("pg_stat_database"))
          return { rows: [{ xact: 0, blks_hit: 0, blks_read: 0, temp_bytes: 0, backends: 1 }] };
        if (text.includes("pg_stat_statements"))
          return { rows: [{ calls: 0, exec_ms: 0, blks_hit: 0, blks_read: 0, temp_written: 0 }] };
        return { rows: [] };
      },
    }) as unknown as Client;
  return {
    search,
    statistics,
    deps: {
      openSearch: async () => searchClient(),
      openStatistics: async () => statisticsClient(),
      flushWaitMs: 0,
      sampleEveryMs: 5,
      clientSlackMs: 0,
    },
  };
}

function argv(extra: string[] = []) {
  const out = mkdtempSync(join(tmpdir(), "ladder-run-"));
  return {
    out,
    argv: [
      "run",
      "--db",
      "postgresql://postgres@127.0.0.1:1/postgres?sslmode=disable",
      "--set",
      join(here, "../../eval/catalog/benchmark.json"),
      "--out-dir",
      out,
      "--levels",
      "1,2",
      "--searches",
      "60,60",
      "--warmup",
      "20",
      "--batch",
      "5",
      ...extra,
    ],
  };
}

/** What a search connection may carry: a setting that makes it read-only, a rollback, or ONE read-only transaction. */
function searchTextIsReadOnly(text: string): boolean {
  if (text === "set default_transaction_read_only = on" || text === "rollback") return true;
  const parts = statements(text);
  const bare = parts.map(noLiterals);
  return (
    bare[0] === "begin transaction read only" &&
    bare[bare.length - 1] === "commit" &&
    bare.filter((p) => /^(begin|commit|rollback|end|start)\b/i.test(p)).length === 2 &&
    bare.every((p) => /^(begin transaction read only|commit|select |set local )/i.test(p)) &&
    bare.every(
      (p) =>
        !/\b(insert|update|delete|merge|truncate|create|alter|drop|grant|revoke|copy|vacuum)\b|admin_/i.test(
          p,
        ),
    ) &&
    bare.every(
      (p) =>
        !/^set local (?!role (service_role|authenticated|none)$|statement_timeout = |transaction_timeout = )/i.test(
          p,
        ),
    )
  );
}
const statisticsTextIsRead = (text: string) =>
  [
    "reset role",
    "set default_transaction_read_only = on",
    "reset default_transaction_read_only",
  ].includes(text) ||
  (/^select /i.test(text.trim()) &&
    /\bfrom pg_stat_(activity|database|statements)\b/.test(text) &&
    !/admin_|\b(insert|update|delete)\b/i.test(noLiterals(text)));

describe("ladder.ts run with stub connections", { timeout: 60_000 }, () => {
  it("is READ-ONLY: every statement on a search connection inside one read-only transaction; statistics reads only", async () => {
    const s = stubs();
    const a = argv();
    const code = await main(a.argv, s.deps);
    expect(s.search.length).toBeGreaterThan(30);
    for (const t of s.search) expect(searchTextIsReadOnly(t), t.slice(0, 200)).toBe(true);
    // every search connection is read-only by default (direct connections: the tool's own sessions)
    expect(s.search.filter((t) => t === "set default_transaction_read_only = on")).toHaveLength(2);
    expect(s.statistics.length).toBeGreaterThan(3);
    for (const t of s.statistics) expect(statisticsTextIsRead(t), t.slice(0, 120)).toBe(true);
    expect(s.statistics.slice(0, 2)).toEqual([
      "reset role",
      "set default_transaction_read_only = on",
    ]);
    expect(s.statistics[s.statistics.length - 1]).toBe("reset default_transaction_read_only");
    // the searches the app sends: limit 20, no filter
    const searchesSent = s.search
      .flatMap((t) => statements(t))
      .filter((p) => p.includes("catalog_search_pilot("));
    expect(searchesSent.length).toBe(2 * 20 + 120);
    for (const p of searchesSent) expect(p).toMatch(/, null, null, null, 20\)$/);
    // too few searches for a valid level: the exit code says so
    expect(code).toBe(1);
    const files = readdirSync(a.out).sort();
    expect(files).toEqual(["ladder-c1.json", "ladder-c2.json", "ladder-summary.json"]);
    const all = files.map((f) => readFileSync(join(a.out, f), "utf8")).join("\n");
    for (const h of HH) expect(all).not.toContain(h);
    for (const r of RECORDS.slice(0, 200)) expect(all).not.toContain(r.producer.toLowerCase());
  });
  it("a failed search fails the run: every search of the failed message counted, by SQLSTATE", async () => {
    const s = stubs({ fail: (k) => (k === 8 || k === 20 ? "57014" : null) });
    const a = argv(["--searches", "1000,1000", "--levels", "1,2"]);
    const summary = await run(parseArgs(a.argv.slice(1)), s.deps);
    const errors = summary.levels.reduce((n, l) => n + l.errors.count + l.errors.warmup, 0);
    expect(errors).toBe(10); // two messages of 5
    const codes = summary.levels.flatMap((l) => Object.keys(l.errors.by_code));
    expect(codes.every((c) => c === "57014")).toBe(true);
    expect(summary.measurement.ok).toBe(false);
    expect(
      summary.measurement.checks.some((c) => !c.ok && c.name.includes("no search failed")),
    ).toBe(true);
    expect(await main(a.argv, stubs({ fail: (k) => (k === 9 ? "57014" : null) }).deps)).toBe(1);
  });
  it("a message answered with a search missing: its searches are errors (short-result)", async () => {
    const s = stubs({ short: (k) => k === 12 });
    const a = argv();
    const code = await main(a.argv, s.deps);
    expect(code).toBe(1);
    const summary = JSON.parse(readFileSync(join(a.out, "ladder-summary.json"), "utf8"));
    const codes = summary.levels.flatMap((l: { errors: { by_code: object } }) =>
      Object.keys(l.errors.by_code),
    );
    expect(codes).toContain("short-result");
  });
  it("a message that never returns: the client gives up after the message timeout, its searches are errors", async () => {
    const s = stubs({ hang: (k) => k === 10 });
    const a = argv(["--message-timeout-ms", "1000"]);
    const code = await main(a.argv, s.deps);
    expect(code).toBe(1);
    const summary = JSON.parse(readFileSync(join(a.out, "ladder-summary.json"), "utf8"));
    const codes = summary.levels.flatMap((l: { errors: { by_code: object } }) =>
      Object.keys(l.errors.by_code),
    );
    expect(codes).toContain("client-timeout");
  });
  it("the hidden path: READ-ONLY, the implementation with array['off'] only, nothing about people in the reports", async () => {
    const s = stubs();
    const a = argv(["--path", "hidden"]);
    await main(a.argv, s.deps);
    for (const t of s.search) expect(searchTextIsReadOnly(t), t.slice(0, 200)).toBe(true);
    const searchesSent = s.search
      .flatMap((t) => statements(t))
      .filter((p) => p.includes("catalog_search"));
    expect(searchesSent.length).toBe(2 * 20 + 120);
    for (const p of searchesSent) {
      expect(p).toMatch(/^select count\(\*\)::int as n from private\.catalog_search_impl\(/);
      expect(p).toMatch(/, null, null, null, 20, array\['off'\]\)$/);
    }
    // every search transaction as the connection's owner role, never a person's claims
    const messages = s.search.filter((t) => t.includes("private.catalog_search_impl("));
    for (const t of messages) {
      expect(t).toContain("; set local role none; ");
      expect(t).not.toMatch(/role authenticated|claim\.sub', '[0-9a-f]/);
    }
    const summary = JSON.parse(readFileSync(join(a.out, "ladder-summary.json"), "utf8"));
    expect(summary.path).toBe("private.catalog_search_impl");
    expect(summary.scopes).toBe("off");
    expect(summary.sources.provider_scope).toBe("off");
    const all = readdirSync(a.out)
      .map((f) => readFileSync(join(a.out, f), "utf8"))
      .join("\n");
    for (const h of HH) expect(all).not.toContain(h);
    for (const r of RECORDS.slice(0, 200)) expect(all).not.toContain(r.producer.toLowerCase());
    expect(all).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/);
  });
  it("the hidden path refuses a provider whose scope is not off (or that is not registered), before any search", async () => {
    for (const scope of ["public", "pilot", null]) {
      const s = stubs({ scope });
      await expect(main(argv(["--path", "hidden"]).argv, s.deps)).rejects.toThrow(
        /scope is still off/,
      );
      expect(s.search.some((t) => t.includes("catalog_search_impl("))).toBe(false);
    }
  });
  it("production: only the hidden path, and refused before connecting outside the production workflow", async () => {
    const s = stubs();
    const prod = ["--production", "vvelgyhbjfmjvxkzekyz", "--confirm", "vvelgyhbjfmjvxkzekyz"];
    await expect(main(argv([...prod, "--path", "pilot"]).argv, s.deps)).rejects.toThrow(
      /--path hidden only/,
    );
    expect(s.search).toHaveLength(0);
    // the real production route (no stub): this is not the production workflow, so nothing is opened
    const a = argv([...prod, "--path", "hidden"]).argv;
    a[a.indexOf("--db") + 1] = "env:CELLR_TEST_NO_SUCH_URL";
    await expect(main(a, { flushWaitMs: 0 })).rejects.toThrow(/refusing production/);
  });
  it("a fixed --batch is 1 to 600 too, and --max-batch is refused beside it (it limits --batch auto only)", async () => {
    for (const extra of [
      ["--batch", "601"],
      ["--batch", "0"],
      ["--batch", "100", "--max-batch", "600"],
    ]) {
      const s = stubs();
      await expect(main(argv(extra).argv, s.deps)).rejects.toThrow(/--batch|--max-batch/);
      expect(s.search).toHaveLength(0);
    }
  });
  it("--max-batch: a whole number from 1 to 600, refused before any connection; 600 is accepted", async () => {
    for (const bad of ["0", "601", "1.5", "x"]) {
      const s = stubs();
      await expect(
        main(argv(["--batch", "auto", "--max-batch", bad]).argv, s.deps),
      ).rejects.toThrow(/--max-batch/);
      expect(s.search).toHaveLength(0);
    }
    const s = stubs();
    const a = argv([
      ...[
        "--levels",
        "1",
        "--searches",
        "600",
        "--warmup",
        "20",
        "--batch",
        "auto",
        "--max-batch",
        "600",
      ],
    ]);
    expect(await main(a.argv, s.deps)).toBe(0);
  });
  it("a valid measurement exits 0 (enough searches, N executing, no other load)", async () => {
    // the stub clock is shared, so searches of different clients interleave; one client: always 1 executing
    const s = stubs();
    const a = argv(["--levels", "1", "--searches", "600", "--warmup", "20"]);
    expect(await main(a.argv, s.deps)).toBe(0);
  });
});
