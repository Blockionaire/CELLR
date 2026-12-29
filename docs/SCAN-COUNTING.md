# A failed scan never counts against the person (B9)

A label scan (POST `/api/v1/scans`) and a Koopcheck photo count against the person's hourly scans (`scans` bucket,
the plan's allowance) **only once a label was read**. What the AI really charged is recorded for every call that was
sent, so it stays in the total budget and in the person's money share.

Database: migration 0097 (`20270116000097_scan_reservations.sql`, runbook `MIGRATIONS.md` §2o). Not applied until the
owner says so; the app works without it.

Code: `limiter.ticket()` in `apps/web/src/server/ratelimit/service.ts`, `reserveAppRateLimit` and
`releaseAppRateLimit` in `server/privileged/rate-limits.ts`, `scanRoom` in `server/services.ts`, and the `finally`
that gives the ticket back in `server/scans/service.ts` and `server/purchase-check/service.ts`.

## How

1. **Reserve first, atomically.** Before the call, `reserve_app_rate_limit` takes the person's lock for the scans
   budget, counts, and inserts one event, exactly as `consume_app_rate_limit` does. It answers the event's id, or null
   when no scans are left. Null is refused exactly as before (`reason: "limit"`, with the seconds to wait). Because the
   lock is the same one, scans sent at the same moment cannot all take the last place: exactly one gets it.
2. **Read the label.** The platform budget and the person's share are held inside this step.
3. **Give it back when no label was read.** On every path where no label was read, the service calls `release()` in a
   `finally`. `release_app_rate_limit` deletes that one event, and only if it is the person's own, in `app:scans`,
   reserved in the last 120 seconds (a reading takes at most 60), and not given back already. Anything else changes
   nothing and answers false. A release that fails is logged (`rate_limit_not_given_back`) and never fails the
   answer: the place then stays counted, which is never more open.

**Without 0097** (the function is missing, `PGRST202` / `42883`, or the server has no service role), the scan is
counted up front with `consume_app_rate_limit`, as before this change. That is never more open than today. Every other
database error refuses the scan.

## Every path

| Path                                      | Hourly scans                          | Money (total budget and person's share)                                                                  |
| ----------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Label read and matched                    | counted once                          | recorded                                                                                                 |
| No consent                                | not counted (stopped before)          | nothing sent                                                                                             |
| Hourly scans used up                      | not counted (refused)                 | nothing sent                                                                                             |
| Platform budget or person's share refused | given back                            | nothing sent, nothing charged                                                                            |
| AI refused, failed, nonsense answer       | given back                            | recorded (what it charged)                                                                               |
| Timeout                                   | given back                            | recorded (the held amount when the real one is unknown)                                                  |
| Unreadable photo (`UPLOAD_REJECTED`)      | not counted (stopped before)          | nothing sent                                                                                             |
| No wine on the photo (`not-a-label`)      | given back                            | recorded                                                                                                 |
| Our own error after the reading           | given back                            | recorded                                                                                                 |
| Lost answer in a Bulk Scan                | counted once                          | paid once: the batch keeps the answer, and the phone gets it back for free (`/scan-sessions/{id}/items`) |
| Lost answer of a single scan              | counted once (the server did read it) | paid once; a new scan is a new reading                                                                   |
| 0097 not applied                          | counted up front, as before           | as above                                                                                                 |

Tests:

- App: `server/ratelimit/service.test.ts` ("a ticket"), `server/scans/service.test.ts` and
  `server/purchase-check/service.test.ts` ("B9").
- Database: `supabase/tests/99_scan_reservations.test.sql` (who may call, one place left, release only own, only
  `app:scans`, only once, expired) and `scripts/db-scan-reservation-concurrency.sh` (parallel reservations with one
  place left, parallel releases of one event; run in CI).

## Abuse guard

Failing on purpose (photos of nothing, over and over) is not free without end:

- **Uploads**: every scan is an upload. The `uploads` budget is counted before each scan and is never given back.
- **Money**: every sent call is held against the person's daily and monthly share and the platform budget, and its
  real cost recorded. When the share is gone, nothing more is sent.
- **Give-back window**: only a reservation of the last 120 seconds can be given back, only by the server, only once.
- **Bulk Scan**: the caps per photo and per batch stay.

The lost answer of a single (non-batch) scan is still one counted reading. Remembering it without a batch would need
a stored record (another migration). Report first if that is wanted.
