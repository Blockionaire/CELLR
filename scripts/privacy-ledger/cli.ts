// The Privacy Recovery Ledger's restore tool. Procedure: docs/BACKUP-RECOVERY.md §7.6. Counts only, always.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import pg, { type Client } from "pg";
import {
  PRL_PERSONAL_BUCKETS,
  canonicalJson,
  dayOf,
  parseKeyring,
  resolutionKey,
  signResolution,
  subjectOf,
  type Keyring,
} from "@cellr/domain";
import { acksWithoutRecords, assess, type Assessment } from "./src/assess";
import { mask } from "./src/mask";
import { readOldDb, replay } from "./src/replay";
import { credentialsFromEnv, createReadStore, loadLedger, type LedgerLocation } from "./src/store";

const HELP = `CELLR privacy recovery ledger: the restore side (docs/BACKUP-RECOVERY.md §7.6)

  verify                       Checks the whole ledger: versions, MACs, seals, the chain, every action. Counts.
                               Also names the key ids anything within the retention was written under that the
                               keyring lacks: run it with a NEW keyring before deploying it (a key rotation).
  hold                         Holds the restored database: the app answers 503 until it is certified.
  plan    --restore-point <ISO> [--old]
                               What a replay would do to the restored database (rolled back). Counts per kind.
  apply   --restore-point <ISO> [--old]
                               The same, in one transaction, committed only when complete (and, with --old, when
                               both sources agree). Holds the database first; a refusal leaves it held.
  certify --restore-point <ISO> [--old]
                               Checks again that nothing is left to do, records the ledger's commits as known, and
                               releases the hold.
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
      : "update private.privacy_ledger_state set held = false, held_since = null, certified_at = now()",
  );
}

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
    const manifest = JSON.parse(await readFile(path.resolve(baseDir, values.manifest), "utf8")) as {
      objects: { bucket: string; key: string }[];
    };
    const lines: string[] = [];
    for (const o of manifest.objects) {
      if (!(PRL_PERSONAL_BUCKETS as readonly string[]).includes(o.bucket)) continue;
      const top = o.key.split("/")[0] ?? "";
      const folderKind =
        o.bucket === "bottle-images" || o.bucket === "tasting-images" ? "household" : "account";
      if (hit("file", [o.bucket, o.key]) || hit(folderKind, [top]))
        lines.push(JSON.stringify([o.bucket, o.key]));
    }
    await writeFile(
      path.resolve(baseDir, values.out),
      lines.join("\n") + (lines.length ? "\n" : ""),
      { mode: 0o600 },
    );
    out(`exclusions: ${lines.length} of ${manifest.objects.length} objects`);
    return 0;
  }

  if (command === "hold" || command === "plan" || command === "apply" || command === "certify") {
    const db = await connect(env("REPLAY_RESTORED_DB_URL"));
    try {
      if (command === "hold") {
        await setHeld(db, true);
        out("held: the app answers 503 until certified");
        return 0;
      }
      // held before anything else can refuse: a refusal leaves the restored database closed
      if (command !== "plan") await setHeld(db, true);
      const ring = keyring();
      const rp = values["restore-point"];
      if (!rp || Number.isNaN(Date.parse(rp)))
        throw new Usage(`${command} --restore-point <ISO time> [--old]`);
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
        ...(failAfter !== undefined ? { failAfter } : {}),
      });
      out(
        `planned: ${
          Object.entries(r.planned)
            .map(([k, n]) => `${k} ${n}`)
            .join(", ") || "nothing"
        }`,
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
        out("RESULT: APPLIED (still held: run certify)");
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
