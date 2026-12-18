# Workstream handover — Backup & recovery (supplement: Privacy Recovery Ledger)

- Workstream ID / session ID: BAK (supplement) / Claude Code session "Smart Cellar 3D mega sprint" (session slug
  `sc3d-mega-sprint`)
- Status: SUBMITTED
- Verified on (UTC/date): 2026-12-16T16:19Z
- Main SHA / branch SHAs inspected:
  - `main` `96fdd2775de96e7eb3ce82c7e986ead67e4d3132`
  - #208 `claude/privacy-recovery-ledger-bqvck4` `ea042433201b552143d41630adcd168c3ce9542d` (base: #143)
- Scope of this supplement: **BAK-002 (Privacy Recovery Ledger, #208)**, which this session built. BAK-001 (Storage
  backup and restore rehearsal, #161, #184) belongs to another session; this file only adds the evidence this session
  produced for it. The placeholder [backup-recovery.md](backup-recovery.md) is left for the BAK session.
- Evidence and access limits:
  - Code, tests and docs read on the #208 branch; CI runs read through `gh api` REST.
  - **Nothing of the ledger has run against real AWS, Vercel OIDC or a hosted Supabase project with the ledger
    enabled.** All ledger tests ran locally (MinIO with Object Lock, local Supabase) and in CI.
  - The owner's AWS account setup (guide phases A–G) has not been reported back to this session: its state is
    UNVERIFIED.
- Related SC3 handover: [smart-cellar-3d.md](smart-cellar-3d.md) (the Shared Racks chain #131 → #143 that #208 sits
  on, the migration queue and the owner decisions).

## Scope and history

**Intended outcome.** After a database restore, deletions and privacy actions that happened after the restore point
must be replayed, so a restore never brings back data a person deleted. The record of those actions must survive the
loss of the database.

**Design (ADR-001 on the #208 branch, `docs/sprints/privacy-recovery-ledger/ADR-001-privacy-recovery-ledger.md`):**

- A write-once S3 ledger with Object Lock [redacted: cloud-account-detail] (retention, account layout and region: owner-held cloud-account design, see owner-held guide).
  Template and read-only check: `infra/privacy-ledger/ledger.cfn.yaml`, `verify.sh`.
- Records are keyed by HMACs (pseudonymous; HKDF-derived keys per key id). The key is only in Vercel Production and an
  offline escrow copy held by the owner.
- Write path `guarded()`: intent and authorization are written **before** the action; if that fails, nothing is
  deleted and the person gets "try again later" (`errors.TRY_LATER`). Database triggers write an outbox row in the
  same transaction as each deletion. A relay writes commits, failures and backstop records, and seals each day.
- The app authenticates with its Vercel OIDC token (STS `AssumeRoleWithWebIdentity`); static AWS keys are refused on
  Vercel.
- Restore tooling: `scripts/privacy-ledger` (CLI). `certify` refuses to pass with a missing or out-of-order step
  (`docs/BACKUP-RECOVERY.md` §7.6).
- Migration `20261217000067_privacy_recovery_ledger.sql` (0067). It creates the Shared Racks capture triggers when 0066
  exists, and 0066 does the same in the other order.
- Hygiene exception `public.privacy_ledger_held()`: boolean only, anon-executable (owner decision 2026-12-10). It is
  documented in the ADR and tested in `supabase/tests/00_hygiene.test.sql`.
- Flags and settings (names only): `CELLR_PRIVACY_LEDGER` (switch), `CELLR_PRIVACY_LEDGER_KEYS`,
  `CELLR_PRIVACY_LEDGER_BUCKET`, `CELLR_PRIVACY_LEDGER_REGION`, `CELLR_PRIVACY_LEDGER_ROLE_ARN`. The names
  `CELLR_PRIVACY_LEDGER_ENDPOINT` and `CELLR_PRIVACY_LEDGER_TEST_*` are for local tests only and must never be set on
  Vercel.

**History:**

- Built in this session, after the owner's ten design decisions of 2026-12-10.
- Independent review runs 14–20, then full CI. The last verdict was GO for the merge **decision**, not for activation.
- Five rounds of fixes, including the Shared Racks replay (round 5) and the relay-frequency analysis (ADR §2.10).
- PR #208 was opened as a draft on the owner's GO "create the PR, do not merge, do not activate".
- 2026-12-14: the owner approved `SHARED_BUDGET` 65,400 for this PR's two error codes only.

**Owner decisions (2026-12-10) specific to the ledger:**

- GO to create the PR; **no** merge, migration or activation without a separate GO.
- Certification must never pass with a missing step.
- Validate against real AWS before activation.
- AWS: [redacted: cloud-account-detail] (owner-held cloud-account design, see owner-held guide); minimal infrastructure, no Agent Toolkit, no broad AI access to the account.
- No subscription upgrade (this rules out an hourly relay on Vercel Pro without approval).
- **No public Shared Racks release without an operational, validated ledger.** The closed pilot of at most three
  people may run without it (temporary risk acceptance; see SC3-002-I).

## Current inventory

Seed BAK-002 is split into child tasks. BAK-001 is not owned here (see the cross-reference at the end).

| Stable task ID | Title                                                                                              | Priority | Status                                                       | GitHub / code reference                                | Dependencies                              | Owner approval                   |
| -------------- | -------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------ | ------------------------------------------------------ | ----------------------------------------- | -------------------------------- |
| BAK-002-A      | Integrate #208 with current `main` and take the merge decision                                     | P1       | Draft, CI green on an earlier head; 36 commits behind `main` | #208                                                   | SC3-002-A…D, SC3-002-G (#131, #143 first) | **Required (this PR only)**      |
| BAK-002-B      | Apply 0067 on staging, then production                                                             | P1       | Not started                                                  | `20261217000067_privacy_recovery_ledger.sql`           | 0064, 0065, 0066 applied; BAK-002-A       | Required (per operation)         |
| BAK-002-C      | Owner's AWS account and stack setup (region: [redacted: cloud-account-detail]), `verify.sh` passes | P1       | UNVERIFIED (no checkpoint reported)                          | `infra/privacy-ledger/`, ADR §2.3, §4                  | None                                      | Owner action                     |
| BAK-002-D      | Hosted restore drill against real AWS, Vercel OIDC and a hosted Supabase project                   | P1       | Not started                                                  | ADR §6, `docs/BACKUP-RECOVERY.md` §7.6                 | BAK-002-C, BAK-002-E; a throwaway project | Required (cost of a new project) |
| BAK-002-E      | Keyring, escrow copy and Vercel Production variables; OIDC trust                                   | P1       | Not started                                                  | ADR §2.4, `docs/BACKUP-RECOVERY.md` (setup section)    | BAK-002-C                                 | Required (credential change)     |
| BAK-002-F      | Legal points ADR §5 (seven, all open) and the AWS DPA                                              | P1       | Open; none confirmed by counsel                              | ADR §5, register R-PRL-4                               | SC3-008 (legal dossier)                   | Owner with counsel               |
| BAK-002-G      | Activate `CELLR_PRIVACY_LEDGER` in Production                                                      | P1       | Not started; blocks a public Shared Racks release            | ADR §2.8                                               | BAK-002-B…F, BAK-002-L                    | **Required (separate GO)**       |
| BAK-002-H      | Shared Racks server hooks that write an intent first (leave, removal, decision)                    | P2       | Not built; backstop relay covers them; replay done           | `HANDOFF-SHARED-RACKS.md`, ADR §6                      | #208 merged                               | Scope GO required (frozen scope) |
| BAK-002-I      | Relay cadence: keep daily, or hourly on a paid plan                                                | P3       | Daily by design; alternatives in ADR §2.10 (c)               | `vercel.json` cron, ADR §2.10                          | None                                      | Required for any plan upgrade    |
| BAK-002-J      | English AWS setup runbook in the repo, from the owner-held Dutch guide                             | P2       | The guide exists only outside the repo                       | `docs/BACKUP-RECOVERY.md`, ADR §4                      | BAK-002-C (to confirm the steps worked)   | No                               |
| BAK-002-K      | Quarterly restore drill                                                                            | P3       | Not scheduled                                                | ADR §4                                                 | BAK-002-G                                 | No                               |
| BAK-002-L      | Owner acceptance of residual risks R-PRL-1…R-PRL-10                                                | P2       | Registered, not accepted                                     | ADR §3.1, `registry.ts` component `svc-privacy-ledger` | BAK-002-D                                 | **Required**                     |

## Task detail

### BAK-002-A — Integrate #208 and take the merge decision

- Status and evidence:
  - Built: yes. Pushed: yes. Reviewed: yes (runs 18–20 on the integrated branch). Merged: no. Migrated: no.
    Activated: no.
  - Full CI run 49145424903 on `c41877bb`: 25/25 (one shard rerun after a runner apt 403 that happened before any
    test). The later commits `99a5493a` and `ea042433` only change a comment and documentation.
  - Register on the branch: version 1.25.6.
- Remaining:
  1. After SC3-002-A merges `main` into #131 and #143, merge #143 into #208 and resolve the register.
  2. Re-measure the shared translation layer. The current measurement is 65,301 B against a budget of 65,400; with
     #198's `errors.limit` (about 728 B) it is estimated at about 66.0 KB, which needs a separate owner decision
     (SC3-002-B).
  3. Full CI.
  4. Merge only after #131 and #143 are merged, with an explicit GO for #208.
- Production effect of a merge: none while `CELLR_PRIVACY_LEDGER` is unset. Nothing is written or refused, and the gate
  does not query the database.
- Complexity: M. Priority P1.

### BAK-002-B — Apply 0067

- Order: 0064 (Scanner) → 0065 → 0066 → **0067** → 0068 → 0069. `supabase db push` refuses an older version once a
  newer one is recorded.
- After the migration, check read-only:
  - the private ledger tables and grants;
  - the cron job `privacy-ledger-purge` (in `EXPECTED_CRON_JOBS`);
  - the hygiene audit (only `privacy_ledger_held()` is anon-executable);
  - `pnpm db:types:check`.
- **Dependency risk:** if the ledger is deferred, 0068 (depth) and 0069 (Sommelier Premium) cannot be applied without a
  renumbering decision. The migration coordinator must decide this together with SC3-003-B and SOP-001.
- Complexity: S. Priority P1.

### BAK-002-C — AWS setup (owner)

- The owner holds a Dutch step-by-step guide with phases A–G. It was sent in this session and is not in the repo:
  1. the account baseline: [redacted: cloud-account-detail] (owner-held cloud-account design, see owner-held guide);
  2. the CloudFormation stack from `ledger.cfn.yaml` (region: [redacted: cloud-account-detail]);
  3. `verify.sh`;
  4. the read role with MFA;
  5. the OIDC trust limited to the Production environment.
- The owner's estimate of their own time: about 2 hours (ADR §4).
- Acceptance: `verify.sh` passes, which covers Object Lock compliance at the designed retention [redacted: cloud-account-detail], versioning, the bucket policy's
  `If-None-Match` requirement and no static keys. The owner reports a pass or fail only, never ARNs, account ids or
  keys.
- Note: agents must never use cloud credentials found in a session environment [redacted: cloud-account-detail].
- Complexity: M (owner). Priority P1.

### BAK-002-D — Hosted restore drill against real AWS

- Not done: ADR §6 lists the real AWS, Vercel OIDC and hosted Supabase steps as unverified.
- The SC3 hosted validation (`HOSTED-VALIDATION-RESULTS.md`) ran the migrations up to 0066 (without 0064 and 0067) on
  a throwaway project, with the ledger off. Its project is about to be deleted (SC3-004). **A new throwaway project is needed for this drill**, with the
  owner's cost approval ([redacted: cloud-account-detail]).
- Remaining: follow `docs/BACKUP-RECOVERY.md` §7.6 end to end with the ledger on (hold, restore, `verify`, `plan`,
  `apply`, `certify`) against the real bucket. Include a forced-failure case: `certify` must refuse when a step is
  skipped.
- Acceptance:
  - `certify` passes only after all steps;
  - a deletion made after the restore point does not come back;
  - no secret appears in logs.
- Complexity: L. Priority P1.

### BAK-002-E — Keys, escrow, Vercel variables

- `CELLR_PRIVACY_LEDGER_KEYS` (`kid:base64(32 bytes)`) goes in Vercel **Production only**, marked sensitive. The owner
  keeps an offline escrow copy. Bucket, region and role ARN go in Production.
- This is a credential change: it needs the owner's explicit GO and is done by the owner. Agents never see the values.
- Rotation is documented in ADR §2.4: a new key id goes in front, and an old one is removed after the retention period [redacted: cloud-account-detail].
- Complexity: S. Priority P1.

### BAK-002-F — Legal points

ADR §5 lists seven points, all open (R-PRL-4):

- Legal readiness gaps: tracked in the owner-held legal dossier (SC3-008) [redacted: legal-gap].

- The local legal dossier (SC3-008) contains the questions for counsel.
- Priority P1 for activation.

### BAK-002-G — Activation

- Preconditions: BAK-002-B to F done; BAK-002-L accepted; a go-live inventory of dumps and archives (ADR §4, about one
  hour). The first seal is the genesis.
- Switch: set `CELLR_PRIVACY_LEDGER` in Production and redeploy. Rollback: unset it. Records already written stay
  under Object Lock until they expire, which is intended.
- Watch: the Health probe `privacy.ledger` (aggregates only), and `backlog_stale` and `sr_uncaptured` on Health.
- This is a public Shared Racks release blocker by owner decision. It is not a pilot blocker.
- Priority P1.

### BAK-002-H — Shared Racks server hooks

- Leave, removal and request decisions in Shared Racks do not write an intent first. The relay records them as
  `backstop` actions, so they are covered, but only after the next relay pass.
- `HANDOFF-SHARED-RACKS.md` (on #208) describes the hooks to add. Their replay already exists (round 5).
- This is new functional scope under the scope freeze: it needs a GO.
- Complexity: M. Priority P2.

### BAK-002-I — Relay cadence

- The relay runs daily [redacted: cloud-account-detail] via the Vercel cron. An hourly relay needs a Vercel Pro plan, and the plan cannot be
  verified from code. ADR §2.10 (c) lists the alternatives and their costs.
- Residual window (R-PRL-3): a deletion that bypassed the app, lost together with the database before the next relay,
  is not replayed without the old database.
- Priority P3. No upgrade without the owner's approval.

### BAK-002-J — English AWS runbook

- Move the owner-held Dutch guide's steps into `docs/BACKUP-RECOVERY.md` or `infra/privacy-ledger/README.md` in
  English, without account ids, ARNs or hostnames, once BAK-002-C has proved them.
- Priority P2.

### BAK-002-K — Quarterly drill

- About 2 hours per quarter (ADR §4). Schedule it after activation.
- Priority P3.

### BAK-002-L — Residual risks

- Ten risks are registered in `registry.ts` (component `svc-privacy-ledger`), R-PRL-1 to R-PRL-10:

  | Risk     | Summary                                                                                                                               |
  | -------- | ------------------------------------------------------------------------------------------------------------------------------------- |
  | R-PRL-1  | The AWS side is not verifiable from code                                                                                              |
  | R-PRL-2  | The keyring is held outside the data systems                                                                                          |
  | R-PRL-3  | App-bypassing deletions arrive only through the relay                                                                                 |
  | R-PRL-4  | Legal points                                                                                                                          |
  | R-PRL-5  | A compromised Production deployment can forge records                                                                                 |
  | R-PRL-6  | An unheld restore during a ledger outage                                                                                              |
  | R-PRL-7  | Unconfirmed actions in a disaster window are applied by a restore without the old database                                            |
  | R-PRL-8  | The deferred deletion registration lives only in the primary database                                                                 |
  | R-PRL-9  | Shared Racks migration order, and a restore without the old project                                                                   |
  | R-PRL-10 | Some restore steps rest on the operator and the owner (a forged audit row; certify guards against mistakes, not against the operator) |

- Remaining: the owner accepts or mitigates each risk, after the drill (BAK-002-D).
- Note: the ADR text (§3.1, last paragraph) still says "R-PRL-1 to R-PRL-9", while the register has ten. Fix this in
  the documentation during BAK-002-A.
- Priority P2. Acceptance is a precondition of BAK-002-G.

## Cross-reference: BAK-001 (not owned here)

- The SC3 hosted validation (2026-12-15, accepted by the owner) ran a hosted restore with a Storage restore and the
  privacy replay. It used a **throwaway project with synthetic data**, not production.
- It is evidence for the procedure only. It does not close #161's production steps B1.2–B1.5 or the rehearsal with a
  copy of production data (`docs/BACKUP-RECOVERY.md`, rehearsal section).
- HV-1 (a withdrawn photo contribution's row returns after a restore; `docs/BACKUP-RECOVERY.md` §7.6 residual risk) is
  relevant to BAK-001. Its owner assessment is pending (SC3-002-E).
- #161 and #184 are open (checked 2026-12-16).

## Reconciliation

- **Conflicting status claims:**
  - `SHARED-RACKS-PILOT.md` §2a says the ledger has "no pull request yet", but #208 exists (SC3-002-J).
  - ADR §3.1 says "R-PRL-1 to R-PRL-9", but the register has R-PRL-10 (BAK-002-L).
- **Duplicate or obsolete PR candidates:** none.
- **Local-only work:**
  - the Dutch AWS guide, held by the owner (BAK-002-J);
  - no ledger code exists only locally: the ledger worktree is clean and pushed.
- **Missing GitHub items (proposed, not created):**
  - an issue for the real-AWS drill (BAK-002-D);
  - an issue for activation preconditions (BAK-002-G);
  - an issue for the Shared Racks hooks (BAK-002-H).
- **Cross-workstream dependencies:**
  - SC3 chain #131 → #143 (base);
  - SCN-001 (0064 first);
  - SOP-001 (0069 after 0067);
  - SC3-003 (0068 after 0067);
  - APP/legal (BAK-002-F);
  - RED (translation budget).
- **Deferred:**
  - the hourly relay (paid plan);
  - activation, until the drill and the legal points are done.
- **Manual owner-only actions:** BAK-002-C, BAK-002-E, BAK-002-F, the GO for BAK-002-D's cost, and BAK-002-G.

## Submission summary

- **Counts by priority (12 atomic tasks, all children of seed BAK-002):**

  | Priority   | Count | Tasks                             |
  | ---------- | ----- | --------------------------------- |
  | P0         | 0     | —                                 |
  | P1         | 7     | BAK-002-A, -B, -C, -D, -E, -F, -G |
  | P2         | 3     | BAK-002-H, -J, -L                 |
  | P3         | 2     | BAK-002-I, -K                     |
  | UNASSESSED | 0     | —                                 |

- **New tasks not previously tracked on GitHub:** BAK-002-C, D, E, J, K and L, and the 0067 numbering dependency for
  0068/0069.
- **Known omissions:**
  - the state of the owner's AWS account (not reported);
  - production migration state (not read);
  - BAK-001's own tasks (another session).
- The session considers this supplement complete for BAK-002. Coordinator validation is pending; nothing here is
  marked VALIDATED.
