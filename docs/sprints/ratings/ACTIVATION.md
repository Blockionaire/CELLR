# Activation: X-Wines catalogue, ratings and the CELLR community (production)

The production runbook for 100,646 wine records, their 1,008,593 rating aggregates (20,857,044 ratings) and CELLR
community reviews. Every step is the **owner's** unless it says Claude, and each production step has its own GO.
Nothing in phase A touches production. Two milestones, in this order:

- **Milestone 1, the catalogue and external ratings, for every user** (C1–C5): after A1, A3 and phase B.
- **Milestone 2, CELLR community reviews** (C6–C7): later, after the community hardening (A2). Until then the community
  stays closed in the database (migration 0054), which `verify-api-closed.sql` checks at every step.

The order matters:

1. **A, prerequisites:** staging validated, rights complete, the rollout decided (and, for milestone 2, the hardening);
2. **B, production, invisible:** backup, migrations, the provider, its rights, the import, the links;
3. **C, visible, one switch at a time:** the credit page first, then the source, then search and scan; the community
   last, after moderation works. Each step has a phone acceptance and an undo;
4. **D, watch 72 hours** against a stop rule, then close with the release record.

Before and after every B and C step, run `verify-api-closed.sql` (read-only) in the production SQL editor. Every row
must be ok, except: from C3, "no provider is public yet" turns false; from C7, "the community is closed" and "no
review and no report" turn false.

## Release sequence on one page (milestone 1)

Every step below is its own GO by the owner; a GO for one step is not a GO for the next. "Read-only" steps change
nothing. The details are in the phase tables.

1. **A1–A5** done: staging validated with the approved release gate, rights complete (A3.1–A3.5), CI green on `main`.
2. **B0** the right project (read-only). **B0.5** compute at least Micro (owner, dashboard), then B0 again.
3. **B1** backup and a separate restore test ("B1 in detail"); the owner records the R-BAK-1 decision.
4. **B2** migrations 0051–0055 (route A, dry run first, `compare.sh` after); `verify-api-closed.sql` all ok. From here
   until B6 no migration is merged.
5. **B3** register the provider; **B4** its rights with the evidence, scope `off`.
6. **B5** the production environment and its secret; **B6** dry run, then the import (records, then ratings), then
   `verify-production-catalog.sql` (read-only, incl. anonymous access) all ok and a signed-in phone search that shows
   nothing external yet; keep the secret for B6.5.
7. **B7** links reviewed in batches (only `verified` links connect a household's wine to a record).
8. **B6.5 production acceptance, mandatory** (read-only, `production-catalog.yml` mode `acceptance`): the search the
   app runs, on the real production data, over the X-Wines records while their scope is still off. Its release gate
   (decided by the owner on 2026-11-30) must be met; **not met: no activation**. Then delete the secret.
9. **C1** `catalog_ratings`, **C2** `sources_panel` (phone checks), **C3** the source made public (everyone at once,
   decision D1), **C4** `wine_search`; `CELLR_FEATURES` cumulative, a redeploy after each change. Right after C3/C4
   the HTTP check of B6.5 (a post-activation measurement). C5 (scan) and C6–C7 (community) are not part of milestone 1.
10. **Phase D** 72 hours of watching against the stop rule; switching the source off is the first undo. The release
    record is filled in only after the 72 hours have actually passed. **Closed 2026-12-10** (owner): milestone 1 is
    closed with documented limitations and one documented configuration deviation ("Phase D outcome" below).

## Phase A: prerequisites (no production)

| #   | Step                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Who                               | Done when                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- | --------------------------------------------------------------------------------- |
| A1  | **Staging validated:** `ratings-verify` 42/42 (`ratings-verify.ts db`), `pool-check` 16 or more at once, and the **performance gate for milestone 1**: by the owner's decision of 2026-11-28 (option 2) `perf16` is the growth target (unchanged, see Performance), and milestone 1 needs the release gate the owner approves on the `perf-ladder` results (proposal: SQL p95 under 250 ms at 4 concurrent searches, 8 reported); after every load run `perf_synth` off and X-Wines pilot                                                                                                                                                                          | Owner approves runs; Claude reads | All green, the release gate approved by the owner, results recorded in `results/` |
| A2  | **Community hardening merged** (separate PR; needed for milestone 2 only, not for the catalogue): the CELLR weight configurable and documented (no code change to adjust it), the link and spam filter strengthened, a minimum account age or verified e-mail before publishing and reporting, the methodology text derived from the weight. Its migration is `20261212000062_community_hardening.sql`: merge first (the app works without it, the community being closed), then the owner applies it by route A (`docs/MIGRATIONS.md` §2) **before C7**; `select to_regprocedure('private.review_text_has_link(text)') is not null;` says true once it is applied | Claude builds; owner merges       | Merged, CI green; migration 0062 applied before C7                                |
| A3  | **Rights complete:** `SOURCE_RIGHTS_REGISTER.md` §1b gains what the original permission says about the grantor's role, withdrawal or takedown, and third-party rights; its "Decision per use" rows follow §1b (§1's status and §4 are already aligned). A short legal confirmation is advised                                                                                                                                                                                                                                                                                                                                                                      | Owner (Claude drafts the PR)      | Merged; the evidence line of §1b is final                                         |
| A4  | **Rollout decided** (D1 below): **decided 2026-11-27, everyone at once** at C3                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Owner                             | Recorded in D1                                                                    |
| A5  | **GO/NO-GO for phase B** (below): every criterion met, recorded with the run ids                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Owner                             | GO given                                                                          |

## Phase B: production, nothing visible

From B2 on, run `verify-api-closed.sql` before and after every step (before B2 its functions do not exist yet). **No
migration is merged between B2 and B6:** the import's preflight requires the production history to equal the
repository, so a later migration (the A2 hardening, for instance) waits until B6 is done.

| #    | Step                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Done when                                                                                                                                                                              | Undo                                                                                                                           |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| B0   | **The right project, read-only.** In the production project's SQL editor: `select public.catalog_target_identity();` must say `{"environment": "production", "project_ref": null}` (production has no staging marker); `select version from supabase_migrations.schema_migrations order by 1 desc limit 3;` must end at `20261128000050`. Also read the current `CELLR_FEATURES` value in Vercel (production) and write it down: phase C starts from it                                                                                                                                                                                                                                                                                                                                                                                                                         | The three answers noted                                                                                                                                                                | —                                                                                                                              |
| B0.5 | **Compute: at least Micro**, the owner in the dashboard (Project Settings → Compute and Disk), at a quiet moment: Nano to Micro (on a paid plan billed as Micro already; Supabase states usually under 2 minutes of downtime). Afterwards, read-only: the project healthy, `pg_settings` shows the Micro values (e.g. `effective_cache_size`), B0 again. Not before the owner's GO                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | The compute size noted; B0 ok again                                                                                                                                                    |                                                                                                                                |
| B1   | **Backup and a separate restore test**, exactly as in "B1 in detail" below: the newest daily backup checked, a full logical export, a restore into a separate database, schema, counts and referential integrity compared, the recovery plan noted. The owner decides R-BAK-1 (below) before B2                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Every line of "B1 in detail" ok and recorded; R-BAK-1 decided                                                                                                                          | —                                                                                                                              |
| B2   | **Migrations 0051–0055**, route A (`docs/MIGRATIONS.md` §2): the dry run lists exactly these five (0055: the search performance migration; until it is merged, 0051–0054); then push from the merged `main`; then `scripts/migration-audit/compare.sh --target … --accept scripts/migration-audit/production-accepted.txt` (§2) says equivalent. For the seconds between 0052 and 0054 the review functions exist without their gate                                                                                                                                                                                                                                                                                                                                                                                                                                            | `migration list` equals the repository; compare equivalent; `verify-api-closed.sql` all ok                                                                                             | Additive; fix forward with a new migration                                                                                     |
| B3   | **Register the provider:** `select public.catalog_provider_register('{"id":"xwines","name":"X-Wines dataset","homepage":"https://github.com/rogerioxavier/X-Wines"}');` (the import refuses an unknown provider)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | The row exists with scope `off`                                                                                                                                                        | Nothing is visible; to block imports too: `select public.admin_catalog_provider_disable('xwines', '<reason>', '<you>', true);` |
| B4   | **Rights, with the evidence, scope still off** (logged): the payload below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | A row in the rights log; `verify-api-closed.sql` all ok                                                                                                                                | `select public.admin_catalog_provider_disable('xwines', '<reason>', '<you>', true);` (blocked: no import, nothing shown)       |
| B5   | **Production environment**, in this order: (a) `cellr-production-catalog` with you as required reviewer, `main` only, admin bypass off, and "prevent self-review" **off** (else you cannot approve your own run); (b) then the environment secret `PRODUCTION_DB_URL`: session pooler on port 5432, user `postgres.<ref>`, no query parameter except `sslmode`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Saved                                                                                                                                                                                  | Delete the secret                                                                                                              |
| B6   | **Import**, `production-catalog.yml` from `main`, each run approved by you, with the inputs `confirm_project_ref` (the production ref) and `backup_checked_on` (the B1 day, today or yesterday in UTC): `preflight` → `dry-run` → `import` → `verify`. The **dry run** must show records: 100,646 to insert, 0 invalid; ratings: every unit as `no_record` (the records are not there yet; the run still exits 0, by design). The **import** then writes records first and ratings after, each refusing to finish unless it adds up. Then `verify-production-catalog.sql` (below) and, on a phone, signed in: search a known X-Wines wine name in "add a bottle": **no** X-Wines result (scope still off). Delete the secret after B6.5; consider rotating the database password, which passed through the runner (the app does not use it, `BACKUP-RECOVERY.md` §6.4: your GO) | `verify` all PASS; every row of the SQL file ok; the phone search shows nothing external                                                                                               | `admin_catalog_provider_disable('xwines', …)`; removing rows needs a reviewed migration                                        |
| B7   | **Links reviewed:** Admin → External sources, the `suggested` links in batches. Only `verified` links give a household's canonical wine the record's ratings and credit; a record is never a CELLR identity by itself. At least one verified link to a wine you can open is needed for R1. The import suggests a link only for a **canonical** wine with exactly the record's identity (a link to a household's provisional wine is refused by the database). With no canonical wine of that identity the queue is empty by design: B7 then closes with that recorded decision, no wine is promoted to canonical for it, and R1 uses a wine added from search after C4 instead (its record origin carries the ratings; adding one the household already has reuses that wine and records no origin)                                                                             | The queue decided, or a recorded decision to leave the rest suggested (also an empty queue, explained); one verified link for R1, or else R1 through a wine added from search after C4 | Each decision can be reversed in the same screen                                                                               |
| B6.5 | **Production acceptance (mandatory, before C3)**, after B6 and B7 (B7's verified links change what is searched): `production-catalog.yml` from `main`, mode `acceptance`, approved by you, with `confirm_project_ref` and `backup_checked_on` as for B6. Read-only, at a quiet moment (about 15 minutes, a few of them at full database CPU). What it does, the criteria and the HTTP check: "B6.5 in detail" below                                                                                                                                                                                                                                                                                                                                                                                                                                                             | The run exits 0 (the measurement is valid) and prints `release gate (proposed): MET`                                                                                                   | Nothing to undo (nothing is written). **Not met: do not activate**; see "B6.5 in detail"                                       |

**B4 payload** (the owner's SQL). The licence values are those the register records for the dataset (§1: CC0 1.0 in the
repository's `LICENSE`; the authors' citation of the paper), the evidence line is §1b's, verbatim. If A3 changes any of
them, use A3's.

```sql
select public.admin_catalog_provider_rights('xwines', jsonb_build_object(
  'license', 'CC0-1.0',
  'license_url', 'https://creativecommons.org/publicdomain/zero/1.0/',
  'attribution', 'de Azambuja, R. X., Morais, A. J., & Filipe, V. (2023). X-Wines: A Wine Dataset for Recommender Systems and Machine Learning. Big Data and Cognitive Computing, 7(1), 20. doi:10.3390/bdcc7010020',
  'legal_notice', null,
  'modification_notice', 'CELLR normalises names and aggregates the ratings per wine and vintage',
  'may_store', true, 'may_display', true, 'commercial_use', true, 'may_display_ratings', true,
  'rights_status', 'verified',
  'rights_evidence', 'Written permission for commercial use of the X-Wines dataset and ratings, received by the owner (owner''s records, 2026-11-25); SOURCE_RIGHTS_REGISTER.md §1b',
  'rights_verified_at', now(), 'rights_verified_by', '<you>', 'search_scope', 'off'),
  'production activation B4: written permission recorded (SOURCE_RIGHTS_REGISTER.md §1b)', '<you>');
```

The database refuses `verified` without evidence, display without storage, ratings without display, and any scope but
`off` without storage and display; `public` later needs `verified` and `commercial_use`. The licence and attribution are
shown to people verbatim wherever a record is shown.

**B6 checks after the import** (`verify-production-catalog.sql`, read-only; run it once before the import and once
after): 100,646 active records and none twice; the records import run finished, not abandoned, nothing withdrawn; units,
ratings and NV units as above; every distribution adds up; ratings only on active records; real years; no open rating
run and the last one declared these totals; no rater column; runs hold counts only; rights verified with evidence;
scope still `off`; no catalogue, rating or review function and no catalogue or community table reachable by anonymous callers (sign-in is required for every read); verified links unchanged (compare the two runs). The number of CELLR wines may change with normal use
during the import: compare it only as a sanity check.

## B6.5 in detail: production acceptance (mandatory, before C3)

**Why.** The owner made it mandatory: staging is not production (other data, another load), so the search the app runs
is measured once on production itself, on the real data, before anyone can see the source. Until C3 the X-Wines
provider is in scope `off`, so people's search cannot return its records and the staging ladder's pilot search refuses
production. The acceptance therefore measures **the same search code** the app runs, `private.catalog_search_impl`
(migration 0055), with the scopes `array['off']`: the records of providers that are still off are candidates exactly as
public ones will be after C3 (the scope is the only difference; rights checks apply to public providers only), and a
record with a verified link is hidden behind its wine the same way. No API role can call it; the tools call it as the
database's owner role, as the SECURITY DEFINER wrappers do. `PERF-LADDER.md` §9 has the details.

**Run it.** Actions → _Production catalogue (manual)_ → Run workflow on `main`: `mode` **acceptance**,
`confirm_project_ref` the production ref, `backup_checked_on` the day you checked the latest backup (today or yesterday,
UTC). Approve the run (environment `cellr-production-catalog`). Only the wines file is downloaded (the benchmark's
coverage), never the ratings. In order, all read-only (every connection through `production.ts`):

1. The preflight (`--phase before`): production, the migration history equals the repository, the rights recorded.
2. The state (`acceptance.ts state`): `verify-api-closed.sql` and `verify-production-catalog.sql` every row ok; X-Wines
   scope `off`; a signed-in person's search for one of its own records finds none of them, while the hidden path finds
   it (so the "none" means something); the provider's records, rating units, runs and every provider's scope.
3. The correctness check: `benchmark.ts` (the 247 queries of `eval/catalog/benchmark.json`) through the hidden path,
   without a household (so no person's wine can be in a result): hits and misses of the expected records, and the wrong
   matches (a provider row marked verified, rows against the filter, a near twin offered first, duplicate rows).
4. The ladder (`ladder.ts --path hidden`): 1, 2, 4, 8 and 16 concurrent searches, limit 20, the app's query mix, real
   households read-only, every search in a read-only transaction, through the same project's transaction pooler.
5. The state again: every check again, and the state must be identical to step 2.
6. The verdict (`acceptance.ts verdict`): the exit code follows the measurement's validity (every search answered, the
   concurrency reached in PostgreSQL, no other load, the benchmark answered, both states passing and identical). The
   gate is printed criterion by criterion and as `release gate (proposed): MET|NOT MET`; it does not decide the exit
   code.

The log holds counts, timings and check names only: no household or user id, no query, no result row, no record name.
Every work file is removed at the end; no artifact is uploaded.

**Pass criteria (the release gate, decided by the owner on 2026-11-30; the tool still prints it as "proposed").** All on the real
production data, the run valid:

| Criterion               | Gate                                                                                         |
| ----------------------- | -------------------------------------------------------------------------------------------- |
| Latency                 | SQL p95 under 250 ms at 4 concurrent searches                                                |
| 8 and 16 concurrent     | measured (valid) and reported                                                                |
| No failed search        | 0 errors in the ladder (warm-up included) and the benchmark                                  |
| No wrong matches        | 0 provider rows marked verified, 0 rows against the filter, no near twin first, no duplicate |
| No unauthorised results | scope off and a person sees nothing of X-Wines, before and after; the state unchanged        |
| Representative          | production, the real X-Wines records, the app's search code (`target: production`)           |
| Growth target (perf16)  | 16 concurrent under 250 ms: unchanged, **reported only**                                     |

Benchmark hits are reported for comparison with staging (Sprint 004C: right record first in 77, top 3 in 84, top 8 in
92 of the 95 queries of the 004A set; all positives 129 / 139 / 147 of 151). A lower number on production is a finding
to explain before C3, not a pass or fail by itself.

**Not met: do not activate.** C3 waits. Investigate the cheapest fix first (the query or the index, the batch of
records, the pending list of the trigram index, a quiet-hour rerun if other load showed), and put the compute or
optimisation decision to the owner with its cost; then run B6.5 again. A run that is not valid (exit 1) says nothing:
find why, then run it again.

**Status: B6.5 done, accepted by the owner on 2026-11-30** on run **46449726353** (mode `acceptance`, main
`a5c5f25`): the measurement valid at every level, every criterion of the release gate above met; the figures are in the
run's log, not in this repository. The first run (46428367359) stays on record as **not valid**, a historical finding
and not acceptance evidence: the batch limit could not hide the runner's round trip when searches are this fast
(`PERF-LADDER.md` §9a), fixed without changing any criterion (#165). perf16 (16 concurrent under 250 ms) was not part of
the gate and is not met: a separate scalability question after milestone 1 (Blockionaire/CELLR#167).

**Status: B7 closed with a decision (owner, 2026-11-30).** The link queue was empty by design (links are suggested
only for canonical wines with a record's exact identity, B7), and no household wine is made canonical for it. R1 is
accepted on a wine added from the external search after C4 (its record origin carries the ratings).

**Status: C1 done technically (2026-12-01)**: `catalog_ratings` named in production's `CELLR_FEATURES`, no other switch,
the production deployment of the same commit redeployed; `verify-api-closed.sql` all ok before and after, the source
still `off`, the community closed, no runtime error. The owner's phone acceptance of C1 is pending. **Milestone 1 is
not complete**: C2–C4, the HTTP check and phase D follow, each with its own GO.

**Status 2026-12-04 (Claude, under the owner's bundled conditional GO for C2–C4):**

- **C1 accepted.** The owner saw `/about/ratings` and confirmed on a phone that a wine page shows no ratings block. The
  API check was shown in the database: `catalog_wine_ratings` reads only providers in scope `public` and needs a
  verified link or a record origin; there was no public provider, no link and no origin, so every wine answers
  `available: false`.
- **C2 done and accepted.** `sources_panel` added next to `catalog_ratings` in `CELLR_FEATURES`, the production deployment of the same
  commit redeployed. `verify-api-closed.sql` 23/23 before and after. The owner confirmed on a phone that "Sources &
  reliability" opens and lists nothing external.
- **C3 attempted, stopped by the stop rule, rolled back.** Before C3: `verify-production-catalog.sql` every row ok,
  scope `off`, rights verified. Then the source was made `public`. The HTTP check ran in the owner's signed-in desktop
  browser: 30 searches for known X-Wines names and their prefixes, sent one after another. Result: no errors and every
  external hit with its credit, but the p95 was over 300 ms (figures kept by the owner), so the source was switched off at once (`admin_catalog_provider_disable`, about 5 minutes after C3). Nothing was deleted.
  The sequence stopped, and C3 needs a new run of the HTTP check.
- **Why it was slow.** The SQL was not the cause. The same 30 searches through `private.catalog_search_impl` with a
  warm cache stayed far below the criterion. The time went to the route: sign-in, then the budget, the profile and the
  household one after another, then the search (four database round trips in a row from `fra1`), plus the browser's
  network and cold starts. The fix (#190) halves the database round trips before the search: the budget and the household
  are read side by side, and the profile and its active household come in one query. It also makes the server time
  measurable on the Vercel Hobby plan. Vercel's observability queries need a higher plan and runtime logs are
  kept only briefly, so the route now sends a `Server-Timing` header and one log line per search
  (`catalog_search_timing`: status and durations only).
- **Measuring the rerun.** The formal criterion is the route's p95 in Vercel's observability (server side), which the
  Hobby plan does not offer; its equivalent is now read from `catalog_search_timing` (the server's time for the whole
  request, sign-in included). The browser measurement (network included) is stricter, so the stricter of both is
  applied, fixed before measuring: **GO only if the browser p95 and the server p95 are both at most 300 ms, cold
  start included.**
- **C3 rerun accepted (2026-12-04 10:18 UTC),** after #190 was merged and deployed; `verify-api-closed.sql` ok
  before. Browser (`http-check.js`, n=30) and server (`catalog_search_timing`, n=30): both p95
  within 300 ms, cold start included; 0 errors, 0 external hits without credit (figures kept by the owner). X-Wines stays `public`.
- **C4 done (2026-12-04 ~10:22 UTC):** `wine_search` added to `CELLR_FEATURES`, the production deployment of the same
  commit redeployed. R1–R6 accepted by the owner on a phone (no findings).
- **C4 HTTP check failed, rolled back (2026-12-04 10:24 UTC).** Right after the C4 redeploy (n=30): browser and
  server p95 both over 300 ms, with 0 errors and 0 external hits without credit. The two slowest requests were the
  first ones on two new function instances (cold starts); without them the server p95 was well within 300 ms (figures kept by the owner). Over the criterion then in force, so the source was switched off first (10:27 UTC). This
  measurement **stays formally rejected** under that criterion. `wine_search` stays on (owner, 2026-12-04): with the
  source off the field searches CELLR wines only, as tested end to end.
- **Owner's decision 2026-12-04, prospective (recorded before the next measurement; it applies to every measurement
  after it, never to the ones above).** An occasional cold start (well inside the limit below) is not a reason to block the release.
  The HTTP check after C3 and C4 now passes only if **all** of these hold, in each run:
  1. **Warm server p95 ≤ 300 ms** (`catalog_search_timing.total_ms` of the warm requests).
  2. **Warm browser p95 ≤ 500 ms** (`http-check.js`, the same requests).
  3. **Every cold start ≤ 2,000 ms end to end** (the browser's time for that request).
  4. 0 errors and 0 external hits without credit (unchanged).

  Reported every time, next to the verdict: the cold starts on their own, and the **unfiltered** p50/p95 of all
  requests, browser and server. Two runs, each of 30 searches: **run 1 directly after a production deployment**, **run
  2 in normal warm operation** (at least 2 minutes after run 1, no deployment in between). Which request is cold is
  decided by a rule fixed here, never by its duration: **a request is cold when the time between Vercel receiving it
  (the millisecond time in its request id, `xxxxx-<ms>-…`) and its `catalog_search_timing` line, minus its `total_ms`,
  is over 200 ms** (that is the time before the handler started: a new instance starting; in the measurements, warm and
  cold requests fell clearly on either side of it). Browser times are matched to log lines in order (the script searches one
  after another and prints its times in order as `seq`); a run with other searches in between is matched by time, or
  repeated. Every other criterion (security, data integrity, correct wine identity, search errors, the credit) is
  unchanged. Making cold starts cheaper is backlog, not a release blocker.

- **C3/C4 rerun accepted under the owner's criteria (2026-12-04 10:58 UTC).** `verify-api-closed.sql` 23/23 before; a
  fresh production deployment of the same commit; X-Wines `public` 10:48 UTC (`wine_search` already on, so these two
  runs are the check of both C3 and C4). 0 errors and 0 external hits without credit in each run; no other search
  in between (every log line matched in order).

  | Run                              | Warm server p95 ≤ 300 ms | Warm browser p95 ≤ 500 ms | Every cold start ≤ 2,000 ms | 0 errors, 0 hits without credit |
  | -------------------------------- | ------------------------ | ------------------------- | --------------------------- | ------------------------------- |
  | 1, directly after the deployment | met                      | met                       | met (one cold start)        | met                             |
  | 2, warm (3 minutes later)        | met                      | met                       | met (one cold start)        | met                             |

  The figures reported with the verdict (unfiltered p50/p95/max, the cold starts on their own) are kept by the owner.

  Every criterion met in both runs: X-Wines stays `public`. `verify-api-closed.sql` after: 22/23, only "no provider
  is public yet" false, by design. Phase D (re)started 10:58 UTC; it closes 2026-12-07 ~11:00 UTC, against the amended
  stop rule (below). Making cold starts cheaper: issue #194 (backlog).

**HTTP response time: a post-activation measurement.** The ladder measures SQL only, and before C3 the endpoint cannot
return X-Wines results, so the full HTTP time of `/api/v1/catalog/search` (sign-in, the app server, the network) can only
be measured once the source is public. `route.ts` sends a `Server-Timing` header (`total`, `prep`, `db`) and logs one
`catalog_search_timing` line per search (status and durations only). On the Hobby plan Vercel's observability queries
are not available and runtime logs are kept only briefly, so the source is those log lines, read promptly.
**Right after C3** (and again after C4), at the quiet moment of C3: signed in on a desktop, run the 30-search browser
script `http-check.js` in this folder (known X-Wines names and their prefixes, one after another), then read the route's
server p95 from the `catalog_search_timing` lines of those minutes; the browser's own p95 is reported next to it. Between C3 and C4 the "add a bottle" field does not use this
endpoint yet (`wine_search` is off), but the endpoint itself needs only a signed-in session (`authed`), not
`wine_search`: in the same browser where you are signed in to CELLR, open
`/api/v1/catalog/search?q=<name>&limit=20` on the production domain once per name (with several prefixes of each, as
typing would), so the check runs on the real route with a real session without switching C4 on early. After C4 the
same check through "add a bottle". **Stop rule: the criteria of the owner's decision of 2026-12-04 (status above; until
then: p95 300 ms, cold start included) not met: the source off at once** (`admin_catalog_provider_disable`, seconds),
then investigate. This is measured with the source already visible to everyone (D1), for a few minutes: the owner
decides whether that is acceptable.

## B1 in detail: backup and a separate restore test (milestone 1)

Mandatory before B2 (owner, 2026-11-28). Every step is the owner's, on the owner's machine or the owner's SQL editor;
nothing here is run by Claude against production. The procedures are those of `docs/BACKUP-RECOVERY.md`, rehearsed on
every pull request with synthetic data (`scripts/db-backup/rehearse-restore.sh`, CI job _Backup & recovery_).

| #    | Step                                                                                                                                                                                                                                                                                                                        | Done when                                                         |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| B1.1 | **The hosted backups.** Supabase → Database → Backups → _Scheduled backups_ (`BACKUP-RECOVERY.md` §6.1): the newest completed backup is less than 24 hours old, and there is one for each of the last days the plan keeps (Pro: 7). Note its time                                                                           | Newest backup time noted; no gap in the daily series              |
| B1.2 | **Storage backup** (`BACKUP-RECOVERY.md` §4, checklist §9 G1–G8): `RESULT: VERIFIED`, encrypted archive checked, key revoked                                                                                                                                                                                                | Backup id and archive SHA-256 noted                               |
| B1.3 | **Full logical export** (§6.4): the six files (`roles`, `schema`, `data`, `platform-objects`, `history_schema`, `history_data`), `SHA256SUMS`, encrypted with `age`, outside the repository and any synced folder. It holds personal data and password hashes                                                               | Folder name, the dump's SHA256SUMS hash and the export time noted |
| B1.4 | **Restore into a separate database** (§6.6): an empty local Supabase stack on the owner's machine (never production, never a shared project), with `pre-restore.sql` first, then the files in the documented order                                                                                                          | The restore command ends without an error                         |
| B1.5 | **Compare** (read-only on both sides): `compare.sh` on the two fingerprints says `RESULT: equivalent` (schema, functions, grants, policies); the row count of every table equal; `supabase_migrations` the same list; `cron.job` the same jobs as the source; referential integrity checked with the query below (all zero) | All four equal; integrity query returns no row                    |
| B1.6 | **The recovery plan noted** in the release record: the recovery point and time below, which backup would be used, who decides                                                                                                                                                                                               | Written down                                                      |
| B1.7 | **Delete the restored copy** (`supabase stop --no-backup`, remove its folder): it holds personal data. Keep only the encrypted export                                                                                                                                                                                       | Done                                                              |

**Referential integrity of the restore** (read-only, on the restored database; every foreign key checked, so no
table list to keep up to date). It must return no row:

```sql
do $$
declare r record; n bigint;
begin
  for r in select conrelid::regclass as t, confrelid::regclass as f, conname,
                  (select string_agg(format('c.%I', a.attname), ',') from unnest(conkey) k join pg_attribute a on a.attrelid = conrelid and a.attnum = k) as cols,
                  (select string_agg(format('p.%I', a.attname), ',') from unnest(confkey) k join pg_attribute a on a.attrelid = confrelid and a.attnum = k) as pcols,
                  (select string_agg(format('c.%I is not null', a.attname), ' and ') from unnest(conkey) k join pg_attribute a on a.attrelid = conrelid and a.attnum = k) as notnull
             from pg_constraint where contype = 'f' and connamespace::regnamespace::text in ('public', 'private', 'storage', 'auth')
  loop
    execute format('select count(*) from %s c where %s and not exists (select 1 from %s p where (%s) = (%s))',
                   r.t, r.notnull, r.f, r.pcols, r.cols) into n;
    if n > 0 then raise warning 'orphans: % (%): %', r.t, r.conname, n; end if;
  end loop;
end $$;
```

(Warnings, if any, name the constraint and the number of orphan rows; no warning is the pass. A restore loads `data.sql`
with triggers and constraint checks off, which is why this is checked explicitly.)

**Recovery point and time for milestone 1** (what is lost and how long it takes; the time is an estimate until a hosted
restore has been observed):

| Failure                                                                       | Recovery                                                                                       | Data lost (RPO)                                                 | Time (RTO)                                                                            |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Something wrong with the catalogue, the ratings or search                     | Switch the source off (rollback table, Phase D)                                                | None: the import writes no person's data and nothing is deleted | Seconds                                                                               |
| The import damaged other data (not expected: it writes only catalogue tables) | Restore the B1.3 export into a **new** project (`BACKUP-RECOVERY.md` §7), switch the app to it | Everything written after the B1.3 export (the release window)   | Estimated 1–3 hours, never measured on a hosted project (R-BAK-1)                     |
| Loss of the database for any other reason                                     | Supabase daily backup restore (in place or to a new project), Storage from B1.2                | Up to 24 hours (daily backups; PITR is not enabled)             | Not measured (R-BAK-1); Supabase states the project is unavailable during the restore |

**R-BAK-1: the decision the owner takes before B2** (proposal; the register keeps R-BAK-1 open until the owner records
it). The owner's provisional view of 2026-11-28: a full hosted restore of the production project is not necessarily
required before milestone 1, provided B1.4–B1.5 succeed, the hosted backups of B1.1 are present, and the remaining
risk is recorded. Proposed wording for the release record, for the owner to accept, change or reject:

> For milestone 1 we accept that a restore of the hosted project (daily backup or the logical export into a new
> Supabase project) has not been observed. Mitigations: the full logical export of B1.3 restored into a separate
> database and proven equivalent (B1.5) on <date>; daily hosted backups present (B1.1); the catalogue release writes no
> person's data and is rolled back by switching the source off, without a restore. Remaining risk: the time to restore
> the hosted project is unknown (estimated 1–3 hours) and a daily-backup restore loses up to 24 hours. A hosted restore
> rehearsal into a temporary project follows after milestone 1 (owner: <name>, by <date>). Accepted by <owner>, <date>.

**R-BAK-1: the owner's decision of 2026-11-30 (release record; an exceptional deviation, not a pass).** The owner
accepts R-BAK-1 for milestone 1 and, to speed up the release, deliberately deviates from the mandatory B1.3–B1.5 for this
release:

- **Not done, and not passed:** B1.2 (Storage backup), B1.3 (full logical export), B1.4 (separate restore) and B1.5
  (equivalence check) were **not** carried out for this release. Nothing in this runbook or the register may record them
  as done or passed. B1.6 (the recovery plan above) and B1.7 (nothing restored, so nothing to delete) stand as written.
- **Still required before B2:** the owner confirms in the Supabase dashboard (Database → Backups → Scheduled backups)
  that a recent, successful hosted backup of production exists (B1.1). If that cannot be shown, B2 does not start.
- **Accepted remaining risk (high):** no restore of the production data has been observed, hosted or local; recovery
  after damage depends on Supabase's daily backup alone: up to 24 hours of data lost, an unmeasured restore time that
  may exceed the 1–3 hour estimate, and the project unavailable during the restore. The recovery route "restore the
  B1.3 export into a new project" in the table above is **not available** for this release. Mitigations that remain: the
  catalogue release writes no person's data, and a catalogue problem is undone by switching the source off, without a
  restore.
- **Open follow-up, after milestone 1 (owner):** the full B1.2–B1.5 (Storage backup, export, separate restore,
  equivalence), and a hosted restore rehearsal into a temporary project, with timing. R-BAK-1 stays open in the
  architecture register until that is done.

## Phase C: visible, one switch at a time

**Authorisation of C2–C4 (owner, 2026-12-01): one bundled, conditional GO.** The owner gave C2, C3 and C4 one GO in
advance, valid only in this order and only when every check and acceptance of the step before is met and recorded; no
new GO is asked between them then. Nothing else changes: each step still needs its change, its phone acceptance and
`verify-api-closed.sql` before the next, the HTTP check and its 300 ms stop rule still follow C3 and C4, and any stop
criterion after C3 switches the source off at once (rollback rules below) and stops the sequence. The phone
acceptance of C1 and C2 may be done in one session, but C2 starts only after C1's acceptance, and C3 only after both.
C5–C7 are not part of this GO.

Each step: GO, the change, the phone acceptance (below), `verify-api-closed.sql`, then the next step. `CELLR_FEATURES`
is the Vercel production environment variable: after a change, **redeploy the current production deployment** (the
same commit) so it takes effect; Vercel's instant rollback to the previous deployment is the fastest undo of a switch.
The values below are cumulative and start from B0's value (`<B0>`); if B0's value already holds a name or `all`, that
switch is on from C3 on (`wine_search` in it means the source appears in "add a bottle" the moment C3 makes it public).

| #   | Step                                                                                                                                                                                                                                                                                                                          | `CELLR_FEATURES` after                                         | Phone acceptance                                                                                                                                               | Undo                                                                                                                                                                     |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| C1  | **Credit page and ratings UI, source still off**                                                                                                                                                                                                                                                                              | `<B0>,catalog_ratings`                                         | `/about/ratings` shows the citation and the method; a wine page shows **no** ratings block; `/api/v1/wines/<id>/ratings` answers `available: false`            | Remove the name; redeploy                                                                                                                                                |
| C2  | **Sources panel**, so the full credit exists before any external data is used                                                                                                                                                                                                                                                 | `<B0>,catalog_ratings,sources_panel`                           | A wine's "Sources & reliability" opens; nothing external is listed yet                                                                                         | Remove the name; redeploy                                                                                                                                                |
| C3  | **Source public**, the go-live of milestone 1 (D1: from here every signed-in person's search can return X-Wines records). The SQL editor: `select public.admin_catalog_provider_rights('xwines', '{"search_scope":"public"}'::jsonb, 'activation C3: milestone 1', '<you>');` (the admin screen can only switch a source off) | unchanged                                                      | R1–R6                                                                                                                                                          | **The source off first:** `select public.admin_catalog_provider_disable('xwines', '<reason>', '<you>');` or Admin → External sources: records and ratings hidden at once |
| C4  | **Wine search** in "add a bottle" and Koopcheck                                                                                                                                                                                                                                                                               | `<B0>,catalog_ratings,sources_panel,wine_search`               | Typing finds an X-Wines record with its credit; choosing it fills the form and shows its ratings inline                                                        | Remove the name; redeploy                                                                                                                                                |
| C5  | **Scan resolver**, only if `REAL_LABEL_VALIDATION_PENDING` is lifted (`wine-intelligence-mega/RELEASE_CHECKLIST.md` C4); otherwise milestone 1 goes live without it and this step waits                                                                                                                                       | `<B0>,catalog_ratings,sources_panel,wine_search,scan_resolver` | `sprint-004c/IPHONE_CHECKLIST.md` 1–13 and 15 with a **test household** (step 5 adds a wine); **not** its step 14, which would switch X-Wines off for everyone | Remove the name; redeploy                                                                                                                                                |
| C6  | **Moderation operational, community still closed** (milestone 2): an admin is set; `/admin/reviews` loads; the moderation functions answer                                                                                                                                                                                    | unchanged                                                      | The queue page on a phone; nothing to publish yet                                                                                                              | —                                                                                                                                                                        |
| C7  | **Community open** (milestone 2, after A2): the switch, then `select public.admin_community_open(true, '<reason>', '<you>');` (logged). Publish, report and moderate one test review                                                                                                                                          | `…,community_reviews`                                          | R7–R10                                                                                                                                                         | `admin_community_open(false, …)` first, then remove the name and redeploy                                                                                                |

**Phone checklist.** iPhone, Safari, CELLR on the home screen; record model, iOS, date and a screenshot of R1, R3 and R8.
R1–R6 are milestone 1, R7–R10 milestone 2.

| #   | Check                                                                                                                                 | Expected                                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | The wine with a verified link from B7, or else one added from search after C4 (B7): its page                                          | The ratings block: the external average and real count, the credit link; the CELLR part empty in milestone 1 (no reviews yet), never a made-up number |
| R2  | The vintage filter: a year, then NV                                                                                                   | Numbers change; NV is never shown as a year                                                                                                           |
| R3  | Search, choose a record; then a record page by URL (`/catalog/<id>`; milestone 1 links it only from scan suggestions, which stay off) | The new-wine form shows the ratings inline; the record page shows name, region, vintages, the credit, the ratings                                     |
| R4  | A wine with no verified link                                                                                                          | No ratings block at all (by design; an empty-state card appears only for an unrated vintage of a rated wine), never a made-up number                  |
| R5  | Dutch and English                                                                                                                     | All texts translated; numbers in the app's locale                                                                                                     |
| R6  | VoiceOver, the largest text size, dark mode                                                                                           | Read in order; nothing cut off; readable                                                                                                              |
| R7  | Publish a tasting as a review (explicit consent)                                                                                      | Published with the display name only; the private note never appears                                                                                  |
| R8  | A link, a bare domain or an e-mail address in the review text                                                                         | Refused with the message                                                                                                                              |
| R9  | Report the review from a second account                                                                                               | Reported; it appears in `/admin/reviews`                                                                                                              |
| R10 | Moderate it (hide), then try to edit it as its author                                                                                 | Hidden; the author cannot undo the moderation                                                                                                         |

## Phase D: watch, stop, close

- **Watch 72 hours** (Claude reports, the owner decides), at fixed times (after 1 h, 4 h, then twice a day): the p95 of
  `/api/v1/catalog/search` in Vercel's observability for production; a `pg_stat_statements` snapshot of the people's
  search (`select calls, mean_exec_time, max_exec_time from pg_stat_statements where toplevel and query like
'WITH pgrst_source%' and query like '%p_household_id%' and query like '%p_query%';` in the SQL editor; PostgREST
  sends the people's search as a `WITH pgrst_source` statement with named arguments, so a match on
  `public.catalog_search(` misses it); error rate (`/api/health`, Vercel logs); rate-limit hits;
  `/admin/reviews` (milestone 2); reports through feedback.
- **Stop rule:** a structural performance problem: the **warm** server p95 of the search route (cold requests by the
  rule of the owner's decision of 2026-12-04) above 300 ms for 15 minutes, or a cold start above 2,000 ms (server side:
  the time before the handler plus `total_ms`, a lower bound of the end-to-end time); occasional cold starts within
  that limit are not a reason to act; any report of a wrong wine or vintage identity; any
  external row shown without its credit; any sign of access by someone not signed in; spam or abuse the moderation
  cannot keep up with.
- **Rolling back:** switch the source off **first** (seconds; SQL or Admin → External sources), then close the
  community if open, then remove switches and redeploy as needed. File the reason and fix forward.
- **Close:** fill in the release record below.

### Phase D outcome (closed 2026-12-10)

**Verdict: no incident was observed and no stop rule was observed to have been triggered.** This is what the checks
saw, not a guarantee that nothing happened: the limitations below say what they could not see. The owner closed Phase D
and milestone 1 on 2026-12-10, without a new 72-hour watch.

- **What was watched.** 2026-12-04 10:58 to 2026-12-07 11:00 UTC. A read-only check every hour, run from a Claude
  session: the `catalog_search_timing` lines and the runtime errors of the past hour (the hosting plan keeps runtime
  logs only briefly), the cumulative `pg_stat_statements` count of the people's search, the X-Wines scope, the
  community gate and the current production deployment; `verify-api-closed.sql` at every check, each run as designed
  (only "no provider is public yet" false). X-Wines stayed `public` and the community closed throughout; nothing was switched off.
- **Searches.** A handful of real search requests in 72 hours, almost all in the first hour after go-live and all
  successful but one the client aborted after a production deployment. The warm server p95 was within the stop rule's
  limit (figures kept by the owner; see limitation 1). No 429, no runtime error in the hours that were observed.
- **Cold starts, server side.** Both cold starts of Phase D are **server side**: the time before the handler (the gap
  between Vercel receiving the request and its log line, minus `total_ms`) plus `total_ms`, a lower bound of the end to
  end time; both were inside the stop rule's server-side limit (figures kept by the owner). The cold starts of the
  acceptance runs are **browser end to end**, against criterion 3 of the owner's decision of 2026-12-04. Compare server with server and end to end with end to end: the end to end time of a
  real person's cold start was not measured in Phase D.
- **Production deployments.** Several during the watch (merges to `main` and one redeploy of an unchanged commit). One
  (#192) carried migrations 0062 and 0063, applied separately by route A under the owner's GO (release record): the
  community hardening and the scanner's record lookup, both closed. None changed the catalogue search, the catalogue
  data or the source's rights. Only one was followed by a search (the aborted one; the five searches of the first hour
  ran on the deployment of the rerun), so cold starts after the others were not measured.
- **Configuration deviation.** On 2026-12-04 at 15:39 UTC `sommelier_interactive` was added to production's
  `CELLR_FEATURES` and production was redeployed, by an external AI tool with write access to the hosting account,
  without a decision recorded beforehand. Found at the close; not shown to have been authorised in advance; accepted by
  the owner afterwards on 2026-12-10. On 2026-12-13 the owner recorded that the change followed the owner's explicit GO
  of 2026-12-04, given in the owner's ChatGPT project conversation: authorised beforehand, but not recorded where it
  could be traced (register risk R-GOV-1). It turns nothing else on, and every check of milestone 1 above was unchanged by
  it. The impact analysis and what stays uncertain: `docs/sprints/sommelier-interactive-ux/RELEASE.md`, "Activation
  record". The improvement it calls for: register risk R-GOV-1.

**Limitations (part of the verdict).**

1. **A very small sample.** A handful of real searches: the 15-minute sustained criterion of the stop rule was never
   exercised.
2. **Performance under load is not demonstrated.** The performance evidence for milestone 1 remains the SQL acceptance
   (B6.5) and the two HTTP acceptance runs of 30 searches; Phase D adds no evidence under load.
3. **About ten of the 72 hours have no log coverage:** about 1 minute per hourly check, 10 minutes on day 1, and 9 hours
   in a row from 2026-12-06 ~21:30 to 2026-12-07 ~06:30 UTC, when the monitoring session's worker restarted and nine
   hourly checks did not run (they could not be repeated afterwards). The cumulative `pg_stat_statements` count was
   not reset and shows that no search reached the database in any of those windows. A request that failed before the
   database, and runtime errors in those windows, cannot be ruled out.
4. **The watch depended on a session.** There was no continuous alerting; one staging read failed once (transient).

**After the close (owner, 2026-12-10).**

- The stop criteria stay in force after Phase D (the stop rule above and the rollback rules below); switching the source
  off stays the first undo.
- Making cold starts cheaper stays backlog (#194).
- No new 72-hour watch. **Representative load tests** are a separate acceptance point before a large-scale commercial
  launch.
- **Structural production monitoring and alerting that does not depend on a session** is an App Store readiness item
  (register risk R-MON-3): to be investigated later, reusing the existing health monitor, the external uptime monitor and
  the admin portal, with cost control. Not built now.
- X-Wines, the ratings and the search stay on. The community (milestone 2, C6–C7) and the database-first scanner (C5)
  stay closed; each needs its own acceptance and GO.

**Rollback rules.**

| What                             | How                                                                                                            | Effect                                                                                             | What stays                                                                 | Time      |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | --------- |
| The source (records and ratings) | `admin_catalog_provider_disable('xwines', reason, actor)` or Admin → External sources                          | Records and ratings hidden at once from search, scan, record pages and wine pages; nothing deleted | Wines people added from an X-Wines record keep the details they copied     | Seconds   |
| The community                    | `admin_community_open(false, …)`, then remove `community_reviews`                                              | No new review or report; the app shows none                                                        | Existing reviews remain readable through the database's own read functions | Minutes   |
| Search, scan, sources            | Remove the names; redeploy (or Vercel instant rollback)                                                        | The previous flows, as before                                                                      | —                                                                          | Minutes   |
| The data                         | A reviewed migration deleting the provider's runs and rows (index `record_id` first: see `PERF-LADDER.md` §5a) | Removed; the import can be repeated                                                                | —                                                                          | A release |
| The whole database               | Restore the backup of B1 (last resort; R-BAK-1: never rehearsed)                                               | Everything after the backup lost                                                                   | —                                                                          | Hours     |

## D1: the rollout decision (decided 2026-11-27: everyone at once)

**What the code does.** `wine_search` switches the autocomplete UI only. `/api/v1/catalog/search` answers every
signed-in person whatever the switch, and `public.catalog_search` is granted to `authenticated`, so it can also be
called directly as an RPC with the public anon key and a person's session. The scan resolver is gated by
`scan_resolver`. The one real gate is the source's scope in the database: from C3, every signed-in person can find
X-Wines records and their ratings, whatever the switches.

**The decision (owner, 2026-11-27): option A, everyone at once at C3.** CELLR has few users, known to the owner, who
act as the test group. No cohort or household-specific rollout is built. Accepted deliberately: from C3 a public X-Wines
source is reachable through the catalogue API and the database RPCs by every signed-in person. Kept: sign-in, RLS, the
rights checks and every gate; anonymous callers reach nothing. The source can be switched off at once without deleting
anything (`admin_catalog_provider_disable`, seconds). Consequence for this runbook: the phone acceptance of C3 runs with
the source already visible to everyone, so C3 is done at a quiet moment with the undo ready.

## GO/NO-GO criteria

**Phase B may start (A5) only when all hold:** A1 green on staging (`ratings-verify` 42/42, `pool-check` at least 16 at
once, the milestone 1 performance gate approved by the owner on the `perf-ladder` results, `perf_synth` off afterwards
and X-Wines pilot; `perf16` stays the growth target); **production's compute at least the size that gate was met on** (Supabase → Project Settings → Compute and Disk, both projects; a smaller production makes the staging
result say nothing about production); A3 merged; CI green on `main`; B1 in detail done and R-BAK-1 decided by the owner (for milestone 1: the owner's recorded deviation of 2026-11-30 instead of B1.2–B1.5, with B1.1 confirmed before B2);
no open P1/P2 review finding.

**Milestone 1 may go live (C3) only when all hold:** B0–B7 done, with no migration merged between B2 and B6; `verify-production-catalog.sql` all ok after the
import (scope still off); `verify-api-closed.sql` all ok; **B6.5 done: a valid run (exit 0) with
`release gate (proposed): MET`**, against the gate as the owner confirmed it (until confirmed, the proposal above), the
run id recorded; C1 and C2 accepted on a phone. After C3 the HTTP check of B6.5, with its stop rule. `scan_resolver` (C5) is not part of this gate: it follows only when real labels are validated.

**Milestone 2 may open (C7) only when all hold:** A2 merged; C6 done (moderation answers); `verify-api-closed.sql` all ok
with the community still closed; a moderator available during the first 72 hours; **and the two conditions on reports**
(`docs/SOCIAL-SAFETY.md` §4): (1) a new migration is applied that either stops the second copy of the reporter's text in
`community_review_reports` or gives both report queues the same expiry, with an expiry test for both; (2) on production
the daily job `content-reports-purge` is seen to be scheduled, active and run, because migration 0086 only warns when it
could not schedule it. **Neither is met yet.**

**NO-GO at any point:** a check above not met, a stop rule hit, or a doubt about rights or identity: stop, record why.

## Release record (filled in at the close)

| Field                                                                                                                                | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dataset version, both SHA-256 checksums                                                                                              |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Staging runs (ratings-verify, pool-check, perf16): ids and results                                                                   |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Production backup time (B1), dump checksum                                                                                           |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Migration list after B2                                                                                                              |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Rights log row (B4): date, actor, evidence line                                                                                      |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Import runs (B6): ids, counts                                                                                                        |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Acceptance (B6.5): run id, verdict, SQL p95 at 4 / 8 / 16 (run 46428367359: not valid, indicative only; PERF-LADDER.md §9a)          | 46449726353: valid, gate met, accepted 2026-11-30 (figures in the run's log)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| HTTP check after C3 / C4: route p95, time window                                                                                     | C3 2026-12-04 ~09:00 UTC: browser p95 over 300 ms (n=30): stop rule, source off. C3 rerun 2026-12-04 10:18 UTC (after #190), n=30 each, cold start included: browser and server p95 within 300 ms: accepted. After C4 2026-12-04 10:24 UTC: browser and server p95 over 300 ms (two cold starts right after the redeploy): rejected, source off 10:27 UTC. New criteria (owner, 2026-12-04, prospective): rerun 2026-12-04 10:48–10:58 UTC, two runs of 30: every criterion met in both: accepted. Figures kept by the owner. Cold starts in Phase D are server side only (Phase D outcome)                                                                                                                                                                                                                                       |
| Each C step: date, GO, phone acceptance (model, iOS, screenshots); C2–C4: the owner's bundled conditional GO of 2026-12-01 (Phase C) | C1 accepted and C2 done and accepted 2026-12-04; C3 rolled back, then rerun and accepted 2026-12-04 10:18 UTC; C4 done 2026-12-04 ~10:22 UTC, its HTTP check rejected (source off, `wine_search` kept on); R1–R6 and OWNER-ACCEPTANCE A1–A10 accepted 2026-12-04 (owner, no findings); C3/C4 rerun under the owner's criteria of 2026-12-04 accepted 10:58 UTC; Phase D until 2026-12-07 ~11:00 UTC                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 72-hour watch: incidents, decisions                                                                                                  | 2026-12-04 10:58 to 2026-12-07 11:00 UTC, **closed 2026-12-10** (owner). No incident observed and no stop rule observed to have been triggered; nothing switched off. Six real searches (five in the first hour, one aborted by the client); warm server p95 276 ms (n=4); cold starts 1,257 and 1,498 ms **server side** (limit 2,000 ms); no 429; no runtime error in the observed hours; `verify-api-closed.sql` 14 runs, all 22/23. Limitations: a very small sample, performance under load not demonstrated, about ten hours without log coverage (nine of them in a row, 2026-12-06/07; `pg_stat_statements` shows no search in them), a session-bound watch. Nine production deployments; migrations 0062/0063 (route A, owner's GO) the only database change, the catalogue search unchanged. Details: "Phase D outcome" |
| Release PR #192 (community hardening A2, database-first scanner C5, both closed): merge and deployment                               | Merged 2026-12-04 (owner's bundled conditional GO: required checks green, review findings fixed) as `c3b5c14`; production deployment READY ~11:35 UTC; checked: no runtime errors, health ok, search without sign-in refused (401), `CELLR_FEATURES` unchanged, X-Wines `public`, community closed, `verify-api-closed.sql` 22/23 (only "no provider public" false)                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Migrations 0062 and 0063 (route A, `docs/MIGRATIONS.md` §2)                                                                          | Applied 2026-12-04, staging then production, after the owner checked a recent production backup; dry run exactly those two. `compare.sh`: production `equivalent`; staging 591 identical plus the nine platform deviations (now `staging-accepted.txt`). Read-only after: both functions present with the intended grants, `verify-api-closed.sql` production 22/23, staging 23/23, community closed, switches unchanged, `pnpm db:types:check` clean                                                                                                                                                                                                                                                                                                                                                                             |
| Staging for the owner test session (`OWNER-ACCEPTANCE.md`)                                                                           | 2026-12-04, owner's GO (option A): production's verified X-Wines rights mirrored one-to-one to staging (same dataset: X-Wines 1.0 2023-01, 100,646 records, identical external ids; covered by `SOURCE_RIGHTS_REGISTER.md` §1b), then `search_scope` `public` on **staging only** (logged rights change). Community closed on staging                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Configuration deviation during the watch                                                                                             | 2026-12-04 15:39 UTC: `sommelier_interactive` added to production's `CELLR_FEATURES` and production redeployed by an external AI tool with write access to the hosting account, without a decision recorded beforehand; found at the close; not shown to have been authorised in advance at the time. Owner's decision 2026-12-10: kept on (release criteria checked). 2026-12-13: the owner recorded an explicit GO given beforehand outside the repository (authorised, not traceably recorded). No effect observed on milestone 1. Impact analysis and open uncertainties: `docs/sprints/sommelier-interactive-ux/RELEASE.md`; improvement: register R-GOV-1                                                                                                                                                                   |
| Milestone 1 close                                                                                                                    | **Closed 2026-12-10** (owner's conditional GO, conditions met): X-Wines, ratings and search stay on; community and scanner stay closed; the stop criteria stay in force; #194 backlog; no new 72-hour watch; representative load tests before a large-scale commercial launch; session-independent production monitoring and alerting an App Store readiness item (R-MON-3)                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

## What is checked where

- **Production route**: only through `scripts/catalog-tools/production.ts`. Its run checks guard against
  accidents; the control is the URL itself, an environment secret released per run by the owner's approval. It
  accepts a run only when all of these hold:
  - it is a manual run of `main`, inside `cellr-production-catalog`;
  - the typed ref matches;
  - the URL names the project;
  - the database says it is production.

  Every other tool still refuses production. The URL may carry no query parameter but `sslmode`, and through the
  pooler only port 5432. The one exception, after every check on that URL: the acceptance's search connections (B6.5,
  read-only transactions only) use the same project's transaction pooler (6543), because 16 concurrent searches need
  more clients than the session pooler allows.

- **Imports**:
  - The records import is idempotent; a run withdraws what a complete file no longer has.
  - The ratings import always runs a dry run first. The database refuses to finish a run that does not add up.
  - Pilot runs are impossible in production.
- **Logs** (this repository is public, so are its Actions logs): they show pass/fail and the provider's catalogue
  counts only. No artifact is uploaded.

## Costs

- **Database:** about 0.25 GB more in production (rating aggregates 241 MB live after vacuum; records about 180 MB,
  already measured in Sprint 004B), within the plan's 8 GB.
- **No new paid service.** Actions minutes: about 15 minutes per production import run.
- **Staging** stays at about $10/month until you pause it.

## Performance

| Measurement                               | Where                   | Result                                                                                                                                                                                                                       |
| ----------------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ratings read                              | Local Postgres 17       | p95 0.26 ms per record                                                                                                                                                                                                       |
| Reviews read                              | —                       | Uses the partial indexes (review of PR 2)                                                                                                                                                                                    |
| People's search at 16 concurrent searches | Staging (`perf16`)      | **Growth target**, not met on Micro: SQL p95 2,079 ms before 0055, 1,648 ms after (run 46166107062); kept unchanged (owner, 2026-11-28)                                                                                      |
| Search CPU after 0055                     | Local, 2 cores          | 41–56% less execution per search, identical results (`PERF-OPTIMISATION.md`)                                                                                                                                                 |
| Search at 1/2/4/8/16 concurrent           | Staging (`perf-ladder`) | Run 46202256528 on Micro: SQL p95 96 / 131 / **270** / **533** ms at 1 / 2 / 4 / 8; proposal (under 250 at 4) not met on staging; production estimate ~240–250 at 4 (`PERF-LADDER.md` §5a); the gate is the owner's decision |
| Search at 1/2/4/8/16 concurrent           | Production (B6.5)       | Not run yet: mandatory before C3; `production-catalog.yml` mode `acceptance` (hidden path, `PERF-LADDER.md` §9)                                                                                                              |
| Requests per typed name                   | App                     | Debounce 350 ms (#155); a cancelled search runs no SQL where the platform cancels it (#154)                                                                                                                                  |

### perf16: how concurrency is measured, and what passes

- **Measured inside PostgreSQL, never inferred.** Each search records with the database server's clock when its search
  statement started and ended, and on which backend (`clock_timestamp()`, `pg_backend_pid()`). Overlapping those
  intervals gives how many searches PostgreSQL executed at each moment: peak, time-weighted mean, median, and the share
  of the measured window with at least 16 executing. A sampler on its own connection reads `pg_stat_activity` every
  50 ms as an independent cross-check. The number of clients is only the means: more than 16 may be needed to keep 16
  executing across the round trip (the runner is far from the database).
- **Passes only when all hold** (`scripts/catalog-tools/perf-accept.ts`, the workflow fails otherwise): people's search
  timed in the database; at least 500 searches that themselves ran with 16 or more executing (each search's own
  overlap), and their SQL p95 under 250 ms; at least 16 executing for at least 80% of the steady state (the window
  without its first and last 10%), on at least 16 backends, and seen by the sampler; at most 20% of searches empty; at
  least 70% answered by the synthetic source. The p95 per concurrency band (below 16, 16–19, 20 or more) is reported.
- **The pool is checked first.** Mode `pool-check` (read-only) and the start of every `perf16` run open 24 clients
  through the transaction pooler; each holds a server connection for 2 s, and the same server-clock overlap shows how
  many ran at once. Below 16 the run stops before anything is made public.
- **The pooler is a limit.** If the staging pool allows fewer than 16 server connections, 16 cannot execute at once and
  the run fails by design; the remedy is a larger staging pool (about 24, a hosted setting), not a weaker check. The
  sampler holds one session connection of its own.
- **What it is, and is not:** the database's capacity for people's search at 16 concurrent. It leaves out PostgREST
  (its own pool may hold fewer than 16), the app's network to the database, and a cold cache (the query set repeats).
- **Recorded:** p50, p95, p99, throughput, empty and synthetic answers, the concurrency figures, and the resource use of
  the measured rounds (`pg_stat_statements` for the search, `pg_stat_database`: blocks, cache hits, temp bytes).

### perf16: cleanup and recovery

The synthetic source `perf_synth` (invented records, staging only) is public only during the measurement. On every exit
of the run, success or failure, it is switched off (three attempts, every error shown) and then checked independently:
its scope is `off`, a signed-in person's search finds none of its records, X-Wines is still `pilot`, and the number of
users, households and wines is unchanged. If any of that does not hold, the run fails and prints the recovery:

1. Run the staging workflow in mode `perf16-cleanup` (switches the source off and runs the same checks), or
2. in the staging SQL editor: `select public.admin_catalog_provider_disable('perf_synth', 'manual recovery', '<you>');`
   then `select search_scope from public.catalog_providers where id = 'perf_synth';` must say `off`.

Production is never involved: the source and the tool exist for staging only.
