# Backup and recovery

The one place that says how CELLR's data is backed up, how a backup is proven, and how it is restored. Written
2026-11-16 (sprint "production backup & recovery"). `MIGRATIONS.md`, `BETA-OPERATIONS.md` and the release checklists
point here for backups.

> **Status on 2026-11-16**
>
> |                           |                                                                                                                                                                                                                                  |
> | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
> | Storage backup tool       | **Implemented and tested** (`scripts/storage-backup`, 75 automated tests, 19-check round trip against real Supabase Storage)                                                                                                     |
> | Production Storage backup | **NOT performed.** Waits for the owner's GO (§9)                                                                                                                                                                                 |
> | Restore verified          | **Yes, on two local Supabase stacks with synthetic files.** Not yet against a hosted test project, never against production                                                                                                      |
> | Database                  | Supabase Pro daily physical backups (dashboard). Logical dump + restore: procedure **proven on local stacks** (§6.6, it found and fixed a privilege-widening flaw in the official procedure); **not yet run** against production |
>
> Test evidence: [`docs/sprints/backup-recovery/TEST-REPORT.md`](sprints/backup-recovery/TEST-REPORT.md).
>
> **Update 2026-11-18** (the table above is as of 2026-11-16):
>
> - **Production Storage backup: still NOT performed.** The owner plans the first run for **Saturday 21 November
>   2026**, by §9. Until it has run and verified, the photos in Storage have no backup.
> - **Database:** production now holds all 46 migrations (0001–0046), with a migration history of 46 versions
>   (`MIGRATIONS.md`). No logical dump of production is documented here; whether one was taken around the releases
>   is the owner's record. The daily physical backups remain the database backup.
> - Since 0046 production has a second pg_cron job, `sommelier-conversations-purge`. `export-platform-objects.sql`
>   exports every named job, so a logical dump taken now includes both (§6.4).
> - Migration 0066 (Shared Racks, **not applied**) schedules one more job once it is applied: `shared-racks-retention`
>   (hourly, at minute 29; `private.shared_rack_retention()`). The same export takes it; after a restore check that it is
>   there and active, like the others. It only deletes and removes names by its periods (ADR-010 §15): restoring an older
>   dump brings back data it had already removed, and its next run removes that again (and §7.6 replays the rest).

> **Update 2026-12-10 (Privacy Recovery Ledger, migration 0067, behind `CELLR_PRIVACY_LEDGER`, not live):** a restore
> must not bring back what people deleted after the backup. Every privacy deletion is now recorded first in a
> write-once ledger outside Supabase (S3 Object Lock, separate AWS account); a restore replays it and is held (503)
> until certified (§7, §7.6). Backups older than 35 days are unsafe once the ledger is live (§6.4). ADR:
> [`sprints/privacy-recovery-ledger/ADR-001-privacy-recovery-ledger.md`](sprints/privacy-recovery-ledger/ADR-001-privacy-recovery-ledger.md).

## 1. What has to survive, and what covers it

| Data                                                                                                                 | Lives in                                | Covered by                                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Tables (cellars, bottles, wines, tastings, feedback, catalogue, ...), `private` schema (sign-up allowlist, settings) | Postgres                                | Supabase daily physical backup (7 days on Pro); optional logical dump (§6)                                                                     |
| Auth users, identities, hashed passwords                                                                             | Postgres, `auth` schema                 | Same as above                                                                                                                                  |
| Storage **metadata** (`storage.buckets`, `storage.objects` rows)                                                     | Postgres, `storage` schema              | Same as above                                                                                                                                  |
| Storage **files** (photos, avatars, bottle art)                                                                      | Supabase Storage (S3), **not** Postgres | **Only this tool** (§3–§5). Supabase's database backups do not contain them                                                                    |
| Schema, functions, policies                                                                                          | Postgres + `supabase/migrations`        | The repository (migrations) + the database backups                                                                                             |
| App code, configuration                                                                                              | GitHub, Vercel                          | Git; Vercel keeps previous deployments. Vercel environment variables are **not** backed up by anything here: keep them in the password manager |
| **Privacy deletions** made after a backup's moment (who left, deleted, removed: as keyed hashes, never content)      | S3, separate AWS account (Object Lock)  | The Privacy Recovery Ledger, 42 days (§7.6). Its HMAC key: Vercel (Production) and the owner's offline escrow, nowhere else                    |

Supabase's own words: _"Database backups do not include objects you store via the Storage API, as the database only
includes metadata about these objects. Restoring an old backup does not restore objects you deleted after that
backup."_ (supabase.com/docs/guides/platform/backups). A deleted photo is gone unless the Storage tool has a copy.

Production baseline: a read-only metadata count was taken on 2026-11-16 (no paths, no contents): only private buckets,
versioning off, every object with a single-part MD5 ETag, a `version` and a `cacheControl`. The buckets are the ones
the migrations create (`bottle-images`, `bottle-submissions`, `bottle-art`, `user-avatars`, `catalog-labels`,
`tasting-images`, `wine-labels`). Object and byte counts are kept by the owner, not in the repository. Take your own
baseline with `pnpm storage-backup inventory` (§4.2); it is not an expected value: the backup recounts everything,
and §4.3 compares it with the database.

## 2. The Storage tool in one page

`pnpm storage-backup <command>` (code: `scripts/storage-backup`, Node 22, no dependencies beyond the repository's).

| Command                                 | Does                                                                                      | Writes to the project?            |
| --------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------- |
| `inventory`                             | Counts objects and bytes per bucket                                                       | No (read-only client)             |
| `backup --out <folder>`                 | Downloads every object of every bucket into `<folder>/<UTC time>/`, verifies it           | No (read-only client)             |
| `verify <backup>`                       | Re-hashes every file; optionally compares with a database count and with the live project | No                                |
| `restore <backup> --url <test project>` | Plans (default) or performs (`--execute`) a restore into another project                  | Only the target, never production |
| `archive <backup>`                      | `tar` + `age` encrypted copy next to the folder                                           | No                                |

Exit codes: **0** verified · **1** failed, incomplete or inconsistent · **2** wrong arguments · **3** key refused
(expired, revoked, wrong project) · **4** refused for safety.

What makes it safe:

- **It cannot write during a backup.** Every request passes an allowlist before it leaves the process. In read mode
  only `GET /storage/v1/bucket`, `POST /storage/v1/object/list/<bucket>` (a read-only search) and
  `GET /storage/v1/object/authenticated/<bucket>/<key>` exist. Delete, move, copy, upload, signed URLs, the REST API and
  everything else are blocked, also when a bug asks for them. Redirects are refused, so the key cannot be sent elsewhere.
  The restore dry run uses the same read-only client.
- **It never reads file contents from Postgres.** Files come only from the Storage API.
- **It refuses the wrong key or project before the first request.** A publishable or anon key is refused (it would see
  no private bucket and "succeed" with an empty backup). The URL's project ref must equal `--project-ref`. A
  `service_role` JWT for another project is refused. A project without any bucket fails the backup.
- **Keys are never arguments** (they would land in shell history): environment variable, a key file with owner-only
  permissions, or a hidden prompt. Every line the tool prints, and every file it writes, is redacted for keys, JWTs,
  signed-URL tokens and connection-string passwords; a test checks this.
- **It never overwrites.** Each backup gets a new folder (refused if it exists). Restore never replaces an existing
  object without `--overwrite`, and refuses production (its project ref is hard-coded as protected in
  `scripts/storage-backup/src/config.ts`, checked before any key is read) and the source project.
- **It will not put private photos where they leak.** The destination is refused inside a Git working tree unless Git
  ignores it, and refused in a folder that looks cloud-synced (OneDrive, Dropbox, Google Drive, iCloud, ...) unless
  `--allow-synced-folder`. Folders are created `0700`, files `0600`; on Windows the backup folder's ACL is reduced to
  your account (best effort, `icacls`).

### 2.1 What "VERIFIED" means

A backup is VERIFIED only when **all** of these hold; otherwise it is FAILED, with exit code 1 and the reasons in
`VERIFICATION.md`:

1. every object of the first inventory was downloaded; its byte count equals both `Content-Length` and the listed size;
2. the MD5 of the bytes equals the server's ETag (single-part uploads: the ETag is the content's MD5). A mismatch is
   retried, then fails. `--md5 off` disables this comparison and the report then says that remote content equivalence
   was **not** verified; there is no mode that accepts a mismatch;
3. a **second complete inventory**, taken after the downloads, is identical to the first (same keys, ids, sizes, ETags,
   timestamps, buckets and bucket settings). Anything created, deleted or changed while the backup ran fails it;
4. the ETag served with each download equals the listed one (the object did not change between listing and download);
5. every file is re-read from disk and its SHA-256 and size equal what was recorded;
6. no error, no unsafe key, no interruption.

**Limitation, stated in every manifest:** Storage has no snapshot. The tool brackets the downloads with two inventories
and compares every ETag; a change that is made _and undone_ between the two inventories cannot be seen. Run the backup
at a quiet moment (§9) and repeat it if it fails on a change.

"Local integrity" (SHA-256 on disk) and "remote content equivalence" (MD5 against the server's ETag) are reported
separately. In production every object currently has an MD5 ETag, so both are proven for every file.

### 2.2 The backup folder

```
<out>/2026-11-16T21-04-05Z/
  STATUS                    VERIFIED | FAILED | IN_PROGRESS (an interrupted run)
  manifest.json             machine-readable: source, buckets (+ settings), every object (exact bucket and key,
                            local path, size, SHA-256, MD5, content type, cache control, ETag, timestamps), errors,
                            consistency findings, verification, limitations
  SHA256SUMS                sha256sum -c compatible
  verification-report.json  the verdict, consistency findings and errors
  VERIFICATION.md           the same, readable (names failed objects: keep it with the backup)
  SUMMARY.md                counts only, no paths or keys: the one file that may be shared
  RESTORE.md                how to restore this backup
  objects/<bucket>/<encoded key>
```

File names under `objects/` are **encoded, not the keys**: characters outside `A-Z a-z 0-9 . _ -` become `%XX` (UTF-8),
Windows device names (`CON`, `NUL`, ...) and trailing dots are escaped, and keys that would collide on a
case-insensitive disk (`A.jpg` / `a.jpg`) or with a folder (`h1` next to `h1/x.jpg`) get `~<hash>` added. CELLR's own
keys (`<uuid>/<uuid>.jpg`) stay readable. The manifest holds the exact key; restore uses the manifest only. `verify`
recomputes every path from its key, so an edited manifest cannot point outside the folder.

## 3. Credentials

The tool needs a key that can read private buckets: a **secret key** (`sb_secret_...`, recommended) or the legacy
`service_role` key. Both bypass row-level security and can write; the tool's allowlist is what keeps a backup
read-only, so treat the key as a production secret.

Owner, once per backup session (these are account settings, the agent does not change them):

1. Supabase → Project Settings → **API Keys** → _Create new secret key_, name it `cellr-backup-<date>`. A separate key
   can be revoked without touching the app's key.
2. Use it (§4). Do not paste it into chat, a ticket, a file in the repository or a shell command line.
3. **Revoke it** when the backup and its verification are done.

A restore target (a test project) has its own key, read from `CELLR_RESTORE_SERVICE_KEY`, never from the source's
variable, so a restore cannot pick up the production key by accident.

Not used, on purpose: **S3 access keys** (would need S3 access switched on and new long-lived credentials, and give no
narrower access), **signed URLs** (a short-lived secret per object that ends up in logs), and **SQL** (file contents are
not in Postgres).

## 4. Running a Storage backup

### 4.1 Prerequisites

- The repository at the commit that has this tool, `pnpm install` done, Node 22.18+.
- The production project ref, written `<production-ref>` below: Supabase → Project Settings → General → Project ID
  (also the subdomain of `NEXT_PUBLIC_SUPABASE_URL`). It is not written in this public repository's docs.
- A destination **outside the repository and outside any cloud-synced folder**, on an encrypted disk (BitLocker,
  FileVault, LUKS), with at least 3× the project's Storage size free (files + archive).
- Optional, for the encrypted copy: [`age`](https://age-encryption.org) (Windows: `winget install FiloSottile.age`;
  macOS: `brew install age`; Linux: `apt install age`). `tar` ships with Windows 10+.

### 4.2 Windows (PowerShell)

From the repository folder. The key is asked for without echo when the variable is not set:

```powershell
pnpm storage-backup inventory --url https://<production-ref>.supabase.co --project-ref <production-ref>
```

```powershell
pnpm storage-backup backup --url https://<production-ref>.supabase.co --project-ref <production-ref> --out D:\CELLR-backups\storage
```

To avoid typing the key twice in one session, set it for this PowerShell window only (it is not saved), and clear it
afterwards:

```powershell
$env:CELLR_BACKUP_SERVICE_KEY = Read-Host "Secret key" -MaskInput
```

```powershell
Remove-Item Env:CELLR_BACKUP_SERVICE_KEY
```

Keep the `--out` path short (`D:\CELLR-backups\storage`): Windows paths over 260 characters need long-path support.
Check single files without the repository with `Get-FileHash -Algorithm SHA256 <file>` against `SHA256SUMS`.

### 4.3 macOS / Linux (bash)

```bash
pnpm storage-backup backup --url https://<production-ref>.supabase.co --project-ref <production-ref> --out ~/cellr-backups/storage
```

### 4.4 An independent count from the database

The tool's own two inventories go through the same API. As an independent check, count from Postgres — **metadata
only, no file contents** — in the Supabase SQL Editor, right before or after the backup, and download the result as CSV
(`Export → CSV`):

```sql
select b.id as bucket, count(o.id) as objects, coalesce(sum((o.metadata->>'size')::bigint), 0) as bytes
from storage.buckets b left join storage.objects o on o.bucket_id = b.id
group by b.id order by b.id;
```

Then:

```powershell
pnpm storage-backup verify D:\CELLR-backups\storage\2026-11-16T21-04-05Z --db-inventory D:\CELLR-backups\db-inventory.csv
```

Every bucket must match in objects and bytes, or `verify` fails. Add `--remote --url ... --project-ref ...` to also
compare with the live project (read-only); right after the backup it should say _still identical_.

### 4.5 The encrypted copy and where backups live

```powershell
age-keygen -o D:\keys\cellr-backup-identity.txt
```

The file holds the **private** key: move it into the password manager (or onto an offline medium) and delete it from
the disk. Its first line, `# public key: age1...`, is the recipient. Then:

```powershell
pnpm storage-backup archive D:\CELLR-backups\storage\2026-11-16T21-04-05Z --recipient age1...
```

This verifies the backup first and writes `<folder>.tar.age` and `<folder>.tar.age.sha256` next to it. With the identity
at hand, add `--check-identity <identity file>` to decrypt it once and compare its contents with the manifest. Without
a key pair, `--passphrase` makes `age` ask for a passphrase in the terminal (store it in the password manager).

Keep two copies of the encrypted archive on two different media (for example the encrypted laptop disk and an external
disk kept elsewhere). Uploading archives to a cloud service is a separate decision for the owner (not part of this
sprint). The plain folder may be deleted once the archive has been checked with `--check-identity`.

To read it again:

```bash
age -d -i cellr-backup-identity.txt 2026-11-16T21-04-05Z.tar.age | tar -xf - -C <empty folder>
```

On Windows (cmd): `age -d -i cellr-backup-identity.txt 2026-11-16T21-04-05Z.tar.age > backup.tar`, then
`tar -xf backup.tar -C <empty folder>`, then `verify` the extracted folder.

### 4.6 When a backup fails

| Exit                                                     | Read                                                                 | Do                                                                              |
| -------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 1 + "changed / created / deleted during the backup"      | Someone used the app while it ran                                    | Run again at a quieter moment; the failed folder stays as it is                 |
| 1 + "could not be backed up", "gave up after N attempts" | Network or Storage trouble                                           | Run again; check status.supabase.com. `--concurrency 2 --retries 8` is gentler  |
| 1 + "do not match the server's MD5 ETag"                 | Corruption in transit, or a non-MD5 ETag                             | Run again; if it persists for the same object, investigate before anything else |
| 3                                                        | Key refused, expired or revoked                                      | Create a new secret key (§3)                                                    |
| 4                                                        | Destination refused (exists, in Git, synced folder) or a safety rule | Read the message; choose another `--out`                                        |
| `STATUS` says `IN_PROGRESS`                              | The run was killed (second Ctrl+C, power loss)                       | Treat the folder as unusable and run again                                      |

A FAILED backup is kept, not deleted: in an emergency its intact files can still be restored
(`restore --allow-unverified-backup`), but it never counts as a backup for the GO/NO-GO list.

## 5. Isolated restore test

Proves that a backup can be brought back. **Never against production**: the tool refuses it, and the procedure must
not try.

Target: a project that holds nothing of value — a local stack (`supabase start`, free) or a hosted test project.
Creating a hosted project or branch costs money and is an owner decision.

```bash
pnpm storage-backup restore <backup folder> --url https://<test-ref>.supabase.co --project-ref <test-ref>
```

The dry run (default) reads the target and lists what would happen: buckets to create, objects to upload, objects that
are already identical, rows without a file, and different content. Nothing is written; the client is read-only. Then:

```bash
pnpm storage-backup restore <backup folder> --url https://<test-ref>.supabase.co --project-ref <test-ref> --execute
```

The restore first re-verifies the whole backup (it refuses a damaged one), creates missing buckets with the same
settings (public flag, size limit, MIME types), uploads each object with its content type and cache control using
`x-upsert: false`, and then **reads every object back** and compares its SHA-256 with the manifest, and checks that the
target's metadata row (size, type, MD5 ETag) describes the restored file. Rows at the target that the backup cannot
explain (a row without a file) are reported. Every run gets its **own** report folder in
`<backup root>/restore-reports/` (outside the backup), created before anything is read from or written to the target;
a second run in the same second gets `-2` added, never an earlier run's folder. A run that cannot create its report
folder stops before writing anything. The `RESULT` line names the folder.

Existing objects at the target:

| Found at the target                                            | Default                           | With `--fill-missing` | With `--overwrite` |
| -------------------------------------------------------------- | --------------------------------- | --------------------- | ------------------ |
| nothing                                                        | uploaded                          | uploaded              | uploaded           |
| same SHA-256                                                   | counted as restored               | same                  | same               |
| a row without a readable file (what a database restore leaves) | reported, exit 1                  | **file written**      | file written       |
| different content                                              | reported, exit 1, **not touched** | not touched           | **replaced**       |

**`--only-rows-at-target`** (a recovery, §7 step 4c, together with `--exclude-list`): an object of the backup is restored only when the target's database
has its row. Nothing is uploaded without a row and no bucket is created; the objects without a row are counted in the
plan and the report (`skipped-no-row`, not a problem). After a database restore and the privacy replay of §7.6, the
target's rows are exactly the files that should exist: a file deleted after the restore point (by the person, or with
their account) has no row there any more, so it does not come back. Without the option such a file **would** come back:
the Storage backup still has it, and the restore uploads every object it has that the target lacks.

**After a partial or failed restore**, run the same command again: identical objects are skipped, the rest is
retried. Nothing has to be cleaned up first. If an object keeps failing, its error is in the report.

Not restored through the API: `owner`/`owner_id` of an object (the API sets the uploader; CELLR's storage policies are
path-based, `storage.foldername(name)`, and do not use it), and custom user metadata (production has none).

## 6. Database: backups and recovery

### 6.1 Is there a recent backup?

Supabase → Database → **Backups** → _Scheduled backups_: there must be one from the last 24 hours. Programmatically,
with a personal access token (Account → Access Tokens; keep it out of history and revoke it afterwards):

```bash
curl -s -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" https://api.supabase.com/v1/projects/<production-ref>/database/backups
```

Write the time of the newest backup in the run log (§9): it is the database half of the recovery point.

### 6.2 Retention and limits (Supabase docs, checked 2026-11-16)

- **Pro: the last 7 days of daily backups.** Point-in-Time Recovery (PITR) is a paid add-on (from about $100/month for
  7 days, needs at least a Small compute add-on) with a recovery point of about two minutes; with PITR enabled, daily
  backups stop. Not enabled for CELLR; a decision for the owner when the beta grows.
- A restore replaces the **whole project database** with the chosen backup: everything written after it is lost, and
  the project is **unavailable** while it restores. There is no restore of one table or one household.
- **Physical backups cannot be downloaded.** Only Supabase holds them; deleting the project deletes them too. An
  off-site copy needs a logical dump (§6.4).
- Passwords of custom roles are not in the backup (CELLR has none with LOGIN; the platform roles are managed by
  Supabase).
- Replication slots and subscriptions must be dropped before and re-created after a restore (CELLR has none besides
  Realtime's, which Supabase handles).
- **Storage files are not in it**, and restoring an old database brings back `storage.objects` rows for files that
  may have been deleted since — rows without files. §7 handles that.

### 6.3 What a database backup includes and excludes

| Included                                                                                                                                                                                                                                                                                                                                                       | Not included                                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every schema: `public`, `private`, `auth` (users, identities, hashed passwords, MFA factors), `storage` (buckets and object **rows**), `cron` (the jobs `catalog-scan-reads-purge` and, since 0046, `sommelier-conversations-purge`; once 0066 is applied also `shared-racks-retention`), `supabase_migrations` (the migration history), `extensions`, `vault` | Storage **files**                                                                                                                                           |
| Roles and grants, RLS policies, functions, triggers (also on `auth.users`), the `ensure_rls` platform event trigger                                                                                                                                                                                                                                            | Custom role passwords                                                                                                                                       |
|                                                                                                                                                                                                                                                                                                                                                                | Project settings: API keys, JWT secret / signing keys, Auth providers and redirect URLs, SMTP, custom domain, network restrictions                          |
|                                                                                                                                                                                                                                                                                                                                                                | Edge Functions, Vercel deployments and environment variables (`OPENAI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `CELLR_ADMIN_USER_IDS`, `CELLR_FEATURES`, ...) |

### 6.4 Optional: a supplementary logical dump

A logical dump is an off-site, downloadable copy that survives the project itself. It contains **personal data and
hashed passwords**: it is as sensitive as the photos. Same rules: outside the repository, not in a synced folder,
encrypted with `age`, key elsewhere.

Prerequisites: Docker Desktop running (the CLI runs `pg_dump` in a container), the database password (Supabase →
Connect; reset it there if unknown, which does not affect the app: it uses API keys). Use the **session pooler**
connection string. To keep the password out of shell history, put the connection string in an environment variable
for this window only (PowerShell: `$env:CELLR_DB_URL = Read-Host "Connection string" -MaskInput`; bash:
`read -rs CELLR_DB_URL && export CELLR_DB_URL`).

The official three-part dump (supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore). Run the
commands from the repository folder and point every `-f` (and the `>` below) at a new dated folder **outside** the
repository, for example `-f D:\CELLR-backups\db\2026-11-16T21-30Z\roles.sql`. In PowerShell write
`$env:CELLR_DB_URL` where the commands say `"$CELLR_DB_URL"`.

```bash
pnpm exec supabase db dump --db-url "$CELLR_DB_URL" -f roles.sql --role-only
```

```bash
pnpm exec supabase db dump --db-url "$CELLR_DB_URL" -f schema.sql
```

```bash
pnpm exec supabase db dump --db-url "$CELLR_DB_URL" -f data.sql --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vector_indexes"
```

A fourth file is needed for CELLR, because `supabase db dump` leaves out the Supabase-managed schemas and CELLR has
objects inside them (found in the restore rehearsal, §6.6): the row-level security policies on `storage.objects`, the
triggers on `auth.users` (profile creation, sign-up allowlist) and the pg_cron jobs (`catalog-scan-reads-purge`;
since 0046 also `sommelier-conversations-purge`; once 0066 is applied also `shared-racks-retention`; the export takes
every named job). Run
`scripts/db-backup/export-platform-objects.sql` — read-only, catalogue tables only — in the SQL Editor (or with psql in
a read-only session) and save its `statement` column as `platform-objects.sql`:

```bash
psql "$CELLR_DB_URL" -X -q -A -t -v ON_ERROR_STOP=1 -c "set default_transaction_read_only = on" -f scripts/db-backup/export-platform-objects.sql > platform-objects.sql
```

And the **migration history**. Production has one: 0001–0036 since the bootstrap (2026-11-17), 42 versions after the
release of 0037–0042, and **46 versions (0001–0046) since 2026-11-18**. Without it a restored project looks as if no
migration ever ran, and the next `db push` would try all of them again (`MIGRATIONS.md` §1–§2). The official
"Preserving migration history" commands:

```bash
pnpm exec supabase db dump --db-url "$CELLR_DB_URL" -f history_schema.sql --schema supabase_migrations
```

```bash
pnpm exec supabase db dump --db-url "$CELLR_DB_URL" -f history_data.sql --use-copy --data-only --schema supabase_migrations
```

Then, in the dated folder, `sha256sum *.sql > SHA256SUMS` (PowerShell: `Get-FileHash *.sql`), and encrypt the folder
with `tar` + `age` as in §4.5. **All six files together** are the backup:

- `schema.sql` alone is **not a backup**: it has no rows. A schema-only dump (as in `MIGRATIONS.md` §4 step 1) is a
  reference for comparing structure, nothing more.
- `data.sql` alone cannot be restored without the schema and roles.
- Without `platform-objects.sql` a restored project has **no photo access** (no storage policies) and new sign-ups
  get **no profile**, and the purge jobs are gone.
- Without the two history files the restored project's `migration list` is empty while its schema is at 0046: a
  `db push` would then try 0001 again. With them, `migration list` shows exactly what production had.

### 6.4.1 Retention: 35 days, and the go-live inventory

A logical dump holds personal data that people may since have had erased, or that the retention has since removed
(Shared Racks: ADR-010 §15). The Privacy Recovery Ledger keeps its records for **42 days** (Object Lock, then the
lifecycle removes them): a backup older than that cannot be made privacy-safe without the old database, because the
ledger no longer knows what was deleted after it. With 7 days' margin for noticing a disaster and restoring, the rule
is:

- **Every dump, `.tar.age` archive and Storage backup is kept at most 35 days** **[CONFIRM: owner]**, then destroyed
  (both copies, §4.5), keeping at least the newest one. The Shared Racks privacy notice promises this period. This
  extends the 35-day rule to the Storage archives, which had no expiry before. Supabase's daily backups (7 days) and
  PITR up to 28 days fit inside it.
- **Before `CELLR_PRIVACY_LEDGER` goes on in Production**, the owner inventories every copy that exists (logical
  dumps, `.tar.age` archives, Storage backup folders, release-time dumps, copies on second media) and, for each one
  older than 35 days on the go-live day, either destroys it or renames and labels it **UNSAFE: older than the privacy
  ledger** (folder name and a `UNSAFE.txt` next to it). An UNSAFE copy is never restored into anything people use. The
  inventory (dates and what was done, no contents) goes into the run log.
- Until the ledger is 42 days old, its horizon is the go-live day: a restore without the old database is safe only
  for a backup taken after go-live (§7.6).

### 6.5 Parts that need special attention when restoring a database

| Part                                    | Why                                                                                                                                                                                                                                                          | What to do                                                                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Auth                                    | Users and hashed passwords are in `auth` and come back; sessions do not survive a move to a **new** project (different JWT keys)                                                                                                                             | People sign in again. Re-enter Auth settings (redirect URLs, SMTP, providers) in the new project                                     |
| Roles                                   | `roles.sql` holds custom roles; platform roles exist already                                                                                                                                                                                                 | Errors on `supabase_admin` ownership or `cli_login_postgres` grants: follow the troubleshooting notes on the Supabase page above     |
| `private` schema                        | Holds the sign-up allowlist and settings; not exposed through the API                                                                                                                                                                                        | Included in `schema.sql`/`data.sql`; verify with the fingerprint (`scripts/migration-audit`)                                         |
| Shared racks (0066, once applied)       | Seven `private` tables (with the privacy-requests register and the retention's run log); placements point at bottles of several households; history refuses update, delete and truncate except its own self-proving exceptions; job `shared-racks-retention` | Same dump and same moment as `bottles`: restore whole, into an empty database (data loads with triggers off); never alone            |
| Storage metadata                        | Rows come back with the database, files do not                                                                                                                                                                                                               | Restore the files afterwards (§7, `--fill-missing`)                                                                                  |
| Migration history                       | In `supabase_migrations`, **not** in the three-file dump; production has 46 versions (0001–0046) since 2026-11-18                                                                                                                                            | `history_schema.sql` + `history_data.sql` (§6.4), run last; then `migration list` must equal the source. Never `db push` to catch up |
| `pg_cron` jobs                          | `catalog-scan-reads-purge` and `sommelier-conversations-purge` (0046); `shared-racks-retention` once 0066 is applied; `privacy-ledger-purge` once 0067 is applied; **not** in the CLI dump                                                                   | Re-created by `platform-objects.sql`; check `select jobname, active from cron.job`: every one, active                                |
| Storage policies, `auth.users` triggers | **Not** in the CLI dump (Supabase-managed schemas)                                                                                                                                                                                                           | `platform-objects.sql` (§6.4), run last                                                                                              |
| Privileges                              | A new project's default privileges would widen them                                                                                                                                                                                                          | `pre-restore.sql` first, then the fingerprint comparison (§6.6)                                                                      |
| Triggers during load                    | `data.sql` must load without firing triggers                                                                                                                                                                                                                 | The official restore sets `session_replication_role = replica` (below)                                                               |
| Privacy Recovery Ledger                 | A restored database knows nothing of what was deleted after its restore point                                                                                                                                                                                | Held from the start, replayed and certified before the app serves it (§7.6). The pg_cron job `privacy-ledger-purge` comes back too   |

### 6.6 Restoring a logical dump, and testing that it restores

**The order matters, and the official three-file restore is not enough for CELLR.** In the rehearsal of 2026-11-16 the
documented `psql … roles.sql schema.sql data.sql` restore succeeded without a single error, and produced a database
that was **less secure than its source**: about 180 functions and tables got privileges for `anon` and `authenticated`
that CELLR never grants — for example `EXECUTE` on the service-role-only `admin_*` functions (security definer, so RLS
does not protect them) and every table privilege on `households`. Cause: a new Supabase project grants those by default
on every new object in `public`; CELLR's migration 0001 revokes the defaults; pg_dump writes `ALTER DEFAULT PRIVILEGES`
at the **end** of `schema.sql`, after the objects were already created with the platform defaults. The storage policies,
`auth.users` triggers and cron job were also missing (§6.4).

The restore that is proven equivalent, into an **empty** project or local stack only:

```bash
psql --single-transaction --variable ON_ERROR_STOP=1 --file scripts/db-backup/pre-restore.sql --file roles.sql --file schema.sql --command 'SET session_replication_role = replica' --file data.sql --command 'SET session_replication_role = origin' --file platform-objects.sql --file history_schema.sql --file history_data.sql --dbname "$TARGET_DB_URL"
```

`pre-restore.sql` is migration 0001's four default-privilege statements, run first. The history files are run last;
they create `supabase_migrations` only if it does not exist (an empty project has none). Afterwards **always** prove the
result before using it: fingerprint the source and the restore (`scripts/migration-audit/fingerprint.sql`, read-only on
both) and compare them:

```bash
bash scripts/migration-audit/compare.sh --reference source-fingerprint.txt --target-file restored-fingerprint.txt --accept scripts/db-backup/restore-accepted.txt
```

It must print `RESULT: equivalent`. The two accepted deviations are cosmetic and explained in `restore-accepted.txt`
(Postgres re-parses one CHECK with flattened parentheses; the CLI strips three comment lines from one function body).
Also compare row counts per table (counts only), check the cron job exists (`select jobname from cron.job`), and
that `select version from supabase_migrations.schema_migrations order by 1` is the same list as the source.

**Rehearsal, local and free** (Docker; synthetic data; never production):

```bash
bash scripts/db-backup/rehearse-restore.sh
```

It backs up the repository's local stack (Storage tool + the six-file dump), starts a second, empty local stack,
restores into it as above, compares the fingerprints, the row count of every table and the migration history, then
restores the Storage files on top with `--fill-missing` and reads them back. On 2026-11-18: 7/7 checks passed (466
object groups equivalent, 99 tables with equal counts, 45 history versions identical, every file filled and verified).
CI runs it on every pull request (§8).

A rehearsal **with a copy of production data** (to measure duration and catch data-specific issues) needs the
production dump on the owner's machine and an empty target there; same commands, the target a local stack, then
`supabase stop --no-backup` and delete the folder: it holds personal data.

## 7. Recovery procedure

Database and Storage are restored separately, **database first**: the database brings the `storage.objects` rows, the
Storage backup brings the bytes.

1. **Decide what is lost and when.** Pick the database backup (daily, before the incident) and the Storage backup
   (the newest VERIFIED one). Write both timestamps down; anything after them is lost.
2. **Rehearse in isolation first**, if there is any time: the same steps into a test project or local stack (§5, §6.6).
3. **Database.** Restore into a **new** project (Supabase: _Restore to a new project_ / duplicate project) or a local
   stack, not in place, unless the owner decides that downtime and losing everything after the backup point is
   acceptable. From a logical dump: exactly §6.6, including the fingerprint comparison. Then `MIGRATIONS.md` §5 for the
   migration history, and the checks in §6.5. **Hold it at once**
   (`pnpm privacy-ledger hold --restore-point <ISO> --project-ref <new-ref>`, §7.6 step 1): from then on the app
   answers 503 on every page and API of that database until step 4d.
4. **Privacy replay and Storage** (§7.6), in this order and no other (with the ledger on, `certify` enforces it):
   - **4a. Ledger replay:** `hold --restore-point <ISO> --project-ref <new-ref>` (step 3), `verify`, `plan`, any
     `resolve`, then `apply` the ledger's replay to the restored database;
   - **4b. Shared Racks' replay** from the old project, while it can be read (§7.6.1): dry run, then `--apply`;
     when it cannot run, `skip --step sr_replay` with its reason (§7.6 step 6);
   - **4c. Storage**, into that same new project, never before 4a and 4b, leaving out what was deleted:

     ```bash
     pnpm privacy-ledger exclusions --manifest <backup>/manifest.json --out <private folder>/exclude.jsonl
     pnpm storage-backup restore <backup> --url https://<new-ref>.supabase.co --project-ref <new-ref> --only-rows-at-target --exclude-list <private folder>/exclude.jsonl
     ```

     Both options, always, in one run: `--only-rows-at-target` brings back only the files whose row the restored
     database still has after 4a and 4b (a file deleted after the restore point, whose row the replays removed, does
     not come back), and `--exclude-list` leaves out every file the ledger says was deleted, even where a row is
     still there. Read the plan: after a database restore most objects show as _rows without a file_; the files deleted
     since show as _without a row at the target (not restored)_ or as _on the exclusion list_. Then the same with
     `--execute --fill-missing`. The report must say VERIFIED: every object read back with the right SHA-256, every
     metadata row consistent. Rows reported "without a file and not in this backup" are files the Storage backup
     never had (uploaded after it, or deleted before it): list them for the owner. Then record the step:
     `pnpm privacy-ledger storage-done --report <report folder>/restore-report.json --exclude-list <private folder>/exclude.jsonl --manifest <backup>/manifest.json --restore-point <ISO>`
     (§7.6 step 8; the report of the `--execute` run made after 4b, never an earlier or edited one). The exclusion
     file and the report name files: delete them with the restore's other private files;

   - **4d.** `certify`: RESULT: CERTIFIED releases the hold. It refuses (exit 1, still held) while a step of 4a–4c is
     missing, ran out of this order, or ran for another restore point (§7.6, "The order is enforced").

   **With the ledger off** (the Shared Racks pilot): 4b, then 4c with `--only-rows-at-target` (no exclusion list, no
   hold, no `certify`); the order is then procedure only.

5. **Switch the app** to the new project (Vercel environment variables, Auth settings) only after step 4c is VERIFIED
   **and** step 4d is CERTIFIED. A database that was not certified stays closed by itself: the app's release gate
   answers 503 while it is held, and also when the ledger has commits it does not know.
6. **Afterwards:** a fresh backup of the new production (§9), and a note of what was lost.

**A partial restore** (stopped, network, quota) is resumed by running the same command again. A restore that fails on
an object repeatedly leaves the others intact; fix the cause (bucket size limit, MIME type, quota) and run again.

### 7.5 Restoring files into the existing production project

Not automated, on purpose: the tool refuses the production ref, and a test cannot remove that guard. Recovering into
production (for example a few photos deleted by mistake, with the rest of production healthy) is an owner decision with
its own reviewed change: a separate pull request that adds a production-recovery path with an explicit key list,
dry run, no overwrite, and review. Until then the safe route is §7 into a new project.

### 7.6 Privacy after a restore: the ledger and Shared Racks' replay

**Why.** A restored database brings back every account, household membership, photo, tasting, review, friendship,
push subscription, conversation, shared-rack stay and privacy-request decision that was deleted or taken after the
backup's moment. The retention alone does not undo that (it only sees periods, not those steps). The ledger (ADR-001)
knows, as keyed hashes, which of them happened; this procedure does them again and keeps the app closed until that is
certified. Shared Racks' own replay (§7.6.1) compares with the old project while it can still be read. Both run on the
operator's machine. The output is counts only, except `held` (random action ids) and the exclusion file and Storage
report (file names, kept in the restore's private folder).

**You need:**

| What                          | Where from                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The keyring                   | **The owner's offline escrow**, never copied out of Vercel: `export CELLR_PRIVACY_LEDGER_KEYS='kid:…[,kid:…]'` in this window only                                                                                                                                                                                                                                   |
| A read session on the bucket  | In AWS CloudShell, signed in as the owner's IAM user: `aws sts assume-role --role-arn <owner read role> --role-session-name restore --serial-number <the TOTP device's MFA ARN> --token-code <code>`; put the three temporary values (one hour) in `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN` where the tool runs. Never create an access key |
| The bucket                    | `CELLR_PRIVACY_LEDGER_BUCKET`, `CELLR_PRIVACY_LEDGER_REGION` (the stack's outputs)                                                                                                                                                                                                                                                                                   |
| The restored database         | `REPLAY_RESTORED_DB_URL`: a direct `postgres` connection to the restored project or stack                                                                                                                                                                                                                                                                            |
| The old database, if it lives | `REPLAY_OLD_DB_URL` and `--old`: read in one read-only transaction, never written. The same two variables serve Shared Racks' replay                                                                                                                                                                                                                                 |
| The restore point             | The backup's moment in UTC (`--restore-point 2027-01-05T03:00:00Z`), the same in every step. When unsure, take the **earlier** candidate: the horizon check is then stricter                                                                                                                                                                                         |
| Your admin account's id       | `--admin <account id>` on `plan` and `apply`, only when the ledger holds a decided Shared Racks privacy request: the register names who decides (the break-glass convention)                                                                                                                                                                                         |

**Steps** (`pnpm privacy-ledger <command>` from the repository; exit 0 done, 1 refused, 2 usage):

1. `hold --restore-point <ISO> --project-ref <ref>` — before anything else. The restored database answers 503 on every
   page and API (health excepted) until step 9. Records the restore point and the restored project's ref (20
   lowercase letters and digits; checked against the project `REPLAY_RESTORED_DB_URL` names by its host or pooler
   user, in URL or keyword form, so a typo is refused: `project_ref_mismatch`. A local stack names none and needs no
   check; a remote host that names none, a raw IP for example, is refused (`project_ref_not_checkable`) unless you add
   `--unchecked-url`, which prints "not cross-checked" and is recorded with the hold). Holding again with **another** restore point or project starts the
   restore over (every step recorded before it no longer counts). `apply` and `certify` hold too, and a refusal never
   releases; but only `hold` names the project, and `storage-done` and `certify` refuse a restore whose project was
   not named (`restore_target_not_recorded`): run `hold` with `--project-ref` first, or the restore starts over.
2. `verify` — the whole ledger: one version per object, no delete marker, every MAC, every seal and the chain from the
   genesis (or the retention boundary), and every action's phases. Must print `RESULT: VERIFIED` and
   `keys missing from the keyring: none`.
3. `plan --restore-point <ISO> [--old] [--admin <id>]` — the replay, rolled back: counts per kind, and every reason to
   refuse.
4. When it says `REFUSED: held_actions N`: `held` lists them (action id, kind, day, why: an unconfirmed admin decision
   or an expired authorization). Decide each with the owner, then
   `resolve --action <id> --decision apply|skip --operator <your label>`. The decision is written to the ledger (the
   label as an HMAC) and to the restored database's audit table. Run `plan` again.
5. `apply --restore-point <ISO> [--old] [--admin <id>]` — the replay in one transaction (with the retention purges
   before and after, Shared Racks' included); it commits only when nothing is left to do and, with `--old`, when both
   sources agree. It records the step `ledger_apply` with its counts in the same transaction. Interrupted: nothing was
   applied, run it again. Run twice: the second run plans nothing (and records nothing new).
6. **Shared Racks' replay** (§7.6.1), while the old project can be read: dry run, then `--apply`. It records the step
   `sr_replay` with its counts. When it cannot run, say so explicitly:
   `skip --step sr_replay --reason old_project_unavailable|shared_racks_not_installed --restore-point <ISO>` (the
   second reason is checked against the database; the first is the owner's decision and needs
   `--approved-by <owner label>`, below).
7. **Storage** (§7 step 4c): `exclusions`, then the restore with `--only-rows-at-target` and `--exclude-list`, dry run
   then `--execute --fill-missing`, until VERIFIED.
8. `storage-done --report <restore-report.json> --exclude-list <file> --manifest <backup>/manifest.json --restore-point <ISO>`
   — checks the Storage step and records it (`storage_restore`, below). Without any Storage backup to restore:
   `skip --step storage_restore --reason no_storage_backup --restore-point <ISO> --approved-by <owner label>`.
9. `certify --restore-point <ISO> [--old]` — checks the order (below), plans again (must be nothing), records the
   ledger's commits as known, closes the pending notes and releases the hold: `RESULT: CERTIFIED`. Only now may the
   app serve this database.

**The order is enforced** (owner condition: certify never succeeds while a mandatory step is missing). Every step is
recorded in the restored database's audit table (`private.privacy_ledger_audit`: the step, the restore point, counts
only, and a digest of the stored files' rows), by the step itself, never by hand. `certify` refuses, exit 1 and still
held, unless, for the restore point it is given and since the hold that recorded it:

- `ledger_apply` is recorded (it cannot be skipped);
- `sr_replay` is recorded, or skipped with a reason code;
- `storage_restore` is recorded, or skipped with a reason code;
- in exactly that order (each recorded after the one before it); a replay that changes something after a later step
  was recorded makes the later step stale, and it is run again;
- the stored files' rows are still exactly those the Storage step saw (nothing restored or removed since).

The Storage tool has no database credentials and is not given any: `storage-done` checks its work from the database,
its report, the backup's manifest and the ledger instead. It refuses unless:

- the report is an executed, VERIFIED run (no problem, nothing failed or left planned) with `--only-rows-at-target` and
  an exclusion list, that restored no object without a row;
- it is a run of **this** backup into **this** restore's project: the report names the backup id of the manifest
  given, and as its target exactly the project ref `hold --project-ref` recorded (a real run into another project, a
  rehearsal of the same backup for example, is refused: `storage_report_other_target`; so is the backup's own
  project); and its time is after the step before it (a report from before Shared Racks' replay, an earlier run into
  this project, is refused as stale; one more than ten minutes ahead of the database's clock too);
- it is complete: every total the Storage tool writes is there, they count exactly its items, every item is an object
  of the manifest, and a backup with files to restore has items;
- the exclusion list given is exactly the one the ledger gives for this manifest **now** (`storage-done` computes it
  again: an empty, edited or older list is refused, and so is a report that left out another number of objects), and
  no item is on it;
- none of the listed files has a row in the restored database; every file the report filled or found identical still
  has its row (a Storage restore run before a replay fails this); and the stored files' rows are exactly those of the
  step before it (the restore created no row and removed none).

It records, besides the counts, the step's evidence: the backup id, the target project ref, the report's time and the
exclusion list's SHA-256 (never a person's id or a file name: the audit table accepts these four keys only). What it
cannot prove is that the report is the Storage tool's own and not a careful forgery: the report, the manifest and the
exclusion list stay in the restore's private folder until `certify`, and the operator keeps the Storage tool's console
output with the run log.

**A skip is an owner decision.** `old_project_unavailable` (Shared Racks' replay) and `no_storage_backup` (Storage)
cannot be checked by the tool, so `skip` takes them only with `--approved-by <owner label>`: the approval is recorded
with the skip as the active key's id and an HMAC of the label (as `resolve` stores an operator), never the label
itself. `certify` refuses a skip of those reasons recorded without it (`skip_not_approved:<step>`), and so does the
step after it. The run log carries the matching line: `skip <step> <reason>: approved by <owner label> on <date>,
because <why>`.

**The hold is the app's, not the database's.** The restored project's database is closed by the app's release gate
(503), not by Postgres: its API (PostgREST, Auth, Storage) answers whoever has its keys. Until `certify` the restored
project is not exposed: its keys stay with the operator, no app deployment, client or integration points at it, and
the switch (§7 step 5) waits for CERTIFIED.

**Refusals** (the database stays held; nothing was applied):

| Output                                                                                                                                                            | Means                                                                                                                    | What to do                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `missing_or_invalid_key`, `unknown_kid`, `keys missing from the keyring: <kid>`                                                                                   | No keyring, or not the one that wrote the ledger (a kid dropped)                                                         | Take the right keyring from escrow. Without it the ledger is unusable: only a restore with `--old` remains                            |
| `bad_mac`, `malformed_record`, `key_mismatch`, `bad_seal`, `seal_mismatch`, `seal_missing`, `seal_chain_broken`, `second_version`, `delete_marker`, `unknown_key` | The ledger was altered, truncated or written by something else                                                           | Stop. Treat as a security incident; do not release. Only the old database (with `--old`) and the owner's decision can go on           |
| `no_seal` (without `--old`)                                                                                                                                       | The ledger has no seal yet (the go-live day): nothing proves it whole                                                    | Use `--old`, or wait for the first seal (00:17 UTC next day)                                                                          |
| `restore_point_before_horizon` (without `--old`)                                                                                                                  | The backup is older than max(go-live, today − 42 days)                                                                   | Use a newer backup, or the old database with `--old`. Never release this one without either                                           |
| `acks_without_records N`                                                                                                                                          | The restored database shipped commits the ledger does not have                                                           | The ledger is incomplete or not this environment's: stop, as above                                                                    |
| `held_actions N`                                                                                                                                                  | Undecided actions                                                                                                        | Step 4                                                                                                                                |
| `unsupported_kind N`                                                                                                                                              | An action of a kind this code cannot replay (none today)                                                                 | A newer restore tool; until then only `--old`                                                                                         |
| `request_needs_admin N`                                                                                                                                           | The ledger holds decided Shared Racks privacy requests, and `--admin` is missing or not an account here                  | Add `--admin <your admin account id>`                                                                                                 |
| `requests_not_in_restored_database N`                                                                                                                             | A request decided after the restore point was also registered after it: the ledger holds no content to register it again | `--old` with Shared Racks' replay (§7.6.1), which registers and decides it. Without the old project: an owner decision (ADR-001 §3.1) |
| `restore_point_mismatch`                                                                                                                                          | The restore point differs from the one `hold` recorded                                                                   | Use the recorded one, or `hold --restore-point <new>` to start over                                                                   |
| `project_ref_mismatch` (hold)                                                                                                                                     | `--project-ref` is not the project `REPLAY_RESTORED_DB_URL` names                                                        | Correct the ref or the URL; nothing was recorded                                                                                      |
| `project_ref_not_checkable` (hold)                                                                                                                                | The database URL is a remote host that names no project, so `--project-ref` cannot be checked                            | Use the project's own connection string, or check the ref by hand and add `--unchecked-url` (recorded)                                |
| `restore_target_not_recorded` (storage-done, certify)                                                                                                             | No `hold --project-ref` named the restored project for this restore                                                      | `hold --restore-point <ISO> --project-ref <ref>`: the restore starts over from `apply`                                                |
| `skip_not_approved:<step>`                                                                                                                                        | A skip the tool cannot check was recorded without the owner's approval                                                   | The owner decides; `skip` again with `--approved-by`                                                                                  |
| `step_missing:<step>`, `step_out_of_order:<step>` (certify)                                                                                                       | A mandatory step was not recorded for this restore point, or ran before a step it must follow                            | Run the step (or `skip` it with its reason); a stale later step is run again                                                          |
| `storage_changed_since_step` (certify), `storage_*` (storage-done)                                                                                                | The stored files' rows changed after the Storage step, or the Storage run is not as required                             | Find out what changed; run the Storage step and `storage-done` again                                                                  |
| `ledger_unreadable`                                                                                                                                               | The bucket could not be listed or read                                                                                   | Check the read session (MFA, expiry) and the region; run again                                                                        |
| `deleted in the old database, not in the ledger`, `contradicted by the old database` (with `--old`)                                                               | The two sources disagree                                                                                                 | A ledger defect or a deletion that bypassed it: investigate before anything is released                                               |

**While running (Health › `privacy.ledger`, aggregates only):** `unreachable` or `not_configured` — every privacy
deletion is refused with "try again later" and nothing is deleted; people can register "delete my account as soon as
possible" (shown as `deletion_requests`), carried out by the relay once the ledger answers. `held` — this database is
held (a restore not yet certified). `sr_uncaptured` — Shared Racks' tables exist without the ledger's capture
trigger. Both migrations create it in either order (0066 ends with the trigger block, 0067 has it too), so this means
a trigger was dropped or a later migration recreated a table without it: its departures and decisions are not
recorded. Create it again with the block in `sprints/privacy-recovery-ledger/HANDOFF-SHARED-RACKS.md`; Health turns
healthy. `backlog_stale` — a deletion has waited more than 26 hours
for the relay (the daily cron did not run, or the ledger is down): the purge keeps it until the relay takes it.
`seal_stale` — no seal for more than two days (the daily cron did not run, or a day could not be sealed). `override`
(degraded) — the owner's override is active (below). `backlog` /
`in_doubt` — the relay is behind. `unledgered` — more than 10 deletions in 24 hours reached the ledger only through its
backstop (a path that bypassed the app, or a published review its tasting's own edit removed).

**The release gate while running.** Always 503 (maintenance): a hold, a seal that does not verify (also one under a
key the keyring lacks), and a commit in the ledger this database has no ack for. 503 too when the ledger cannot be read
(or is not configured) for more than **24 hours** since the gate last verified it open (the heartbeat in
`private.privacy_ledger_state.verified_open_at`), unless the owner's override is active. Open in degraded mode
(destructive actions refused with "try again later", everything else works): within those 24 hours, while the override
is active (`override`), and when the gate's service-role read fails while the publishable-key read of the hold
(`privacy_ledger_held()`) says not held (`db_unreadable`, logged, asked again after 30 seconds; held, or unanswered:
503). A restored database carries its restore point's heartbeat; a point-in-time restore can be minutes old, so
**only the hold** (step 1) keeps such a restore closed while the ledger is down; `hold` clears that heartbeat
(audited), and the first gate check after `certify` writes a fresh one. Residuals: ADR-001 §3.1.

**The override (a ledger outage longer than 24 hours).** The owner, in the Supabase SQL editor (no API role can run
it), with a reason code (`ledger_outage`, `switch_on` or `maintenance`; never free text):

```sql
select private.privacy_ledger_override(now() + interval '2 days', 'ledger_outage');  -- at most 7 days ahead
select private.privacy_ledger_override(null, 'ledger_outage');                       -- clears it
select * from private.privacy_ledger_audit order by at desc limit 5;                 -- every change, audited
```

It opens the app in degraded mode while the ledger cannot be read or is not configured. It never opens a held
database, a gap or a bad seal, and destructive actions stay refused. Health shows `override` (degraded) while it is
active. Clear it as soon as the ledger answers. The restore tool's `hold` ends an override a backup carried.

**Owner setup (once, before switching it on).** Nothing here may be done by an agent.

1. A **separate AWS account** (an AWS Organizations member account or a new one), used for nothing else; the root
   user with MFA and no access keys. The owner works as an **IAM user** with console access, MFA that includes a
   **virtual authenticator (TOTP)** and **no access keys**. Not IAM Identity Center: the read role's trust requires
   `aws:MultiFactorAuthPresent`, which an Identity Center role session does not carry; and a FIDO/passkey MFA cannot
   be given as `--token-code`, so the TOTP device is the one the read session uses. Every CLI step below runs in
   **AWS CloudShell** in that account (no local keys; CloudShell sets the region): the read session is
   `aws sts assume-role --role-arn <OwnerReadRoleArn> --role-session-name restore --serial-number <TOTP MFA ARN>
--token-code <code>`.
2. Deploy `infra/privacy-ledger/ledger.cfn.yaml` in **eu-north-1 (Stockholm)**, the chosen EU region (a region apart
   from the database's, eu-central-1), with the command at the top of the file: the Vercel team slug, the project
   name, the owner's IAM user ARN and a new bucket name. Then turn on **termination protection** on the stack:
   `aws cloudformation update-termination-protection --enable-termination-protection --stack-name
cellr-privacy-ledger`.
3. Run `infra/privacy-ledger/verify.sh` under the read role: every line PASS. It fails closed: a check whose AWS call
   is refused (a missing right) shows FAIL, never a PASS over nothing.
4. **Account guards, by hand in the console** (not in the template; nothing of them belongs in the repository):
   - **The AWS Paid plan.** An account on the Free plan is closed automatically after six months, which an active
     ledger cannot survive. Check the plan (Billing and Cost Management) and upgrade before switching the ledger on:
     the owner's decision, made before activation.
   - **An AWS Budget**: monthly cost, about $5, with alerts on the actual and on the forecast amount to the owner's
     address.
   - **Cost Anomaly Detection**: a monitor for the account's services, alerting the owner.
5. Make the keyring: `node -e "console.log('k1:' + require('crypto').randomBytes(32).toString('base64'))"`. Put it in
   the password manager **and** an `age`-encrypted file on the offline medium (§4.5), labelled with the date and kid.
   Never in Supabase, AWS, the repository, a chat or a ticket.
6. In Vercel, **Production only**, mark sensitive: `CELLR_PRIVACY_LEDGER_KEYS`, `CELLR_PRIVACY_LEDGER_BUCKET`,
   `CELLR_PRIVACY_LEDGER_REGION`, `CELLR_PRIVACY_LEDGER_ROLE_ARN` (the stack's outputs). Enable Vercel's OIDC token
   (team issuer mode). Never set the `_ENDPOINT` or `_TEST_*` names there: static keys are refused on Vercel.
7. Apply migration 0067 by `MIGRATIONS.md` §2. Then the go-live inventory (§6.4.1).
8. **Switch it on** (so a misconfiguration at switch-on cannot 503 Production; no new code):
   1. `verify` with the keyring from escrow against the new bucket: `RESULT: VERIFIED` (an empty ledger is sound).
   2. The override for 24 hours: `select private.privacy_ledger_override(now() + interval '24 hours', 'switch_on');`
   3. Set `CELLR_PRIVACY_LEDGER=on` in Production and redeploy.
   4. Confirm: Health › `privacy.ledger` is reachable (degraded `override` is expected); delete a test account's
      tasting and see its records (`verify`: one action, applied); the next day `verify` shows one sealed day (the
      genesis); `select verified_open_at from private.privacy_ledger_state` is recent (the heartbeat).
   5. Clear the override: `select private.privacy_ledger_override(null, 'switch_on');` Health turns healthy.

   When step 4 fails: the app stayed open through the override. Switch the flag off again, fix, start over at 1.
   **Before step 8**, the real-AWS checks of §7.6.2 (the write-once policy, Object Lock, the OIDC subject format);
   steps 8.4 and the next day's seal are its rows 8 and 9.

9. A restore drill into a throwaway project (§5 with this section; §7.6.2 row 10), then quarterly.

**Key rotation.** Put a new kid in front (`k2:…,k1:…`), escrow it the same way, redeploy. **Rule: keep the old kid in
Vercel and escrow for at least 43 days after the rotation** (its last records and seals have expired), then delete it
everywhere: that makes its expired records unreadable for good. A kid dropped earlier turns every seal under it into a
bad seal, and the release gate closes (it stays closed: `bad_seal` is never overridden). Before deploying a keyring
without a kid, run `verify` with exactly that keyring: it must print `keys missing from the keyring: none`. On
suspicion of a leak, rotate at once, keep the old kid for verification only, and note the date.

**Switching it off** (`CELLR_PRIVACY_LEDGER` unset) makes every privacy action run as before and opens the gate; the
records already written stay until they expire. A restore during that time is unsafe for the deletions made while it
was off. Rows the relay never took stay in the outbox while the ledger was in use in the last 43 days (they are
relayed, as backstops, if it is switched on again); after that the purge empties them after two days.

**The relay's daily window.** The relay runs after every guarded action and once a day (`vercel.json`, 00:17 UTC).
A deletion that bypassed the app (dashboard, a direct API call) waits for that run; a database lost in between,
restored without the old database, loses that one record. An action the person was told succeeded is never in that
window: its intent and authorization are in the ledger before it runs (ADR-001 §2.10, with the frequency analysis and
costs). It stays daily: an hourly schedule needs Vercel Pro, and the plan cannot be verified from code; the owner may
shorten it once the plan allows it (`apps/web/vercel.json`, then the `backlog_stale` threshold with it).

### 7.6.1 Shared Racks' replay from the old project

Run after the ledger's `apply` (§7.6 step 5) and before Storage (step 7), while the old project still exists. With
the ledger off (the Shared Racks pilot) it is the whole privacy replay: after §7 step 3 (database) and before step 4c
(Storage) and step 5 (switching the app). Before Storage matters: the replay deletes the rows of the stored files the
old project no longer has, while no byte of them is in the new project yet, and the Storage restore
(`--only-rows-at-target`) then restores the files of the rows that are left only.

1. **Dry run.** With the two connection strings in the environment (the database owner's connection of each
   project, taken from the projects' settings, never written down anywhere else; unset them afterwards):

   ```bash
   REPLAY_OLD_DB_URL=… REPLAY_RESTORED_DB_URL=… bash scripts/restore-privacy-replay.sh
   ```

   It reads the OLD project only, in one session and one `begin transaction … read only` (the server refuses any
   write in it; the script does not depend on connection options, which a pooler may drop), plans on the RESTORED
   project in a transaction that is rolled back, and prints **counts only**, never an id, a name or an address (what
   psql says passes through a mask: ids, addresses, connection strings, hosts, IP addresses, quoted names and values,
   and the DETAIL of an error are masked, so a connection error names no host or project). It needs no superuser: it
   runs as a hosted project's database owner (`postgres`, not a superuser there), and deletes the stored files' rows
   with `storage.allow_delete_query`, the setting Storage's own delete guard reads, for its transaction only.

   | Step   | What it replays in the restored project                                                                                                                                                                                                                                                                                                                          |
   | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | 0      | one run of the shared-rack retention FIRST: what is past its age goes, as the old project's hourly runs took it, before a replayed request could hold it again                                                                                                                                                                                                   |
   | 1a, 1b | accounts the old project no longer has: deleted again as the app deletes one (the household they were alone in, then the sign-in, whose foreign keys and triggers take the rest; their stored files are 4a)                                                                                                                                                      |
   | 2      | privacy requests that the old project took further (or registered after the restore point): registered, verified, extended, decided and closed again through the register's own functions, in the order received. What the register will not take again is left for the operator (below)                                                                         |
   | 3a     | a (rack, person) active in the restored project and not in the old one: removed again (`private.shared_rack_remove_person`, the rack no longer names them, as a departure)                                                                                                                                                                                       |
   | 3b     | a person who left and joined again after the restore point: removed (so the stay they left forgets them) and made a member again as the old project has them                                                                                                                                                                                                     |
   | 4a     | every stored file's row (`storage.objects`) the old project no longer has, by bucket and name: a photo, label picture or avatar deleted by the person, or a file of a deleted account. Deleted before §7 step 4c (Storage), which then does not bring the file back (`--only-rows-at-target`)                                                                    |
   | 4b     | every bottle photo row (`public.bottle_images`) the old project no longer has; a bottle that still shows one in the restored project shows none (only its `front_image_id` / `back_image_id` is cleared, nothing else of the bottle)                                                                                                                             |
   | 4c     | a photo that stays, or a profile, whose picture names a file the old project no longer has (a replaced label picture, a removed avatar): that picture is cleared, as the app clears it (`bottle_images.web_path` / `texture_path`, `profiles.avatar_path`)                                                                                                       |
   | 4d     | a photo contribution to the bottle library (`public.bottle_photo_submissions`) of a person who stays that the old project no longer has: the person withdrew it (their consent), the only way such a row goes while the account stays. Deleted again as the withdrawal deletes it: the points it earned, then the row (its photo rows with it; its files are 4a) |
   | 5      | one more run of the retention, which sweeps what the steps left due                                                                                                                                                                                                                                                                                              |

   Not replayed: every other change after the restore point (a bottle moved or deleted, a name changed, a photo
   uploaded). Those are **back as they were at the restore point**: a bottle deleted since is there again, an old
   display name is back. That is what a restore does, and the reason it is a decision (§7 step 1). Deleted files and
   photos are the exception above (4a–4c): they do not come back.

2. **Look at the plan.** A plan with more than 25 accounts, more than 250 departures, more than 2,500 stored files
   or more than 1,000 photo rows is larger than the days between a backup and an incident should give, and usually
   means the incident itself removed them (a mass deletion, a broken job): find out first. `--apply` refuses such a plan unless `--allow-large-plan` is given as well.
3. **Apply**: the same command with `--apply`. It plans and applies in ONE transaction, then plans again: anything
   left (but the requests below) means `REFUSED`, the whole transaction is rolled back and the script exits 1. A
   second dry run afterwards must show zeros. It sets `cellr.privacy_replay` for its transaction, as the ledger's
   replay does, so the ledger's capture triggers ignore what it does: a recovery never writes new privacy records
   (owner condition). Where the restored database is held for the ledger (§7.6 step 1), it records the step
   `sr_replay` with its counts in the same transaction (only when it changed something, or when none is recorded
   yet: a second run that finds nothing does not make the Storage step stale).
4. **What is left by hand.** The script prints how many requests the register refused to take further: for example an
   extension the old project recorded in time whose date has passed by now (the register answers `too_late`; the
   deadline stays the receipt's, and the hold lapses with it), or a decision whose identity check is missing. Handle
   those in System › Privacy from the request correspondence (kept outside the database and outside the repository),
   never from memory.
5. **Tell the people whose departure could not be replayed** (the old project could not be read, or the replay left
   them): that it was undone by the restore and what they can do (leave again).
6. Note in the incident notes the counts the script printed and what was done by hand, without names or ids in the
   repository.

Tested by `scripts/db-restore-privacy-replay.sh` (`pnpm db:test:restore-replay`, CI step "Privacy replay after a
restore") on two throwaway databases of one throwaway cluster: a dump is the restore point; after it the old database
deletes an account, sees one member leave, one removed, one leave and come back, an erasure granted and closed, an
access request registered and one extended whose date then passes, a bottle photo deleted (with its label picture),
an avatar removed, a label picture replaced and a photo contribution withdrawn; the dump is restored into the second database. The test proves the
restore brings that back, that the dry run prints the nine counts and no id, address or name and changes nothing,
and that after `--apply` every line, membership, invitation, account, household, stored file's row, photo and photo
contribution the restored database has is in the old one and says no more there (so `--only-rows-at-target` brings back no deleted
file), no picture names a file that is gone, the bottle stays without its deleted photo, nothing past its age is
left (lines past 36 months, memberships past 12), the person who came back is a member again, the late extension is
left for the operator and not forced, a second dry run finds nothing else to do, and a connection error to a fake
host prints no host, project or password. The same test runs **on the real Supabase stack as `postgres`**
(`REPLAY_TEST_MODE=supabase`, CI job _Database · real Supabase stack_): not a superuser there, as on a hosted
project, and against Storage's own delete guard. The stack's database is then the restored project and a second
database on the same server holds what the old project would. The Storage side (`--only-rows-at-target`) is tested
in `scripts/storage-backup/test/verify-restore.test.ts`.

**Residual risks of the replay** (owner of each: the project owner, who runs the recovery):

- **With the ledger off, the order and the option are procedure.** Nothing then stops a Storage restore that runs
  before the replay, or without `--only-rows-at-target`: deleted files come back (for a file the replay later deletes
  the row of, the bytes stay in Storage without a row, invisible to the app but present). If that happened: run the
  replay, then list the objects that have no row (the restore report's "objects at the target that are not in this
  backup" and a Storage listing against `storage.objects`) and delete them through the Storage API. With the ledger
  on, `certify` refuses such an order (§7.6, "The order is enforced").
- **Pictures in other tables are not cleared.** A published bottle picture (`wine_bottle_art`) or a catalog label
  that was deleted after the restore point keeps its row, which then names a file that does not come back: no data
  returns, the app shows no picture there. These are catalog records an admin handles, not something a person deleted
  to be forgotten; the account deletion of 1a takes a deleted person's own ones with it. (A photo contribution the
  person withdrew is not among them: step 4d deletes its row again, and the ledger's replay does the same for kind
  `submission`.)
- **What the incident itself deleted** looks like what people deleted. The large-plan guard (step 2) is the only
  check; the operator decides.

**When the old project cannot be read at all**, the ledger's replay (§7.6 step 5) does the Shared Racks part on its
own: a stay that ended (`rack_stay`: removed again with `private.shared_rack_remove_person`, as step 3a here) and
an executed decision (`request`, a grant: taken through `private.shared_rack_request_verify` and `_decide`, as
step 2 here). Expired, refused and still-open requests are never in the ledger and never replayed as executed. Without
the old project three things differ, each in the protective direction or bounded: a person who left and joined again
stays out (the new stay was after the restore point; they can join again; with `--old` the ledger's replay makes them
a member again as step 3b here does, so the order of the two replays does not change the end state); an admin's closing of a granted request is
not replayed (an access or portability hold then ends at its own bound, at most 30 days after the decision, when the
retention closes it; an objection or restriction stays in force); and a request both registered and decided after the
restore point cannot be registered again from the ledger, so the replay refuses (`requests_not_in_restored_database`)
and the owner decides (ADR-001 §3.1). Skip this replay explicitly then: `skip --step sr_replay --reason
old_project_unavailable --approved-by <owner label>`.

### 7.6.2 Real-AWS validation (owner-run, before switching the ledger on)

The code is tested against MinIO with Object Lock. The separate account exists (eu-north-1, since 2026-12-10); nothing below has been run yet.
Run it once after the owner setup (steps 1–7 above), in AWS CloudShell (it sets the region), again after any change to the stack, and keep the outputs
(PASS/FAIL lines and HTTP error codes only, never an ARN, account id or key) in the run log. Every step must give
exactly the expected output; anything else is NO-GO: the flag stays off. The test objects go under `drill/`, outside
the ledger's `v1/` prefix, so the restore tool never sees them; they are locked for 42 days and cost nothing to keep.

| #   | Who and what                                                                                                                                                                                              | Command                                                                                                                               | Expected output                                                                                                                                                                                      |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Owner, under the read role (MFA session, §7.6 "You need"): the stack's configuration                                                                                                                      | `CELLR_PRIVACY_LEDGER_BUCKET=<bucket> bash infra/privacy-ledger/verify.sh`                                                            | Eleven `PASS  …` lines, no `FAIL`, last line `RESULT: VERIFIED`, exit 0                                                                                                                              |
| 2   | Owner's admin principal in the ledger account (not the read role: only the bucket policy may refuse it here): a put **without** `If-None-Match`                                                           | `aws s3api put-object --bucket <bucket> --key drill/no-if-none-match --body /dev/null`                                                | `An error occurred (AccessDenied) when calling the PutObject operation`, exit 254. Success here means the write-once policy is missing: NO-GO, and delete nothing (it is locked); fix the stack      |
| 3   | The same principal: a put **with** `If-None-Match`, twice                                                                                                                                                 | `aws s3api put-object --bucket <bucket> --key drill/once --body /dev/null --if-none-match '*'`, then the same again                   | First: a JSON answer with `ETag`, `VersionId` and `ServerSideEncryption: "AES256"`. Second: `An error occurred (PreconditionFailed) … At least one of the pre-conditions you specified did not hold` |
| 4   | The same principal: Object Lock on that object                                                                                                                                                            | `aws s3api get-object-retention --bucket <bucket> --key drill/once`                                                                   | `"Mode": "COMPLIANCE"` and a `RetainUntilDate` 42 days after step 3 (to the day)                                                                                                                     |
| 5   | The same principal: try to delete that version                                                                                                                                                            | `aws s3api delete-object --bucket <bucket> --key drill/once --version-id <VersionId from step 3>`                                     | `An error occurred (AccessDenied) when calling the DeleteObject operation`. The object is still listed by `aws s3api list-object-versions --bucket <bucket> --prefix drill/once`                     |
| 6   | Anyone, from a laptop with no AWS session: the write role refuses everything but Vercel's Production OIDC                                                                                                 | `aws sts assume-role-with-web-identity --role-arn <write role ARN> --role-session-name drill --web-identity-token not-a-token`        | `An error occurred (InvalidIdentityToken)` (or `AccessDenied`): never credentials                                                                                                                    |
| 7   | Owner: a **Preview** deployment with the ledger variables set for Preview only and the flag on there, for this test (remove them afterwards)                                                              | In the preview, signed in as a test account, delete one of its tastings                                                               | "Try again later" and the tasting is still there: the write role refuses a preview's OIDC token, so a preview can never write the ledger. Then remove the Preview variables                          |
| 8   | Owner: the OIDC write from **Production**, by the switch-on of §7.6 owner setup step 8 (override first, so a failure cannot 503 Production), deleting one test account's tasting                          | `pnpm privacy-ledger verify` under the read role the same day                                                                         | `RESULT: VERIFIED`; `actions: apply 1` (or more if real people acted); `keys missing from the keyring: none`. Health › `privacy.ledger` shows `override` (degraded), not `unreachable`               |
| 9   | Owner: the seal, the day after step 8 (the cron at 00:17 UTC)                                                                                                                                             | `pnpm privacy-ledger verify`                                                                                                          | `RESULT: VERIFIED` with `1 seals` (the genesis); `select verified_open_at from private.privacy_ledger_state` is within the hour; then clear the override (owner setup step 8.5)                      |
| 10  | Owner: a restore drill into a throwaway project or local stack (§5, §6.6), from a backup taken after step 8, with the old project as a second source **and** once without it, the full order of §7 step 4 | §7.6 steps 1–9 with `--old`, then again on a fresh copy without `--old` (Shared Racks' replay skipped with `old_project_unavailable`) | Both: `RESULT: APPLIED`, then `RESULT: VERIFIED` from Storage, then `RESULT: CERTIFIED`; the drill's deleted tasting is gone, its photo is not restored. Delete the throwaway project afterwards     |

When step 2 or 3 fails, the bucket is not write-once: never switch the ledger on with it; correct the stack (or deploy a
new bucket name) and run all steps again. Step 7 needs a Preview deployment with variables only the owner sets;
skip it when the project has no previews, and say so in the run log.

## 8. Tests

| What                                                                                                                                                                                                                                                                                                                                       | Command                                                            | Where it runs                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 79 unit and integration tests against an in-process mock of the Storage API                                                                                                                                                                                                                                                                | `pnpm --filter @cellr/storage-backup test`                         | `pnpm test`, CI on every pull request                                                                                                       |
| Storage round trip against two real local Supabase stacks: backup → verify (+ database count, live drift) → restore → independent read-back → conflict (exit 1, content kept) → conflict with the report name taken → `--overwrite` (content replaced) → row without a file → refusals → encrypted archive (19 checks)                     | `pnpm --filter @cellr/storage-backup real-stack`                   | CI job _Backup & recovery_, on every pull request                                                                                           |
| Database logical dump → restore into an empty stack → fingerprint, row-count and migration-history equivalence → Storage files on top (7 checks)                                                                                                                                                                                           | `bash scripts/db-backup/rehearse-restore.sh`                       | Same CI job                                                                                                                                 |
| Shared Racks' replay after a restore (§7.6.1): an older dump restored, the replay's dry run (counts only) and `--apply`; nothing deleted after the restore point comes back (files and photos included), nothing past its age is left, a late extension is left for the operator, errors are masked; again as `postgres` on the real stack | `bash scripts/db-restore-privacy-replay.sh`                        | CI job _Database · migrations + permission suite_, on every pull request; `REPLAY_TEST_MODE=supabase`: job _Database · real Supabase stack_ |
| Privacy Recovery Ledger end to end: the app's write path and relay against MinIO with Object Lock, then restore replays with and without the old database, kept data, repeated and interrupted runs, the release gate, the exclusion list and every refusal (22 scenarios)                                                                 | `pnpm db:test:privacy-ledger`                                      | CI job _Privacy ledger · restore replay_, on every pull request                                                                             |
| The same Playwright specs with the ledger **on**, writing to MinIO with Object Lock; afterwards `verify` on what the app wrote                                                                                                                                                                                                             | `bash scripts/e2e-privacy-ledger.sh [spec …]` (after `pnpm build`) | By hand                                                                                                                                     |

All with synthetic data only. The mock's behaviour (errors as HTTP 400 with the status in the body, `id: null`
folders, MD5 ETags, `x-upsert`, the 500 for a row without a file) was taken from the real Storage server, not from
assumptions. Details, and what is **not** validated:
[`TEST-REPORT.md`](sprints/backup-recovery/TEST-REPORT.md).

## 9. Production run: checklist and GO / NO-GO

Nothing in this list has been executed against production by the coding agent. Every step is the owner's, on the
owner's machine. **State on 2026-11-18:** not run yet; the owner plans the first run for Saturday 21 November 2026.

**GO only when every line holds:**

| #   | Condition                                                                                                        | How to check                                  |
| --- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| G1  | The owner approved this run and its destination (folder, disk)                                                   | Written down, with date                       |
| G2  | The destination is outside the repository, not cloud-synced, on an encrypted disk, with 3× the Storage size free | Look; the tool refuses Git and synced folders |
| G3  | `pnpm --filter @cellr/storage-backup test` passes on this machine at this commit                                 | Exit 0                                        |
| G4  | A dedicated secret key `cellr-backup-<date>` exists and is not stored anywhere but the password manager          | Supabase → API Keys                           |
| G5  | A recent Supabase database backup exists (< 24 h) and its time is noted                                          | §6.1                                          |
| G6  | A quiet moment: no tester expected to upload in the next 15 minutes                                              | Admin → product activity                      |
| G7  | `inventory` runs, exits 0 and shows 7 buckets and an object count close to the baseline in §1                    | Read-only                                     |
| G8  | The SQL count (§4.4) has been exported as CSV                                                                    | File exists                                   |

**NO-GO** (stop, do not start or do not count the run) when: any G line fails; `inventory` shows 0 buckets or far fewer
objects than the database count; the key was ever pasted into a chat, ticket or file in the repository (revoke and
create a new one); the disk is a OneDrive/Dropbox/Google Drive folder; Supabase reports an incident.

**Run:**

1. `backup` (§4.2). Must end `RESULT: VERIFIED`, exit 0.
2. `verify <folder> --db-inventory <csv> --remote ...`. Must be VERIFIED, every bucket matching the database count,
   and _still identical_.
3. `archive <folder> --recipient age1... --check-identity <identity>`. Must say _decryption checked_. Then move the
   identity file off the disk.
4. Copy the `.tar.age` and its `.sha256` to the second medium; check the hash there.
5. **Revoke the secret key.**
6. Record in the run log: backup id, `SUMMARY.md` counts, database backup time (G5), archive SHA-256, where the copies
   are. `SUMMARY.md` has no personal data and may be pasted into the log.

**Success** = steps 1–5 green. A FAILED run is not a backup: fix the cause and run again.

**Restore verification against a hosted project** (recommended once, before relying on the backups): needs a test
project (free tier or a paid branch: owner decision), then §5 with `--execute`, and the report must say VERIFIED. Until
then restore is verified on local stacks only.

## 10. Not in this sprint (decisions for the owner)

- **Scheduling.** Backups are run by hand. A scheduled job needs a machine that holds the key and a place for the
  output; both are security decisions.
- **Off-site cloud copies** of the encrypted archive.
- **PITR** (§6.2) when losing up to a day of data is no longer acceptable.
- **A least-privilege key.** Supabase has no read-only Storage key; a custom role with only `select` policies on
  `storage.objects` would need RLS changes in production.
- **A logical dump of production** (§6.4) and its restore test with production data (§6.6): documented and rehearsed
  on synthetic data, not run on production.
