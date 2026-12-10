// The Privacy Recovery Ledger, end to end: the app's write path and relay write a real Object Lock bucket (MinIO), the
// restore tool replays it into restored copies of the database. Run by scripts/db-privacy-ledger-replay.sh.
import { spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AwsClient } from "aws4fetch";
import pg, { type Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addDays,
  dayOf,
  parseKeyring,
  recordKey,
  serializeRecord,
  signRecord,
  subjectOf,
} from "@cellr/domain";
import { ledgerConfigIn } from "../../../apps/web/src/server/privacy-ledger/config";
import { checkGate, type GateDb } from "../../../apps/web/src/server/privacy-ledger/gate";
import {
  createPrivacyLedger,
  type ActionSpec,
} from "../../../apps/web/src/server/privacy-ledger/ledger";
import {
  relayOnce,
  sealDays,
  type RelayDb,
} from "../../../apps/web/src/server/privacy-ledger/relay";
import {
  createS3Store,
  staticCredentials,
  type LedgerStore,
} from "../../../apps/web/src/server/privacy-ledger/s3";
import { createReadStore } from "../src/store";

const PG = process.env.PRL_IT_PGURL ?? "";
const EP = process.env.PRL_IT_S3_ENDPOINT ?? "";
const KEY = process.env.PRL_IT_S3_KEY ?? "";
const SECRET = process.env.PRL_IT_S3_SECRET ?? "";
const REGION = "us-east-1";
const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TSX = path.join(PKG, "node_modules", ".bin", "tsx");

const urlFor = (db: string) => PG.replace(/\/postgres(\?|$)/, `/${db}$1`);
const uid = (n: number) => `aaaaaaaa-0000-0000-0000-${String(n).padStart(12, "0")}`;
const b64 = () => randomBytes(32).toString("base64");
const K1 = `k1:${b64()}`;
const K2 = `k2:${b64()}`;
const RING2 = `${K2},${K1}`;
const D = dayOf(new Date());
const CLI_NOW = `${addDays(D, 1)}T12:00:00Z`;

const BUCKET = `prl-it-${randomBytes(4).toString("hex")}`;

const aws = new AwsClient({
  accessKeyId: KEY,
  secretAccessKey: SECRET,
  service: "s3",
  region: REGION,
});
async function s3(method: string, p: string, body?: string, headers: Record<string, string> = {}) {
  const h = { ...headers };
  if (body !== undefined) h["content-md5"] = createHash("md5").update(body).digest("base64");
  const res = await fetch(
    await aws.sign(`${EP}/${p}`, { method, headers: h, ...(body !== undefined ? { body } : {}) }),
  );
  const text = await res.text();
  if (!res.ok) throw new Error(`s3 ${method} ${p}: ${res.status} ${text.slice(0, 200)}`);
  return text;
}
async function lockedBucket(name: string) {
  await s3("PUT", name, undefined, { "x-amz-bucket-object-lock-enabled": "true" });
  await s3(
    "PUT",
    `${name}?object-lock`,
    '<ObjectLockConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><ObjectLockEnabled>Enabled</ObjectLockEnabled><Rule><DefaultRetention><Mode>COMPLIANCE</Mode><Days>1</Days></DefaultRetention></Rule></ObjectLockConfiguration>',
  );
}
async function versionedBucket(name: string) {
  await s3("PUT", name);
  await s3(
    "PUT",
    `${name}?versioning`,
    '<VersioningConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Status>Enabled</Status></VersioningConfiguration>',
  );
}
const readStore = (bucket: string) =>
  createReadStore(
    { bucket, region: REGION, endpoint: EP },
    { accessKeyId: KEY, secretAccessKey: SECRET },
  );
/** A copy of the ledger in an unlocked, versioned bucket, changed on the way (null: left out). */
async function tamperedCopy(name: string, change: (key: string, body: string) => string | null) {
  await versionedBucket(name);
  const src = readStore(BUCKET);
  for (const v of await src.listVersions("v1/")) {
    const body = await src.get(v.key, v.versionId);
    const changed = body === null ? null : change(v.key, body);
    if (changed !== null)
      await s3("PUT", `${name}/${v.key}`, changed, { "content-type": "application/json" });
  }
}
const appStore = (bucket: string, endpoint = EP): LedgerStore =>
  createS3Store({
    bucket,
    region: REGION,
    endpoint,
    credentials: staticCredentials({ accessKeyId: KEY, secretAccessKey: SECRET }),
    fetch,
    timeoutMs: 3000,
  });
const configFor = (keys: string, endpoint = EP) =>
  ledgerConfigIn({
    CELLR_PRIVACY_LEDGER: "on",
    CELLR_PRIVACY_LEDGER_KEYS: keys,
    CELLR_PRIVACY_LEDGER_BUCKET: BUCKET,
    CELLR_PRIVACY_LEDGER_REGION: REGION,
    CELLR_PRIVACY_LEDGER_ENDPOINT: endpoint,
    CELLR_PRIVACY_LEDGER_TEST_ACCESS_KEY_ID: KEY,
    CELLR_PRIVACY_LEDGER_TEST_SECRET_ACCESS_KEY: SECRET,
  });

// ---- the database --------------------------------------------------------------------------------------------------
let admin: Client;
let main: Client; // the live database, as postgres
let svc: Client; // the app's service role (the ledger's and the relay's database side)
const connect = async (db: string) => {
  const c = new pg.Client({ connectionString: urlFor(db) });
  await c.connect();
  return c;
};
const one = async <T = unknown>(c: Client, sql: string, params: unknown[] = []) =>
  (await c.query(sql, params)).rows[0] as T;
const scalar = async (c: Client, sql: string, params: unknown[] = []) =>
  Object.values((await c.query(sql, params)).rows[0] ?? {})[0];
async function as(role: "user" | "service", n: number, sql: string, params: unknown[] = []) {
  await main.query("begin");
  try {
    const claims =
      role === "user" ? { sub: uid(n), role: "authenticated" } : { role: "service_role" };
    await main.query(
      "select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)",
      [JSON.stringify(claims), role === "user" ? uid(n) : ""],
    );
    await main.query(
      role === "user" ? "set local role authenticated" : "set local role service_role",
    );
    const r = await main.query(sql, params);
    await main.query("commit");
    return r;
  } catch (e) {
    await main.query("rollback");
    throw e;
  }
}
/** Auth's admin API: its own database role, no API claims (the ledger's actor 'system'). */
const authAdmin = (sql: string, params: unknown[] = []) => main.query(sql, params);
const ledgerDb = {
  pend: async (id: string, kind: string, subject: string, auth: string) => {
    await svc.query("select public.privacy_ledger_pend($1, $2, $3, $4)", [id, kind, subject, auth]);
  },
  close: async (id: string) => {
    await svc.query("select public.privacy_ledger_close($1)", [id]);
  },
};
const relayDb: RelayDb = {
  work: async (limit) =>
    (await one<{ j: never }>(svc, "select public.privacy_ledger_relay_work($1) as j", [limit])).j,
  assign: async (rows) =>
    (
      await one<{ j: never }>(svc, "select public.privacy_ledger_relay_assign($1::jsonb) as j", [
        JSON.stringify(rows),
      ])
    ).j,
  timeouts: async (m) =>
    (await one<{ j: never }>(svc, "select public.privacy_ledger_relay_timeouts($1) as j", [m])).j,
  shipped: async (items) => {
    await svc.query("select public.privacy_ledger_shipped($1::jsonb)", [JSON.stringify(items)]);
  },
  sealReady: async (day) =>
    (await scalar(svc, "select public.privacy_ledger_seal_ready($1::date)", [day])) === true,
};
const relay = (now = new Date()) =>
  relayOnce({ keyring: parseKeyring(RING2), store: appStore(BUCKET), db: relayDb, now: () => now });
const ledgerAt = (keys: string, now?: Date, endpoint = EP) =>
  createPrivacyLedger({
    config: configFor(keys, endpoint),
    store: appStore(BUCKET, endpoint),
    db: ledgerDb,
    ...(now ? { now: () => now } : {}),
  });
/** Authorizes, runs, and leaves the commit to the relay (as `guarded` does in the app). */
async function act(specs: ActionSpec[], run: () => Promise<unknown>, keys = RING2) {
  const a = await ledgerAt(keys).authorize(specs);
  await run();
  return a.actionIds;
}
/** The release gate's database side, as the app reads it (privileged/privacy-ledger.ts), on one connection. */
const gateDbOf = (c: Client): GateDb => ({
  read: async (from, idList) =>
    (
      await one<{ j: never }>(c, "select public.privacy_ledger_gate($1::date, $2::uuid[]) as j", [
        from,
        idList,
      ])
    ).j,
  verified: async () => void (await c.query("select public.privacy_ledger_gate_verified()")),
  held: async () => (await scalar(c, "select public.privacy_ledger_held()")) === true,
});

// ---- the restore tool ------------------------------------------------------------------------------------------------
const outputs: string[] = [];
function cli(args: string[], env: Record<string, string | undefined> = {}) {
  const base: Record<string, string | undefined> = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    CELLR_PRIVACY_LEDGER_BUCKET: BUCKET,
    CELLR_PRIVACY_LEDGER_REGION: REGION,
    CELLR_PRIVACY_LEDGER_ENDPOINT: EP,
    AWS_ACCESS_KEY_ID: KEY,
    AWS_SECRET_ACCESS_KEY: SECRET,
    CELLR_PRIVACY_LEDGER_KEYS: RING2,
    PRL_TEST_NOW: CLI_NOW,
  };
  const merged = { ...base, ...env };
  const clean = Object.fromEntries(
    Object.entries(merged).filter(([, v]) => v !== undefined),
  ) as Record<string, string>;
  const r = spawnSync(TSX, ["cli.ts", ...args], {
    cwd: PKG,
    env: clean,
    encoding: "utf8",
    timeout: 120_000,
  });
  const out = `${r.stdout}${r.stderr}`;
  if (args[0] !== "held") outputs.push(out);
  return { code: r.status, out };
}
const restoredUrl = (db: string) => ({ REPLAY_RESTORED_DB_URL: urlFor(db) });
async function copyDb(from: string, to: string) {
  await admin.query(`drop database if exists ${to}`);
  await admin.query(`create database ${to} template ${from}`);
}
const held = async (db: string) => {
  const c = await connect(db);
  try {
    return (await scalar(c, "select held from private.privacy_ledger_state")) === true;
  } finally {
    await c.end();
  }
};

// ---- the story ---------------------------------------------------------------------------------------------------------
type Ids = Record<
  | "h1"
  | "h2"
  | "wine"
  | "vintage"
  | "t2"
  | "tExp"
  | "tF"
  | "t3"
  | "t4"
  | "t5"
  | "t6"
  | "t7"
  | "t8"
  | "t9"
  | "rv"
  | "rv3"
  | "rv4"
  | "f45"
  | "f25"
  | "p4"
  | "pC"
  | "c4"
  | "cU"
  | "subPath"
  | "sub"
  | "av1"
  | "ph1"
  | "fOld"
  | "av8"
  | "fNew"
  | "adminHeld",
  string
>;
const ids = {} as Ids;
let restorePoint = "";
const run = PG && EP ? describe : describe.skip;

run("privacy recovery ledger: write, relay, seal, restore", () => {
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: urlFor("template1") });
    await admin.connect();
    await admin.query("drop database if exists main");
    await admin.query("create database main template postgres");
    main = await connect("main");
    svc = await connect("main");
    await svc.query("set role service_role");
    await lockedBucket(BUCKET);

    // people, households, words, files
    await main.query("select test.mk_users(9)");
    await main.query("delete from auth.users where id = $1", [uid(9)]); // made again later, with user 6's address
    ids.h1 = String(
      (await as("user", 1, "select public.create_household('One') as id")).rows[0]?.id,
    );
    ids.h2 = String(
      (await as("user", 2, "select public.create_household('Two') as id")).rows[0]?.id,
    );
    for (const n of [3, 4, 5, 8])
      await main.query(
        "insert into public.household_members (household_id, user_id, role, joined_at) values ($1, $2, 'member', now() - interval '3 days')",
        [ids.h2, uid(n)],
      );
    const cp = await scalar(
      main,
      "insert into public.producers (name, status, origin) values ('PRL IT', 'canonical', 'verified') returning id",
    );
    ids.wine = String(
      await scalar(
        main,
        "insert into public.wines (producer_id, name, wine_type, status, origin) values ($1, 'PRL IT', 'red', 'canonical', 'verified') returning id",
        [cp],
      ),
    );
    ids.vintage = String(
      await scalar(
        main,
        "insert into public.wine_vintages (wine_id, year) values ($1, 2019) returning id",
        [ids.wine],
      ),
    );
    const tasting = async (n: number) =>
      String(
        await scalar(
          main,
          "insert into public.tastings (household_id, vintage_id, user_id, score) values ($1, $2, $3, 8) returning id",
          [ids.h2, ids.vintage, uid(n)],
        ),
      );
    for (const t of ["t2", "tExp", "tF", "t3", "t4", "t5", "t6", "t7", "t8", "t9"] as const)
      ids[t] = await tasting(2);
    // one review per person, wine and vintage: three vintages
    const review = async (t: "t7" | "t8" | "t9", year: number) =>
      String(
        await scalar(
          main,
          "insert into public.community_reviews (tasting_id, user_id, subject_wine_id, vintage_year, score, body, tasted_on) values ($1, $2, $3, $4, 8, 'words', date_trunc('month', now())::date) returning id",
          [ids[t], uid(2), ids.wine, year],
        ),
      );
    ids.rv = await review("t7", 2019);
    ids.rv3 = await review("t8", 2018);
    ids.rv4 = await review("t9", 2017);
    ids.f45 = String(
      await scalar(
        main,
        "insert into public.friendships (requester, addressee, status) values ($1, $2, 'accepted') returning id",
        [uid(4), uid(5)],
      ),
    );
    ids.f25 = String(
      await scalar(
        main,
        "insert into public.friendships (requester, addressee, status) values ($1, $2, 'accepted') returning id",
        [uid(2), uid(5)],
      ),
    );
    const push = async (n: number, e: string) =>
      String(
        await scalar(
          main,
          "insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, $2, repeat('p', 40), repeat('a', 16)) returning id",
          [uid(n), `https://push.example.test/${e}`],
        ),
      );
    ids.p4 = await push(4, "a");
    ids.pC = await push(4, "b");
    ids.c4 = String(
      await scalar(
        main,
        "insert into public.sommelier_conversations (user_id, household_id) values ($1, $2) returning id",
        [uid(4), ids.h2],
      ),
    );
    ids.cU = String(
      await scalar(
        main,
        "insert into public.sommelier_conversations (user_id, household_id) values ($1, $2) returning id",
        [uid(5), ids.h2],
      ),
    );
    ids.subPath = `${uid(5)}/${randomUUID()}.jpg`;
    ids.sub = String(
      await scalar(
        main,
        "insert into public.bottle_photo_submissions (user_id, producer_text, wine_text, wine_type, photo_path, width, height, consent_granted_at) values ($1, 'P', 'W', 'red', $2, 800, 1200, now()) returning id",
        [uid(5), ids.subPath],
      ),
    );
    await main.query(
      `insert into storage.buckets (id, name) values ('user-avatars','user-avatars'), ('bottle-images','bottle-images'),
         ('bottle-submissions','bottle-submissions'), ('tasting-images','tasting-images') on conflict do nothing`,
    );
    const file = async (bucket: string, name: string) =>
      main.query(
        "insert into storage.objects (bucket_id, name, created_at) values ($1, $2, now() - interval '1 day')",
        [bucket, name],
      );
    ids.av1 = `${uid(1)}/${randomUUID()}.jpg`;
    ids.ph1 = `${ids.h1}/${randomUUID()}.jpg`;
    ids.fOld = `${uid(5)}/${randomUUID()}.jpg`;
    ids.av8 = `${uid(8)}/${randomUUID()}.jpg`;
    for (const [b, n] of [
      ["user-avatars", ids.av1],
      ["bottle-images", ids.ph1],
      ["user-avatars", ids.fOld],
      ["user-avatars", ids.av8],
      ["bottle-submissions", ids.subPath],
    ] as const)
      await file(b, n);
    // catalogue consent (review run 15, MA-2): users 4 and 5 said yes, and each has a signal
    await main.query(
      "update public.profiles set catalog_contribute = true where id = any ($1::uuid[])",
      [[uid(4), uid(5)]],
    );
    for (const n of [4, 5])
      await main.query(
        "insert into public.catalog_scan_signals (kind, user_id, signal) values ('ai', $1, 'accepted')",
        [uid(n)],
      );
    await main.query("delete from private.privacy_ledger_outbox");
  });

  afterAll(async () => {
    await svc?.end();
    await main?.end();
    await admin?.end();
  });

  it("phase 0 (two days ago, yesterday): an expired authorization, a cancellation, an intent nobody authorized; the first relay seals them, the first seal is the genesis", async () => {
    const twoDaysAgo = new Date(`${addDays(D, -2)}T10:00:00Z`);
    const yesterday = new Date(`${addDays(D, -1)}T10:00:00Z`);
    const expired = await ledgerAt(K1, twoDaysAgo).authorize([
      { kind: "tasting", fields: [ids.tExp], auth: "user" },
    ]);
    // the disaster took the database's note of it: the ledger alone has it
    await main.query("delete from private.privacy_ledger_pending where action_id = $1", [
      expired.actionIds[0],
    ]);
    const cancelled = await ledgerAt(K1, yesterday).authorize([
      { kind: "push", fields: [ids.pC], auth: "user" },
    ]);
    await cancelled.cancel("withdrawn");
    const k1 = parseKeyring(K1).keys.get("k1")!;
    const lone = signRecord(k1, {
      v: 1,
      kid: "k1",
      id: randomUUID(),
      day: addDays(D, -1),
      phase: "intent",
      kind: "conversation",
      subject: subjectOf(k1, "conversation", [ids.cU]),
      origin: "app",
    });
    expect(await appStore(BUCKET).putIfAbsent(recordKey(lone), serializeRecord(lone))).toBe(
      "created",
    );
    // write-once: the same bytes again (a retry, two relays at once) is success; other bytes are refused
    expect(await appStore(BUCKET).putIfAbsent(recordKey(lone), serializeRecord(lone))).toBe(
      "existed",
    );
    await expect(appStore(BUCKET).putIfAbsent(recordKey(lone), "{}")).rejects.toMatchObject({
      reason: "conflict",
    });
    await relay();
    const seals = (await readStore(BUCKET).listVersions("v1/seal/")).map((v) => v.key).sort();
    expect(seals).toEqual([`v1/seal/${addDays(D, -2)}`, `v1/seal/${addDays(D, -1)}`]);
  });

  it("before the restore point: an account deleted and its address registered again, a photo replaced", async () => {
    await act([{ kind: "account", fields: [uid(6)], auth: "user_confirmed" }], () =>
      authAdmin("delete from auth.users where id = $1", [uid(6)]),
    );
    await main.query("insert into auth.users (id, email) values ($1, 'user6@example.test')", [
      uid(9),
    ]);
    await act([{ kind: "file", fields: ["user-avatars", ids.fOld], auth: "user" }], () =>
      as(
        "service",
        0,
        "delete from storage.objects where bucket_id = 'user-avatars' and name = $1",
        [ids.fOld],
      ),
    );
    ids.fNew = `${uid(5)}/${randomUUID()}.jpg`;
    await main.query("insert into storage.objects (bucket_id, name) values ('user-avatars', $1)", [
      ids.fNew,
    ]);
    const r = await relay();
    expect(r.matched).toBe(2);
    // the backup: every connection to the database closed, then a copy
    await svc.end();
    await main.end();
    restorePoint = new Date().toISOString();
    await copyDb("main", "snap");
    main = await connect("main");
    svc = await connect("main");
    await svc.query("set role service_role");
  });

  it("after the restore point: every kind of privacy action, through the ledger, and the cases a restore must not apply", async () => {
    // an account with the household only they were in, its photos and their profile photo
    await act(
      [
        { kind: "account", fields: [uid(1)], auth: "user_confirmed" },
        { kind: "household", fields: [ids.h1], auth: "user_confirmed" },
      ],
      async () => {
        await as(
          "service",
          0,
          "delete from storage.objects where bucket_id = 'bottle-images' and name like $1",
          [`${ids.h1}/%`],
        );
        await as("service", 0, "delete from public.households where id = $1", [ids.h1]);
        await as(
          "service",
          0,
          "delete from storage.objects where bucket_id = 'user-avatars' and name like $1",
          [`${uid(1)}/%`],
        );
        await authAdmin("delete from auth.users where id = $1", [uid(1)]);
      },
    );
    const joined3 = String(
      await scalar(
        main,
        "select joined_at::text from public.household_members where household_id = $1 and user_id = $2",
        [ids.h2, uid(3)],
      ),
    );
    await act([{ kind: "household_stay", fields: [ids.h2, uid(3), joined3], auth: "user" }], () =>
      as(
        "user",
        3,
        "delete from public.household_members where household_id = $1 and user_id = $2",
        [ids.h2, uid(3)],
      ),
    );
    await act([{ kind: "tasting", fields: [ids.t2], auth: "user" }], () =>
      as("user", 2, "delete from public.tastings where id = $1", [ids.t2]),
    );
    await act([{ kind: "review", fields: [ids.rv], auth: "user", outcome: "author" }], () =>
      as("user", 2, "select public.delete_community_review($1)", [ids.rv]),
    );
    await act([{ kind: "review", fields: [ids.rv3], auth: "admin", outcome: "moderator" }], () =>
      as(
        "service",
        0,
        "select public.admin_moderate_community_review($1, 'remove', 'test', 'admin test')",
        [ids.rv3],
      ),
    );
    await act([{ kind: "friendship", fields: [ids.f45], auth: "user" }], () =>
      as("user", 4, "select public.remove_friend($1)", [uid(5)]),
    );
    await act([{ kind: "push", fields: [ids.p4], auth: "user" }], () =>
      as("user", 4, "delete from public.push_subscriptions where id = $1", [ids.p4]),
    );
    await act([{ kind: "conversation", fields: [ids.c4], auth: "user" }], () =>
      as("user", 4, "delete from public.sommelier_conversations where id = $1", [ids.c4]),
    );
    const paths = await act([{ kind: "submission", fields: [ids.sub], auth: "user" }], () =>
      as("user", 5, "select public.withdraw_bottle_photos($1) as j", [ids.sub]),
    );
    expect(paths.length).toBe(1);
    await act([{ kind: "file", fields: ["bottle-submissions", ids.subPath], auth: "user" }], () =>
      as(
        "service",
        0,
        "delete from storage.objects where bucket_id = 'bottle-submissions' and name = $1",
        [ids.subPath],
      ),
    );
    // failed: authorized, never carried out; the relay closes it after its timeout
    const [failed] = await act(
      [{ kind: "tasting", fields: [ids.tF], auth: "user" }],
      async () => {},
    );
    await main.query(
      "update private.privacy_ledger_pending set created_at = now() - interval '20 minutes' where action_id = $1",
      [failed],
    );
    // a deletion that bypassed the app: the backstop
    await as("service", 0, "delete from public.friendships where id = $1", [ids.f25]);
    // catalogue consent (review run 15, MA-2): user 4 withdraws it (their signals are forgotten); user 5 withdraws it
    // and says yes again before the relay (only the newest choice is relayed)
    const consent = (n: number, v: boolean) =>
      as("user", n, "update public.profiles set catalog_contribute = $2 where id = $1", [
        uid(n),
        v,
      ]);
    await consent(4, false);
    await consent(5, false);
    await consent(5, true);
    expect(
      await scalar(
        main,
        "select count(*)::int from public.catalog_scan_signals where user_id = any ($1::uuid[])",
        [[uid(4), uid(5)]],
      ),
    ).toBe(0);
    // authorized and carried out, but the disaster came before the relay: the ledger has no commit
    const [t3] = await act([{ kind: "tasting", fields: [ids.t3], auth: "user" }], () =>
      as("user", 2, "delete from public.tastings where id = $1", [ids.t3]),
    );
    await main.query(
      "delete from private.privacy_ledger_outbox where kind = 'tasting' and ref ->> 0 = $1",
      [ids.t3],
    );
    await main.query("delete from private.privacy_ledger_pending where action_id = $1", [t3]);
    // authorized, not carried out, no commit and no failure either
    const [t4] = await act([{ kind: "tasting", fields: [ids.t4], auth: "user" }], async () => {});
    await main.query("delete from private.privacy_ledger_pending where action_id = $1", [t4]);
    // a moderator's decision, written to the ledger, never carried out
    const [rv4] = await act(
      [{ kind: "review", fields: [ids.rv4], auth: "admin", outcome: "moderator" }],
      async () => {},
    );
    await main.query("delete from private.privacy_ledger_pending where action_id = $1", [rv4]);
    ids.adminHeld = rv4!;

    const r = await relay();
    expect(r.failedToShip).toBe(0);
    expect(r.own).toBeGreaterThanOrEqual(3); // the household's photo, the backstop, the profile photo
    const status = await one<{ j: Record<string, number> }>(
      svc,
      "select public.privacy_ledger_status() as j",
    );
    expect(status.j.unledgered24h).toBeGreaterThanOrEqual(1);
    expect(status.j.outboxBacklog).toBe(0);
    expect(status.j.unshipped).toBe(0);
    const keys = (await readStore(BUCKET).listVersions(`v1/${D}/`)).map((v) => v.key);
    expect(keys.some((k) => k.endsWith(`${failed}.failure`))).toBe(true);
    expect(keys.some((k) => k.endsWith(`${t3}.commit`))).toBe(false);
  });

  it("the ledger unreachable: a destructive action is refused and nothing is deleted; reading works; the deletion can be registered and is carried out once it is back", async () => {
    const down = ledgerAt(RING2, undefined, "http://127.0.0.1:9");
    await expect(
      down.authorize([{ kind: "tasting", fields: [ids.t5], auth: "user" }]),
    ).rejects.toMatchObject({ code: "TRY_LATER" });
    expect(
      await scalar(main, "select count(*)::int from public.tastings where id = $1", [ids.t5]),
    ).toBe(1);
    expect(
      await scalar(
        main,
        "select count(*)::int from private.privacy_ledger_pending where closed_at is null",
      ),
    ).toBe(0);
    expect(
      Number((await as("user", 2, "select count(*) as n from public.tastings")).rows[0]?.n),
    ).toBeGreaterThan(0);
    // the alternative: "delete my account as soon as possible"
    // confirmed by the person's own address, checked by the database (review run 14, M-3)
    await expect(
      as("user", 8, "select public.privacy_ledger_request_deletion('user1@example.test')"),
    ).rejects.toThrow(/email_mismatch/);
    await as("user", 8, "select public.privacy_ledger_request_deletion('user8@example.test')");
    expect(
      await scalar(svc, "select $1 = any (public.privacy_ledger_deferred_users())", [uid(8)]),
    ).toBe(true);
    expect(await scalar(svc, "select cardinality(public.privacy_ledger_deferred_due(5))")).toBe(1);
    // back: carried out as the account's own deletion (origin deferred), as the relay does
    const joined8 = String(
      await scalar(
        main,
        "select joined_at::text from public.household_members where household_id = $1 and user_id = $2",
        [ids.h2, uid(8)],
      ),
    );
    await act(
      [
        { kind: "account", fields: [uid(8)], auth: "user_confirmed", origin: "deferred" },
        {
          kind: "household_stay",
          fields: [ids.h2, uid(8), joined8],
          auth: "user_confirmed",
          origin: "deferred",
        },
      ],
      async () => {
        await as(
          "service",
          0,
          "delete from storage.objects where bucket_id = 'user-avatars' and name like $1",
          [`${uid(8)}/%`],
        );
        await as(
          "service",
          0,
          "delete from public.household_members where household_id = $1 and user_id = $2",
          [ids.h2, uid(8)],
        );
        await authAdmin("delete from auth.users where id = $1", [uid(8)]);
      },
    );
    expect((await relay()).failedToShip).toBe(0);
    expect(await scalar(svc, "select cardinality(public.privacy_ledger_deferred_users())")).toBe(0);
    // the day ends: sealed
    expect(
      await sealDays({
        keyring: parseKeyring(RING2),
        store: appStore(BUCKET),
        db: relayDb,
        now: () => new Date(`${addDays(D, 1)}T00:20:00Z`),
      }),
    ).toBe(1);
  });

  it("verify: the ledger is sound (every record, MAC, seal and the chain)", () => {
    const r = cli(["verify"]);
    expect(r.out).toMatch(/RESULT: VERIFIED/);
    expect(r.code).toBe(0);
  });

  const expectReplayed = async (
    db: string,
    { t4Kept, consent4 = "false" }: { t4Kept: boolean; consent4?: "true" | "false" },
  ) => {
    const c = await connect(db);
    const n = async (sql: string, p: unknown[] = []) => Number(await scalar(c, sql, p));
    try {
      // applied
      expect(
        await n("select count(*) from auth.users where id = any ($1)", [[uid(1), uid(8)]]),
      ).toBe(0);
      expect(await n("select count(*) from public.households where id = $1", [ids.h1])).toBe(0);
      expect(
        await n("select count(*) from storage.objects where name = any ($1)", [
          [ids.av1, ids.ph1, ids.av8, ids.subPath],
        ]),
      ).toBe(0);
      expect(
        await n(
          "select count(*) from public.household_members where household_id = $1 and user_id = any ($2)",
          [ids.h2, [uid(3), uid(8)]],
        ),
      ).toBe(0);
      expect(
        await n("select count(*) from public.tastings where id = any ($1)", [[ids.t2, ids.t3]]),
      ).toBe(0);
      expect(await n("select count(*) from public.community_reviews where id = $1", [ids.rv])).toBe(
        0,
      );
      expect(
        String(
          await scalar(c, "select status from public.community_reviews where id = $1", [ids.rv3]),
        ),
      ).toBe("removed");
      expect(
        await n("select count(*) from public.friendships where id = any ($1)", [
          [ids.f45, ids.f25],
        ]),
      ).toBe(0);
      expect(
        await n("select count(*) from public.push_subscriptions where id = $1", [ids.p4]),
      ).toBe(0);
      expect(
        await n("select count(*) from public.sommelier_conversations where id = $1", [ids.c4]),
      ).toBe(0);
      expect(
        await n("select count(*) from public.bottle_photo_submissions where id = $1", [ids.sub]),
      ).toBe(0);
      // kept
      expect(
        await n("select count(*) from auth.users where id = any ($1)", [[uid(2), uid(9)]]),
      ).toBe(2);
      expect(await n("select count(*) from storage.objects where name = $1", [ids.fNew])).toBe(1);
      expect(
        await n("select count(*) from public.tastings where id = any ($1)", [
          [ids.tF, ids.tExp, ids.t5, ids.t6],
        ]),
      ).toBe(4);
      expect(await n("select count(*) from public.tastings where id = $1", [ids.t4])).toBe(
        t4Kept ? 1 : 0,
      );
      expect(
        await n("select count(*) from public.push_subscriptions where id = $1", [ids.pC]),
      ).toBe(1);
      expect(
        await n("select count(*) from public.sommelier_conversations where id = $1", [ids.cU]),
      ).toBe(1);
      expect(
        String(
          await scalar(c, "select status from public.community_reviews where id = $1", [ids.rv4]),
        ),
      ).toBe("published");
      expect(await n("select count(*) from public.households where id = $1", [ids.h2])).toBe(1);
      expect(await n("select count(*) from public.wines where id = $1", [ids.wine])).toBe(1);
      // catalogue consent (MA-2): user 4's withdrawal is applied as their own setting, so their signal is forgotten
      // again; user 5's latest choice was yes: nothing of theirs changes
      expect(
        String(
          await scalar(c, "select catalog_contribute::text from public.profiles where id = $1", [
            uid(4),
          ]),
        ),
      ).toBe(consent4);
      expect(
        await n("select count(*) from public.catalog_scan_signals where user_id = $1", [uid(4)]),
      ).toBe(consent4 === "false" ? 0 : 1);
      expect(
        String(
          await scalar(c, "select catalog_contribute::text from public.profiles where id = $1", [
            uid(5),
          ]),
        ),
      ).toBe("true");
      expect(
        await n("select count(*) from public.catalog_scan_signals where user_id = $1", [uid(5)]),
      ).toBe(1);
    } finally {
      await c.end();
    }
  };

  it("without the old database: refused while actions are held; an operator resolves them; an interrupted apply leaves nothing; then applied, certified and released", async () => {
    await copyDb("snap", "r1");
    const env = restoredUrl("r1");
    // review run 15 (MA-1): an override the backup carried ends with the hold (audited): a restore never opens by it
    // review run 16 (M-1): so does a heartbeat it carried (a point-in-time restore's can be minutes old)
    const c0 = await connect("r1");
    await c0.query(
      "select private.privacy_ledger_override(now() + interval '1 day', 'ledger_outage')",
    );
    await c0.query(
      "update private.privacy_ledger_state set verified_open_at = now() - interval '5 minutes'",
    );
    await c0.end();
    expect(cli(["hold"], env).code).toBe(0);
    const c00 = await connect("r1");
    expect(
      await one(
        c00,
        `select (select override_until is null and verified_open_at is null from private.privacy_ledger_state) as cleared,
                (select count(*)::int from private.privacy_ledger_audit where event = 'override_cleared' and reason = 'restore') as audited,
                (select count(*)::int from private.privacy_ledger_audit where event = 'heartbeat_cleared' and reason = 'restore') as beat`,
      ),
    ).toEqual({ cleared: true, audited: 1, beat: 1 });
    // ...and while held, a gate whose service-role read fails asks the hold as anon: closed
    await c00.query("set role anon");
    const noService = await checkGate({
      keyring: parseKeyring(RING2),
      store: appStore(BUCKET),
      db: {
        read: async () => Promise.reject(new Error("service key missing")),
        verified: async () => {},
        held: async () => (await scalar(c00, "select public.privacy_ledger_held()")) === true,
      },
      now: () => new Date(CLI_NOW),
    });
    expect(noService).toEqual({ open: false, reason: "held", gapDays: 0 });
    await c00.end();
    const first = cli(["plan", "--restore-point", restorePoint], env);
    expect(first.code).toBe(1);
    expect(first.out).toMatch(/REFUSED: held_actions 2/);
    const list = cli(["held"], env).out.trim().split("\n");
    expect(list).toHaveLength(2);
    expect(list.some((l) => l.startsWith(ids.adminHeld!) && l.includes("admin_unconfirmed"))).toBe(
      true,
    );
    for (const line of list) {
      const r = cli(
        ["resolve", "--action", line.split(" ")[0]!, "--decision", "skip", "--operator", "owner"],
        env,
      );
      expect(r.code).toBe(0);
    }
    const c = await connect("r1");
    expect(Number(await scalar(c, "select count(*) from private.privacy_ledger_resolutions"))).toBe(
      2,
    );
    await c.end();
    const plan = cli(["plan", "--restore-point", restorePoint], env);
    expect(plan.code).toBe(0);
    expect(plan.out).toMatch(/planned: .*account 2/);
    expect(plan.out).toMatch(/planned: .*consent_off 1/);
    expect(plan.out).toMatch(/keys missing from the keyring: none/);
    const killed = cli(["apply", "--restore-point", restorePoint], {
      ...env,
      PRL_TEST_FAIL_AFTER: "4",
    });
    expect(killed.code).toBe(1);
    const c2 = await connect("r1");
    expect(
      Number(await scalar(c2, "select count(*) from auth.users where id = $1", [uid(1)])),
    ).toBe(1);
    await c2.end();
    expect(await held("r1")).toBe(true);
    const applied = cli(["apply", "--restore-point", restorePoint], env);
    expect(applied.out).toMatch(/RESULT: APPLIED/);
    await expectReplayed("r1", { t4Kept: false });
    expect(await held("r1")).toBe(true);
    const certified = cli(["certify", "--restore-point", restorePoint], env);
    expect(certified.out).toMatch(/RESULT: CERTIFIED/);
    expect(await held("r1")).toBe(false);
    // the release gate agrees: every commit in the ledger is known
    const c3 = await connect("r1");
    await c3.query("set role service_role");
    const gate = await checkGate({
      keyring: parseKeyring(RING2),
      store: appStore(BUCKET),
      db: gateDbOf(c3),
      now: () => new Date(CLI_NOW),
    });
    expect(gate).toEqual({ open: true, reason: "ok" });
    // ...and the first gate check after certify leaves a fresh heartbeat (hold cleared the inherited one): the
    // database now stays open through a short ledger outage
    expect(
      Number(
        (
          await one<{ j: { verifiedAgeSec: number | null } }>(
            c3,
            "select public.privacy_ledger_gate(current_date, '{}') as j",
          )
        ).j.verifiedAgeSec,
      ),
    ).toBeLessThan(60);
    await c3.end();
    // a second run changes nothing
    const again = cli(["apply", "--restore-point", restorePoint], env);
    expect(again.out).toMatch(/planned: nothing/);
  });

  it("a restored database nobody held: the gate sees the commits it does not know and stays closed", async () => {
    await copyDb("snap", "r6");
    const c = await connect("r6");
    await c.query("set role service_role");
    const gate = await checkGate({
      keyring: parseKeyring(RING2),
      store: appStore(BUCKET),
      db: gateDbOf(c),
      now: () => new Date(CLI_NOW),
    });
    expect(gate.open).toBe(false);
    expect(gate).toMatchObject({ reason: "gap" });
    // review run 14 (G2): the same database while the ledger cannot be read: it carries no recent heartbeat (a
    // restore's is its restore point's), so it stays closed instead of opening "for availability"
    const down = await checkGate({
      keyring: parseKeyring(RING2),
      store: { ...appStore(BUCKET), list: async () => Promise.reject(new Error("unreachable")) },
      db: gateDbOf(c),
      now: () => new Date(CLI_NOW),
    });
    await c.end();
    expect(down).toEqual({ open: false, reason: "unverified", gapDays: 0 });
  });

  it("with the old database: both sources agree; an unconfirmed action the old database shows did not happen is not applied", async () => {
    await copyDb("snap", "r2");
    // review run 15 (MA-2): user 4 said yes again after the last relay: the old database has the newer choice, so
    // the ledger's withdrawal is not applied (and is not a contradiction)
    await main.query("begin");
    await main.query("set local cellr.privacy_replay = 'on'");
    await main.query("update public.profiles set catalog_contribute = true where id = $1", [
      uid(4),
    ]);
    await main.query("commit");
    await svc.end();
    await main.end();
    try {
      const r = cli(["apply", "--restore-point", restorePoint, "--old"], {
        ...restoredUrl("r2"),
        REPLAY_OLD_DB_URL: urlFor("main"),
      });
      expect(r.out).toMatch(/RESULT: APPLIED/);
      expect(r.out).toMatch(/not applied\): 2/);
      await expectReplayed("r2", { t4Kept: true, consent4: "true" });
    } finally {
      main = await connect("main");
      svc = await connect("main");
      await svc.query("set role service_role");
    }
  });

  it("with the old database: a deletion the ledger does not have is refused, nothing applied", async () => {
    await copyDb("snap", "r3");
    // the old database lost a tasting the ledger never heard of (the capture switched off for this statement)
    await main.query("begin");
    await main.query("set local cellr.privacy_replay = 'on'");
    await main.query("delete from public.tastings where id = $1", [ids.t6]);
    // ...and a consent withdrawal the ledger never heard of (review run 15, MA-2)
    await main.query("update public.profiles set catalog_contribute = false where id = $1", [
      uid(2),
    ]);
    await main.query("commit");
    const r = cli(["apply", "--restore-point", restorePoint, "--old"], {
      ...restoredUrl("r3"),
      REPLAY_OLD_DB_URL: urlFor("main"),
    });
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/deleted in the old database, not in the ledger: tasting 1/);
    expect(r.out).toMatch(/deleted in the old database, not in the ledger: consent_off 1/);
    const c = await connect("r3");
    expect(Number(await scalar(c, "select count(*) from auth.users where id = $1", [uid(1)]))).toBe(
      1,
    );
    await c.end();
    expect(await held("r3")).toBe(true);
  });

  it("restores one after another from the same backup give the same result", async () => {
    await copyDb("snap", "r4");
    const r = cli(["apply", "--restore-point", restorePoint], restoredUrl("r4"));
    expect(r.out).toMatch(/RESULT: APPLIED/);
    await expectReplayed("r4", { t4Kept: false });
  });

  it("the Storage exclusion list names the files the ledger says went, and nothing else", async () => {
    const dir = path.join(PKG, "node_modules", ".prl-it");
    const { mkdir, writeFile, readFile } = await import("node:fs/promises");
    await mkdir(dir, { recursive: true });
    const manifest = path.join(dir, "manifest.json");
    await writeFile(
      manifest,
      JSON.stringify({
        objects: [
          { bucket: "user-avatars", key: ids.av1 },
          { bucket: "bottle-images", key: ids.ph1 },
          { bucket: "bottle-images", key: `${ids.h1}/other.jpg` },
          { bucket: "user-avatars", key: ids.fOld },
          { bucket: "user-avatars", key: ids.fNew },
          { bucket: "bottle-submissions", key: ids.subPath },
          { bucket: "bottle-art", key: "x/front.png" },
        ],
      }),
    );
    const outFile = path.join(dir, "exclude.jsonl");
    const r = cli(["exclusions", "--manifest", manifest, "--out", outFile]);
    expect(r.code).toBe(0);
    const lines = (await readFile(outFile, "utf8"))
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as [string, string]);
    expect(lines.map((l) => l[1]).sort()).toEqual(
      [ids.av1, ids.ph1, `${ids.h1}/other.jpg`, ids.fOld, ids.subPath].sort(),
    );
  });

  describe("fail closed: the restored database stays held", () => {
    const refused = async (
      name: string,
      args: string[],
      env: Record<string, string | undefined>,
      pattern: RegExp,
    ) => {
      await copyDb("snap", name);
      const r = cli(args, { ...restoredUrl(name), ...env });
      expect(r.code, r.out).toBe(1);
      expect(r.out).toMatch(pattern);
      expect(await held(name)).toBe(true);
      const c = await connect(name);
      expect(
        Number(await scalar(c, "select count(*) from auth.users where id = $1", [uid(1)])),
      ).toBe(1);
      await c.end();
    };
    const apply = () => ["apply", "--restore-point", restorePoint];

    it("no key", () =>
      refused("f1", apply(), { CELLR_PRIVACY_LEDGER_KEYS: undefined }, /missing_or_invalid_key/));
    it("the wrong key", () =>
      refused("f2", apply(), { CELLR_PRIVACY_LEDGER_KEYS: `k9:${b64()}` }, /REFUSED: unknown_kid/));
    it("an altered record", async () => {
      const b = `${BUCKET}-alt`;
      let done = false;
      await tamperedCopy(b, (k, body) => {
        if (done || !k.endsWith(".commit")) return body;
        done = true;
        return body
          .replace(/"day":"/, '"day":"')
          .replace(/"phase":"commit"/, '"phase":"commit","x":1');
      });
      await refused("f3", apply(), { CELLR_PRIVACY_LEDGER_BUCKET: b }, /REFUSED: malformed_record/);
    });
    it("a record with a forged MAC", async () => {
      const b = `${BUCKET}-mac`;
      let done = false;
      await tamperedCopy(b, (k, body) => {
        if (done || !k.endsWith(".commit")) return body;
        done = true;
        return body.replace(/"mac":"[0-9a-f]{2}/, '"mac":"00');
      });
      await refused("f4", apply(), { CELLR_PRIVACY_LEDGER_BUCKET: b }, /REFUSED: bad_mac/);
    });
    it("a truncated record", async () => {
      const b = `${BUCKET}-cut`;
      let done = false;
      await tamperedCopy(b, (k, body) => {
        if (done || !k.endsWith(".intent")) return body;
        done = true;
        return body.slice(0, 40);
      });
      await refused("f5", apply(), { CELLR_PRIVACY_LEDGER_BUCKET: b }, /REFUSED: malformed_record/);
    });
    it("a second version of a record", async () => {
      const b = `${BUCKET}-ver`;
      await tamperedCopy(b, (_k, body) => body);
      const key = (await readStore(b).listVersions(`v1/${D}/`)).find((v) =>
        v.key.endsWith(".commit"),
      )!.key;
      await s3("PUT", `${b}/${key}`, (await readStore(b).get(key))!, {
        "content-type": "application/json",
      });
      await refused("f6", apply(), { CELLR_PRIVACY_LEDGER_BUCKET: b }, /REFUSED: second_version/);
    });
    it("a missing seal", async () => {
      const b = `${BUCKET}-seal`;
      await tamperedCopy(b, (k, body) => (k === `v1/seal/${addDays(D, -1)}` ? null : body));
      await refused(
        "f7",
        apply(),
        { CELLR_PRIVACY_LEDGER_BUCKET: b },
        /REFUSED: seal_missing|REFUSED: seal_chain_broken/,
      );
    });
    it("acks the restored database shipped that the ledger does not have", async () => {
      await copyDb("snap", "f8");
      const c = await connect("f8");
      await c.query(
        "insert into private.privacy_ledger_ack (action_id, phase, day, shipped_at) values ($1, 'commit', $2, now())",
        [randomUUID(), D],
      );
      await c.end();
      const r = cli(apply(), restoredUrl("f8"));
      expect(r.code).toBe(1);
      expect(r.out).toMatch(/REFUSED: acks_without_records 1/);
      expect(await held("f8")).toBe(true);
    });
    it("a restore point older than the horizon, without the old database", () =>
      refused(
        "f9",
        ["apply", "--restore-point", `${addDays(D, -3)}T12:00:00Z`],
        {},
        /REFUSED: restore_point_before_horizon/,
      ));
    it("the ledger unreadable", () =>
      refused(
        "f10",
        apply(),
        { CELLR_PRIVACY_LEDGER_ENDPOINT: "http://127.0.0.1:9" },
        /ledger_unreadable/,
      ));
  });

  it("everything the tool printed is counts: no id, subject, address, file name or host", () => {
    const all = outputs.join("\n");
    expect(all).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
    expect(all).not.toMatch(/[0-9a-f]{64}/);
    expect(all).not.toMatch(/@/);
    expect(all).not.toMatch(/\.jpg/);
    expect(all).not.toContain(EP.replace(/^https?:\/\//, ""));
  });
});
