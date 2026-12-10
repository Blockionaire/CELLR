# ADR-001: Privacy Recovery Ledger

Status: **accepted by the owner (decisions 1–10 below), implemented behind `CELLR_PRIVACY_LEDGER`, not live.** Written
2026-12-10. Migration `20261217000067_privacy_recovery_ledger.sql`. Operations: `docs/BACKUP-RECOVERY.md` §6.4,
§7 and §7.6. Shared Racks follow-up: [`HANDOFF-SHARED-RACKS.md`](HANDOFF-SHARED-RACKS.md).

## 1. Context

A database restore brings back everything the backup holds. A person who deleted their account, left a household,
removed a photo, a tasting note, a review or a friend after the backup's moment would get that data back: the restore
would undo an erasure (GDPR Art. 17) without anyone noticing. Until now the only cure was a diff against the old
database (Shared Racks' `restore-privacy-replay.sh`), which needs the old database to still exist. In a real disaster
it often does not.

The ledger records, outside the database and outside Supabase, **that** a privacy action happened (never **what** it
removed), so a restore can do it again, with or without the old database, and refuses to release the environment when
it cannot be sure.

## 2. Decision

### 2.1 What is recorded

One action per privacy deletion (`packages/domain/src/privacy-ledger.ts`, `PRL_FIELDS`):

| Kind                   | Path                                                                   | Subject: HMAC of                  |
| ---------------------- | ---------------------------------------------------------------------- | --------------------------------- |
| `account`              | account deletion (also a registered one, origin `deferred`)            | user id                           |
| `household`            | household deleted by its owner, or with the account of its last member | household id                      |
| `household_stay`       | leaving a household, being removed                                     | household id, user id, joined_at  |
| `file`                 | photo, texture, avatar replaced or removed; contribution withdrawn     | bucket, object name               |
| `tasting`              | tasting deleted (also with its bottle)                                 | tasting id                        |
| `review`               | review removed by its author or a moderator (outcome)                  | review id                         |
| `friendship`           | friend removed, request declined                                       | friendship id                     |
| `push`                 | push unsubscribe                                                       | subscription id                   |
| `conversation`         | Sommelier conversation cleared                                         | conversation id                   |
| `submission`           | bottle photo contribution withdrawn                                    | submission id                     |
| `rack_stay`, `request` | Shared Racks (0066): reserved, the follow-up                           | rack, user, joined_at; request id |

Time-based retention (pg_cron purges) is not recorded: the replay runs every purge once on the restored database, and
because restored rows keep their timestamps one run deletes everything the lost runs deleted.

A record is a small JSON object, MAC'd, under `v1/<day>/<action id>.<phase>`; the key never holds the subject. It
holds `v`, `kid`, the random action id, `day` (UTC date), `phase` and, per phase: `kind`, `subject`, `origin`,
`outcome` (intent); `auth`, `exp` (authorization); `reason` (cancellation, failure). **Never** a name, e-mail address,
path, content, IP address or the actor.

### 2.2 Phases (owner decision 3)

`intent` and `authorization` are written **before** anything is deleted. `commit` is written by the relay when the
database shows the deletion happened; `failure` when it never came (15 minutes); `cancellation` when the app knows
nothing ran (the action was refused before deleting: not theirs, not found, invalid; should something have been
deleted all the same, the relay records it as its own backstop action). Opening a dialog writes nothing: the authorization is the confirmed request itself (`user`,
`user_confirmed`, `admin`). The classifier (`classifyActions`): a commit wins; a cancellation or failure without a
commit is skipped; an intent without authorization is skipped; an unconfirmed action authorized by the person and not
expired is applied (`apply_unconfirmed`); an unconfirmed admin decision or an expired authorization is held for an
operator; contradictions (two outcomes, a commit and a cancellation…) make the ledger invalid.

### 2.3 Storage (owner decision 1)

An S3 bucket in a separate AWS account, EU region: versioning, Object Lock in compliance mode with 42 days' default
retention, a lifecycle that expires each object a day after its lock ends, SSE-S3 (not KMS: the seals hash the MD5
ETags). The app only writes: `PutObject` with `If-None-Match: *` (the bucket policy refuses a put without it) and
`ListBucket`, plus reading seals. It authenticates with its **Vercel OIDC token** (STS `AssumeRoleWithWebIdentity`,
trust limited to the project's Production environment). No static AWS key exists in Vercel; the code refuses static
keys on any Vercel deployment. The owner's read role needs MFA and is used only by the restore tool. Template and
read-only check: `infra/privacy-ledger/`.

### 2.4 Keys (owner decision 2)

`CELLR_PRIVACY_LEDGER_KEYS` = `kid:base64(32 bytes)[,kid:…]` in Vercel (Production only, sensitive); the first is
active. HKDF-SHA256 derives a subject key and a MAC key per kid. The key is never in Supabase, AWS or the repository.
The owner keeps an offline escrow copy (§7.6 of BACKUP-RECOVERY). Rotation: a new kid in front; the old one stays in
the keyring until its last record has expired (42 days), then it is removed everywhere, which crypto-shreds those
records. HMACs are pseudonymous personal data (GDPR Art. 4(5)): with the key, a known id can be tested.

### 2.5 Write path and relay

`guarded(specs, run)` (server/privacy-ledger/ledger.ts): intent and authorization PUT, then a pending note in the
database, then the action. When the ledger cannot be written: `TRY_LATER` ("nothing was deleted"), and nothing runs
(owner decision 4). Database triggers on every in-scope table write an outbox row in the same transaction as the
deletion (cascades included, pg_cron and the replay excluded). The relay (`relay.ts`, after each action and daily on
the Vercel cron) matches outbox rows to pending intents (origin `app`), to an account or household in deletion
(`scope`), to young system files (`system`), or writes its own intent and commit (`backstop`: a path that bypassed the
app; counted on Health). It records an ack in the database **before** writing the commit, so a commit always implies
an ack. Each finished day is sealed (`v1/seal/<day>`: counts, a hash over keys and ETags, the previous seal's digest,
a MAC); the first seal is the genesis (the go-live day).

### 2.6 Ledger unreachable (owner decision 4)

Destructive actions fail closed with "try again later"; reading, exporting and every non-destructive right keep
working. For a long outage the account-deletion sheet offers one non-destructive alternative: **"delete my account as
soon as possible"** (`privacy_ledger_request_deletion`, the person's own). It blocks cheap processing (no drink
reminders, no friend notices) and is executed by the relay once the ledger answers, with the same plan and steps as a
normal deletion. Health shows only the aggregates (waiting, blocked). No other product feature.

### 2.7 Restore (owner decisions 5 and 6)

The restore tool (`scripts/privacy-ledger`, BACKUP-RECOVERY §7.6) holds the restored database (the app answers 503 on
every page and API, health excepted), verifies the whole ledger, plans, applies in one transaction and certifies. It
applies committed actions and unconfirmed ones the person authorized (not cancelled, failed or expired); never
cancelled, failed, expired or unauthorized ones. An unconfirmed admin decision or an expired authorization is held
until an operator resolves it with `resolve` (owner role, written to the ledger as an HMAC'd, aggregate-safe audit
entry). It refuses (exit 1, environment stays held) on: a missing or wrong key; a broken seal chain; an altered,
truncated or forged record or a second version or delete marker; a restore point not after the horizon
(max(go-live, today − 42 days)) without the old database; acks in the restored database without their record; an
unreadable ledger; an unresolved held action; a kind it cannot replay; and, with the old database, any disagreement
between the two sources. The release gate in the app closes on its own too: when the ledger holds commits the database
has no ack for (a restored database nobody held).

### 2.8 Status and switch (owner decision 9)

Health probe `privacy.ledger` (aggregates only) and the pg_cron job `privacy-ledger-purge` in `EXPECTED_CRON_JOBS`.
No admin page; the CLI is the operator's tool. With `CELLR_PRIVACY_LEDGER` off, nothing is written, nothing is
refused and the gate does not query the database.

## 3. Consequences

- A privacy deletion now depends on a second provider being reachable. That is deliberate (fail closed).
- A restore without the old database is safe only for a restore point after the horizon; older backups are unsafe
  and must be destroyed or labelled (BACKUP-RECOVERY §6.4).
- Paths that bypass the app (direct PostgREST deletes allowed by RLS, Storage API) are ledgered by the relay alone; a
  database lost within that relay window (after the deletion, before the next relay) loses that record. Health shows
  `unledgered` above a tolerance of 10 per 24 hours (a replaced review, a moved conversation are expected).
- An authorization is written after the app resolved what the person may delete (their own rows, read as them), but
  an action that then fails with an unexpected error stays unconfirmed until the relay's 15-minute timeout writes its
  failure. A disaster inside that window, restored without the old database, applies it if its subject still exists.
  With the old database (`--old`) such an action is applied only when the old database shows it happened.
- An extra AWS account to keep: its setup, verification and the escrowed key are owner tasks.

## 4. Costs

**One-off.** Built in one agent session (about two working days of agent time, including tests and documentation);
review by a person: about 1–2 days. **Owner setup:** AWS account, CloudFormation stack and `verify.sh`, about 2 hours;
keys, escrow and Vercel variables, about 1 hour; go-live inventory of dumps and archives (§6.4), about 1 hour; one
hosted restore drill, about 3 hours; then a quarterly drill of about 2 hours.

**Monthly** (all prices **to verify**, S3 eu-central-1 list prices: PUT/LIST about $0.0054 per 1,000, storage about
$0.0245 per GB-month, STS free; transfer within the free allowance). Assumptions: 5 privacy actions per user per month
(high), 3 PUTs and about 3 LISTs per action, release-gate checks about 6 LISTs per server instance every 10 minutes.

| Users   | Requests / month  | Storage (42 days) | Estimate / month (to verify) |
| ------- | ----------------- | ----------------- | ---------------------------- |
| 100     | about 30,000      | < 1 MB            | about $0.20                  |
| 1,000   | about 60,000      | about 5 MB        | about $0.35                  |
| 10,000  | about 350,000     | about 70 MB       | about $2                     |
| 100,000 | about 3.1 million | about 0.7 GB      | about $17                    |

Vercel: one daily cron call and a few extra seconds of function time after privacy actions (`after()`); Supabase:
a few small private tables. Both negligible at these sizes.

## 5. Legal points still to validate (owner, with counsel)

1. AWS as a new processor: DPA, EU region, and the transfer question for a US-owned provider (pseudonymous data only).
2. The ledger is pseudonymous personal data (Art. 4(5)): an entry in the record of processing (Art. 30), the lawful
   basis (accountability for erasure, Art. 5(2), 6(1)(c)/(f)) and a DPIA screening.
3. The privacy notice: mention the ledger, its 42 days and the backup period.
4. Is a self-service deletion a request under Art. 17? The design treats it as one.
5. Access requests: the ledger cannot be searched by person without the key (Art. 11); say so.
6. Who may hold the escrowed key and the read role (two people, or one with a sealed backup).
7. Scope edges left out: visibility changes, a restored old PIN hash, manual app-wide requests (the Shared Racks
   follow-up adds `request`).

## 6. Not done here

The Shared Racks hooks and replay (`rack_stay`, `request`): [`HANDOFF-SHARED-RACKS.md`](HANDOFF-SHARED-RACKS.md). A
hosted restore drill against real AWS, Vercel OIDC and a hosted Supabase project: none of these could be reached from
here and they are unverified until the owner's drill.
