import {
  PRL_PERSONAL_BUCKETS,
  canonicalTimestamp,
  consentDecision,
  subjectOf,
  type ActionView,
  type Keyring,
  type LedgerRecord,
  type PrlKind,
} from "@cellr/domain";
import type { Client } from "pg";

/**
 * THE REPLAY: what the ledger says was deleted after the restore point, done again in the restored database, in ONE
 * transaction (a dry run rolls it back; an interrupted run leaves nothing half done, and a rerun starts over).
 *
 * The ledger holds HMAC subjects only. The restored database's own rows are hashed here with the same key, and those
 * that match an applicable action are the plan, plus what the app derives from an account or a household: the files
 * in its folders. Everything happens as the app's own path would leave it (a moderator's removal is a status, an
 * author's is a delete), with `cellr.privacy_replay` on so the ledger's capture triggers ignore it, and the time-based
 * retention run before and after, as the old project's hourly jobs did.
 *
 * Catalogue consent (consent_off / consent_on) is not a deletion: per person the LATEST recorded choice wins
 * (consentDecision), and a withdrawal is applied as the person's own setting (catalog_contribute = false), so the
 * existing triggers forget their signals exactly as they did when the person clicked. A later "yes" is left as the
 * restored database has it.
 *
 * With the old database as a second source: an unconfirmed action is applied only when the old database shows it
 * happened, every committed action must agree with the old database, and every deletion the old database shows (of a
 * kind the ledger records, and not explained by an account, a household or retention) must be in the ledger.
 * Otherwise: REFUSED, nothing applied.
 *
 * Output is counts per kind only.
 */

type Row = Record<string, string | null>;
const personal = [...PRL_PERSONAL_BUCKETS];
const ACCOUNT_BUCKETS = ["user-avatars", "bottle-submissions"];
const HOUSEHOLD_BUCKETS = ["bottle-images", "tasting-images"];

export const RETENTION_FUNCTIONS = ["public.sommelier_purge_expired"];

export interface Target {
  kind: PrlKind;
  /** The row's fields (PRL_FIELDS order). */
  fields: string[];
  action: ActionView;
}

export interface OldDb {
  users: Set<string>;
  households: Set<string>;
  members: Set<string>;
  objects: Set<string>;
  tastings: Set<string>;
  reviews: Map<string, { status: string; hasBody: boolean }>;
  friendships: Set<string>;
  push: Set<string>;
  conversations: Set<string>;
  submissions: Set<string>;
  vintages: Set<string>;
  /** Profiles whose catalogue consent is withdrawn (catalog_contribute false). */
  consentOff: Set<string>;
}

export interface ReplayResult {
  planned: Record<string, number>;
  /** Left to do after the apply, in the same transaction: must be 0. */
  remaining: number;
  /** Deletions the old database shows that the ledger does not explain, per kind. */
  unexplained: Record<string, number>;
  /** Committed ledger actions the old database contradicts, per kind. */
  contradicted: Record<string, number>;
  /**
   * Unconfirmed actions the old database shows did not happen, and consent withdrawals it shows the person undid
   * after the last relay (not applied).
   */
  notHappened: number;
  refused: string | null;
  applied: boolean;
}

const key = (...parts: (string | null)[]) => parts.join("\u0000");

async function rows(db: Client, sql: string): Promise<Row[]> {
  return (await db.query<Row>(sql)).rows;
}

/** Reads every candidate row of the kinds asked, hashes it, and returns the matches. */
export async function findTargets(
  db: Client,
  keyring: Keyring,
  applicable: readonly ActionView[],
  kidOf: ReadonlyMap<string, string>,
): Promise<Target[]> {
  const index = new Map<PrlKind, Map<string, Map<string, ActionView>>>();
  for (const a of applicable) {
    if (!a.kind || !a.subject) continue;
    const kid = kidOf.get(a.id);
    if (!kid) continue;
    const byKid = index.get(a.kind) ?? new Map<string, Map<string, ActionView>>();
    const subjects = byKid.get(kid) ?? new Map<string, ActionView>();
    subjects.set(a.subject, a);
    byKid.set(kid, subjects);
    index.set(a.kind, byKid);
  }
  const out: Target[] = [];
  const match = (kind: PrlKind, fields: string[]) => {
    const byKid = index.get(kind);
    if (!byKid) return;
    for (const [kid, subjects] of byKid) {
      const k = keyring.keys.get(kid);
      if (!k) continue;
      let s: string;
      try {
        s = subjectOf(k, kind, fields);
      } catch {
        return;
      }
      const action = subjects.get(s);
      if (action) {
        out.push({ kind, fields, action });
        return;
      }
    }
  };
  const want = (k: PrlKind) => index.has(k);
  // consent: every action per person (not one per subject), so the latest can win
  const consent = new Map<string, ActionView[]>();
  for (const a of applicable) {
    if ((a.kind !== "consent_off" && a.kind !== "consent_on") || !a.subject) continue;
    const kid = kidOf.get(a.id);
    if (!kid) continue;
    const k = `${kid}:${a.kind}:${a.subject}`;
    consent.set(k, [...(consent.get(k) ?? []), a]);
  }
  if (consent.size)
    for (const r of await rows(
      db,
      "select id::text as a, (catalog_contribute is distinct from false)::text as b from public.profiles",
    )) {
      const mine = [...keyring.keys.entries()].flatMap(([kid, k]) =>
        (["consent_off", "consent_on"] as const).flatMap(
          (kind) => consent.get(`${kid}:${kind}:${subjectOf(k, kind, [r.a!])}`) ?? [],
        ),
      );
      if (r.b !== "true" || consentDecision(mine) !== "off") continue;
      const newest = mine
        .filter((a) => a.kind === "consent_off")
        .sort((x, y) => (x.lastDay < y.lastDay ? 1 : -1))[0]!;
      out.push({ kind: "consent_off", fields: [r.a!], action: newest });
    }
  if (want("account"))
    for (const r of await rows(db, "select id::text as a from auth.users"))
      match("account", [r.a!]);
  if (want("household"))
    for (const r of await rows(db, "select id::text as a from public.households"))
      match("household", [r.a!]);
  if (want("household_stay"))
    for (const r of await rows(
      db,
      "select household_id::text as a, user_id::text as b, joined_at::text as c from public.household_members",
    ))
      match("household_stay", [r.a!, r.b!, canonicalTimestamp(r.c!)]);
  if (want("file"))
    for (const r of await rows(
      db,
      `select bucket_id as a, name as b from storage.objects where bucket_id in (${personal.map((b) => `'${b}'`).join(",")})`,
    ))
      match("file", [r.a!, r.b!]);
  if (want("review")) {
    // a review the replay already removed (moderator) or emptied (author) is done, not a target
    const done = new Map(
      (
        await rows(
          db,
          "select id::text as a, status as b, (body is not null or tasting_id is not null)::text as c from public.community_reviews",
        )
      ).map((r) => [
        r.a!,
        { removed: r.b === "removed", emptied: r.b !== "published" && r.c === "false" },
      ]),
    );
    const before = out.length;
    for (const id of done.keys()) match("review", [id]);
    const kept = out.splice(before).filter((t) => {
      const d = done.get(t.fields[0]!)!;
      return t.action.outcome === "moderator" ? !d.removed : !d.emptied;
    });
    out.push(...kept);
  }
  const simple: [PrlKind, string][] = [
    ["tasting", "public.tastings"],
    ["friendship", "public.friendships"],
    ["push", "public.push_subscriptions"],
    ["conversation", "public.sommelier_conversations"],
    ["submission", "public.bottle_photo_submissions"],
  ];
  for (const [kind, table] of simple)
    if (want(kind))
      for (const r of await rows(db, `select id::text as a from ${table}`)) match(kind, [r.a!]);
  return out;
}

/** Reads the old database in one read-only, repeatable-read transaction: ids only, kept in memory for the run. */
export async function readOldDb(db: Client): Promise<OldDb> {
  await db.query("begin transaction isolation level repeatable read read only");
  try {
    const ro = await rows(db, "select current_setting('transaction_read_only') as a");
    if (ro[0]?.a !== "on") throw new Error("the old database is not read read-only");
    const ids = async (sql: string) => new Set((await rows(db, sql)).map((r) => r.a!));
    const old: OldDb = {
      users: await ids("select id::text as a from auth.users"),
      households: await ids("select id::text as a from public.households"),
      members: new Set(
        (
          await rows(
            db,
            "select household_id::text as a, user_id::text as b, joined_at::text as c from public.household_members",
          )
        ).map((r) => key(r.a!, r.b!, canonicalTimestamp(r.c!))),
      ),
      objects: new Set(
        (
          await rows(
            db,
            `select bucket_id as a, name as b from storage.objects where bucket_id in (${personal.map((b) => `'${b}'`).join(",")})`,
          )
        ).map((r) => key(r.a!, r.b!)),
      ),
      tastings: await ids("select id::text as a from public.tastings"),
      reviews: new Map(
        (
          await rows(
            db,
            "select id::text as a, status as b, (body is not null)::text as c from public.community_reviews",
          )
        ).map((r) => [r.a!, { status: r.b!, hasBody: r.c === "true" }]),
      ),
      friendships: await ids("select id::text as a from public.friendships"),
      push: await ids("select id::text as a from public.push_subscriptions"),
      conversations: await ids("select id::text as a from public.sommelier_conversations"),
      submissions: await ids("select id::text as a from public.bottle_photo_submissions"),
      vintages: await ids("select id::text as a from public.wine_vintages"),
      consentOff: await ids(
        "select id::text as a from public.profiles where catalog_contribute is false",
      ),
    };
    return old;
  } finally {
    await db.query("rollback");
  }
}

/** Did the old database see this action happen? (Its row is gone, or for a review: removed or emptied.) */
function happenedInOld(t: Target, old: OldDb): boolean {
  const [a, b, c] = t.fields;
  switch (t.kind) {
    case "account":
      return !old.users.has(a!);
    case "household":
      return !old.households.has(a!);
    case "household_stay":
      return !old.members.has(key(a!, b!, c!));
    case "file":
      return !old.objects.has(key(a!, b!));
    case "tasting":
      return !old.tastings.has(a!);
    case "review": {
      const r = old.reviews.get(a!);
      if (!r) return true;
      return t.action.outcome === "moderator" ? r.status === "removed" : !r.hasBody;
    }
    case "friendship":
      return !old.friendships.has(a!);
    case "push":
      return !old.push.has(a!);
    case "conversation":
      return !old.conversations.has(a!);
    case "submission":
      return !old.submissions.has(a!);
    case "consent_off":
      return old.consentOff.has(a!);
    default:
      return false;
  }
}

const lit = (db: Client, v: string) => db.escapeLiteral(v);
const list = (db: Client, vs: readonly string[]) =>
  vs.length ? vs.map((v) => lit(db, v)).join(",") : "null";

/** The SQL that carries out the targets, in an order no foreign key or guard objects to. */
function applySql(db: Client, targets: readonly Target[]): string[] {
  const of = (k: PrlKind) => targets.filter((t) => t.kind === k);
  const accounts = of("account").map((t) => t.fields[0]!);
  const households = of("household").map((t) => t.fields[0]!);
  const files = of("file");
  const reviews = of("review");
  const author = reviews.filter((t) => t.action.outcome !== "moderator").map((t) => t.fields[0]!);
  const moderator = reviews
    .filter((t) => t.action.outcome === "moderator")
    .map((t) => t.fields[0]!);
  const submissions = of("submission").map((t) => t.fields[0]!);
  const ids = (k: PrlKind) =>
    list(
      db,
      of(k).map((t) => t.fields[0]!),
    );
  const sql: string[] = [];
  // files: named, and the folders of an account or a household that goes
  for (const t of files)
    sql.push(
      `delete from storage.objects where bucket_id = ${lit(db, t.fields[0]!)} and name = ${lit(db, t.fields[1]!)}`,
    );
  const folders = [
    ...accounts.flatMap((id) => ACCOUNT_BUCKETS.map((b) => [b, id] as const)),
    ...households.flatMap((id) => HOUSEHOLD_BUCKETS.map((b) => [b, id] as const)),
  ];
  for (const [b, id] of folders)
    sql.push(
      `delete from storage.objects where bucket_id = ${lit(db, b)} and name like ${lit(db, `${id}/%`)}`,
    );
  // a picture whose file went: cleared, as the app clears it
  const named = (b: string) =>
    list(
      db,
      files.filter((t) => t.fields[0] === b).map((t) => t.fields[1]!),
    );
  sql.push(
    `update public.bottle_images set texture_path = null where texture_path in (${named("bottle-images")})`,
  );
  sql.push(
    `update public.profiles set avatar_path = null where avatar_path in (${named("user-avatars")})`,
  );
  // words and links
  sql.push(
    `delete from public.community_reviews where id in (${list(db, author)}) and status = 'published'`,
  );
  sql.push(
    `update public.community_reviews set body = null, tasting_id = null, updated_at = now() where id in (${list(db, author)}) and status <> 'published'`,
  );
  sql.push(
    `update public.community_reviews set status = 'removed', updated_at = now() where id in (${list(db, moderator)}) and status <> 'removed'`,
  );
  // a catalogue consent withdrawn: the person's own setting, so 0024/0029's triggers forget their signals
  sql.push(
    `update public.profiles set catalog_contribute = false where id in (${ids("consent_off")}) and catalog_contribute is distinct from false`,
  );
  sql.push(`delete from public.tastings where id in (${ids("tasting")})`);
  sql.push(`delete from public.friendships where id in (${ids("friendship")})`);
  sql.push(`delete from public.push_subscriptions where id in (${ids("push")})`);
  sql.push(`delete from public.sommelier_conversations where id in (${ids("conversation")})`);
  // a withdrawn contribution: its points back, its photo files, the row
  if (submissions.length) {
    sql.push(
      `delete from storage.objects o using public.bottle_photo_submissions s where s.id in (${list(db, submissions)}) and o.bucket_id = 'bottle-submissions' and o.name = s.photo_path`,
    );
    sql.push(
      `delete from public.account_points where submission_id in (${list(db, submissions)}) and reason = 'bottle_photo'`,
    );
    sql.push(`delete from public.bottle_photo_submissions where id in (${list(db, submissions)})`);
  }
  for (const t of of("household_stay"))
    sql.push(
      `delete from public.household_members where household_id = ${lit(db, t.fields[0]!)} and user_id = ${lit(db, t.fields[1]!)}`,
    );
  sql.push(`delete from public.households where id in (${list(db, households)})`);
  sql.push(`delete from auth.users where id in (${list(db, accounts)})`);
  return sql;
}

async function retention(db: Client) {
  for (const fn of RETENTION_FUNCTIONS) {
    const r = await rows(db, `select to_regproc(${lit(db, fn)}) is not null as a`);
    if (r[0]?.a === "true" || (r[0]?.a as unknown) === true) await db.query(`select ${fn}()`);
  }
}

/** Deletions the old database shows that neither the ledger nor a parent's deletion explains (counts per kind). */
async function unexplainedInOld(db: Client, old: OldDb): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const count = (k: string, n: number) => {
    if (n) out[k] = (out[k] ?? 0) + n;
  };
  const r = (sql: string) => rows(db, sql);
  count(
    "account",
    (await r("select id::text as a from auth.users")).filter((x) => !old.users.has(x.a!)).length,
  );
  count(
    "household",
    (await r("select id::text as a from public.households")).filter(
      (x) => !old.households.has(x.a!),
    ).length,
  );
  count(
    "household_stay",
    (
      await r(
        "select household_id::text as a, user_id::text as b, joined_at::text as c from public.household_members",
      )
    ).filter(
      (x) =>
        old.households.has(x.a!) &&
        old.users.has(x.b!) &&
        !old.members.has(key(x.a!, x.b!, canonicalTimestamp(x.c!))),
    ).length,
  );
  count(
    "file",
    (
      await r(
        `select bucket_id as a, name as b from storage.objects where bucket_id in (${personal.map((b) => `'${b}'`).join(",")})`,
      )
    ).filter((x) => {
      if (old.objects.has(key(x.a!, x.b!))) return false;
      const top = x.b!.split("/")[0]!;
      if (ACCOUNT_BUCKETS.includes(x.a!) && !old.users.has(top)) return false;
      if (HOUSEHOLD_BUCKETS.includes(x.a!) && !old.households.has(top)) return false;
      return true;
    }).length,
  );
  count(
    "tasting",
    (
      await r(
        "select id::text as a, household_id::text as h, user_id::text as u, vintage_id::text as v from public.tastings",
      )
    ).filter(
      (x) =>
        !old.tastings.has(x.a!) &&
        old.households.has(x.h!) &&
        old.users.has(x.u!) &&
        old.vintages.has(x.v!),
    ).length,
  );
  count(
    "review",
    (
      await r(
        "select id::text as a, user_id::text as u, tasting_id::text as t, status as s, (body is not null)::text as b from public.community_reviews",
      )
    ).filter((x) => {
      if (!old.users.has(x.u!)) return false;
      if (x.t && !old.tastings.has(x.t)) return false;
      const o = old.reviews.get(x.a!);
      if (!o) return x.s === "published" || x.b === "true";
      return (o.status === "removed" && x.s !== "removed") || (!o.hasBody && x.b === "true");
    }).length,
  );
  count(
    "friendship",
    (
      await r(
        "select id::text as a, requester::text as p, addressee::text as q from public.friendships",
      )
    ).filter((x) => !old.friendships.has(x.a!) && old.users.has(x.p!) && old.users.has(x.q!))
      .length,
  );
  count(
    "push",
    (await r("select id::text as a, user_id::text as u from public.push_subscriptions")).filter(
      (x) => !old.push.has(x.a!) && old.users.has(x.u!),
    ).length,
  );
  count(
    "conversation",
    (
      await r(
        "select id::text as a, user_id::text as u, household_id::text as h from public.sommelier_conversations",
      )
    ).filter((x) => !old.conversations.has(x.a!) && old.users.has(x.u!) && old.households.has(x.h!))
      .length,
  );
  count(
    "submission",
    (
      await r("select id::text as a, user_id::text as u from public.bottle_photo_submissions")
    ).filter((x) => !old.submissions.has(x.a!) && old.users.has(x.u!)).length,
  );
  count(
    "consent_off",
    (
      await r(
        "select id::text as a from public.profiles where catalog_contribute is distinct from false",
      )
    ).filter((x) => old.consentOff.has(x.a!)).length,
  );
  return out;
}

export async function replay(opts: {
  db: Client;
  keyring: Keyring;
  records: readonly LedgerRecord[];
  applicable: readonly ActionView[];
  old: OldDb | null;
  apply: boolean;
  /** Tests only: fail after this many statements (an interrupted run). */
  failAfter?: number;
}): Promise<ReplayResult> {
  const { db, keyring } = opts;
  const kidOf = new Map(opts.records.filter((r) => r.phase === "intent").map((r) => [r.id, r.kid]));
  const result: ReplayResult = {
    planned: {},
    remaining: 0,
    unexplained: {},
    contradicted: {},
    notHappened: 0,
    refused: null,
    applied: false,
  };
  await db.query("begin");
  try {
    await db.query("set local timezone = 'UTC'");
    await db.query("set local cellr.privacy_replay = 'on'");
    await db.query("set local storage.allow_delete_query = 'true'");
    await retention(db);
    let targets = await findTargets(db, keyring, opts.applicable, kidOf);
    // consent withdrawals the old database shows the person undid after the last relay: its choice is the newer one
    const undone = new Set<string>();
    if (opts.old) {
      const old = opts.old;
      targets = targets.filter((t) => {
        const happened = happenedInOld(t, old);
        if (t.kind === "consent_off" && !happened) {
          undone.add(t.fields[0]!);
          result.notHappened++;
          return false;
        }
        if (t.action.state === "apply_unconfirmed" && !happened) {
          result.notHappened++;
          return false;
        }
        if (t.action.state === "apply" && !happened)
          result.contradicted[t.kind] = (result.contradicted[t.kind] ?? 0) + 1;
        return true;
      });
    }
    for (const t of targets) result.planned[t.kind] = (result.planned[t.kind] ?? 0) + 1;
    let n = 0;
    for (const statement of applySql(db, targets)) {
      if (opts.failAfter !== undefined && n++ >= opts.failAfter)
        throw new Error("interrupted (test)");
      await db.query(statement);
    }
    await retention(db);
    const applied = opts.old
      ? opts.applicable.filter(
          (a) => a.state === "apply" || targets.some((t) => t.action.id === a.id),
        )
      : opts.applicable;
    result.remaining = (await findTargets(db, keyring, applied, kidOf)).filter(
      (t) => !(t.kind === "consent_off" && undone.has(t.fields[0]!)),
    ).length;
    if (opts.old) result.unexplained = await unexplainedInOld(db, opts.old);
    if (result.remaining > 0) result.refused = "not_complete";
    else if (Object.keys(result.contradicted).length)
      result.refused = "ledger_contradicts_old_database";
    else if (Object.keys(result.unexplained).length)
      result.refused = "old_database_shows_unledgered_deletions";
    if (opts.apply && !result.refused) {
      await db.query("commit");
      result.applied = true;
    } else await db.query("rollback");
  } catch (e) {
    await db.query("rollback").catch(() => {});
    throw e;
  }
  return result;
}
