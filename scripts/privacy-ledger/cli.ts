// The Privacy Recovery Ledger's restore tool. Procedure: docs/BACKUP-RECOVERY.md §7.6. Counts only, always.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import pg, { type Client } from "pg";
import {
  PRL_PERSONAL_BUCKETS,
  canonicalJson,
  dayOf,
  hmacSha256,
  parseKeyring,
  resolutionKey,
  signResolution,
  subjectOf,
  toHex,
  type Keyring,
} from "@cellr/domain";
import { acksWithoutRecords, assess, type Assessment } from "./src/assess";
import { mask } from "./src/mask";
import {
  CHECKED_SKIP_REASONS,
  checkRestoreOrder,
  stepsBefore,
  type RestoreStep,
  type StepRow,
} from "./src/order";
import { readOldDb, replay } from "./src/replay";
import { PROJECT_REF, projectOfDbUrl } from "./src/target";
import { credentialsFromEnv, createReadStore, loadLedger, type LedgerLocation } from "./src/store";

const HELP = `CELLR privacy recovery ledger: the restore side (docs/BACKUP-RECOVERY.md §7.6)

  verify                       Checks the whole ledger: versions, MACs, seals, the chain, every action. Counts.
                               Also names the key ids anything within the retention was written under that the
                               keyring lacks: run it with a NEW keyring before deploying it (a key rotation).
  hold    [--restore-point <ISO> --project-ref <ref> [--unchecked-url]]
                               Holds the restored database: the app answers 503 until it is certified. Records the
                               restore point and the restored project it is for, checked against the database URL
                               (its host or pooler user); a remote URL that names no project is refused unless
                               --unchecked-url, which is recorded. Another restore point or project starts over.
                               storage-done and certify refuse a restore whose project was not recorded so.
  plan    --restore-point <ISO> [--old] [--admin <account id>]
                               What a replay would do to the restored database (rolled back). Counts per kind.
  apply   --restore-point <ISO> [--old] [--admin <account id>]
                               The same, in one transaction, committed only when complete (and, with --old, when
                               both sources agree), with the step ledger_apply. Holds the database first; a refusal
                               leaves it held. --admin: your admin account, for Shared Racks request grants.
  skip    --step sr_replay|storage_restore --reason <code> --restore-point <ISO> [--approved-by <owner label>]
                               Records that a step cannot run, with a reason code: sr_replay old_project_unavailable
                               or shared_racks_not_installed (checked); storage_restore no_storage_backup. A skip
                               the tool cannot check is the owner's decision: --approved-by is required for it (stored
                               as an HMAC only), and certify refuses such a skip without it.
  storage-done --report <restore-report.json> --exclude-list <file> --manifest <backup>/manifest.json
               --restore-point <ISO>
                               Checks the Storage restore and records the step storage_restore: a VERIFIED run with
                               both options of this backup into a named project, written after the step before it,
                               complete totals that match its items; the exclusion list exactly as the ledger gives
                               it now; nothing without a row, no excluded file, nothing changed since the replays.
  certify --restore-point <ISO> [--old]
                               Refuses unless ledger_apply, sr_replay and storage_restore are recorded for this
                               restore point in that order (BACKUP-RECOVERY §7.6); checks again that nothing is left
                               to do, records the ledger's commits as known, and releases the hold.
  held                         The actions a restore cannot decide (unconfirmed admin decisions, expired
                               authorizations): action id, kind and day only. The one output with ids (random, never
                               personal).
  resolve --action <id> --decision apply|skip --operator <label>
                               Writes an operator's decision on one held action to the ledger (and to the restored
                               database's audit, when it is given). The label is stored as an HMAC only.
  exclusions --manifest <storage backup>/manifest.json --out <file>
                               The stored files the ledger says were deleted, for the Storage restore's
                               --exclude-list. The file names files: keep it in the restore's private folder.

Ledger:     CELLR_PRIVACY_LEDGER_BUCKET, CELLR_PRIVACY_LEDGER_REGION (CELLR_PRIVACY_LEDGER_ENDPOINT for tests only),
            the read role's session in AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_SESSION_TOKEN,
            the keyring (from the owner's escrow) in CELLR_PRIVACY_LEDGER_KEYS.
Databases:  REPLAY_RESTORED_DB_URL (the restored project), REPLAY_OLD_DB_URL with --old (only read).
Exit codes: 0 done, 1 refused (fail closed), 2 usage.`;

class Usage extends Error {}
const baseDir = process.env.INIT_CWD ?? process.cwd(); // pnpm runs the script in its package folder
const out = (line: string) => process.stdout.write(`${mask(line)}\n`);

function env(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Usage(`${name} is not set`);
  return v;
}
function location(): LedgerLocation {
  return {
    bucket: env("CELLR_PRIVACY_LEDGER_BUCKET"),
    region: env("CELLR_PRIVACY_LEDGER_REGION"),
    endpoint: process.env.CELLR_PRIVACY_LEDGER_ENDPOINT?.trim() || null,
  };
}
function keyring(): Keyring {
  try {
    return parseKeyring(process.env.CELLR_PRIVACY_LEDGER_KEYS);
  } catch {
    throw new Refused("missing_or_invalid_key");
  }
}
class Refused extends Error {}

async function connect(url: string) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  return c;
}

const now = () => (process.env.PRL_TEST_NOW ? new Date(process.env.PRL_TEST_NOW) : new Date());

async function load() {
  const store = createReadStore(location(), credentialsFromEnv());
  try {
    return { store, objects: await loadLedger(store) };
  } catch {
    throw new Refused("ledger_unreadable");
  }
}

function printAssessment(a: Assessment) {
  out(
    `ledger: ${a.audit.records.length} records, ${a.audit.seals.length} seals, ${a.actions.length} actions`,
  );
  out(
    `actions: ${
      Object.entries(a.counts)
        .map(([k, n]) => `${k} ${n}`)
        .join(", ") || "none"
    }`,
  );
  out(`horizon: ${a.horizon}${a.audit.goLiveDay ? ` (go-live ${a.audit.goLiveDay})` : ""}`);
  // a key dropped from the keyring too early: what was written under it cannot be verified (bad seals close the gate)
  out(`keys missing from the keyring: ${a.audit.missingKids.join(", ") || "none"}`);
  for (const [k, n] of Object.entries(a.refusals)) out(`REFUSED: ${k} ${n}`);
}

/**
 * Holding also ends an override and clears the gate's heartbeat the backup carried (both are the live database's,
 * never a restore's: a point-in-time restore can carry a heartbeat minutes old, and a restored database opens only
 * through its certified replay; after certify the first gate check that verifies it against the ledger writes a fresh
 * heartbeat), and audits each.
 */
async function setHeld(db: Client, held: boolean) {
  await db.query(
    held
      ? `insert into private.privacy_ledger_audit (event, until, reason)
           select 'override_cleared', null, 'restore' from private.privacy_ledger_state where override_until is not null;
         insert into private.privacy_ledger_audit (event, until, reason)
           select 'heartbeat_cleared', null, 'restore' from private.privacy_ledger_state where verified_open_at is not null;
         update private.privacy_ledger_state
            set held = true, held_since = coalesce(held_since, now()), override_until = null, override_reason = null,
                verified_open_at = null`
      : `update private.privacy_ledger_state
            set held = false, held_since = null, certified_at = now(), restore_point = null`,
  );
}

/**
 * The restore point this hold is for (BACKUP-RECOVERY §7.6). The first command that names one records it (audited
 * 'held'); `hold` with another one starts the restore over (a new 'held' row: every step before it no longer counts);
 * any other command with another one is refused.
 */
async function bindRestorePoint(
  db: Client,
  rp: string,
  reset: boolean,
  projectRef: string | null = null,
  extra: Record<string, string> = {},
) {
  const st = (
    await db.query<{ same: boolean | null }>(
      "select restore_point = $1::timestamptz as same from private.privacy_ledger_state",
      [rp],
    )
  ).rows[0];
  // review run 19 (m-a): `hold` names the restored project; another one than recorded starts the restore over too
  if (st?.same === true && (projectRef === null || (await restoreTarget(db, rp)) === projectRef))
    return;
  if (st?.same === false && !reset) throw new Refused("restore_point_mismatch");
  await db.query(
    "update private.privacy_ledger_state set restore_point = $1::timestamptz, held_since = now()",
    [rp],
  );
  await db.query(
    `insert into private.privacy_ledger_audit (event, reason, restore_point, evidence)
     values ('held', 'restore', $1::timestamptz, $2::jsonb)`,
    [rp, projectRef === null ? null : JSON.stringify({ projectRef, ...extra })],
  );
}

/** The restored project this restore is for: recorded by `hold --project-ref` on its newest 'held' row. */
async function restoreTarget(db: Client, rp: string): Promise<string | null> {
  return (
    (
      await db.query<{ ref: string | null }>(
        `select evidence->>'projectRef' as ref from private.privacy_ledger_audit
          where event = 'held' and restore_point = $1::timestamptz order by id desc limit 1`,
        [rp],
      )
    ).rows[0]?.ref ?? null
  );
}

/** The owner's approval of a skip, as the operator label is stored: key id and an HMAC, never the label. */
function approvalOf(ring: Keyring, label: string): string {
  const key = ring.keys.get(ring.active)!;
  return `${key.kid}:${toHex(hmacSha256(key.subject, new TextEncoder().encode(`approver\u001f${label.trim()}`)))}`;
}

async function stepRows(db: Client): Promise<{ rows: StepRow[]; recorded: string | null }> {
  const rows = (
    await db.query<{
      id: string;
      event: StepRow["event"];
      step: RestoreStep | null;
      rp: string;
      digest: string | null;
      at: string;
      reason: string | null;
      approved: string | null;
    }>(
      `select id::text, event, step, to_char(restore_point at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as rp,
              objects_digest as digest, to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at,
              reason, evidence->>'approvedBy' as approved
         from private.privacy_ledger_audit where event in ('held', 'step_done', 'step_skipped') order by id`,
    )
  ).rows.map((r) => ({
    id: Number(r.id),
    event: r.event,
    step: r.step,
    restorePoint: r.rp,
    objectsDigest: r.digest,
    at: r.at,
    reason: r.reason,
    approvedBy: r.approved,
  }));
  const st = (
    await db.query<{ rp: string | null }>(
      `select to_char(restore_point at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as rp
         from private.privacy_ledger_state`,
    )
  ).rows[0];
  return { rows, recorded: st?.rp ?? null };
}

const objectsDigest = async (db: Client) =>
  String(
    (await db.query<{ d: string }>("select private.privacy_ledger_objects_digest() as d")).rows[0]
      ?.d,
  );

/**
 * One step of this restore, recorded with counts only (and the stored files' digest at that moment). The Storage step
 * adds its evidence: the backup, the target project, the report's time and the exclusion list's SHA-256 (never a
 * person's id or a file name; the audit table's check allows these four keys only).
 */
async function recordStep(
  db: Client,
  event: "step_done" | "step_skipped",
  step: RestoreStep,
  reason: string,
  rp: string,
  counts: Record<string, number> | null,
  evidence: Record<string, string> | null = null,
) {
  await db.query(
    `insert into private.privacy_ledger_audit (event, reason, step, restore_point, counts, objects_digest, evidence)
     values ($1, $2, $3, $4::timestamptz, $5::jsonb, private.privacy_ledger_objects_digest(), $6::jsonb)`,
    [
      event,
      reason,
      step,
      rp,
      counts === null ? null : JSON.stringify(counts),
      evidence === null ? null : JSON.stringify(evidence),
    ],
  );
}

interface BackupManifest {
  backupId?: unknown;
  source?: { projectRef?: unknown };
  objects: {
    bucket: string;
    key: string;
    status?: string;
    localPath?: string | null;
    sha256?: string | null;
    size?: number | null;
  }[];
}

async function readManifest(file: string): Promise<BackupManifest> {
  const m = JSON.parse(await readFile(path.resolve(baseDir, file), "utf8")) as BackupManifest;
  if (!Array.isArray(m?.objects)) throw new Refused("storage_manifest_unreadable");
  return m;
}

/**
 * The exclusion list (BACKUP-RECOVERY §7 step 4c): the stored files of this backup the ledger says were deleted, as
 * JSON lines [bucket, key] in the manifest's order. `exclusions` writes it; storage-done computes it again and refuses
 * a list that is not exactly this one.
 */
function exclusionLines(
  ring: Keyring,
  objects: Awaited<ReturnType<typeof load>>["objects"],
  manifest: BackupManifest,
) {
  const a = assess({ keyring: ring, objects, now: now(), restorePoint: now(), withOldDb: true });
  if (!a.audit.ok) {
    printAssessment(a);
    throw new Refused("ledger_not_sound");
  }
  const kidOf = new Map(
    a.audit.records.filter((r) => r.phase === "intent").map((r) => [r.id, r.kid]),
  );
  const wanted = new Map<string, Set<string>>();
  for (const x of a.applicable)
    if (x.kind && x.subject && ["file", "account", "household"].includes(x.kind))
      wanted.set(
        `${x.kind}:${kidOf.get(x.id)}`,
        (wanted.get(`${x.kind}:${kidOf.get(x.id)}`) ?? new Set()).add(x.subject),
      );
  const hit = (kind: "file" | "account" | "household", fields: string[]) =>
    [...ring.keys.values()].some((k) => {
      const s = wanted.get(`${kind}:${k.kid}`);
      if (!s) return false;
      try {
        return s.has(subjectOf(k, kind, fields));
      } catch {
        return false;
      }
    });
  const lines: string[] = [];
  for (const o of manifest.objects) {
    if (!(PRL_PERSONAL_BUCKETS as readonly string[]).includes(o.bucket)) continue;
    const top = o.key.split("/")[0] ?? "";
    const folderKind =
      o.bucket === "bottle-images" || o.bucket === "tasting-images" ? "household" : "account";
    if (hit("file", [o.bucket, o.key]) || hit(folderKind, [top]))
      lines.push(JSON.stringify([o.bucket, o.key]));
  }
  return lines;
}

/** The Storage tool's totals (scripts/storage-backup/src/restore.ts): a report must carry every one. */
const STORAGE_TOTALS = [
  "restored",
  "filled",
  "overwritten",
  "already-identical",
  "skipped-conflict",
  "skipped-metadata-only",
  "skipped-no-row",
  "failed",
  "planned",
] as const;
const PLAIN = /^[A-Za-z0-9:._-]{1,64}$/;

async function shippedAcks(db: Client) {
  return (
    await db.query<{ actionId: string; phase: string; day: string }>(
      `select action_id::text as "actionId", phase, to_char(day, 'YYYY-MM-DD') as day
         from private.privacy_ledger_ack where shipped_at is not null`,
    )
  ).rows;
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "help")
    return (process.stdout.write(`${HELP}\n`), 0);
  const { values } = parseArgs({
    args: rest,
    options: {
      "restore-point": { type: "string" },
      old: { type: "boolean" },
      action: { type: "string" },
      decision: { type: "string" },
      operator: { type: "string" },
      manifest: { type: "string" },
      out: { type: "string" },
      admin: { type: "string" },
      step: { type: "string" },
      reason: { type: "string" },
      report: { type: "string" },
      "exclude-list": { type: "string" },
      "project-ref": { type: "string" },
      "approved-by": { type: "string" },
      "unchecked-url": { type: "boolean" },
    },
    strict: true,
  });

  if (command === "verify") {
    const ring = keyring();
    const { objects } = await load();
    const a = assess({ keyring: ring, objects, now: now(), restorePoint: now(), withOldDb: true });
    printAssessment(a);
    const audit = Object.keys(a.refusals).filter((k) => k !== "held_actions");
    out(audit.length ? "RESULT: REFUSED" : "RESULT: VERIFIED");
    return audit.length ? 1 : 0;
  }

  if (command === "held") {
    const ring = keyring();
    const { objects } = await load();
    const a = assess({ keyring: ring, objects, now: now(), restorePoint: now(), withOldDb: true });
    for (const h of a.actions.filter((x) => x.state === "hold"))
      // action ids are random and name no one: this is the one place they are shown, so an operator can decide
      process.stdout.write(`${h.id} ${h.kind ?? "?"} ${h.lastDay} ${h.reason}\n`);
    return 0;
  }

  if (command === "resolve") {
    const ring = keyring();
    const id = values.action ?? "";
    const decision = values.decision;
    if (
      !/^[0-9a-f-]{36}$/.test(id) ||
      (decision !== "apply" && decision !== "skip") ||
      !values.operator?.trim()
    )
      throw new Usage("resolve --action <id> --decision apply|skip --operator <label>");
    const key = ring.keys.get(ring.active)!;
    const r = signResolution(key, id, decision, now(), values.operator);
    const { store } = await load();
    const written = await store.putIfAbsent(resolutionKey(id), canonicalJson(r));
    if (process.env.REPLAY_RESTORED_DB_URL) {
      const db = await connect(process.env.REPLAY_RESTORED_DB_URL);
      try {
        await db.query(
          `insert into private.privacy_ledger_resolutions (action_id, decision, resolved_at, resolver)
           values ($1, $2, $3, $4) on conflict (action_id) do nothing`,
          [id, decision, `${r.at.slice(0, 16)}:00Z`, r.by],
        );
      } finally {
        await db.end();
      }
    }
    out(`resolution ${written === "created" ? "written" : "already in the ledger"}: ${decision}`);
    return 0;
  }

  if (command === "exclusions") {
    const ring = keyring();
    if (!values.manifest || !values.out)
      throw new Usage("exclusions --manifest <file> --out <file>");
    const { objects } = await load();
    const manifest = await readManifest(values.manifest);
    const lines = exclusionLines(ring, objects, manifest);
    await writeFile(
      path.resolve(baseDir, values.out),
      lines.join("\n") + (lines.length ? "\n" : ""),
      { mode: 0o600 },
    );
    out(`exclusions: ${lines.length} of ${manifest.objects.length} objects`);
    return 0;
  }

  const restorePointOf = (usage: string) => {
    const rp = values["restore-point"];
    if (!rp || Number.isNaN(Date.parse(rp))) throw new Usage(usage);
    return new Date(rp).toISOString();
  };

  if (command === "skip" || command === "storage-done") {
    const usage =
      command === "skip"
        ? "skip --step sr_replay|storage_restore --reason <code> --restore-point <ISO> [--approved-by <owner label>]"
        : "storage-done --report <restore-report.json> --exclude-list <file> --manifest <backup>/manifest.json --restore-point <ISO>";
    const rp = restorePointOf(usage);
    const step: RestoreStep =
      command === "storage-done" ? "storage_restore" : (values.step as RestoreStep);
    const reasons: Record<string, readonly string[]> = {
      sr_replay: ["old_project_unavailable", "shared_racks_not_installed"],
      storage_restore: ["no_storage_backup"],
    };
    if (command === "skip" && !(reasons[step] ?? []).includes(values.reason ?? ""))
      throw new Usage(usage); // ledger_apply can never be skipped
    // review run 19 (m-b): a skip the tool cannot check is the owner's decision, recorded with it
    const approved =
      command === "skip" && !CHECKED_SKIP_REASONS.includes(values.reason ?? "")
        ? values["approved-by"]?.trim()
        : undefined;
    if (command === "skip" && !CHECKED_SKIP_REASONS.includes(values.reason ?? "") && !approved)
      throw new Usage(`${usage} (--approved-by is required for ${values.reason})`);
    const approval = approved ? approvalOf(keyring(), approved) : null;
    if (
      command === "storage-done" &&
      (!values.report || !values["exclude-list"] || !values.manifest)
    )
      throw new Usage(usage);
    const db = await connect(env("REPLAY_RESTORED_DB_URL"));
    try {
      await setHeld(db, true);
      await bindRestorePoint(db, rp, false);
      const { rows } = await stepRows(db);
      const before = stepsBefore(step, rows, rp);
      if (!before.ok) throw new Refused(before.reason);
      if (command === "skip") {
        if (
          values.reason === "shared_racks_not_installed" &&
          (await db.query("select to_regclass('private.shared_rack_members') as t")).rows[0]?.t
        )
          throw new Refused("shared_racks_installed");
        await recordStep(
          db,
          "step_skipped",
          step,
          values.reason!,
          rp,
          null,
          approval === null ? null : { approvedBy: approval },
        );
        if (approval) out("the owner's approval is recorded (as an HMAC)");
        out(`RESULT: SKIPPED ${step} (${values.reason}; still held)`);
        return 0;
      }
      // storage-done: the Storage tool has no database credentials; its work is checked from its report, the backup's
      // manifest, the ledger and here. Review run 18 (M-1): a report proves a run only when it is complete and its
      // own: the backup, the target project, a time after the step before it, every total, the exclusion list as the
      // ledger gives it now. Anything less is refused: certify never passes on a Storage step that did not happen.
      const report = JSON.parse(await readFile(path.resolve(baseDir, values.report!), "utf8")) as {
        backupId?: unknown;
        target?: { projectRef?: unknown };
        at?: unknown;
        execute?: boolean;
        onExisting?: string;
        onlyRowsAtTarget?: boolean;
        excludeList?: boolean;
        excluded?: unknown;
        problems?: unknown;
        totals?: Record<string, unknown>;
        items?: unknown;
      } | null;
      if (!report || typeof report !== "object") throw new Refused("storage_report_not_verified");
      const totals = (report.totals ?? {}) as Record<string, number>;
      if (report.execute !== true || !Array.isArray(report.problems) || report.problems.length)
        throw new Refused("storage_report_not_verified");
      if (report.onlyRowsAtTarget !== true)
        throw new Refused("storage_without_only_rows_at_target");
      if (report.excludeList !== true) throw new Refused("storage_without_exclude_list");
      // whose run: this backup, into a named project (not the backup's own), after the step before it
      const manifest = await readManifest(values.manifest!);
      const backupId = typeof report.backupId === "string" ? report.backupId : "";
      const projectRef =
        typeof report.target?.projectRef === "string" ? report.target.projectRef : "";
      if (!PLAIN.test(backupId) || !PLAIN.test(projectRef))
        throw new Refused("storage_report_without_target");
      if (manifest.backupId !== backupId) throw new Refused("storage_report_other_backup");
      if (projectRef === manifest.source?.projectRef) throw new Refused("storage_target_is_source");
      // review run 19 (m-a): a real run into another project (a rehearsal) is not this restore's
      const target = await restoreTarget(db, rp);
      if (!target) throw new Refused("restore_target_not_recorded");
      if (projectRef !== target) throw new Refused("storage_report_other_target");
      const reportAt = typeof report.at === "string" ? Date.parse(report.at) : Number.NaN;
      const since = Date.parse(before.previous?.at ?? "");
      const dbNow = Date.parse(
        String(
          (
            await db.query<{ t: string }>(
              `select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as t`,
            )
          ).rows[0]?.t,
        ),
      );
      if (Number.isNaN(reportAt) || Number.isNaN(since) || !(reportAt > since))
        // a report from before this restore's previous step: another run, or one that ran too early
        throw new Refused("storage_report_stale");
      if (reportAt > dbNow + 10 * 60_000) throw new Refused("storage_report_in_the_future");
      // complete: every total, and the items they count
      const items = Array.isArray(report.items)
        ? (report.items as { bucket?: unknown; key?: unknown; outcome?: unknown }[])
        : null;
      if (
        !items ||
        STORAGE_TOTALS.some((k) => !Number.isInteger(totals[k]) || totals[k]! < 0) ||
        !Number.isInteger(report.excluded)
      )
        throw new Refused("storage_report_incomplete");
      if (
        items.length !== STORAGE_TOTALS.reduce((n, k) => n + totals[k]!, 0) ||
        STORAGE_TOTALS.some((k) => items.filter((i) => i.outcome === k).length !== totals[k])
      )
        throw new Refused("storage_report_inconsistent");
      if (totals.planned !== 0 || totals.failed !== 0)
        throw new Refused("storage_report_not_verified");
      if (totals.restored !== 0) throw new Refused("storage_restored_without_row");
      const pair = (b: unknown, k: unknown) => JSON.stringify([b, k]);
      const inBackup = new Set(manifest.objects.map((o) => pair(o.bucket, o.key)));
      if (items.some((i) => !inBackup.has(pair(i.bucket, i.key))))
        throw new Refused("storage_report_other_backup");
      // the exclusion list: exactly the one the ledger gives for this backup now (an empty or older list is refused)
      const { objects: ledgerObjects } = await load();
      const canonical = [...new Set(exclusionLines(keyring(), ledgerObjects, manifest))].sort();
      let givenLines: string[];
      try {
        givenLines = (await readFile(path.resolve(baseDir, values["exclude-list"]!), "utf8"))
          .split("\n")
          .filter((l) => l.trim())
          .map((l) => {
            const v = JSON.parse(l) as unknown;
            if (!Array.isArray(v) || v.length !== 2) throw new Error("not a pair");
            return pair(v[0], v[1]);
          });
      } catch {
        throw new Refused("storage_exclusions_mismatch");
      }
      const given = [...new Set(givenLines)].sort();
      if (given.join("\n") !== canonical.join("\n") || report.excluded !== canonical.length)
        throw new Refused("storage_exclusions_mismatch");
      const excludedSet = new Set(canonical);
      if (items.some((i) => excludedSet.has(pair(i.bucket, i.key))))
        throw new Refused("storage_excluded_file_restored");
      // a backup with files to restore and a report without items is no run of it
      const restorable = manifest.objects.filter(
        (o) =>
          (o.status === "ok" || o.status === "changed") &&
          !!o.localPath &&
          !!o.sha256 &&
          typeof o.size === "number" &&
          !excludedSet.has(pair(o.bucket, o.key)),
      ).length;
      if (restorable > 0 && items.length === 0) throw new Refused("storage_report_empty");
      const excluded = canonical.map((l) => JSON.parse(l) as [string, string]);
      const present = async (pairs: [string, string][]) =>
        pairs.length
          ? Number(
              (
                await db.query<{ n: string }>(
                  `select count(*) as n from storage.objects o
                     join jsonb_to_recordset($1::jsonb) as x(b text, k text) on o.bucket_id = x.b and o.name = x.k`,
                  [JSON.stringify(pairs.map(([b, k]) => ({ b, k })))],
                )
              ).rows[0]?.n,
            )
          : 0;
      const excludedPresent = await present(excluded);
      if (excludedPresent) throw new Refused(`storage_excluded_file_present ${excludedPresent}`);
      const written = items.filter((i) =>
        ["filled", "overwritten", "already-identical"].includes(String(i.outcome)),
      );
      const kept = await present(written.map((i) => [String(i.bucket), String(i.key)]));
      if (kept !== written.length)
        // a file the Storage run wrote whose row a replay removed afterwards: it ran too early
        throw new Refused(`storage_written_row_gone ${written.length - kept}`);
      if (before.previous?.objectsDigest !== (await objectsDigest(db)))
        throw new Refused("storage_rows_changed");
      await recordStep(
        db,
        "step_done",
        step,
        "restore",
        rp,
        {
          filled: totals.filled!,
          identical: totals["already-identical"]!,
          overwritten: totals.overwritten!,
          skippedNoRow: totals["skipped-no-row"]!,
          excluded: canonical.length,
          backupObjects: manifest.objects.length,
        },
        {
          projectRef,
          backupId,
          reportAt: new Date(reportAt).toISOString(),
          exclusionsSha256: createHash("sha256").update(canonical.join("\n")).digest("hex"),
        },
      );
      out(
        `storage: filled ${totals.filled}, identical ${totals["already-identical"]}, without a row ${totals["skipped-no-row"]}, excluded ${canonical.length}`,
      );
      out("RESULT: RECORDED storage_restore (still held: run certify)");
      return 0;
    } finally {
      await db.end();
    }
  }

  if (command === "hold" || command === "plan" || command === "apply" || command === "certify") {
    const db = await connect(env("REPLAY_RESTORED_DB_URL"));
    try {
      if (command === "hold") {
        await setHeld(db, true);
        const given = values["restore-point"];
        if (given !== undefined) {
          const ref = values["project-ref"]?.trim() ?? "";
          if (Number.isNaN(Date.parse(given)) || !PROJECT_REF.test(ref))
            throw new Usage(
              "hold [--restore-point <ISO> --project-ref <the restored project's ref>]",
            );
          // a typo, or the URL of another project: refused before anything is recorded. A remote host that names no
          // project (a raw IP, a custom name) cannot be checked: only with --unchecked-url, and recorded so
          const named = projectOfDbUrl(env("REPLAY_RESTORED_DB_URL"));
          if (named.refs.some((r) => r !== ref)) throw new Refused("project_ref_mismatch");
          const unchecked = named.refs.length === 0 && !named.local;
          if (unchecked && values["unchecked-url"] !== true)
            throw new Refused(
              "project_ref_not_checkable (the URL names no project: --unchecked-url)",
            );
          if (unchecked) out("project ref: not cross-checked (the URL names no project; recorded)");
          await bindRestorePoint(
            db,
            new Date(given).toISOString(),
            true,
            ref,
            unchecked ? { urlCheck: "unchecked" } : {},
          );
        }
        out("held: the app answers 503 until certified");
        return 0;
      }
      const rp = restorePointOf(`${command} --restore-point <ISO time> [--old]`);
      // held before anything else can refuse: a refusal leaves the restored database closed
      if (command !== "plan") {
        await setHeld(db, true);
        await bindRestorePoint(db, rp, false);
      }
      if (command === "certify") {
        // the restore order (owner condition): every mandatory step, in order, for this restore point
        const { rows, recorded } = await stepRows(db);
        const order = checkRestoreOrder(rows, recorded, rp);
        if (!order.ok) {
          out(`REFUSED: ${order.reason}`);
          out("RESULT: REFUSED (nothing released; the restored database stays held)");
          return 1;
        }
        // review run 19 (m-a): a restore is certified only for the project its hold named
        if (!(await restoreTarget(db, rp))) {
          out("REFUSED: restore_target_not_recorded");
          out("RESULT: REFUSED (nothing released; the restored database stays held)");
          return 1;
        }
        if (order.latest.storage_restore.objectsDigest !== (await objectsDigest(db))) {
          out("REFUSED: storage_changed_since_step");
          out("RESULT: REFUSED (nothing released; the restored database stays held)");
          return 1;
        }
        out("steps: ledger_apply, sr_replay, storage_restore (in order, this restore point)");
      }
      const ring = keyring();
      const { objects } = await load();
      const a = assess({
        keyring: ring,
        objects,
        now: now(),
        restorePoint: new Date(rp),
        withOldDb: values.old === true,
      });
      const orphanAcks = acksWithoutRecords(await shippedAcks(db), objects, a.horizon);
      if (orphanAcks) a.refusals.acks_without_records = orphanAcks;
      printAssessment(a);
      if (Object.keys(a.refusals).length) {
        out("RESULT: REFUSED (nothing applied; the restored database stays held)");
        return 1;
      }
      let old = null;
      if (values.old) {
        const oc = await connect(env("REPLAY_OLD_DB_URL"));
        try {
          old = await readOldDb(oc);
        } finally {
          await oc.end();
        }
      }
      const failAfter = process.env.PRL_TEST_FAIL_AFTER
        ? Number(process.env.PRL_TEST_FAIL_AFTER)
        : undefined;
      const r = await replay({
        db,
        keyring: ring,
        records: a.audit.records,
        applicable: a.applicable,
        old,
        apply: command === "apply",
        restorePointDay: dayOf(new Date(rp)),
        admin: values.admin ?? null,
        // the step, in the replay's own transaction: recorded when it changed something, or when none is recorded
        // for this restore yet (a second run that finds nothing does not make the later steps stale)
        beforeCommit: async (planned) => {
          const total = Object.values(planned).reduce((x, y) => x + y, 0);
          const { rows } = await stepRows(db);
          const start = Math.max(
            0,
            ...rows
              .filter((x) => x.event === "held" && Date.parse(x.restorePoint) === Date.parse(rp))
              .map((x) => x.id),
          );
          const recorded = rows.some((x) => x.id > start && x.step === "ledger_apply");
          if (total > 0 || !recorded)
            await recordStep(db, "step_done", "ledger_apply", "restore", rp, { ...planned, total });
        },
        ...(failAfter !== undefined ? { failAfter } : {}),
      });
      out(
        `planned: ${
          Object.entries(r.planned)
            .map(([k, n]) => `${k} ${n}`)
            .join(", ") || "nothing"
        }`,
      );
      if (r.missingRequests)
        out(
          `Shared Racks requests granted after the restore point and registered after it (not in either database): ${r.missingRequests}`,
        );
      if (old)
        out(
          `unconfirmed and not seen in the old database, or a consent withdrawal undone since (not applied): ${r.notHappened}`,
        );
      for (const [k, n] of Object.entries(r.contradicted))
        out(`contradicted by the old database: ${k} ${n}`);
      for (const [k, n] of Object.entries(r.unexplained))
        out(`deleted in the old database, not in the ledger: ${k} ${n}`);
      out(`left to do after the replay: ${r.remaining}`);
      if (r.refused) {
        out(`RESULT: REFUSED (${r.refused}; nothing applied; the restored database stays held)`);
        return 1;
      }
      if (command === "plan") {
        out("RESULT: PLANNED (dry run: rolled back)");
        return 0;
      }
      if (command === "apply") {
        out("RESULT: APPLIED (still held: next Shared Racks' replay, Storage, then certify)");
        return 0;
      }
      // certify: nothing left to do (the dry run above planned nothing), then the ledger's acks and the release
      const pending = Object.values(r.planned).reduce((s, n) => s + n, 0);
      if (pending > 0) {
        out("RESULT: REFUSED (the replay is not applied yet: run apply first)");
        return 1;
      }
      await db.query("begin");
      try {
        for (const rec of a.audit.records)
          if (rec.phase === "commit")
            await db.query(
              `insert into private.privacy_ledger_ack (action_id, phase, day, shipped_at) values ($1, $2, $3, now())
               on conflict (action_id, phase) do update set shipped_at = coalesce(private.privacy_ledger_ack.shipped_at, now())`,
              [rec.id, rec.phase, rec.day],
            );
        await db.query(
          "update private.privacy_ledger_pending set closed_at = coalesce(closed_at, now())",
        );
        await db.query(
          "update private.privacy_ledger_outbox set done_at = coalesce(done_at, now()), origin = coalesce(origin, 'backstop')",
        );
        await setHeld(db, false);
        await db.query("commit");
      } catch (e) {
        await db.query("rollback").catch(() => {});
        throw e;
      }
      out(`RESULT: CERTIFIED (released; restore point ${dayOf(new Date(rp))})`);
      return 0;
    } finally {
      await db.end();
    }
  }
  throw new Usage(`unknown command ${command}`);
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e: unknown) => {
    if (e instanceof Usage) {
      process.stderr.write(`${e.message}\n\n${HELP}\n`);
      process.exit(2);
    }
    const reason = e instanceof Refused ? e.message : e instanceof Error ? e.message : "error";
    process.stdout.write(`${mask(`RESULT: REFUSED (${reason})`)}\n`);
    process.exit(1);
  },
);
