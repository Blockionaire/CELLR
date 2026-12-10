#!/usr/bin/env node
// The streamed export on a Vercel PREVIEW, against the throwaway project the hosted validation seeded
// (docs/sprints/smart-cellar-3d/HOSTED-VALIDATION.md). Run by the owner, from anywhere that reaches the preview:
//
//   PREVIEW_URL=…  SUPABASE_URL=…  SUPABASE_PUBLISHABLE_KEY=…  HV_USER_PASSWORD=…  \
//   [VERCEL_PROTECTION_BYPASS=…]  [PREVIEW_EXPECTED="<lines> <sha256>"]  [PREVIEW_ABORT_BYTES=262144]  \
//   [PREVIEW_PARALLEL=6]  node scripts/hosted-validation/preview-export.mjs
//
// PREVIEW_EXPECTED is what the workflow's export-db step printed ("expected hash for preview-export.mjs").
// The synthetic members validation-1..3@example.test sign in with HV_USER_PASSWORD (the workflow's optional secret
// VALIDATION_USER_PASSWORD; without it the run made a password of its own and this test cannot sign in).
//
//   1. one full export (GET /api/v1/export?version=2, Bearer): status, bytes, history lines, TTFB, duration, and the
//      integrity hash of the history (rack, type, moment, as actor/owner/subject) against PREVIEW_EXPECTED;
//   2. an aborted download (cut after PREVIEW_ABORT_BYTES), a retry at once (refused: one streamed export per 70 s),
//      and a retry after the window: complete, the same hash;
//   3. PREVIEW_PARALLEL exports at once, spread over the three members: per member at most one is served (an advisory
//      lock counts them), every other one is 429 RATE_LIMITED, none fails otherwise.
// Takes about three minutes (two 70-second windows). It uses three of member 1's four streamed exports an hour.
//
// Prints statuses, counts, sizes, durations and hashes of synthetic content only: no URL, token, id or address.
import { createHash } from "node:crypto";

const need = (name) => {
  const v = process.env[name];
  if (!v) {
    console.error(`set ${name}`);
    process.exit(2);
  }
  return v;
};
const PREVIEW = need("PREVIEW_URL").replace(/\/$/, "");
const SUPABASE = need("SUPABASE_URL").replace(/\/$/, "");
const PUBLISHABLE = need("SUPABASE_PUBLISHABLE_KEY");
const PASSWORD = need("HV_USER_PASSWORD");
const BYPASS = process.env.VERCEL_PROTECTION_BYPASS || "";
const EXPECTED = (process.env.PREVIEW_EXPECTED || "").trim();
const ABORT_BYTES = Number(process.env.PREVIEW_ABORT_BYTES || 262144);
const PARALLEL = Number(process.env.PREVIEW_PARALLEL || 6);
const WINDOW_MS = 71_000; // LIMITS.exportStream: one streamed export per 70 s per person

const results = [];
function report(status, name, detail = "") {
  results.push(status);
  console.log(`${status.padEnd(8)} ${name}${detail ? `  (${detail})` : ""}`);
}
const check = (name, ok, detail) => report(ok ? "PASS" : "FAIL", name, detail);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const quiet = (e) => `${e?.name ?? "Error"}${e?.cause?.code ? ` ${e.cause.code}` : ""}`; // never a message (URLs)
const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const ms = (n) => `${Math.round(n)} ms`;

async function signIn(n) {
  const res = await fetch(`${SUPABASE}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: PUBLISHABLE, "content-type": "application/json" },
    body: JSON.stringify({ email: `validation-${n}@example.test`, password: PASSWORD }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token)
    throw new Error(`member ${n} could not sign in: HTTP ${res.status}`);
  return body.access_token;
}

/** One export. abortAfter: cut the download after that many bytes. Never throws: the outcome is in the result. */
async function exportOnce(token, abortAfter = 0) {
  const ctl = new AbortController();
  const t0 = performance.now();
  const out = {
    status: 0,
    bytes: 0,
    ttfb: null,
    duration: 0,
    aborted: false,
    code: null,
    history: null,
  };
  try {
    const res = await fetch(`${PREVIEW}/api/v1/export?version=2`, {
      headers: {
        authorization: `Bearer ${token}`,
        ...(BYPASS ? { "x-vercel-protection-bypass": BYPASS } : {}),
      },
      signal: ctl.signal,
      redirect: "manual",
    });
    out.status = res.status;
    const chunks = [];
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (out.ttfb === null) out.ttfb = performance.now() - t0;
      out.bytes += value.byteLength;
      chunks.push(value);
      if (abortAfter && out.bytes >= abortAfter) {
        out.aborted = true;
        ctl.abort();
        break;
      }
    }
    out.duration = performance.now() - t0;
    if (out.aborted) return out;
    const text = Buffer.concat(chunks).toString("utf8");
    let doc = null;
    try {
      doc = JSON.parse(text);
    } catch {
      out.code = "unfinished-json";
      return out;
    }
    if (res.status !== 200) {
      out.code = doc?.error?.code ?? null;
      return out;
    }
    const lines = doc?.sharedRacks?.history;
    if (Array.isArray(lines)) {
      const key = lines
        .map((l) => [l.rackId, l.type, l.occurredAt, l.asActor, l.asOwner, l.asSubject].join("\t"))
        .join("\n");
      out.history = { lines: lines.length, hash: sha256(key) };
    }
  } catch (e) {
    if (!out.aborted) out.code = quiet(e);
    out.duration = performance.now() - t0;
  }
  return out;
}

const describe = (r) =>
  [
    `HTTP ${r.status}`,
    r.code ? r.code : null,
    r.history ? `${r.history.lines} lines` : null,
    `${r.bytes} bytes`,
    r.ttfb !== null ? `TTFB ${ms(r.ttfb)}` : null,
    `${ms(r.duration)}`,
  ]
    .filter(Boolean)
    .join(", ");
const matches = (r) =>
  !EXPECTED || (r.history !== null && `${r.history.lines} ${r.history.hash}` === EXPECTED);

try {
  const tokens = [await signIn(1), await signIn(2), await signIn(3)];
  report("INFO", "three synthetic members signed in (tokens not printed)");

  // 1. the full export
  const full = await exportOnce(tokens[0]);
  check(
    "1 full streamed export as member 1: 200, the shared-rack history in it",
    full.status === 200 && full.history !== null,
    describe(full),
  );
  if (full.history) {
    report("INFO", "1 history integrity hash", `${full.history.lines} ${full.history.hash}`);
    report(
      "INFO",
      "1 throughput",
      `${(full.bytes / 1048576 / (full.duration / 1000)).toFixed(1)} MiB/s`,
    );
  }
  if (full.status !== 200 || full.history === null) {
    // nothing further can be shown; say what the preview most likely lacks, then stop (no waiting)
    const hint =
      full.status === 401 || full.status === 403
        ? "not signed in through the preview (its Supabase URL and key must be this project's)"
        : full.status === 422
          ? "export version 2 is closed: the preview needs CELLR_SMART_CELLAR=read (or write)"
          : full.status === 404 || (full.status === 200 && full.history === null)
            ? "no shared-rack history: the preview needs CELLR_SHARED_RACKS=1"
            : full.status === 429
              ? "member 1's export budget is spent: wait 70 s (one an hour: four)"
              : "see the status";
    report("FAIL", "stopped after the first export", hint);
    throw new Error("stopped");
  }
  if (EXPECTED)
    check("1 same lines and hash as the database (export-db's expected hash)", matches(full));
  else report("SKIP", "1 hash compared with the database", "PREVIEW_EXPECTED not set");

  // 2. aborted, retried at once (refused), retried after the window (complete)
  await sleep(WINDOW_MS);
  const cut = await exportOnce(tokens[0], ABORT_BYTES);
  check(
    "2 download aborted by the client after N bytes",
    cut.status === 200 && cut.aborted,
    describe(cut),
  );
  const soon = await exportOnce(tokens[0]);
  check(
    "2 retry at once: refused, one streamed export per 70 s (the aborted one counted)",
    soon.status === 429 && soon.code === "RATE_LIMITED",
    describe(soon),
  );
  await sleep(WINDOW_MS);
  const retry = await exportOnce(tokens[0]);
  check(
    "2 retry after the window: complete, the same lines and hash",
    retry.status === 200 &&
      retry.history !== null &&
      retry.history.lines === full.history?.lines &&
      retry.history.hash === full.history?.hash &&
      matches(retry),
    describe(retry),
  );

  // 3. K at once over the three members (member 1 has just exported: its window is closed)
  const who = Array.from({ length: PARALLEL }, (_, i) => i % 3);
  const t0 = performance.now();
  const par = await Promise.all(who.map((m) => exportOnce(tokens[m])));
  const wall = performance.now() - t0;
  const per = [0, 1, 2].map((m) => {
    const mine = par.filter((_, i) => who[i] === m);
    return {
      n: mine.length,
      ok: mine.filter((r) => r.status === 200 && r.history).length,
      limited: mine.filter((r) => r.status === 429 && r.code === "RATE_LIMITED").length,
    };
  });
  const other = par.filter(
    (r) => !(r.status === 200 && r.history) && !(r.status === 429 && r.code === "RATE_LIMITED"),
  );
  const detail = per
    .map((p, m) => `member ${m + 1}: ${p.ok} served, ${p.limited} refused of ${p.n}`)
    .join("; ");
  report("INFO", `3 ${PARALLEL} exports at once`, `${detail}; ${ms(wall)} wall`);
  check(
    "3 per member at most one served at a time; member 1 (window still closed) none",
    per.every((p) => p.ok <= 1) && per[0].ok === 0,
    detail,
  );
  check(
    "3 members 2 and 3 each served once (their own budget, not member 1's)",
    per.slice(1).every((p) => p.n === 0 || p.ok === 1),
    detail,
  );
  check(
    "3 every other one refused with 429 RATE_LIMITED, none failed otherwise",
    other.length === 0,
    `${other.length} other: ${other.map((r) => `HTTP ${r.status}${r.code ? ` ${r.code}` : ""}`).join(", ") || "none"}`,
  );
  const served = par.filter((r) => r.status === 200 && r.history);
  if (served.length) {
    const d = served.map((r) => r.duration).sort((a, b) => a - b);
    report(
      "INFO",
      "3 served under concurrency",
      `${served.length} exports, slowest ${ms(d[d.length - 1])}, TTFB max ${ms(Math.max(...served.map((r) => r.ttfb ?? 0)))}`,
    );
  }
} catch (e) {
  if (!(e instanceof Error && e.message === "stopped"))
    report(
      "FAIL",
      "preview export test stopped",
      e instanceof Error && /^member \d/.test(e.message) ? e.message : quiet(e),
    );
}

const failed = results.filter((s) => s === "FAIL").length;
console.log(`\n${results.filter((s) => s === "PASS").length} PASS, ${failed} FAIL`);
process.exit(failed ? 1 : 0);
