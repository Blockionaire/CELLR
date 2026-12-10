// Step 5 · export-db. Pilot member 1's whole shared-rack history, read the way the app reads it
// (server/shared-racks/repository.ts myHistory): public.my_shared_rack_history through the data API, AS THE PERSON
// (their own token from an Auth sign-in), 1000 lines a page, each page after the last line of the one before, until a
// page comes back empty. Reports lines, pages, p50/p95/max page latency, total duration, and an integrity hash that
// must equal the one computed straight from the database (export-hash.sql). Then the page budget: the person's
// 1000 pages an hour (bucket export_history_page) hold, and the page past it is refused. Counts and hashes only.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  asUser,
  check,
  email,
  loadPeople,
  quantile,
  record,
  signIn,
  sql,
  historyKey,
  sha256,
} from "./common.mjs";

const STEP = "export-db";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const { people } = loadPeople();
const me = await signIn(1); // a fresh token, minted by an Auth sign-in of the synthetic member
const uid = people[1].id;

async function page(after, limit) {
  const t = performance.now();
  const r = await asUser(me, "/rest/v1/rpc/my_shared_rack_history", {
    method: "POST",
    body: JSON.stringify(after === null ? { p_limit: limit } : { p_after: after, p_limit: limit }),
  });
  const body = await r.json().catch(() => null);
  return { ms: performance.now() - t, status: r.status, body };
}

// ---- the whole export, page by page ---------------------------------------------------------------------------------
const started = performance.now();
const latencies = [];
const keys = [];
let after = null;
let calls = 0;
let failure = null;
for (;;) {
  const p = await page(after, 1000);
  calls++;
  latencies.push(p.ms);
  if (p.status !== 200 || !Array.isArray(p.body)) {
    failure = `HTTP ${p.status} ${p.body?.code ?? ""}`;
    break;
  }
  if (p.body.length === 0) break;
  for (const row of p.body) keys.push(historyKey(row.line));
  after = p.body[p.body.length - 1].id;
}
const totalMs = performance.now() - started;
const sorted = [...latencies].sort((a, b) => a - b);
const apiHash = sha256(keys.join("\n"));
const [dbLines, dbHash] = execFileSync(
  "psql",
  [
    process.env.HV_DB_URL,
    "-X",
    "-q",
    "-At",
    "-v",
    "ON_ERROR_STOP=1",
    "-v",
    `email=${email(1)}`,
    "-f",
    path.join(HERE, "export-hash.sql"),
  ],
  { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
)
  .trim()
  .split(" ");

check(
  STEP,
  "every page read as the person (no error)",
  failure === null,
  failure ?? `${calls} calls`,
);
check(STEP, "lines exported (at least 80,000)", keys.length >= 80_000, `${keys.length} lines`);
record(STEP, "pages", "INFO", `${calls - 1} pages of up to 1000 + the empty one that ends it`);
record(
  STEP,
  "page latency",
  "INFO",
  `p50 ${quantile(sorted, 0.5).toFixed(0)} ms, p95 ${quantile(sorted, 0.95).toFixed(0)} ms, max ${sorted.at(-1).toFixed(0)} ms`,
);
record(
  STEP,
  "total duration",
  "INFO",
  `${(totalMs / 1000).toFixed(1)} s, ${Math.round(keys.length / (totalMs / 1000))} lines/s`,
);
check(
  STEP,
  "integrity: the data API's export = the database's own (line count and sha256)",
  keys.length === Number(dbLines) && apiHash === dbHash,
  `${dbLines} lines, sha256 ${dbHash.slice(0, 16)}…`,
);
// the same hash for the owner's preview test (preview-export.mjs --expected-hash): a hash of synthetic content
record(STEP, "expected hash for preview-export.mjs", "INFO", `${dbLines} ${dbHash}`);

// ---- the page budget: 1000 pages an hour, the export's own pages counted --------------------------------------------
const tb = performance.now();
let served = calls;
let refused = null;
while (served <= 1100) {
  const p = await page(null, 1);
  if (p.status === 200) {
    served++;
    continue;
  }
  refused = p;
  break;
}
const counted = sql(
  `select count(*) from private.rate_events where user_id = '${uid}' and bucket = 'export_history_page'`,
);
check(
  STEP,
  "page budget: the 1001st page in the hour is refused (rate_limited), the 1000 before it served",
  served === 1000 &&
    refused?.body?.code === "54000" &&
    /rate_limited/.test(refused?.body?.message ?? "") &&
    counted === "1000",
  `served ${served}, then HTTP ${refused?.status} ${refused?.body?.code ?? "-"}; ${counted} pages counted; ${((performance.now() - tb) / 1000).toFixed(1)} s`,
);
const after2 = await page(null, 1000);
check(
  STEP,
  "...and stays refused, no line read",
  after2.status !== 200 && !Array.isArray(after2.body),
  `HTTP ${after2.status}`,
);
const other = await signIn(2);
const r2 = await asUser(other, "/rest/v1/rpc/my_shared_rack_history", {
  method: "POST",
  body: JSON.stringify({ p_limit: 1 }),
});
check(
  STEP,
  "...for that person only: another member still gets a page",
  r2.status === 200,
  `HTTP ${r2.status}`,
);
// the budget spent here would hold the owner's preview test for an hour: give it back (synthetic member only)
sql(`delete from private.rate_events where user_id = '${uid}' and bucket = 'export_history_page'`);
record(STEP, "the budget spent by this test given back (member 1's page count cleared)", "INFO");
