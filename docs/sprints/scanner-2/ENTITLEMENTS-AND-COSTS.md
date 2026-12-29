# Scanner 2.0: entitlements, costs and security

What the server decides about scanning since Scanner 2.0, what it does not decide, what a scan costs, and how to
switch any of it on. Nothing in this document is switched on by merging or by running the migration: with no setting
changed, every person scans exactly as before.

No price, plan or subscription is sold anywhere in the code. "Premium" here is a mark on a household that only
someone with database access can set. Whether, when and for how much it is offered is an owner decision that has not
been taken.

## 1. The three ways to scan

| Mode     | On the screen | Server side                                                                                                       |
| -------- | ------------- | ----------------------------------------------------------------------------------------------------------------- |
| `single` | Scan          | `POST /api/v1/scans`, one photo. Open to everyone, bounded by the scan allowance (§3).                            |
| `batch`  | Bulk Scan     | A **scan session**: `POST /api/v1/scan-sessions`, then `POST /api/v1/scans` with `sessionId` for each photo (§2). |
| `smart`  | (planned)     | Does not exist. `GET /api/v1/scan-sessions/access` always answers `smart: { allowed: false }`.                    |

The rules are pure functions in `packages/domain/src/scan-plan.ts` (`scanAccessOf`, `scanAllowanceOf`). The database
function `scan_session_start` applies the same rule again when a batch is really started.

## 2. The entitlement boundary

### What is enforced on the server

| Rule                                                                                                                     | Where                                                                                                               | Verified by                                                          |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Under the `premium` policy only a Premium household, or one with intro batches left, starts a batch                      | `public.scan_session_start` (one transaction, the household's plan row locked)                                      | DB test, unit tests                                                  |
| An intro batch is used up exactly once per started batch, also when two starts arrive at once                            | the same lock; a start repeated before any photo returns the same session                                           | DB test                                                              |
| A session belongs to the person who started it, in that household                                                        | every session function matches session, household and person, and re-checks membership                              | DB test, e2e spec (written, see §9)                                  |
| A session takes at most **30 different photos**: the 20 the screen holds at a time, and 10 for photos removed or retaken | `public.scan_session_note` (session row locked) and a table constraint                                              | DB test; 50 simultaneous photos on a throwaway database: 30 accepted |
| One photo is read at most **3 times** in a session (so at most 90 readings a session)                                    | the same function, `private.scan_session_items`, and a table constraint                                             | DB test; 12 simultaneous re-readings: 2 accepted after the first     |
| A refused photo costs nothing                                                                                            | the session is asked before the upload limit, the storage, the budget and the model                                 | unit test (`server/scan-sessions/service.test.ts`)                   |
| Paid readings per person per hour (the scan allowance), by plan                                                          | `consume_app_rate_limit` (service role), bucket `scans`                                                             | existing tests; the plan-aware part by unit test                     |
| The platform AI budget (daily/monthly), for everyone together                                                            | `server/ai/budget.ts`, unchanged                                                                                    | existing tests                                                       |
| Under the `premium` policy nothing fails open                                                                            | `server/scan-sessions/service.ts`: no service key, no migration or a failing database means "unavailable" / refused | unit test                                                            |
| Bottles are added once per idempotency key                                                                               | `public.add_bottles_once` (§6)                                                                                      | DB test; 8 simultaneous adds with one key: 1 added, 7 replayed       |

### What is NOT enforced, said plainly

- **A person without Premium can still send many single scans.** `POST /api/v1/scans` without a `sessionId` is the
  free single scan and must stay open. A client that sends 20 of them in a row has, in effect, scanned a batch; the
  server cannot tell a careful person from a script, and does not try. What bounds it is the scan allowance (200 paid
  readings an hour by default) and the upload limit (500 an hour by default), both technical safety limits (§13).
- So what Premium protects is: **the session endpoints** (the Bulk Scan experience the app offers: a server-side
  batch with its counts and completion), **the allowance** (a deployment may give Premium more readings per hour, or
  the free plan fewer), and **the intro allowance**. It is a product boundary with a cost ceiling, not a technical
  wall around the model.
- If the owner wants a hard wall, the lever is `CELLR_SCAN_ALLOWANCE_FREE`: a free allowance below 20 makes a batch
  of 20 impossible to imitate within the hour. That changes single scanning for free users too, so it is a separate
  decision.
- The batch `summary` (wines added, skipped…) is what the client says. The paid work (`modelCalls`, `cacheHits`,
  `textHits`, `photoCount`, `readings`) is counted by the server and never taken from the client.
- A session admitted under one policy stays valid until it ends (at most 7 days) if the policy changes meanwhile.
- With the `open` policy and no service key or no migration, a `sessionId` on a scan is ignored and the cap (20 photos at a time) is
  the client's own, as it was before Scanner 2.0.

## 3. Configuration

Server-side environment variables, read in `apps/web/src/lib/scan-bulk-gate.ts` through `getScanGate()`
(`server/env.ts`). Names only; none of them is a secret.

| Variable                        | Values                        | Unset or nonsense                                                                                                                    |
| ------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `CELLR_BULK_SCAN`               | `open`, `premium`             | Unset or empty: `open` (today's behaviour). **Any other value: `premium`** (fails closed: someone meant to restrict it and mistyped) |
| `CELLR_BULK_SCAN_INTRO_BATCHES` | whole number 0–100            | 0. Only read under `premium`: batches a household without Premium may start for free                                                 |
| `CELLR_SCAN_ALLOWANCE_FREE`     | whole number 1–500 (per hour) | 200 (was 40 until the rate limit improvement, §13). Larger numbers are capped at 500; there is no value for "unlimited"              |
| `CELLR_SCAN_ALLOWANCE_PREMIUM`  | whole number 1–500 (per hour) | 200                                                                                                                                  |

While both allowances are equal (the default) no plan is read for a scan and no extra database call is made. When
they differ and the plan cannot be read, the smaller of the two applies. Both plans spend from the same `scans`
bucket, so changing a setting never resets anyone's hour.

Sessions need the service role key the app already uses for its other privileged work
(`apps/web/src/server/privileged/`).

## 4. Granting Premium

There is no screen and no API for it. Someone with database access runs, for one household:

```sql
select public.scan_plan_set('<household id>', 'premium');  -- and 'free' to take it away
select public.scan_plan_of('<household id>');               -- {"plan": …, "batchesStarted": …}
```

Both functions are for the service role (and the SQL editor's owner role) only. Running them on production is a
production change and needs the owner's approval like any other. `setScanPlan` in
`server/privileged/scan-sessions.ts` wraps the first for a future admin action; no route calls it.

`batchesStarted` counts only batches that the intro allowance let through (a free household under the `premium`
policy). Batches under `open`, or by a Premium household, do not use it up, so switching the policy later does not
find every beta household with its intro batches already spent.

## 5. The API

All routes need a signed-in person (`authed`); errors use the existing codes of `packages/domain/src/errors.ts` with
their default messages. No new error code was added.

| Route                                                   | Answer                                                                                                                                                                                            | Errors                                                                                                                                                                                                                                     |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/v1/scan-sessions/access`                      | 200 `ScanAccess`                                                                                                                                                                                  | 404 no household yet                                                                                                                                                                                                                       |
| `POST /api/v1/scan-sessions` (body `{}` or none)        | 201 `{ session: { id, limit, expiresAt } }`, or `{ session: null }` when the policy is open and no sessions exist here                                                                            | 403 `FORBIDDEN`: Premium required, or (policy `premium`) the server cannot check. `access` says which                                                                                                                                      |
| `POST /api/v1/scans` + `sessionId`, `sessionItem?`      | 200 the scan result, unchanged                                                                                                                                                                    | 404 `NOT_FOUND`: not your open session (someone else's, completed, replaced, expired). 409 `CONFLICT`: it took 30 different photos. 429 `RATE_LIMITED` with `retryable: false`: this photo was read 3 times. 422: an id that is not a UUID |
| `POST /api/v1/scan-sessions/{id}/complete`              | 200 `{ status: "completed", photoCount, readings, modelCalls, cacheHits, textHits }`                                                                                                              | 404 not yours / none; 409 replaced or expired before completion; 422 anything but the five counts                                                                                                                                          |
| `POST /api/v1/bottles` + `idempotencyKey?`              | 201 `AddBottlesResult`; a repeat has the same `bottleIds` and `replayed: true`; a repeat that asks for something else also has `replayedDifferent: true` and describes the bottles as first added | 409 a taken spot, as before                                                                                                                                                                                                                |
| `GET /api/v1/scan-sessions/{id}/items`                  | 200 `{ status: "open" \| "completed" \| "expired", pending, items: [{ item, readings, result \| null }] }`: the photos of the batch and the answer kept for each (§12). Free, reads only          | 404 `NOT_FOUND`: not your batch, not a UUID, or no batches are kept here                                                                                                                                                                   |
| `POST /api/v1/bottles/lookup` `{ keys: uuid[] }` (1–30) | 200 `{ adds: [{ key, result: AddBottlesResult \| null }] }`: only the keys whose bottles are already in this household (`result: null`: added, and removed since). Reads only                     | 422 no keys, more than 30, not UUIDs                                                                                                                                                                                                       |

`sessionItem` is the client's own UUID for a photo. A reading of an item the session already knows is not a new
photo. Without `sessionItem` every call counts as a new photo.

**The screen holds 20 photos at a time; the server bounds a session at 30 different photos and 3 readings each.**
A photo that was removed or retaken was still uploaded (and perhaps read), so it keeps counting on the server;
`SCAN_BATCH_RETAKES = 10` is the room for that (`SCAN_BATCH_LIMIT + SCAN_BATCH_RETAKES = 30`, in
`packages/domain/src/scan-plan.ts`). `session.limit` stays 20: it is what the tray holds. The hard ceiling of paid
readings in one session is therefore 30 × 3 = 90.

A person has one open session per household. Starting again before any photo was sent returns the same session;
starting again after that closes the old one and opens a new one.

User-facing sentences for these refusals are in the `scanAccess` namespace of `apps/web/messages/{en,nl}.json`.

## 6. Adding bottles exactly once

`POST /api/v1/bottles` takes an optional `idempotencyKey` (UUID). `public.add_bottles_once` claims the key, inserts
the bottle rows and stores the answer in one transaction, **as the signed-in person**: the insert passes the same
row-level security, column grants and triggers as the plain insert. A repeat returns the stored answer and inserts
nothing; the steps after an insert (`recordScanOutcome`, `recordCatalogConfirmation`) run only with the request that
added the bottles.

- A taken rack spot still raises the unique violation (`23505` → `CONFLICT`), the service's retry loop still takes
  the next free spots, and the failed attempt leaves no key behind.
- The repeat is recognised before spots are worked out, so the spot the first try took does not turn the retry into
  "that spot was just taken".
- The key is stored with a SHA-256 of the request. A key is only kept once its bottles are in, so a known key always
  means "already added". The same key with **another** request (the first answer was lost and the person changed the
  quantity, place or price before retrying) therefore adds nothing and answers 201 with the stored result of the
  first add, `replayed: true` and **`replayedDifferent: true`**: the wine, year, place and bottle ids in that answer
  are read back from the bottles as they were added, not taken from the new request, so the screen can say "these
  bottles were already added, as shown". A reused key never inserts.
- Stored with a key: bottle ids and placement numbers. No wine, no price, no text.
- Before the migration is applied the key is ignored and bottles are added the plain way.

## 7. What is stored, and for how long

| Table (all in `private`, no API access)  | Holds                                                                                | Kept                                                                                                                         |
| ---------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `household_scan_plans`                   | plan, intro batches used                                                             | With the household                                                                                                           |
| `scan_sessions`                          | who, household, status, counts, a five-number summary, timestamps                    | Open for at most 7 days; deleted 30 days after completion or expiry                                                          |
| `scan_session_items`                     | the client's id per photo and its number of readings                                 | With its session                                                                                                             |
| `scan_session_items.image_id`, `.result` | the answer of the photo's latest settled reading, as `POST /scans` returned it (§12) | Cleared when the batch is completed; of an expired or replaced batch by the next daily purge; at the latest with the session |
| `bottle_add_requests`                    | key, request hash, bottle ids and placement numbers                                  | 30 days                                                                                                                      |

With one exception (the stored answer of a reading, §12: the label facts read and the names of the wines it may be,
the household's own data) no label text, wine name, photo, file name or price is stored in any of them; the summary and the stored answers
are checked in the database to hold whole numbers only (`private.scan_counts_ok`). Everything is deleted with the
household; a session also with the account of the person who started it.

The pg_cron job `scan-sessions-purge` runs `public.scan_sessions_purge()` daily at 03:17 UTC. Nothing depends on it
for correctness: an expired session is refused whether or not the job ran. Where pg_cron is missing the migration
warns and the function must be scheduled by hand.

Per finished batch the server logs one line, `scan_session_completed`, with counts only (no id of a person,
household, session or photo).

## 8. Rollout and rollback

Order matters only for the `premium` policy:

1. **Merge and deploy the app.** Without the migration and with no variable set: no change. `POST /scan-sessions`
   answers `{ session: null }`, an `idempotencyKey` is ignored.
2. **Apply migration `20261210000060_scan_sessions.sql`** by the one workflow of `docs/MIGRATIONS.md` §2 (owner's
   approval; never by hand). From then on, under the `open` policy, batches are counted on the server, capped at 20
   photos, and adds with a key are idempotent. Still nobody is refused a batch.
3. **Only then, and only by owner decision, set `CELLR_BULK_SCAN=premium`** (and an intro allowance if wanted) and
   redeploy. Setting it before step 2 refuses Bulk Scan for everyone (`unavailable`): fail closed, by design. **Not
   before one batch of the iPhone app counts once**: it starts up to eight for its 150 photos, and each would count as an
   intro batch (register risk `R-SCN-2`, `docs/mobile/KEPT-BATCH.md`).
4. Grant Premium per household (§4).

Rollback, in the reverse order: unset `CELLR_BULK_SCAN` (everything is open again at the next deploy); roll the app
back if needed (the tables are then simply unused). The migration is not rolled back in a hurry; if it must go, its
header lists the statements. Dropping it loses batch history, plans and keys, and no bottle.

## 9. Cost model

**These are estimates from the code's own price table (`apps/web/src/server/ai/pricing.ts`, version
`openai-2026-10-25`), not measured production figures and not the provider's invoice.** Measured use per call is in
`public.ai_usage`; per batch, `scan_sessions.model_calls` says how many paid calls a batch really made.

### One paid reading

The label request (`server/scans/service.ts`, task `label_extraction`): the vision model (default `gpt-6-luna`), one
high-detail image, `maxOutputTokens: 800`, a system and user prompt of 2 327 characters, a strict JSON schema.

Price table for `gpt-6-luna`, in micro-USD per token: input 0.125, output 0.5.

```
cost = tokensIn × 0.125 + tokensOut × 0.5            (micro-USD; pricing.ts `costOf`)
tokensIn ≈ ceil(2327 / 3) + 2500 = 3 276              (pricing.ts `estimateCost`: ~3 chars a token, ~2 500 per image)
```

| Case                                                      | tokensIn        | tokensOut | micro-USD | USD     |
| --------------------------------------------------------- | --------------- | --------- | --------- | ------- |
| Typical (assumption: the filled-in answer is ~300 tokens) | 3 276           | 300       | 560       | 0.00056 |
| Ceiling of one attempt (the whole output allowance)       | 3 276           | 800       | 810       | 0.00081 |
| What the platform budget holds per call (two attempts)    | 2 × the ceiling |           | 1 619     | 0.0016  |

Assumptions: the image costs about 2 500 input tokens (the code's own planning figure; newer models count image
patches and can differ); the JSON schema's tokens are not in the planning figure; an invalid answer is repaired once,
which doubles that call; no cached-input discount is counted.

### What costs nothing

- **A recognition-cache hit** (this household confirmed this exact photo before) and **a label-text hit** (the
  phone's OCR names exactly one catalogue wine): no model call, no allowance spent, no AI usage row.
- **Quantity.** One photo is one reading. "6 bottles" of the wine it shows are six rows inserted by
  `POST /api/v1/bottles`, which calls no model. A case of 12 costs what one bottle costs.
- **A refused photo** (session full, closed, not yours; too many readings): refused before anything is spent.
- **A reading when the allowance or the platform budget is used up**: the photo is kept, no model is asked.
- **Adding, completing, the access check, a replayed add**: database only.

### A representative 20-photo batch

`cost ≈ modelCalls × 560 micro-USD`, where `modelCalls = readings − cacheHits − textHits − unanswered`.

| Batch                                                                             | Paid calls | Typical (USD) | Budget hold ceiling (USD) |
| --------------------------------------------------------------------------------- | ---------- | ------------- | ------------------------- |
| 20 photos, every one read by the model                                            | 20         | 0.011         | 0.032                     |
| 20 photos, 6 answered free (assumption: 30% cache or label-text hits)             | 14         | 0.008         | 0.023                     |
| 20 photos, 3 of them read a second time                                           | 23         | 0.013         | 0.037                     |
| 20 photos, 10 of them removed and retaken (30 different photos), all by the model | 30         | 0.017         | 0.049                     |
| The most a session can ever cost: 30 photos × 3 readings, all by the model        | 90         | 0.050         | 0.146                     |

The 30% is an assumption for illustration, not a measurement: the real share depends on how much of a cellar is in
the catalogue and was scanned before. The last row fits within one hour at the default allowance (200 paid readings an
hour per person since §13); the session (90 readings), not the allowance, is the tighter bound there.

Per person the ceiling is the allowance: 200 readings an hour ≈ 0.11 USD typical, 0.32 USD at the budget's hold
figure (was 40: 0.022 and 0.065; §13). For everyone together it is the platform budget (`AI_BUDGET_DAILY_USD`, `AI_BUDGET_MONTHLY_USD`).

## 10. Security review

**Authentication.** Every route is `authed`: a cookie session or a bearer token, origin-checked for changes. The
person and the household used in every session call come from the verified request (`server/services.ts`), never
from the body. The only client-supplied identifiers are the session id, the item id and the idempotency key, each
validated as a UUID and each checked in the database against the person and the household.

**Authorization and household isolation.** The session and plan functions are executable by the service role only;
each takes the person and the household and re-checks membership itself, so even a bug in the app that passed a
wrong household would be refused. Another household's session, another member's session and a session that does not
exist all answer the same (`not_found` → 404). Someone removed from a household can no longer add to a batch they
started in it. The two add-request functions are callable by signed-in people and check membership with
`auth.uid()`; the insert itself runs under the caller's row-level security.

**RLS.** The four new tables are in `private`, have RLS enabled, no policies and no grants (not even to the service
role): only the migration's functions touch them. The structural suite (`00_hygiene`) covers them: RLS on, no anon
privilege, no authenticated access to private tables, anon executes nothing, definer functions pin `search_path`.

**Rate limits and cost.** Still fail closed: uploads 60 an hour (500 since §13), paid readings by the allowance, the
platform budget on top. New bounds: 30 different photos and 90 readings per session. A session check happens before any of
them is spent. Allowance settings are clamped (1–500) and cannot express "unlimited"; an unknown policy value fails
closed.

**Idempotency.** One transaction for claim, insert and stored answer; concurrent requests with one key serialise on
the key's primary key; a failed insert releases the key; a reused key never inserts: the same request gets its first answer, another request gets that same stored answer marked `replayedDifferent`.

**Privacy and retention.** Counts and ids only (§7), enforced in the database for the free-form parts, plus the
short-lived answer of a reading (§12); 30 days for sessions, 30 days for keys; cascade with household and account. Logs carry counts and codes only.

**Known limits.** §2 "What is NOT enforced". Also: the service-role session calls trust the app server to pass the
verified person, as every other privileged call in `server/privileged/` does; a superseded session's in-flight
reading is still counted on it (by design); the intro counter is per household, so a person can get a fresh intro
allowance by creating a new household (as with every per-household limit in CELLR).

### Verified by test or by reading

| Verified by                                                | What                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DB tests (`supabase/tests/99_scan_sessions.test.sql`, run) | grants and direct table access for anon, authenticated and service role; membership on every function; the cap and the reading bound; one open session; expiry; both policies with and without intro allowance; granting and removing Premium; text refused in summaries; idempotent add, a changed retry (nothing added, the first answer returned), slot conflict rollback, isolation; retention and cascades |
| Unit tests (run)                                           | the access rule, parsing of every setting, fail-closed behaviour under `premium`, refusal before any spend, one settlement per reading, the allowance by plan, idempotent add in the service, the scan service's path reporting                                                                                                                                                                                 |
| Ad-hoc run on a throwaway database (not in CI)             | 50 simultaneous photos → 30 accepted; 12 simultaneous re-readings → 3 in total; 8 simultaneous adds with one key → one set of bottles                                                                                                                                                                                                                                                                           |
| End-to-end spec (`apps/web/e2e/scan-sessions-api.spec.ts`) | **written, not run in this sprint step**: the cap through the real API, a foreign household's session, idempotent add, a scan without a session. The `premium` policy is not set on the default test server, so it is covered by the DB and unit tests above                                                                                                                                                    |
| Reading only                                               | the pg_cron schedule on a real Supabase stack (plain Postgres in tests has no pg_cron); that no log line or stored value carries text, beyond what the tests assert; the order of checks in `POST /api/v1/scans` against the route code                                                                                                                                                                         |

## 11. Wine profiles for a batch (sprint A.1)

**Estimates from the code's own price table (`apps/web/src/server/ai/pricing.ts`, version `openai-2026-10-25`) and
the profile request's parameters. Nothing was measured: no paid call was made in this sprint, every test ran against
programmed fakes.** Measured use per call is in `public.ai_usage` (task `wine_insight`); profiles reused from the
shared cache are marked `cache_result = 'hit'` on `vintage_insights`. Design and rules: `ENRICHMENT.md`.

### One profile

The request (`server/insights/service.ts`, task `wine_insight`): the advice model (`AI_MODEL_ADVICE`, else the chat
model; default `gpt-6-luna`), no image, `maxOutputTokens: 1200`, web search required with at most 2 searches, a system
and user prompt of about 3 940 characters. When the search does not run for a new profile, one second call is made
without search.

```
cost = tokensIn × 0.125 + tokensOut × 0.5 + searches × (10 000 + 8 000 × 0.125)     (micro-USD; pricing.ts `costOf`)
tokensIn ≈ ceil(3939 / 3) = 1 313                                                    (~3 chars a token)
```

| Case                                                                   | Searches | tokensOut | micro-USD | USD    |
| ---------------------------------------------------------------------- | -------- | --------- | --------- | ------ |
| Reused: the household's own profile, or the shared profile of the wine | 0        | 0         | 0         | 0      |
| Typical low (assumption: one search, a 600-token answer)               | 1        | 600       | 11 465    | 0.011  |
| Typical high (assumption: both searches, a 600-token answer)           | 2        | 600       | 22 465    | 0.022  |
| Ceiling of the call (both searches, the whole output allowance)        | 2        | 1 200     | 22 765    | 0.023  |
| What the platform budget holds for it (`estimateCost`)                 | 2        | 1 200     | 24 765    | 0.025  |
| The fallback without search (only after a search that did not run)     | 0        | 600       | 465       | 0.0005 |

A profile costs roughly 20 to 40 times a label reading (§9), and almost all of it is the web search (USD 0.01 a
search call plus its content tokens), not the text. Assumptions: the answer's length (600 tokens) is a guess; the
planning figure of 8 000 content tokens per search is the code's own and errs high; reasoning tokens, when the advice
model thinks, count as output and are not in the table (at most a few thousand tokens, under USD 0.003); no
cached-input discount is counted. With `AI_MODEL_ADVICE=gpt-4.1-mini` the same rows are about 25% higher.

### What costs nothing

- **The free check** (`PATCH /api/v1/cellar/:vintageId/insight`): reads the household's profile and the shared
  profile; no model, no allowance unit, no usage row, no research claim.
- **A profile that exists**: the paid endpoint itself gives a current profile back without asking the model or
  spending allowance, and takes a shared profile over the same way.
- **A wine left for later, a queue that was stopped, a batch shown again, a reload**: nothing is asked of the model.
- **A call the platform budget refused**: not sent, so not paid; it does spend one allowance unit (the allowance is
  counted before the model is asked), which is why the queue stops after two unanswered calls in a row.

Not part of the batch queue, on purpose: the price lookup (`wine_valuation`, up to 4 searches, about USD 0.045 at
the same price table) that a single add starts after its profile. A batch writes profiles only.

### A 20-wine batch

`cost ≈ paidProfiles × (0.011 … 0.022) USD`, where `paidProfiles = distinct wines − reused`.

| Batch of 20 distinct wines                                            | Paid profiles | Typical (USD) | Budget hold (USD) |
| --------------------------------------------------------------------- | ------------- | ------------- | ----------------- |
| 0% reuse (none in the catalogue with a shared profile, none known)    | 20            | 0.23 – 0.45   | 0.50              |
| 30% reuse (assumption: 6 wines have a shared or an own profile)       | 14            | 0.16 – 0.31   | 0.35              |
| 100% reuse (every wine already has a profile, own or shared)          | 0             | 0             | 0                 |
| The same batch again (shown, reloaded, a second device), once written | 0             | 0             | 0                 |

The 30% is an assumption for illustration, not a measurement. Reuse needs a canonical catalogue wine whose profile
another household had researched in the same language with high confidence (or this household's own profile, e.g. of a
vintage it already had); a new cellar of wines nobody scanned before is the 0% row. For comparison, reading the same
20 labels costs about USD 0.011 (§9): the profiles, not the scanning, are the cost of a batch.

### The start policy and the hourly allowance

- **Start policy** (`AUTO_ENRICH_MAX` in `features/scan/enrichment.ts`, proposed 5): when at most 5 profiles of a
  batch are missing after the free checks they are written without asking (at most about USD 0.11 unasked per batch);
  with more missing nothing is paid for until the person taps "Write N profiles", which says these are AI requests
  counted toward the hourly limit. `0` always asks; `20` never asks (up to about USD 0.45 unasked per batch).
- **Allowance** (`LIMITS.insights`): 40 paid profile requests an hour per person, a sliding window, shared with the
  wine page's "Tell me about this wine" and with single adds. One batch of 20 fits. **Two batches of 20 without reuse
  in one hour do not**: the 41st request is refused before the model is asked; the queue marks that wine "Limit
  reached", stops, leaves the rest waiting (unpaid), and says the hourly limit is reached. It does not try again by
  itself, also not after a reload; "Try again" goes on, and each wine's own page offers its profile as always.
- **Per person per hour, at most**: 40 profiles ≈ USD 0.45 – 0.90 typical, USD 0.99 at the budget's hold figure. For
  everyone together the bound is the platform budget (`AI_BUDGET_DAILY_USD`, `AI_BUDGET_MONTHLY_USD`); `wine_insight`
  is one of the tasks that go ahead when that budget cannot be checked (`BUDGET_MODES`, unchanged here).
- **Not prevented**: two devices of one household writing the profile of the same self-added (non-catalogue) wine
  at the same moment both pay; for catalogue wines the server's research claim makes the second wait and reuse.

## 12. Recovery: what a lost answer costs (sprint A.1)

**Cost figures here are the estimates of §9 (typical USD 0.00056 a reading, USD 0.0016 at the budget's hold figure),
not measurements.** What is described as behaviour is in the code and covered by the tests named; what depends on
the host or on a real browser is marked.

### Before and now

| What happened                                                                                          | Before A.1                                                                                                                      | Now                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The scanner was left (a navigation inside the app) while a reading was on its way                      | The answer was dropped; resuming read the photo again: **a second paid reading** (≈ USD 0.00056) per photo in flight, at most 2 | The batch, not the screen, owns the request: the answer is applied and saved with no screen mounted. **No second reading.**                                                                                                                                                                                                                                     |
| The page was reloaded or closed while a reading was on its way, and the request had reached the server | A second paid reading on resume                                                                                                 | The server keeps the answer with the reading it settles. Picking the batch up asks `GET /scan-sessions/{id}/items` first: **no second reading** when the server had settled it by then, or settles it within about a minute (asked again after 4, 12, 30 and 60 s while the server reports a reading pending, and again before "Resume" and before "Try again") |
| The reading failed on the device (connection dropped) after the server had answered                    | "Try again" was a second paid reading                                                                                           | "Try again" (`bulk.retry`) asks the server first: **no second reading**                                                                                                                                                                                                                                                                                         |
| The tab closed between "add" and its answer                                                            | The photo came back "to review" though its bottles were in (a re-add was harmless, by key)                                      | `POST /bottles/lookup` on restore: the photo comes back as added, with what was added. Free                                                                                                                                                                                                                                                                     |
| Two tabs on one batch                                                                                  | Last write won; a photo could be read in both tabs: up to **a second paid reading per photo**                                   | One tab writes and reads; the other shows the batch and sends nothing                                                                                                                                                                                                                                                                                           |

The recovery calls themselves (`items`, `lookup`) ask no model, spend no allowance and write no `ai_usage` row: one
or two database reads per restore.

### What still costs a second reading

1. **The request never reached the server** (unloaded during the upload, or offline): nothing was paid, so the
   "second" reading is the first. Not a loss.
2. **The page was unloaded and the person resumes before the server has settled the reading.** `resume` asks the
   server first, but an answer that is not there yet cannot be found; the photo is then read again while the first
   reading may still complete. Cost: one extra reading for that photo (≈ USD 0.00056 typical). The window is the
   time the server still needs, a few seconds as a rule and at most the route's 60 s. Whether the host keeps running
   a request whose client went away is the host's behaviour: nothing in the app cancels it (no code listens to the
   request being aborted), **not verified on the production host**.
3. **The answer was not kept**: it was larger than 16 kB (not expected for a label reading; not measured), the
   bookkeeping call failed (logged as `scan_session_not_recorded`), the batch has no server session (policy `open`
   without the migration or the service key), or the session was completed, or expired and purged, before the
   device came back. Then the photo stays paused and a resume is a paid reading, as before A.1.
4. **A reading nothing answered** (the allowance or budget was used up, no AI): not kept on purpose; asking again
   costs nothing either.
5. **A batch older than the server's session** (7 days): the device drops the stale id and goes on; unanswered
   photos are read under a new session when the person resumes.
6. **Taking a batch over from a tab that does not hand over in time** (frozen, 6 s): readings that tab had on
   their way are recovered from the server like case 2, with the same window.

Never automatic: in every case above a paid reading starts only when the person resumes or retries.

### What is stored where, and for how long

| Where                                            | What                                                                                                                                                                                                                                                                                                                                                                              | How long                                                                                                                                                                                                              |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The device (IndexedDB `cellr-scan`)              | The batch (answers, decisions), the photo only until it is read, a revision number and the writing tab's random id; without Web Locks a small lease record                                                                                                                                                                                                                        | 7 days after the last touch, and never longer than 14 days after the batch was started (so a batch cannot outlive its add keys, kept 30 days); cleared at sign-out and with a new batch                               |
| `private.scan_session_items.image_id`, `.result` | The answer of the photo's latest settled reading, as `POST /scans` returned it: ids, the label facts read, candidate wines (the household's own or the shared catalogue's) with scores, public source suggestions. No URL, no path, nothing signed (checked by reading `ScanResult` and by the e2e spec's assertion, which was not run here). At most 16 kB; one answer per photo | Cleared when the batch is completed. For a batch that expired or was replaced: by the next daily purge. At most the batch's 7 open days plus a day; deleted with the session, the household and the starter's account |
| `private.bottle_add_requests`                    | unchanged (ids and placement numbers)                                                                                                                                                                                                                                                                                                                                             | 30 days                                                                                                                                                                                                               |

Handing out a stored answer is bound to the batch's starter in that household (the same checks as every session
function), and an answer whose photo is no longer a stored photo of the household is not handed out.

**Stale matches.** A stored answer names the wines that matched when it was read. Wines added, merged or deleted
since are not reflected. The screen already matches a reading again against the current wines when it is opened or
added (`current()` in `scan-screen.tsx`); a recovered answer goes through the same path. Answers found by the label
text or the recognition cache (`fromText`, `remembered`) are not matched again there, so a wine they name that was
deleted since is refused only when the add is sent (`NOT_FOUND`).

## 13. Rate limit improvement (after the first production test)

**Why.** Digitising an existing cellar means dozens of wines in one sitting, and the old limits stopped that. Each
wine sends more than one photo (the label, the straightened label for the 3D bottle, and any bottle photos), so
60 uploads an hour ran out first, long before the 40 label readings. Production figures stay with the owner, by the
repository's rules.

### What changed

| Limit (per person)          | Before   | Now                                               | Where                                         |
| --------------------------- | -------- | ------------------------------------------------- | --------------------------------------------- |
| Label readings (`scans`)    | 40 / h   | **200 / h**, Free and Premium alike               | `DEFAULT_SCAN_ALLOWANCE` (`scan-plan.ts`)     |
| Photo uploads (`uploads`)   | 60 / h   | **500 / h**, every plan                           | `LIMITS.uploads`, `private.app_rate_limits()` |
| Wine profiles (`insights`)  | 40 / h   | 40 / h (unchanged)                                | `LIMITS.insights`                             |
| Bulk Scan batch             | 20 / bat | 20 photos per batch (unchanged); open to everyone | `BATCH_LIMIT`, `CELLR_BULK_SCAN` unset        |
| Daily and monthly AI budget | —        | unchanged, still on top of every limit            | `server/ai/budget.ts`                         |

**Technical, not commercial.** These are safety limits against scripts and runaway loops, equal for every plan.
Commercial Free/Premium limits remain a separate, future decision through `CELLR_SCAN_ALLOWANCE_FREE` /
`CELLR_SCAN_ALLOWANCE_PREMIUM` (§3), which this change does not set.

### What a person sees, and what is kept

- A refusal now says **which** limit was reached, its size, and **when** the person can go on: "You've reached the
  limit of 200 label readings an hour. You can go on at 14:32." The time comes from
  `public.app_rate_limit_retry_after` (migration 0080, service role only, called by the server for the verified
  person with the same budget and window as the spend), which reads only that person's own events; when it cannot be
  read the message says "within the hour" instead. The API adds the details to the `RATE_LIMITED` body
  (`error.limit`) and sets `Retry-After`.
- In a batch, a photo refused by an hourly limit is **paused, not failed**: nothing was read or charged. The batch
  stops, everything not yet sent waits (kept on the device, as every paused batch is), and the banner says at what
  time it can go on. The person resumes it; it never resumes by itself.
- Single scans, the review screen and bottle photos show the same message. Every other screen that shows an error
  (bottle photos in the cellar, the avatar, wine profiles, the purchase check) names the hourly limit through the
  shared `errorMessage` ("You've reached the hourly limit for photos. You can go on within the hour…"), without the
  time.
- **A refused reading is given back.** A reading of a batch session that the hourly scan limit (or the platform
  budget, which also sends nothing) refused is settled as
  `void` (`mark("refused")` in `server/scans/service.ts` → `scan_session_record(..., 'void')`, migration 0060): it is
  not one of the photo's 3, and a new photo takes no place among the batch's 30. Abuse stays bounded: the refusal
  asked no model and recorded nothing in the limiter, every attempt is a new upload under the upload limit, and the
  3-reading cap and the 30-photo cap still hold for readings that were made (`scripts/db-scan-refusal-concurrency.sh`:
  20 refusals at once, mixed with real readings, in CI). The photo itself is kept (it was stored before the limit was
  asked), like any single scan's photo: a refused reading leaves a photo that nothing points to until the person
  reads it again, bounded by the upload limit (500 an hour) as single scans always were; photo retention is #185.
- The time shown is not kept across a reload of the page: a restored batch says it is paused, without the time.

### Admin

`/admin/ai` › **Per-person limits** lists every limit (the scan allowance, per plan only when the plans differ;
uploads; the fixed ones), which setting made the number (by name, never its value), and the use in the last hour
from `public.admin_rate_limit_usage` (migration 0080, service role only): calls, people, and the most any one person used
(never who). Without the migration the limits are still shown, without their use.

### Cost exposure (estimates of §9 and §11, not measurements)

| Per person, per hour, at most              | Typical (USD) | Budget hold figure (USD) |
| ------------------------------------------ | ------------- | ------------------------ |
| 200 label readings (was 40)                | ≈ 0.11        | ≈ 0.32 (was 0.065)       |
| 40 wine profiles (unchanged)               | ≈ 0.45 – 0.90 | ≈ 0.99                   |
| 500 uploads                                | 0 (no model)  | —                        |
| **Scanning-related, one person, one hour** | **≈ 1.0**     | **≈ 1.3**                |

This covers scanning and profiles only. Other model calls have their own unchanged limits (chat 60, valuations 30
an hour) and come on top. The purchase check's label recognition spends from the same `scans` bucket
(`spendScan`), so it, too, may now read 200 labels an hour, shared with scanning, instead of 40.

Ten people at the scanning limits for a full hour would be about USD 13 at the hold figure, so the **platform budget**
(`AI_BUDGET_DAILY_USD`, `AI_BUDGET_MONTHLY_USD`) is the real ceiling, exactly as before; the readings are a small
share of it (profiles dominate). Where that budget is not configured the existing tasks go ahead, bounded only by
these limits (register risk R-AI-2).

**Storage and network.** Every upload is at most 4 MB (`MAX_UPLOAD_BYTES`, `server/http.ts`, checked before the body
is read); the scanner sends a downscaled JPEG (`lib/photo.ts`), normally well under 1 MB. There is no storage quota
per household, so the upload limit is the bound:

| Per person, per hour, at most | Before (60) | Now (500)                       |
| ----------------------------- | ----------- | ------------------------------- |
| Bytes sent in, worst case     | 240 MB      | 2 GB                            |
| Bytes sent in, typical scan   | ≈ 30–60 MB  | ≈ 0.25–0.5 GB (if all 500 used) |

At typical list prices (to be checked against the plans in use: Supabase Storage about USD 0.02 per GB-month above
the plan's included storage; inbound traffic is normally not billed, outbound is), one person uploading at the worst
case for a full hour adds about 2 GB, about USD 0.04 a month to keep. A sustained abuse of 24 hours would be about 48 GB
(about USD 1 a month, and 48 GB of the plan's included storage), which the admin overview (busiest person) shows
within the hour. Outbound traffic is only what people look at (thumbnails, and a photo when opened); it does not grow
with the limit. Each upload is one function call on the app's host; 500 an hour per person is far below any plan's
limits. Photo retention is unchanged (#185 tracks the decision).

### Tests before the merge

- Unit and DB tests as every change; `scripts/db-scan-refusal-concurrency.sh` (CI).
- End to end on the local stack (`scripts/local-stack`: its own Postgres, PostgREST, mock auth and a fake model, no
  hosted service touched): `e2e/scanner2-limits.spec.ts` (upload limit and scan limit in a batch: paused, nothing
  charged, the message with its time, kept through a reload, resumed an hour later, each bottle added once, nothing
  added again after a reload; a single scan at the photo limit) and the scanner suites around it.

### Rollout

Migration `20261230000080_rate_limit_visibility.sql` (first written as 0064 in #198, renumbered after SEC-1..3)
changes no rows. It raises two sizes in `private.app_rate_limits()` (uploads 500, the default scan allowance 200),
and adds two service-role functions and one index on `private.rate_events (at)`, so the admin overview does not
read the whole table (on a small table the index is built in moments, a plain `create index` that briefly holds
writes to the table).

Since SEC-1 (0070) the database fixes every budget but the scan allowance, so **the migration goes first**, then the
app (`docs/MIGRATIONS.md` §2d):

- Applied before the new app: the live app keeps working. Its uploads get the new budget of 500 at once; its
  readings keep the allowance it passes itself (40), until the new app passes 200.
- The new app without the migration would still work, but uploads would stay at 60 while its message names 500,
  and refusals would say "within the hour" without a time. So do not deploy it first.

No setting needs to change. Changing the upload budget later is a new migration, like every fixed budget.
(#198 had proposed `CELLR_UPLOAD_LIMIT_PER_HOUR`; it was dropped because since 0070 the database, not the app,
decides that number.)
