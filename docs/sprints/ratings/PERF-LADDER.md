# Search under load: the concurrency ladder and a proposed release gate

**What this is.** The owner's decision of 2026-11-28: `perf16` (people's search with 16 searches executing at once, SQL
p95 under 250 ms) stays the **growth target**, unchanged. The first go-live gets a separate, measured **release gate**.
The owner prefers SQL p95 under 250 ms with at least 4 concurrent searches, and would accept 8. This page covers the
method (`scripts/catalog-tools/ladder.ts`, staging mode `perf-ladder`), the query mix and why it is what the app sends,
how representative it is, the local results, and how to run it on staging.

**The gate below is a proposal.** It is reported by every run and enforced by none, until the owner approves it. Only
then is it recorded in `ACTIVATION.md`. **Nothing here was measured on staging.** Every number is from a local
database built like staging; the staging figures are a prediction (section 5).

## 1. Method

| What              | How                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Search            | `public.catalog_search_pilot` as the service role (pilot and staging databases only). It runs the same `private.catalog_search_impl` as people's `public.catalog_search`, over the scopes pilot + public, so on staging it searches the **100,646 real X-Wines records** (pilot there). The people's path (`--path public`) runs `public.catalog_search` with each household member's claims. **Limit 20**, what the app sends (section 2); `--limit` measures another.                                                                                                                                                                                                           |
| Levels            | N = 1, 2, 4, 8, 16. Per level, **exactly N clients in a closed loop**: each client takes the next message from one shared queue once its previous one has returned, with no think time. Fixed counts per level (default 1,000 / 2,000 / 4,000 / 4,000 / 4,000), after a 150-search warm-up that is not counted.                                                                                                                                                                                                                                                                                                                                                                   |
| Batching          | A message holds `batch` searches in one read-only transaction, each between two readings of the server's clock. From GitHub's runner the round trip to the staging region is about 150 ms (staging run 46166107062), roughly three times a search, so with one search per round trip N clients would keep only about N/4 executing. `--batch auto` picks per level, from its warm-up, enough searches per message that the round trip leaves each backend idle at most 2% of the time (1 to `--max-batch`, default 200 and at most 600, and at most searches / (8 × N), so every client sends at least 8; the production acceptance uses 600, §9a). Measured effect: section 4.2. |
| Concurrency       | **Measured in PostgreSQL**, as for perf16: each search records `clock_timestamp()` before and after itself and its `pg_backend_pid()`, and the overlap of those intervals (`perf-accept.ts` `concurrencyOf`, `overlapOf`) gives the peak, median, time-weighted mean, the share of the steady state (the window without its first and last 10%) with N executing, and the number of backends. A sampler reads `pg_stat_activity` every 50 ms on its own session: the searches (a whole message counts as active, so an upper bound) and **every other active client backend** (other load).                                                                                       |
| SQL time          | The server's clock around each search: the time PostgreSQL took for it, including its share of the CPU at that concurrency.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Client time       | Each search's SQL time plus its message's overhead (the message's round trip at the client minus the SQL time of its searches: network, pooler, begin, role, commit). Exact when the batch is 1. With a batch it is an approximation that **errs pessimistic**: every search is charged its whole message's overhead. On staging it includes the runner's round trip to eu-central-1 (about 150 ms), which the app (server-side, near the database) does not pay.                                                                                                                                                                                                                 |
| Resources         | `pg_stat_statements` for the search (calls, execution ms, shared blocks, cache hit, temp blocks) and `pg_stat_database` (transactions, blocks, temp bytes), before and after each level (`perf.ts` `snapshot`, with the pattern of the path measured), the second reading 1.5 s after the level (a backend flushes its counters at most once a second).                                                                                                                                                                                                                                                                                                                           |
| Bounds            | A 15 s statement timeout per search, and per message a `transaction_timeout` (PostgreSQL 17+, read from the server; default 120 s, `--message-timeout-ms`), both set locally. The client gives up 10 s after that: the message's searches are errors and that client stops.                                                                                                                                                                                                                                                                                                                                                                                                       |
| Valid measurement | The **exit code** follows these checks only, per level: exactly N clients; **every search sent was answered**, warm-up included (searches are counted before their message goes out, so a search without an answer is an error whether or not a failure was recorded; failures are kept by SQLSTATE); at least 600 searches at 1, 1,000 at 2, and 1,500 from 4 on; N executing in PostgreSQL (peak N and a time-weighted mean of at least 85% of N; peak N on one server clock already means N distinct backends); **no other load** (the sampler's mean of other active backends below 1). Fail-closed: a missing value fails.                                                   |
| Reports           | `ladder-c<N>.json` per level and `ladder-summary.json`: counts and timings only, with no query text, no record and no household id. Failures appear by SQLSTATE, never by message (a message can quote the query). Tested, and kept by `redact-results.ts` by name only.                                                                                                                                                                                                                                                                                                                                                                                                          |

### 1.1 Read-only, three ways

1. **Every text is built by one function** (`ladder-lib.ts` `readOnlyText`): `begin transaction read only`, the
   statements, `commit`. Each statement is checked before it is sent: a `select` calling only known read functions
   (the two searches, `set_config`, `clock_timestamp`, `pg_backend_pid`, `current_setting`, `count`, …), or a `set
local` of the role or a timeout. An admin function, a write or a second transaction is refused.
2. **Every connection is wrapped** so that it refuses to send anything else. A search connection may send only such a
   transaction or a `rollback`. The statistics session may send only reads of `pg_stat_activity`, `pg_stat_database`
   and `pg_stat_statements`, plus `reset role` and its read-only setting.
3. **The tool's own sessions run with `default_transaction_read_only = on`.** These are the statistics session (reset
   again before it is closed) and, against a local database, the search connections. Through the transaction pooler
   (staging) a session setting would reach the server connections other clients use, so there the read-only
   transaction of each message is the guarantee.

Tested with stub connections that record every statement `ladder.ts run` sends (`ladder-run.test.ts`, checked there
independently of the tool's own guard). The mutations "the inputs read calls `admin_catalog_provider_rights`" and
"`begin` instead of `begin transaction read only`" fail those tests, also with the tool's guard switched off. Locally,
the runs wrote nothing (`n_tup_ins + n_tup_upd + n_tup_del` over all tables equal before and after). The staging mode
reads the database state before and after and requires the two to be equal.

## 2. The query mix: what the app sends

**Every caller of `public.catalog_search` sends limit 20 and no filter**:

- the autocomplete: `features/wine-search/use-wine-search.ts` asks `/catalog/search?q=…&limit=${CATALOG_SEARCH.maxLimit}`
  (20) and nothing else; the route passes type, country and region through only when given;
- the scan resolver: `server/catalog/resolver.ts` calls the search with type, country and region `null` and
  `limit: CATALOG_SEARCH.maxLimit`;
- the API accepts type and country (`CatalogSearchQuerySchema`), but nothing in the app sends them.

The limit matters: in `private.catalog_search_impl` (0055) the costly word-similarity scan runs when the LIKE
candidates do not fill the page, so at limit 20 it runs for every query with 8 to 19 LIKE matches, which at limit 8 it
would not (section 4.3).

The queries are built in memory from real records of the provider (X-Wines: 40,000 read read-only, in a deterministic
random order; producer, name and region) and the wines of `eval/catalog/benchmark.json`, normalised by the app's own
`searchableQuery` (lower case, no accents or punctuation, at most 8 words and 80 characters, at least 2 characters,
`CATALOG_SEARCH`).

| Kind (bucket)  | Share | Why                                                                                                                                                                                                                                     |
| -------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prefix-2`     | 5%    | The controller searches from 2 characters (`minChars`); with a 250 ms debounce a 2-letter pause is less common than a longer one.                                                                                                       |
| `prefix-3`     | 15%   | A person typing a wine at a normal pace sends a few intermediate prefixes, then the whole query. The 3-character prefix is among the widest candidate sets.                                                                             |
| `prefix-5`     | 15%   | The same, two letters further.                                                                                                                                                                                                          |
| `prefix-8`     | 15%   | The same, the first word nearly complete.                                                                                                                                                                                               |
| `full`         | 20%   | The finished query: "producer wine", or the benchmark's own query text.                                                                                                                                                                 |
| `producer`     | 10%   | Producer only.                                                                                                                                                                                                                          |
| `typo`         | 10%   | The full query with two neighbouring letters swapped or one letter dropped, in the middle: the typo tolerance (word similarity).                                                                                                        |
| `long`         | 10%   | 7 or 8 words (the database's cut is 8): producer, name and region, as a scan reading or a full label typed in. The costliest kind.                                                                                                      |
| `filtered`     | 0%    | Type and/or country filters. No caller sends them today; kept for `--mix filtered=…` should a filter UI come.                                                                                                                           |
| **Repetition** |       |                                                                                                                                                                                                                                         |
| `hot`          | 30%   | A hot set of 30 queries (popular wines from the benchmark, the same mix of kinds), reused across households: what many people type.                                                                                                     |
| `unique`       | ~66%  | Never repeated anywhere in the run (warm-ups and all levels included), and never one of the hot set: no unique query benefits from an earlier identical one. The tool refuses to run, rather than repeat one, when the sources run out. |
| `short`        | ~4%   | The 2-character queries outside the hot set. Only a few hundred exist, so they cycle through every distinct one, in order. They are reported apart and are never counted as unique.                                                     |

The shares are exact per level (quotas by largest remainder, then a deterministic shuffle; `--seed`). Every result is
reported per kind and per repetition. Every search is for a household picked at random from all 201 seeded households
(`seed-load.sql`, read read-only).

**Households and bottles.** In the seed only **1 of the 201 households owns bottles** (200 bottles of 100 of its 300
wines); the others own 50 wines each and no bottle. So about 0.5% of the ladder's searches rank owned bottles.
Measured on its own (section 4.4), that household's searches cost 5–8% more. A production household with a cellar is
that case, so the staging prediction carries that margin.

## 3. How representative it is

- **Production-like catalogue:** the 100,646 real X-Wines records, through the same implementation as people's
  search, with what the app sends (limit 20, no filter) over many households.
- **Pessimistic on index size:** staging's search index also holds the 100,000 synthetic `perf_synth` records (scope
  off, so never returned, but in the trigram and prefix indexes). Production will not have them. The local database
  has them too.
- **The people's wrapper is not exercised on staging.** `public.catalog_search` adds a membership check
  (`private.my_household_ids()`, from the claims) and scope public only. Its extra cost was measured locally (section
  4.5): below the run-to-run noise.
- **Optimistic on cellars:** only one seeded household owns bottles (section 2).
- **Left out:** PostgREST and the app server; a cold cache (the database fits in memory: 100% cache hits, no temp
  files); concurrent writes (imports, cellar edits). On staging the sampler shows any other active backend, and other
  load fails the level.
- **Client time on staging is the runner's**, round trip to eu-central-1 included. The SQL time is the gate's measure.

## 4. Local results

**Set-up**, like staging's Micro compute: PostgreSQL 17 pinned to cores 0–1 (`taskset -c 0,1`), `shared_buffers`
256 MB, `max_connections` 60, `pg_stat_statements`. All migrations including 0055, `seed-load.sql` (201 households,
10,300 own wines), the X-Wines file imported as pilot, `perf-synthetic.sql` (100,000 records) then switched off as on
staging, `vacuum analyze`. **The load generator ran on the same cores 0–1** (cores 2–3 were taken by other work). Its
own CPU was 3–4% of one core (`client_cpu_percent`). Direct connection (no pooler), so `--batch auto` chose 8–18 searches
per message.

### 4.1 The ladder (pilot path, limit 20, `--batch auto`, two seeds)

Run A (seed 2026) and run B (seed 2027). Every level was a valid measurement: 0 errors, the concurrency reached, no
other load.

| N   | searches | SQL p50 (A / B) | SQL p95         | SQL p99     | SQL max       | SQL mean    | client p95    | per s     | in PostgreSQL: peak · median · mean · steady at N | other active |
| --- | -------- | --------------- | --------------- | ----------- | ------------- | ----------- | ------------- | --------- | ------------------------------------------------- | ------------ |
| 1   | 1,000    | 4.0 / 4.2 ms    | 20.6 / 19.8     | 40.4 / 28.8 | 100 / 103     | 6.6 / 6.5   | 21.6 / 21.2   | 149 / 150 | 1 · 1 · 0.98 · 98%                                | 0            |
| 2   | 2,000    | 4.7 / 4.9       | 21.8 / 21.0     | 33.4 / 39.3 | 148 / 141     | 7.2 / 7.3   | 22.6 / 22.1   | 270 / 265 | 2 · 2 · 1.95–1.96 · 96%                           | 0            |
| 4   | 4,000    | 8.7 / 8.9       | **43.8 / 42.3** | 67.0 / 64.0 | 262 / 223     | 14.3 / 14.3 | 48.2 / 47.5   | 273 / 273 | 4 · 4 · 3.91–3.92 · 93%                           | 0            |
| 8   | 4,000    | 16.7 / 17.0     | **88.9 / 88.3** | 133 / 142   | 417 / 433     | 28.2 / 28.8 | 102.0 / 98.2  | 275 / 266 | 8 · 8 · 7.68–7.77 · 76–82%                        | 0            |
| 16  | 4,000    | 33.6 / 33.7     | 188.1 / 181.9   | 267 / 263   | 1,082 / 1,191 | 58.4 / 59.5 | 209.3 / 204.8 | 263 / 256 | 16 · 16 · 15.3–15.4 · 57–60%                      | 0            |

The sampler agreed (mean active 1.0, 1.9, 3.9, 7.6–7.8, 15.2–15.4). Throughput saturates at about 255–275 searches/s from
N = 2: both cores are busy, and each step up in N roughly doubles the latency. This is processor sharing, as in
`PERF-OPTIMISATION.md` section 5.

**Resources per search** (run A, `pg_stat_statements`): execution 6.5 / 7.1 / 14.1 / 27.8 / 57.6 ms at N = 1 / 2 / 4
/ 8 / 16, about 660–810 shared blocks, 100% cache hits, 0 temp blocks; `pg_stat_database` 0–19 blocks read, 0 temp
bytes.

**Per bucket** (SQL p50 / p95 ms, run A; run B within a few ms):

| Bucket   | c1          | c2          | c4          | c8           | c16           |
| -------- | ----------- | ----------- | ----------- | ------------ | ------------- |
| prefix-2 | 6.3 / 21.1  | 4.7 / 16.8  | 5.0 / 36.8  | 1.1 / 78.0   | 37.6 / 154.0  |
| prefix-3 | 4.7 / 20.2  | 4.7 / 19.9  | 8.6 / 40.5  | 14.8 / 82.8  | 30.8 / 176.8  |
| prefix-5 | 1.3 / 5.7   | 1.4 / 7.9   | 2.2 / 15.3  | 2.1 / 31.0   | 2.6 / 79.2    |
| prefix-8 | 1.5 / 5.3   | 1.7 / 8.5   | 3.4 / 14.4  | 3.1 / 29.6   | 21.3 / 54.8   |
| full     | 6.4 / 23.7  | 9.0 / 26.5  | 17.4 / 55.4 | 33.7 / 102.1 | 68.4 / 204.2  |
| producer | 2.1 / 10.7  | 4.5 / 18.2  | 7.8 / 31.5  | 15.3 / 63.0  | 32.9 / 116.7  |
| typo     | 3.8 / 14.3  | 5.4 / 21.7  | 14.2 / 43.3 | 29.8 / 83.6  | 59.5 / 183.7  |
| long     | 14.5 / 34.2 | 14.5 / 26.9 | 30.5 / 56.5 | 60.2 / 115.8 | 124.3 / 237.3 |
| hot      | 3.9 / 21.2  | 3.2 / 20.3  | 8.1 / 44.0  | 16.4 / 92.4  | 33.0 / 187.5  |
| unique   | 3.8 / 20.3  | 4.8 / 22.5  | 9.1 / 45.4  | 17.0 / 89.5  | 34.0 / 189.2  |
| short    | 5.0 / 13.8  | 4.3 / 9.6   | 1.9 / 12.5  | 0.9 / 38.4   | 33.0 / 70.9   |

`long`, `full` and `typo` (the trigram and word-similarity scans) are the expensive kinds. Prefixes of 5 and 8
characters are a few milliseconds. The hot set costs the same as the unique queries. About 0.1–2.2% of searches return
nothing.

### 4.2 Batching: the same ladder with one search per message

With `--batch 1` the client (on the same two cores) leaves PostgreSQL short of N between messages: a time-weighted mean
of 3.3 at 4, 6.3 at 8 and 11.8 at 16. That run is **not valid** and exits 1, by design. Where both modes reach N (1 and
2), batch 1 is **slower by about 5–10%** (p95 21.6 against 20.6 ms at 1, 24.0 against 21.8 ms at 2; mean +5% and
+17%). That is the per-message cost of begin, role and commit, and the client's own CPU on the same cores. So
**batching changes a search's SQL time by up to about 10%, in the optimistic direction**. At 4 and above, batch 1
reports a lower p95 at 16 (169 against 188 ms), because fewer searches were really executing.

### 4.3 Limit 20 against limit 8

The same mix and seeds at limit 8. Both valid.

| N   | SQL p95, limit 20 (A / B) | SQL p95, limit 8 (A / B) | SQL mean, 20 / 8 (A) | execution per search, 20 / 8 (A) | shared blocks per search, 20 / 8 |
| --- | ------------------------- | ------------------------ | -------------------- | -------------------------------- | -------------------------------- |
| 1   | 20.6 / 19.8 ms            | 21.7 / 19.7 ms           | 6.6 / 6.4            | 6.5 / 6.3 ms (+3%)               | 809 / 727 (+11%)                 |
| 2   | 21.8 / 21.0               | 22.1 / 21.1              | 7.2 / 7.0            | 7.1 / 6.9 (+3%)                  | 808 / 733 (+10%)                 |
| 4   | 43.8 / 42.3               | 46.1 / 43.0              | 14.3 / 13.9          | 14.1 / 13.7 (+3%)                | 707 / 633 (+12%)                 |
| 8   | 88.9 / 88.3               | 84.0 / 87.4              | 28.2 / 24.8          | 27.8 / 24.5 (+13%)               | 664 / 587 (+13%)                 |
| 16  | 188.1 / 181.9             | 182.3 / 182.2            | 58.4 / 53.5          | 57.6 / 52.7 (+9%)                | 679 / 604 (+12%)                 |

At limit 20 each search does 3–13% more work and reads about 11–13% more buffers. The p95 is within noise up to 4, and
up to 6% higher at 8 and 16. The largest effect is where the review expected it, in `producer`: at 4 its p50 is 7.8
against 2.6 ms and its p95 31.5 against 23.7 ms, because a producer name often has 8–19 LIKE matches, so at limit 20
the word-similarity scan runs. With the earlier mix (limit 8, filters, no `long` or `prefix-2`) the same database gave
p95 38.9–43.3 ms at 4 and 79.2–81.2 ms at 8: the new numbers are about 5–10% higher.

### 4.4 The household with bottles

The same mix, every search for the one household that owns bottles (`--households with-bottles`). Measured at 1 and 4:

| N   | all households: SQL p95 / mean, execution | with bottles: SQL p95 / mean, execution |
| --- | ----------------------------------------- | --------------------------------------- |
| 1   | 20.6 / 6.6 ms, 6.5 ms                     | 21.6 / 7.1 ms, 7.0 ms (+5–8%)           |
| 4   | 43.8 / 14.3 ms, 14.1 ms                   | 47.5 / 15.4 ms, 15.2 ms (+8%)           |

### 4.5 The people's wrapper: pilot path against people's path

On the **same visible records** (locally only: X-Wines switched to public for the comparison and back to pilot after,
the synthetic source off, a member added to each local household), with the same queries and households (seed 2026),
limit 20, batch 8, alternating A–B–A–B:

| N   | pilot SQL mean / p95 (A, B) | people's SQL mean / p95 (A, B) | people's − pilot, mean (A, B) | p95 (A, B)    | shared blocks per search (pilot / people's) |
| --- | --------------------------- | ------------------------------ | ----------------------------- | ------------- | ------------------------------------------- |
| 1   | 7.6 / 23.4, 6.9 / 21.5 ms   | 7.3 / 22.4, 7.0 / 21.3 ms      | −0.3, +0.1 ms                 | −1.0, −0.2 ms | 816.2 / 815.2                               |
| 4   | 14.7 / 46.0, 14.5 / 45.4    | 13.6 / 41.4, 13.7 / 42.0       | −1.1, −0.8                    | −4.6, −3.4    | 735.3 / 734.3                               |
| 8   | 28.7 / 92.7, 27.6 / 88.2    | 27.1 / 87.5, 29.2 / 92.4       | −1.6, +1.6                    | −5.2, +4.2    | 658.4 / 657.3                               |

The wrapper's extra cost is **below the run-to-run noise**: within ±1.6 ms mean and ±5 ms p95, with the sign
changing between pairs. Both paths returned the same number of empty results, and the people's path read one shared
block fewer per search (its membership check replaces the pilot's household lookup). So the pilot path on staging is a
fair stand-in for people's search.

## 5. Predicted staging numbers (a model, not a measurement)

**Model** (from `PERF-OPTIMISATION.md` section 5): the search is CPU-bound.

- Staging's one-client times were 2–3.7× the local ones in earlier runs: 1.6–2.3× for the prefix buckets, 3.0–3.5× for
  the trigram-heavy ones. With perf16's query set that was about 13 ms locally against 48 ms on staging, mean at one
  client.
- Under contention, staging's shared vCPUs lose more than the local cores: a contention factor k of 1.42 on staging
  against 1.1 locally, each calibrated on one or two points.
- So staging p95(1) ≈ local p95(1) × r, and staging p95(N ≥ 2) ≈ local p95(N) × r × 1.29, with r = 2 to 3.7.
- A household with bottles adds 5–8% (section 4.4).

| N   | local SQL p95 (A, B) | predicted staging SQL p95 | with a cellar (+8%) | against 250 ms             |
| --- | -------------------- | ------------------------- | ------------------- | -------------------------- |
| 1   | 19.8–20.6 ms         | ~40–76 ms                 | ~43–82 ms           | under                      |
| 2   | 21.0–21.8            | ~54–104                   | ~58–112             | under                      |
| 4   | 42.3–43.8            | **~109–209**              | **~118–226**        | under (the proposal)       |
| 8   | 88.3–88.9            | **~228–424**              | ~246–458            | likely over (the fallback) |
| 16  | 182–188              | ~470–900                  | ~505–970            | over (perf16's gap)        |

- **Client time** on staging should be about SQL plus 150 ms (the runner's round trip).
- **Throughput** should be about 55–105 searches/s.
- **Duration:** about 15,000 measured searches plus 750 warm-up, so roughly 3–7 minutes plus the checks, well within
  the step's 75 minutes and the 35 minutes asked for.

**Reading it:** if the model holds, the proposal (250 ms at 4) passes on staging's Micro compute, with a thin margin at
the top of the range. 8 is likely over. The staging run decides. The model is the weak part: r and k come from few
points, and shared vCPUs can be throttled under sustained load (not verified).

## 5a. Staging, measured (run 46202256528, 2026-11-29, Micro, main 9d4fddc)

Pilot path over the real X-Wines records, limit 20, the mix of §2, all 201 seed households. Every level valid: exactly
N clients, 0 errors (0 of 15,000), N executing in PostgreSQL (peak N, mean 3.78 at 4, 7.73 at 8, 15.48 at 16), no other
load (other active backends mean 0). Staging's state before and after the run identical (X-Wines pilot, `perf_synth`
off, counts unchanged). SQL time only: not the HTTP experience.

| N   | SQL p50 | SQL p95    | SQL p99  | SQL mean | Searches/s | Shared buffers per search |
| --- | ------- | ---------- | -------- | -------- | ---------- | ------------------------- |
| 1   | 21 ms   | 96 ms      | 134 ms   | 34 ms    | 28         | ~1,545                    |
| 2   | 31 ms   | 131 ms     | 162 ms   | 47 ms    | 40         | ~1,547                    |
| 4   | 56 ms   | **270 ms** | 347 ms   | 93 ms    | 40         | ~1,462                    |
| 8   | 119 ms  | **533 ms** | 684 ms   | 190 ms   | 41         | ~1,432                    |
| 16  | 238 ms  | 1,097 ms   | 1,352 ms | 386 ms   | 40         | ~1,432                    |

Per kind at 4 concurrent, SQL p95: prefix-5 and prefix-8 ~64 ms, producer 140 ms, prefix-3 170 ms, typo 269 ms, full
311 ms, long 319 ms. Throughput is flat at ~40/s from 2 concurrent on: the database's CPU is the limit (cache hits
100%, no temp files).

**The proposed gate is not met on staging:** SQL p95 270 ms at 4 concurrent (proposal: under 250 ms); 533 ms at 8.

**Staging against production.** Staging's search index also holds 100,000 synthetic records (`perf_synth`, scope off)
that production will not have. Measured locally on the same data with and without them (two seeds, levels 1–8): without
them a search reads ~15% fewer buffers, takes 7–10% less execution time, and SQL p95 is 9–12% lower at 4 and 8
concurrent; a freshly rebuilt index alone gains nothing measurable. Applied to staging, an estimate (not a
measurement) for production on Micro: SQL p95 ~240–250 ms at 4 concurrent, ~490 ms at 8. Staging reads about twice
the buffers per search of the same data locally; the cause is not established.

**Found on the way:** removing a provider's records is slow. The foreign key from `private.catalog_search_entries` to
the records has no plain index on `record_id` (the unique index on it is partial), so each deleted record scans the
search table (~17 ms per record locally; a temporary index made it 2.3 s for 100,000). This matters only for the
rollback row "the data: a reviewed migration deleting the provider's rows" in `ACTIVATION.md`, which is not a step of
the release: switching the source off deletes nothing.

## 6. The proposed release gate (pending the owner's approval)

> **release gate (proposal): SQL p95 < 250 ms at 4 concurrent; at 8 reported**

- **How it is judged:** on the SQL p95 of all measured searches of the level, and only when that level's measurement
  is valid (every search answered, N executing in PostgreSQL, enough searches, no other load). Otherwise the verdict
  is "not measured".
- **Parameters:** the thresholds are `--gate-p95`, `--gate-level` and `--gate-report`.
- **Reported, not enforced:** the run's exit code fails only when the measurement is not valid, never because of the
  gate. Enforcing it, or choosing 8 instead of 4, is the owner's decision. After approval it is recorded in
  `ACTIVATION.md`.
- **perf16 is unchanged:** 16 at once with SQL p95 under 250 ms (`perf-accept.ts`) stays the growth target.

## 7. How to run it

**Locally** (a database built as in section 4):

```bash
cd scripts/catalog-tools
taskset -c 0,1 pnpm exec tsx ladder.ts run --db "postgresql://postgres@127.0.0.1:<port>/postgres?sslmode=disable" \
  --set ../../eval/catalog/benchmark.json --out-dir <dir>   # --path public, --limit 8, --households with-bottles, --batch 1
pnpm exec tsx ladder.ts judge --summary <dir>/ladder-summary.json    # the same verdict from the summary
```

**On staging:** Actions → _Staging catalogue (manual)_ → Run workflow on `main`, mode **perf-ladder**, with the
project ref typed, then approve. The run (staging-pilot.sh `perf-ladder`), in order:

1. The guard and the staging check.
2. X-Wines must hold 100,646 active records.
3. The state is read: X-Wines must be pilot, and the synthetic source must not be shown.
4. The pool probe: N server connections at once.
5. `ladder.ts run` with `--path pilot --batch auto`, limit 20.
6. The state again, which must be equal.
7. `ladder.ts judge`.
8. The staging check again.

Nothing is made public and nothing is written. If perf16 left the synthetic source public, the run refuses: run
`perf16-cleanup` first.

**Variables for a hand run only:** `LADDER_LEVELS`, `LADDER_BATCH`, `LADDER_GATE_P95`, `LADDER_GATE_LEVEL` and
`LADDER_GATE_REPORT` are read by `staging-pilot.sh` when it is run by hand. The workflow does not pass them, so its
runs use the defaults (1, 2, 4, 8, 16; auto; 250 ms at 4, 8 reported).

**Artifacts:** `ladder-c<N>.json`, `ladder-summary.json`, `ladder-state-before/after.json`, `pool-probe.json` and the
staging checks, counts and timings only.

**Effect on other staging users.** While levels 8 and 16 run (about 1–3 minutes), the ladder holds 8 or 16 of the
transaction pooler's server connections, and the database's 2 vCPUs are saturated. The pool probe saw 24 server
connections at once in run 46166107062. Anyone using staging at that moment (the staging app, another run) sees slow
queries and may wait for a pooler connection. The workflow's concurrency group already keeps a second catalogue run
from overlapping; other users should avoid that window. The level's other-load check fails the measurement if they do
not.

## 8. Not verified

- Nothing on staging: the predicted numbers are a model (section 5).
- How the transaction pooler handles read-only transactions of up to 200 searches. It holds the server connection for
  the message, and the pool probe checks that N connections are available.
- That staging runs PostgreSQL 17 (the tool reads the version and sets `transaction_timeout` only from 17; below that
  the client-side timeout is the only per-message bound).
- Whether staging's shared vCPUs are throttled under several minutes of sustained load.
- PostgREST, the app server and its network to the database are outside the measurement.

## 9. The hidden path: the production acceptance (ACTIVATION.md B6.5)

Before C3 the X-Wines provider is in scope `off` in production: people's search cannot return its records and the
pilot search refuses production. `--path hidden` measures the same search code over them anyway:

- **What it calls.** `private.catalog_search_impl(household, q, type, country, null, 20, array['off'])`, the function
  both `public.catalog_search` and `public.catalog_search_pilot` run, with only the scopes changed. In migration 0055
  the scopes decide which sources' records may be candidates (`shown`: `search_scope = any (p_scopes)`, and the rights
  check only for `public`), applied inside both candidate scans and again where rows are scored; a record with a
  verified link is excluded in all three places whatever its scope. So with `array['off']` an off provider's records
  are candidates exactly as a public provider's are with `array['public']`. The difference: `array['off']` also holds
  every other source still off, and not the sources already public. The summary reports both counts (`sources`).
- **As whom.** No API role may call the implementation; each message sets `set local role none` (the connection's
  own login role, its owner, as the SECURITY DEFINER wrappers run it), without a person's claims. The mix, the limit
  (20), the households (real ones, read-only; ids never leave the tool) and the levels are those of the other paths.
- **Read-only.** The guard of §1.1 accepts the implementation only when its last argument is `array['off']`, and
  `set local role none` as the only new setting; every message is still one read-only transaction. The tool refuses
  the path unless the provider's scope is `off`.
- **Production.** `--production <ref> --confirm <ref>` (the hidden path only): the statistics session connects as the
  other production tools do (`production.ts`); the search connections pass the same checks on the approved session URL
  and then use the same project's transaction pooler (6543), because 16 searches and the statistics session need more
  clients than the session pooler allows (15 on Micro). Run by `production-run.sh acceptance` with the benchmark through
  the same path (`benchmark.ts --path hidden`, no household) and the state before and after (`acceptance.ts`).
- **Tested** with stub connections (`ladder-run.test.ts`, `ladder.test.ts`), the mode end to end with stubbed
  production tools (`acceptance-e2e.test.ts`), and once against a local database (all migrations, 201 synthetic
  households, 6,000 invented records of the fixture provider in scope off): every level valid, nothing written
  (`n_tup_ins + n_tup_upd + n_tup_del` equal before and after), a signed-in person's search finds none of the
  records while the hidden path finds them. Not run on staging or production.

### 9a. The first production run was not valid: the batch limit (2026-11-30)

**What happened.** The first B6.5 run (GitHub Actions run 46428367359, mode `acceptance`) exited 1 with
`acceptance measurement: NOT VALID`. Exactly one validity check failed: at level 1, `1 executing in PostgreSQL at once
(… mean at least 85% of 1)`. Every other check passed. The run stays **not valid**: its numbers are indicative only and
are not acceptance evidence (they are in the run's log, not in this repository). B6.5 is **not done**.

**The cause: a limit of the measurement, not of the database or the app.** With `--batch auto` each client sends
messages of `batch` searches; between two messages its backend is idle for the round trip to the runner. The rule picks
a batch that hides that round trip, but caps it at `min(200, searches / (8 × N))` so each client sends at least 8
messages. The mode ran with the default 1,000 searches at level 1, so the cap was 125. When a search is fast compared
with the runner's round trip (production's searches are faster than staging's, where the same batch hides the trip
with room to spare), 8 messages of 125 searches with 7 round trips between them cannot keep one backend 85% busy. A
simulation of that timeline through `concurrencyOf` reproduces the failure (`ladder.test.ts`). Level 2 passed only on
a mean rounded to two decimals: a second finding, fixed below.

**Not an infrastructure problem** (no error, the pooler gave every level its connections, no other load); **not a
fault in the app's search** (the faster the searches, the more the round trip shows); **not a fault in the code as
specified** (the rule did what it says): a limit of the measurement's design for fast searches over a long round trip.

**The fix** (no criterion changed: 85%, at least 8 messages per client, the release gate and perf16 as before):

- `production-run.sh acceptance` passes `--searches 4000,4000,4000,4000,4000 --max-batch 600`.
- `ladder.ts --max-batch` (1 to 600, default **200**): the cap becomes `min(maxBatch, searches / (8 × N))`
  (`ladder-lib.ts batchCap`). Only the acceptance asks for 600; the staging `perf-ladder` mode passes neither flag, so
  its batches are exactly what they were. A fixed `--batch` is limited to 600 as well, and `--max-batch` beside a fixed
  `--batch` is refused.
- The checks read **unrounded** values: `concurrencyOf` keeps `exact` (mean, shares) beside the rounded fields, and the
  ladder's occupancy check and perf16's steady-state check compare those, so a value just under a threshold can no
  longer round up to pass; the detail prints the unrounded value. A report written before `exact` existed fails those
  checks and says so ("report predates unrounded values: re-run").

**Expected effect** (simulated timelines through the real `concurrencyOf` and checks, `ladder.test.ts`, with
illustrative values: 10 ms per search at 1 client, a 400 ms round trip): level 1 goes from batch 125 (not valid) to
batch 500, level 2 from 125 to 250, levels 4, 8 and 16 keep their batches (125, 62, 31); every level over 90% busy with
at least 8 messages per client. The same settings stay valid with searches twice as fast over a shorter trip, or the
same searches over a 1.5× longer trip; well beyond that (2 ms searches over a 500 ms trip) the check still fails closed.

**Costs and limits of bigger messages.** A message of 600 searches is one read-only transaction of ~1,800 short
statements, ~200 KB of text; on the local database 4,800 searches in messages of 600 ran with no error, each search
still timed on its own between two `clock_timestamp` readings. A message of a few hundred fast searches takes seconds:
far inside the statement timeout (15 s per search) and the message and transaction timeout (120 s). The run measures
20,000 searches instead of 15,000; the extra 5,000 are at levels 1 and 2 (one or two backends busy), so the run takes
about a minute longer and is no heavier at its peak. Not verified until the next run: that the transaction pooler
passes a ~200 KB message (a refusal would show as failed searches: not valid, nothing written).

**The next run (2026-11-30, run 46449726353) was valid** at every level with these settings: no failed search, the
messages of several hundred searches passed the transaction pooler, and every criterion of the release gate was met;
the owner accepted B6.5 on it. The figures are in the run's log, not here (CLAUDE.md).
