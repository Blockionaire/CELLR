# ADR-001: Privacy Recovery Ledger

Status: **accepted by the owner (decisions 1–10 below), implemented behind `CELLR_PRIVACY_LEDGER`, not live.** Written
2026-12-10; revised the same day after the independent reviews (run 14: §2.5, §2.6, §2.7, §2.9, §3; run 15: §2.1,
§2.7, §2.9, §3, §3.1; run 16: §2.7, §3.1). Migration `20261217000067_privacy_recovery_ledger.sql`. Operations: `docs/BACKUP-RECOVERY.md` §6.4,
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

| Kind             | Path                                                                                                    | Subject: HMAC of                 |
| ---------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `account`        | account deletion (also a registered one, origin `deferred`)                                             | user id                          |
| `household`      | household deleted by its owner, with its last member's account, or when its last member leaves          | household id                     |
| `household_stay` | leaving a household, being removed                                                                      | household id, user id, joined_at |
| `file`           | photo, texture, avatar replaced or removed; contribution withdrawn                                      | bucket, object name              |
| `tasting`        | tasting deleted (also with its bottle)                                                                  | tasting id                       |
| `review`         | review removed by its author or a moderator (outcome)                                                   | review id                        |
| `friendship`     | friend removed, request declined                                                                        | friendship id                    |
| `push`           | push unsubscribe                                                                                        | subscription id                  |
| `conversation`   | Sommelier conversation cleared                                                                          | conversation id                  |
| `submission`     | bottle photo contribution withdrawn                                                                     | submission id                    |
| `rack_stay`      | Shared Racks (0066): a stay ended (left, or removed)                                                    | rack, user, joined_at            |
| `request`        | Shared Racks (0066): a privacy request granted (an executed decision; never refused, closed or expired) | request id                       |
| `consent_off`    | catalogue consent withdrawn (`catalog_contribute` became false: the person's signals forgotten)         | user id                          |
| `consent_on`     | that withdrawal undone (false became yes, or no choice)                                                 | user id                          |

The two consent kinds are not deletions: an executed privacy decision (the signals forgotten on withdrawal) must not
be undone by a restore, and a later change of mind must not be overruled by an older withdrawal. A trigger on
`profiles` records both transitions (origin `system`: the person's own setting, not a bypass); an unrelayed change is
replaced by a newer one, so one relay pass ships one choice per person. The replay takes each person's **latest**
recorded choice (newest day; two on the same day cannot be ordered, so the withdrawal wins, the privacy-safe side) and,
when it is a withdrawal, sets `catalog_contribute = false` on the restored profile, so the existing triggers forget
the signals exactly as the click did. A later "yes" is left as the restored database has it. With the old database, a
withdrawal the old database shows undone since is not applied, and a withdrawal it shows that the ledger lacks refuses
the restore. No guard in the app: the click deletes nothing irreversible the ledger must authorize first.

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
commit is skipped; an intent without authorization is skipped; an action without an intent and without a commit (an
"orphan": its intent put failed, and what landed is the cancellation written for it) is skipped; an unconfirmed action
authorized by the person and not expired is applied (`apply_unconfirmed`); an unconfirmed admin decision or an expired
authorization is held for an operator; contradictions (two different intents or authorizations) and a commit without
its intent make the ledger invalid. Expiry is judged **as of the day of the restore**, never as of the ledger's newest
day: an action an outage left unconfirmed for days is held, not applied.

### 2.3 Storage (owner decision 1)

An S3 bucket in a separate AWS account, EU region (eu-north-1, Stockholm): versioning, Object Lock in compliance mode with 42 days' default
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

`guarded(specs, run)` (server/privacy-ledger/ledger.ts), in this order: every intent PUT, every pending note in the
database, and only then every authorization PUT; then the action. So an authorization is never in the ledger for an
action the database does not know. When any step fails: `TRY_LATER` ("nothing was deleted"), nothing runs (owner
decision 4), and a cancellation (reason `error`) is written, best effort, for every action of the request; its pending
note is closed only once the cancellation is in the ledger (otherwise the relay's 15-minute failure closes it). An app
deployed with the flag on before migration 0067 behaves the same: the pending note fails, no authorization is written.
Before an action that names a client-supplied id (a review, a declined friend request, a contribution, a tasting), the
app resolves that id **as the person** (row-level security, or `privacy_ledger_my_review`): an id that is not theirs
gets no ledger record at all, and the deletion then refuses on its own. Database triggers on every in-scope table write an outbox row in the same transaction as the
deletion (cascades included, pg_cron and the replay excluded). The relay (`relay.ts`, after each action and daily on
the Vercel cron) matches outbox rows to pending intents (origin `app`), to an account or household in deletion
(`scope`), to young system files (`system`), or writes its own intent and commit (`backstop`: a path that bypassed the
app; counted on Health). It records an ack in the database **before** writing the commit, so a commit always implies
an ack. Each finished day is sealed (`v1/seal/<day>`: counts, a hash over keys and ETags, the previous seal's digest,
a MAC); the first seal is the genesis (the go-live day). An own action's intent is sent before its commit, and a commit
whose intent could not be sent waits for the next pass. The relay runs after every guarded action and once a day on
the Vercel cron (`vercel.json`, 00:17 UTC): a deletion that bypassed the app waits for that daily run (§3).

The outbox purge (pg_cron, hourly, as the owner; no API role may execute it) empties relayed rows after two days and
**never** a row the relay has not taken while the ledger is in use (a gate heartbeat or an ack within 43 days); Health
fails (`backlog_stale`) once such a row is 26 hours old. While the ledger is not in use (off, never switched on), the
unrelayed rows go after two days too, so the ids of what people deleted are not kept for nothing.

### 2.6 Ledger unreachable (owner decision 4)

Destructive actions fail closed with "try again later"; reading, exporting and every non-destructive right keep
working. For a long outage the account-deletion sheet offers one non-destructive alternative: **"delete my account as
soon as possible"** (`privacy_ledger_request_deletion`, the person's own). It blocks cheap processing (no drink
reminders, no friend notices) and is executed by the relay once the ledger answers, with the same plan and steps as a
normal deletion. Health shows only the aggregates (waiting, blocked). No other product feature.

The registration is confirmed by the person's own e-mail address, typed and **checked by the database** against their
account (`privacy_ledger_request_deletion(p_email)`), so a direct API call cannot skip it. Registering again changes
nothing (a `blocked` registration stays blocked). The person can withdraw it until it runs
(`privacy_ledger_withdraw_deletion`, `DELETE /api/v1/me/deletion-request`, a button in the same sheet). **The
registration lives only in the primary database until it is carried out**: it is not in the ledger, so a restore from
a backup made before it loses it, and the person has to ask again. A withdrawal racing the relay's run of it cannot
stop a deletion already started.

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
between the two sources. Shared Racks' `request` grants need the operator's admin account (`--admin`, the register names who
decides) and refuse a request the restored database never had (`requests_not_in_restored_database`). `certify` also
refuses unless the restore's mandatory steps are recorded for its restore point, in order: the ledger's apply,
Shared Racks' replay (or its explicit skip with a reason code), and the Storage restore checked by `storage-done` (or
its skip); a recovery never writes privacy records of its own (both replays set `cellr.privacy_replay`). The release gate in the app (`gate.ts`) closes on its own too, for a restored database nobody
held: when the ledger holds commits the database has no ack for (every sealed day within the retention, and **every**
unsealed day that has records, not only the newest), when a seal within the retention does not verify, and when the
ledger cannot be read (or is not configured) unless the database holds a recent **heartbeat**: the moment a gate check
last verified it open against the ledger (`verified_open_at`, written at most hourly, never on a held database). The
window is 24 hours: long enough to ride out an object-storage incident of ordinary length without taking the app down.
It does **not** cover every restore: a restore point can be minutes old (point-in-time recovery), and a database
restored from one carries a heartbeat that young; only the hold (§7.6) or a readable ledger (the gap check) closes
such a restore (§3.1). Seals read for the gate are reused only within its 10-minute cache.

Availability (owner condition (a): destructive actions fail closed, non-destructive rights stay available, a secured
fallback exists for long outages; condition (d): a restored environment stays closed when in doubt). Always closed
(503): held, gap, bad seal. Open in **degraded mode**, where destructive actions are refused anyway because they need
the ledger and the database:

- `db_unreadable`: the gate's service-role read fails (an RPC error, a service key problem) **and** the hold, read
  with the publishable key (`privacy_ledger_held()`: a boolean, nothing else, executable by anon and authenticated),
  says the database is not held. Logged, asked again after 30 seconds. Held, or that read failing too: closed. So a
  restore into a project whose service key is missing or stale stays closed (review run 16), and the live database
  keeps serving through a service-key problem; the pending note every destructive action needs fails there too.
- `override`: the owner's override for a long ledger outage (`private.privacy_ledger_override(until, reason)`: at most
  7 days ahead, `null` clears it, a reason code from a fixed list, every change audited in `privacy_ledger_audit`, no
  API role may run it). It opens an unreadable or unconfigured ledger (`unverified`, `ledger_unreadable`, not
  configured), never held, gap or bad seal. Health shows it (degraded, `override`).

The restore tool's `hold` ends an override and clears the heartbeat a backup carried (each audited, reason
`restore`): a held restore can never take a fresh heartbeat past `certify`. After `certify` the first gate check that
verifies the database against the ledger writes a new one (until then an unreadable ledger keeps it closed).

A seal under a key id the keyring lacks is a bad seal (closed, logged as such); `verify` names such key ids, so a key
rotation is checked before the new keyring is deployed (keep an old key at least 43 days, §7.6).

### 2.8 Status and switch (owner decision 9)

Health probe `privacy.ledger` (aggregates only) and the pg_cron job `privacy-ledger-purge` in `EXPECTED_CRON_JOBS`.
No admin page; the CLI is the operator's tool. With `CELLR_PRIVACY_LEDGER` off, nothing is written, nothing is
refused and the gate does not query the database.

### 2.9 Deletions made inside other triggers

There is no depth rule: the capture also records what another trigger deletes, unless the row is a cascade of a parent
in its explicit list (the capture function in 0067). The capture triggers are named `a_privacy_ledger_capture`, so they
fire before every other AFTER trigger of their table (same-event triggers fire in name order). Every trigger in
`supabase/migrations` (and 0066 on its branch) that deletes or updates rows, as reviewed for run 14:

| Trigger (table, timing)                                                                                                      | What it deletes or changes                                                              | In the ledger                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `household_members_cleanup` (household_members, AFTER DELETE)                                                                | the household its last member left                                                      | yes: `household` (depth 2); the app writes its intent when the last member leaves (and deletes a sole household itself before an account); an account deleted outside the app records it too, as a backstop (redundant for the replay) |
| `tastings_community_review` (tastings, AFTER UPDATE of score, vintage)                                                       | the published review of a tasting whose score was cleared or that moved vintage (merge) | yes: `review` (depth 2); a backstop (`unledgered`), the app has no intent for it                                                                                                                                                       |
| `tastings_community_review_delete` (tastings, BEFORE DELETE)                                                                 | the published review of a deleted tasting                                               | yes: `review`; the app writes it with the tasting; with the household, account or vintage: a cascade                                                                                                                                   |
| `shared_rack_members_gone` (0066, BEFORE DELETE)                                                                             | ends invitations, archives a rack whose last owner left                                 | no ledger kind (rack state); the stay itself is `rack_stay`                                                                                                                                                                            |
| `bottles_shared_rack_update`, `bottles_shared_rack_delete` (0066)                                                            | a bottle's rack placement                                                               | no ledger kind (cellar state)                                                                                                                                                                                                          |
| `profiles_catalog_forget`, `profiles_catalog_forget_signals` (profiles)                                                      | a person's catalogue signals when they withdraw consent                                 | yes, since run 15: the consent change itself (`consent_off`, `consent_on`, §2.1); the replay sets the latest withdrawal again and these triggers forget the signals                                                                    |
| `wines_catalog_forget`, `producers_catalog_forget`, `*_master_audit_forget`, `wine_bottle_art_file_gone`, `*_catalog_search` | catalogue data, search rows, queued catalogue files                                     | no person data                                                                                                                                                                                                                         |
| `zones_lock_location`, `shared_rack_privacy_requests_guard`, `shared_rack_events_no_change`                                  | guards (refuse, change nothing)                                                         | —                                                                                                                                                                                                                                      |

### 2.10 Relay frequency (round 5)

**(a) Two kinds of registration.** The **primary durable registration** is synchronous and part of the person's
request (`guarded`, §2.5): the intent PUT and the authorization PUT go to S3 Object Lock (write-once, `If-None-Match`,
COMPLIANCE 42 days) **before** the action runs; if either fails, nothing runs and the person gets "try again later".
The commit is the action's third record, written **after** the action by the relay pass that `after()` starts as soon
as the response is sent (the person's success does not wait for it). The **daily relay** (Vercel cron, 00:17 UTC) is the
backstop for everything that is not such a request: deletions that bypassed the app (dashboard, a direct API call,
Auth's admin API: `backstop`), files that went with an account or household (`scope`), the system's own deletions
(`system`), failure records for intents whose deletion never came (15 minutes), commits whose `after()` pass did not
run or whose PUT failed, the deferred "delete as soon as possible" registrations, and the day's seal.

**(b) A confirmed action cannot be lost when the primary database is lost between two relay runs.** A confirmed action
is one whose request answered success, so `guarded` returned: its intent and authorization (`user` or
`user_confirmed`) are in the ledger, under Object Lock, independent of the database. The database is lost at some
moment after that; the restore replays from the ledger:

1. The commit was shipped before the loss (the usual case, seconds after the response): `apply` (committed), whatever
   the restore point within the horizon.
2. The commit was not shipped: the `after()` pass did not run, **the commit PUT failed after the action** (its ack
   stays unshipped in the database and the next pass would retry it), or the database was lost before the pass. The
   ledger holds intent and authorization, no commit, cancellation or failure. The classifier says `apply_unconfirmed`
   until the authorization expires (its day + 1) and the restore applies it; later it says `hold`
   (`expired_unconfirmed`): `certify` is impossible until an operator resolves it, and the guidance is `apply` (the
   person was told it succeeded). With the old database (`--old`) it is applied when the old database shows it
   happened, which for a confirmed action it does. Never skipped in silence.
3. A failure or cancellation record would make the restore skip it. A cancellation is written only when the request
   failed before its action ran (or was refused before deleting: `precondition`), so never for a confirmed action. A
   failure was written by the relay's 15-minute timeout for an intent no outbox row had matched yet. **Finding (round 5,
   fixed):** that included an intent whose own deletion WAS in the outbox but beyond the relay's 200-row batch, or
   committed after the relay's snapshot. Until a later pass shipped that row as a backstop, the ledger said "failure"
   for a confirmed action, and a database lost in that window was restored without it. The timeout now waits while an
   unrelayed outbox row of the same kind, written after the intent, exists
   (`privacy_ledger_relay_timeouts`, 0067). The deletion and its outbox row commit in one transaction before the
   person sees success, so a confirmed action always has either a matching row (its commit) or such a waiting row.
   **Consequence (review run 18, m-4), accepted:** the wait is per kind, not per intent. One outbox row that stays
   unrelayed (a relay that keeps failing on it) keeps every later intent of that kind out of `failed`: they stay open
   (no commit, no failure) for as long as it is stuck. That is the privacy-safe side: an open intent with its
   authorization is applied by a restore, or held for an operator once it expired (2. above), never skipped; the worst
   case is that a deletion which really never ran is replayed, which only deletes what the person asked to delete. It
   is not silent: the stuck row is the oldest unrelayed backlog, and Health › `privacy.ledger` turns `failed` with
   `backlog_stale` once it is older than the threshold below; the operator fixes the relay, and the next pass ships the
   row and settles the waiting intents.

Tests: `review-run-14.test.ts` ("relay frequency (ADR §2.10)": the commit PUT fails, then the database is gone;
classified the same day, three days later and after an operator's decision; and the normal case) and
`99_privacy_ledger.test.sql` (an unrelayed same-kind row holds the intent open; an older one does not; the next pass
commits it, never fails it). What remains in the window are not confirmed actions: a deletion that bypassed the app
(its outbox row is in the lost database), and a deferred registration (lives only in the database, §2.6).

**(c) The smallest suitable frequency.** The plan cannot be read from the code. Vercel Hobby runs cron jobs at most
once a day (and only within the hour); an hourly or more frequent schedule needs Vercel Pro (Vercel's documented
cron limits as known on 2026-12-10; [CONFIRM: owner] against the account's plan page before relying on it). Confirmed actions do
not depend on the frequency (b), so it bounds only the backstop window above, failure records, and the seal. Kept
**daily** (`apps/web/vercel.json`, `17 0 * * *`): it works on both plans and seals the previous day just after
midnight. Alternatives without a plan change: the owner's uptime provider or the health heartbeat (the private repo's
10-minute workflow, `.github/workflows/health-heartbeat.yml` as template) can call `/api/cron/privacy-ledger` with
`CRON_SECRET` as often as every ten minutes, like `/api/cron/health`; and `after()` already runs a pass after every
guarded action. Making the schedule configurable is not trivial (`vercel.json` is static), so it is not.

| Relay schedule                     | Plan           | Backstop window | `backlog_stale` threshold (interval + 2 h) | Cron calls / month |
| ---------------------------------- | -------------- | --------------- | ------------------------------------------ | ------------------ |
| Daily (today)                      | Hobby or Pro   | ≤ 24 h          | 26 h (`BACKLOG_FAILED_SEC`)                | 30                 |
| Hourly                             | Pro            | ≤ 1 h           | 3 h (change it with the schedule)          | 720                |
| Every 10 min (heartbeat or uptime) | any (external) | ≤ 10 min        | 2 h                                        | 4,320              |

Each pass is cheap when there is nothing to do: one database call, one LIST of the seals, and no PUT. S3 requests per
month (list prices **to verify**, §4: PUT/LIST about $0.0054 per 1,000), with about one privacy action per user per
month, 3 PUTs each (intent, authorization, commit) plus about one LIST per pass:

| Users   | Action PUTs / month | Daily relay | Hourly relay | 10-minute relay | Cost / month (10-minute) |
| ------- | ------------------- | ----------- | ------------ | --------------- | ------------------------ |
| 100     | 300                 | + 30        | + 720        | + 4,320         | < $0.05                  |
| 1,000   | 3,000               | + 30        | + 720        | + 4,320         | about $0.05              |
| 10,000  | 30,000              | + 30        | + 720        | + 4,320         | about $0.20              |
| 100,000 | 300,000             | + 30        | + 720        | + 4,320         | about $1.70              |

(The release gate's seal reads, §4, dominate either way and do not depend on the relay.) **Retries and backlog:** a
pass takes at most 200 outbox rows and every unshipped ack; what it cannot ship stays and the next pass retries it,
so a backlog drains at 200 rows per pass (daily: 200 a day, which is why the purge never empties an unrelayed row
while the ledger is in use, and why a large backlog wants a more frequent schedule or a few manual cron calls).
**Monitoring:** Health fails `backlog_stale` when an unrelayed row is older than the threshold; that threshold must
follow the schedule (interval + 2 hours), so changing one means changing both. `seal_stale` fails after two days
without a seal. **Failure modes:** the cron not configured or `CRON_SECRET` missing (`backlog_stale`, `seal_stale`);
the ledger unreachable (each pass fails, the backlog stays, Health `unreachable`); the gate held (the cron answers 503
and writes nothing, on purpose); a Vercel cron missed (the next run catches up; on Hobby a run may fall anywhere in
its hour).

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
- Refused deletions cost ledger writes and are not rate-limited: a deletion refused after its authorization (not
  found, invalid, a conflict) still writes an intent, an authorization and a cancellation (three PUTs), and one refused
  with `TRY_LATER` up to an intent and a cancellation per action. Since run 14 an id that is not the person's own never
  reaches the ledger (§2.5), so only a signed-in person's own repeated requests can add writes; at list prices that is
  far below a cent per thousand. Mentioned, not changed: no rate limit was added.

- **C13.** When the second of a request's authorization PUTs fails and the ledger stays down, the cancellations fail
  too: the ledger holds an intent and an authorization for an action that never ran (the person was told `TRY_LATER`).
  The pending note in the database makes the relay write its failure after 15 minutes once the ledger answers. A
  disaster before that, restored without the old database, applies the deletion the person asked for (within its one-day
  expiry; after that it is held for an operator). With `--old` it is not applied (the old database shows it did not
  happen).

### 3.1 Residual risks (after review runs 14 and 15)

- **A compromised Production deployment can forge records.** The Production environment holds the MAC key and the
  role that writes: whoever runs code there can write intents, authorizations and commits that verify (not change or
  delete existing ones: Object Lock). A forged commit makes a restore delete something that was not deleted; forged
  records cannot hide a real deletion. The read role, the escrowed key and the restore tool are outside that
  deployment.
- **A restore nobody held, while the ledger cannot be read.** A database restored to a point younger than 24 hours
  (point-in-time recovery makes that minutes) carries a heartbeat that young, and possibly an active override (at most
  7 days). If the operator skips the hold (§7.6 step 1) and the ledger cannot be read at that time, the gap check
  cannot run and the gate opens. That is one missed procedural step during a ledger outage, not two independent
  faults: the hold is what keeps a restore closed, and it is the first step of the procedure for that reason (it also
  clears the inherited heartbeat and override).
- **The service-role read failing.** The gate then trusts the publishable-key read of the hold; only when that says
  "not held" does it open (`db_unreadable`). A held database stays closed. The cost is availability: a live
  database that answers neither read is closed (503) until one of them answers again.
- **The override.** While it is active, a ledger that cannot be read does not close the app. It is the owner's
  decision, at most 7 days, audited and on Health; destructive actions stay refused.
- **The daily relay window.** A deletion that bypassed the app (dashboard, direct API) waits for the daily relay; a
  database lost within that window, restored without the old database, loses that record. No action the person was
  told succeeded is in that window (§2.10 (b)). The cron stays daily: hourly needs Vercel Pro and the plan cannot be
  verified from code; §2.10 (c) has the alternatives and costs.
- **Consent changes on one day.** Two consent changes of one person relayed in two passes on the same UTC day cannot
  be ordered: the withdrawal wins (privacy-safe; the person's "yes" has to be given again). A consent change waits
  for the next relay (after any guarded action, or the daily run): a database lost before that, restored without the
  old database, keeps the restore point's choice.
- **The deletion request** lives only in the primary database until it runs (§2.6).
- **Shared Racks' capture trigger missing.** Both 0066 and 0067 create it, in either order; a trigger dropped later
  (or a table recreated without it) makes Health fail (`sr_uncaptured`) instead of missing departures in silence.
- **Shared Racks without the old project** (round 5). The ledger replays a stay that ended and a granted request on
  its own. It does not replay an admin's closing of a granted request (an access or portability hold then ends at its
  own bound, at most 30 days after the decision; an objection or restriction stays in force), nor a rejoin (the person
  stays out; with `--old` the replay makes them a member again as the old project has them, as Shared Racks' step 3b
  does, so either replay first ends the same). A request both registered and granted after the restore point cannot be registered again from the
  ledger: the replay refuses (`requests_not_in_restored_database`) and only the old project or the owner can decide.
- **The restore order** is enforced by `certify` (BACKUP-RECOVERY §7.6) from steps the tools record in the restored
  database's audit table. A person with the database owner's connection can write such a row by hand; the order guards
  against mistakes and skipped steps, not against the operator.
- **A lost keyring.** Without the keyring (Vercel and the escrow both lost) the ledger cannot be verified: the restore
  tool refuses, the restored database stays held, and only a restore with the old database (`--old`) remains.
- **Unconfirmed actions** (C7, C10, C13 of review run 14): §3 above.

These risks, and the legal points of §5, are kept in the architecture register (`/admin/system`, component
`svc-privacy-ledger`, R-PRL-1 to R-PRL-9).

## 4. Costs

**One-off.** Built in one agent session (about two working days of agent time, including tests and documentation);
review by a person: about 1–2 days. **Owner setup:** AWS account (eu-north-1; an IAM user with TOTP MFA, CloudShell, budget, anomaly detection,
termination protection), CloudFormation stack and `verify.sh`, about 2 hours;
keys, escrow and Vercel variables, about 1 hour; go-live inventory of dumps and archives (§6.4), about 1 hour; one
hosted restore drill, about 3 hours; then a quarterly drill of about 2 hours.

**Monthly** (all prices **to verify**). The chosen region is **eu-north-1 (Stockholm)**: a region apart from the
database's (Supabase, eu-central-1), so one regional incident does not take both. The figures below use S3
**eu-central-1** list prices as an upper bound (PUT/LIST about $0.0054 per 1,000, storage about $0.0245 per
GB-month, STS free; transfer within the free allowance); Stockholm's are to verify and expected to be no higher. The
account guards (a $5 monthly budget with actual and forecast alerts, Cost Anomaly Detection) cost nothing at this
size; the account must be on the AWS Paid plan (a Free-plan account is closed after six months). Assumptions: 5 privacy actions per user per month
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
7. Scope edges left out: visibility changes, a restored old PIN hash, manual app-wide requests (Shared Racks'
   `request` covers granted Shared Racks requests only).

State 2026-12-10: all seven open (register R-PRL-4); none is confirmed by counsel.

## 6. Not done here

The Shared Racks server hooks (an intent before a leave, a removal or a decision; until then they are relayed as
backstops): [`HANDOFF-SHARED-RACKS.md`](HANDOFF-SHARED-RACKS.md). Their replay is done (round 5). A
hosted restore drill against real AWS, Vercel OIDC and a hosted Supabase project: none of these could be reached from
here and they are unverified until the owner's drill.
