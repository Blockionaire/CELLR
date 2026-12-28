# A failed scan never counts against the person (B9)

A label scan (POST `/api/v1/scans`) and a Koopcheck photo count against the person's hourly scans (`scans` bucket,
the plan's allowance, 200 an hour by default) **only once a label was read**. What the AI really charged is recorded
for every call that was sent, so it stays in the total budget and in the person's money share. No database change.

Code: `limiter.ticket()` in `apps/web/src/server/ratelimit/service.ts`, `scanRoom` in `server/services.ts`, and
`ticket.count()` at the end of `server/scans/service.ts` and `server/purchase-check/service.ts`.

## How

Before the call, the scans budget is checked read-only (`app_rate_limit_retry_after`, migration 0080). If no scans
are left, it is refused exactly as before (`reason: "limit"`, with the seconds to wait). If there is room, nothing is
counted yet. Only after the label was read and matched does `count()` count it once. `count()` never fails a scan
that worked.

If the store cannot tell (no service role, or 0080 not taken), the scan is counted up front as before. This is never
more open than today.

## Every path

| Path                                      | Hourly scans                          | Money (total budget and person's share)                                                                  |
| ----------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Label read and matched                    | counted once                          | recorded                                                                                                 |
| No consent                                | not counted (stopped before)          | nothing sent                                                                                             |
| Hourly scans used up                      | not counted                           | nothing sent                                                                                             |
| Platform budget or person's share refused | not counted                           | nothing sent, nothing charged                                                                            |
| AI refused, failed, nonsense answer       | not counted                           | recorded (what it charged)                                                                               |
| Timeout                                   | not counted                           | recorded (the held amount when the real one is unknown)                                                  |
| Unreadable photo (`UPLOAD_REJECTED`)      | not counted (stopped before)          | nothing sent                                                                                             |
| No wine on the photo (`not-a-label`)      | not counted                           | recorded                                                                                                 |
| Our own error after the reading           | not counted                           | recorded                                                                                                 |
| Lost answer in a Bulk Scan                | counted once                          | paid once: the batch keeps the answer, and the phone gets it back for free (`/scan-sessions/{id}/items`) |
| Lost answer of a single scan              | counted once (the server did read it) | paid once; a new scan is a new reading                                                                   |

Tests: `server/scans/service.test.ts` and `server/purchase-check/service.test.ts` ("B9"), and
`server/ratelimit/service.test.ts` ("a ticket").

## Abuse guard

Failing on purpose (photos of nothing, over and over) is not free without end:

- **Uploads**: every scan is an upload. The `uploads` limit (500 an hour) is counted before each scan, as before.
- **Money**: every sent call is held against the person's daily and monthly share and the platform budget, and its
  real cost recorded. When the share is gone, nothing more is sent.
- **Bulk Scan**: at most 3 readings per photo and 30 photos per batch.

Known edge: the check is read-only, so scans sent at the same moment can all see the last free place. The hour can then
end one burst past its number. Each of those scans read a label, and the next scan is refused. An exact count of
successful scans only would need a reserve-and-give-back step in the database (a migration). It is not needed for
this.

The lost answer of a single (non-batch) scan is still one counted reading. Remembering it without a batch would need
a stored record (a migration). Report first if that is wanted.

## Review: the read-only check is not enough (design 0096, not shipped)

The strict money review found the gap above unacceptable: with one scan left, parallel requests all pass the
read-only look and all read. The fix is to **reserve atomically first and give the reservation back when the reading
fails**. That cannot be done with the functions that exist: `consume_app_rate_limit` returns only true or false, and
nothing can take one event back. So B9 waits for a migration. This branch is kept as the starting point and is not
merged.

Smallest migration, **0096 `scan_reservation`** (a new file; no existing migration changes):

1. `public.reserve_app_rate_limit(p_user uuid, p_bucket text, p_scan_limit integer default null) returns bigint`.
   - Locks, checks and inserts exactly as `consume_app_rate_limit` does (same budgets, `private.app_rate_limits()`,
     the scan allowance between 1 and 500).
   - Returns the new `private.rate_events.id`, or null when the budget is spent.
   - `security definer`, `search_path = ''`, execute for `service_role` only.
2. `public.release_app_rate_limit(p_user uuid, p_event bigint) returns boolean`.
   - Deletes that one event only if it is `p_user`'s, in bucket `app:scans`, and at most 120 s old (a reading takes at
     most 60 s).
   - Anything else changes nothing and returns false.
   - Same security as above.
3. Tests (pgTAP, `supabase/tests`):
   - a parallel burst with one scan left gets exactly one reservation;
   - a release gives the place back once;
   - releasing someone else's event, another bucket's or an old one does nothing;
   - neither function can be executed by anon or authenticated.

In the app:

- `limiter.reserve(limit)` returns `{ release() }` or throws RATE_LIMITED.
- The scan service calls `release()` on every failed path in the table above, and never after a read label.
- When 0096 is missing (`PGRST202` / `42883`), it is counted up front as on main, never more open.
- Errors are logged with `logError`.

Abuse guard: unchanged. Every attempt is still an upload under the 500-an-hour limit, every sent call is held and
recorded against the person's share and the platform budget, a give-back only works for a reservation of the last
two minutes, and Bulk Scan's caps per photo and batch stay.
