// Shared by the hosted validation's Node steps (seed, export-db, after-restore-point, storage-check). Prints nothing
// of its own: no key, token, id, e-mail address or host. Every step runs through run.sh, which masks what slips.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const API = (process.env.HV_API_URL ?? "").replace(/\/$/, "");
const KEY = process.env.HV_SERVICE_KEY ?? "";
// The key sent as `apikey` with a person's own token (their token decides who they are). The service key works as
// well; a publishable key is used when one is given.
const PUBLIC_KEY = process.env.HV_PUBLISHABLE_KEY || KEY;
const DB = process.env.HV_DB_URL ?? "";
export const WORK = process.env.HV_WORK ?? "/tmp/hosted-validation";
mkdirSync(WORK, { recursive: true, mode: 0o700 });
if (!API || !KEY || !DB) throw new Error("HV_API_URL, HV_SERVICE_KEY and HV_DB_URL are required");

export const email = (n) => `validation-${n}@example.test`;
export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** One result line, the same format as lib.sh `record`. */
export function record(step, name, status, detail = "") {
  appendFileSync(path.join(WORK, "results.tsv"), `${step}\t${name}\t${status}\t${detail}\n`);
  console.log(`${status.padEnd(8)} ${step.padEnd(16)} ${name}${detail ? `  (${detail})` : ""}`);
}
export const check = (step, name, ok, detail = "") =>
  record(step, name, ok ? "PASS" : "FAIL", detail);

/** psql against the target; the connection string never leaves this process's arguments. */
export function sql(text) {
  try {
    return execFileSync("psql", [DB, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", text], {
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch (e) {
    // the statement is not repeated (it may name synthetic ids): only what the server said, first line
    throw new Error(`psql: ${String(e.stderr ?? e.message).split("\n")[0]}`, { cause: null });
  }
}
export const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;

async function req(url, init, attempt = 1) {
  try {
    return await fetch(url, init);
  } catch (e) {
    if (attempt >= 4) throw new Error(`request failed: ${e?.cause?.code ?? e?.message ?? e}`);
    await new Promise((r) => setTimeout(r, 500 * attempt));
    return req(url, init, attempt + 1);
  }
}

export const service = (p, init = {}) =>
  req(`${API}${p}`, {
    ...init,
    headers: {
      apikey: KEY,
      authorization: `Bearer ${KEY}`,
      ...(init.body && typeof init.body === "string" ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });

export const asUser = (u, p, init = {}) =>
  req(`${API}${p}`, {
    ...init,
    headers: {
      apikey: PUBLIC_KEY,
      authorization: `Bearer ${u.token}`,
      ...(init.body && typeof init.body === "string" ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });

/** A function of the data API as the person; throws on an error with its status and code only. */
export async function rpc(u, fn, args = {}) {
  const r = await asUser(u, `/rest/v1/rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });
  const body = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${fn}: HTTP ${r.status} ${body?.code ?? ""} ${body?.message ?? ""}`);
  return body;
}
export async function serviceRpc(fn, args = {}) {
  const r = await service(`/rest/v1/rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });
  const body = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${fn}: HTTP ${r.status} ${body?.code ?? ""} ${body?.message ?? ""}`);
  return body;
}

/** The synthetic people's password: the Environment's VALIDATION_USER_PASSWORD, else one made for this run. */
export function password() {
  if (process.env.HV_USER_PASSWORD) return process.env.HV_USER_PASSWORD;
  const file = path.join(WORK, "password");
  if (!existsSync(file))
    writeFileSync(file, `Hv-${randomBytes(18).toString("base64url")}`, { mode: 0o600 });
  return readFileSync(file, "utf8");
}

export async function signIn(n) {
  const r = await req(`${API}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: PUBLIC_KEY, "content-type": "application/json" },
    body: JSON.stringify({ email: email(n), password: password() }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.access_token) throw new Error(`sign-in of person ${n}: HTTP ${r.status}`);
  return { n, id: body.user.id, token: body.access_token };
}

/** The people of this run (ids and tokens), kept in the run's private folder only. */
const PEOPLE = path.join(WORK, "people.json");
export const savePeople = (people) =>
  writeFileSync(PEOPLE, JSON.stringify(people), { mode: 0o600 });
export const loadPeople = () => JSON.parse(readFileSync(PEOPLE, "utf8"));

/** The stored files of this run: bucket, key, sha256, what happens to it, its person. Never printed. */
const FILES = path.join(WORK, "files.json");
export const saveFiles = (files) => writeFileSync(FILES, JSON.stringify(files), { mode: 0o600 });
export const loadFiles = () => (existsSync(FILES) ? JSON.parse(readFileSync(FILES, "utf8")) : []);

/** Bytes that start and end like a JPEG (the buckets check type and size), with synthetic random content. */
export function jpeg(size = 2048) {
  const body = randomBytes(size);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0]),
    body,
    Buffer.from([0xff, 0xd9]),
  ]);
}

/** Upload as the person, or with the service key (u null) where the app's server does it. */
export async function upload(u, bucket, key, bytes) {
  const p = `/storage/v1/object/${bucket}/${key}`;
  const init = { method: "POST", headers: { "content-type": "image/jpeg" }, body: bytes };
  const r = u ? await asUser(u, p, init) : await service(p, init);
  if (!r.ok) throw new Error(`upload into ${bucket}: HTTP ${r.status}`);
}
export async function removeFiles(u, bucket, keys) {
  const init = { method: "DELETE", body: JSON.stringify({ prefixes: keys }) };
  const p = `/storage/v1/object/${bucket}`;
  const r = u ? await asUser(u, p, init) : await service(p, init);
  if (!r.ok) throw new Error(`remove from ${bucket}: HTTP ${r.status}`);
  return r.json();
}
export async function download(bucket, key) {
  const r = await service(`/storage/v1/object/authenticated/${bucket}/${key}`);
  if (r.status === 400 || r.status === 404) return null;
  if (!r.ok) throw new Error(`download from ${bucket}: HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

/** p-quantile of a sorted list of numbers. */
export const quantile = (sorted, p) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] : 0;

/**
 * The export's integrity hash, the same in the database (export-hash.sql) and here: per line of history, in order,
 * rack id, type, moment and the three roles, tab-separated, one line each; sha256 of the whole.
 */
export const historyKey = (l) =>
  [l.rack_id, l.type, l.occurred_at, l.as_actor, l.as_owner, l.as_subject].join("\t");
