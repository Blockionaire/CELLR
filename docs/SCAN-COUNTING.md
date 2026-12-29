# A failed scan never counts against the person (B9)

A label scan (POST `/api/v1/scans`) and a Koopcheck photo count against the person's hourly scans (`scans` bucket,
the plan's allowance) **only once a label was read**, for ordinary use: a person gets at most **20 failed scans back
per hour**; above that a failed scan simply counts. What the AI really charged is recorded for every call that was
sent.

Database: migration 0097 (`20270116000097_scan_reservations.sql`, runbook `MIGRATIONS.md` §2s), applied on staging and
production; the app works without it too.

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
   reserved in the last 120 seconds (a reading takes at most 60), not given back already, and only while the person
   has had fewer than 20 give-backs in the last hour. Anything else changes nothing and answers false: the place
   stays counted (logged as `rate_limit_kept`, with the bucket only). A release that fails is logged
   (`rate_limit_not_given_back`) and never fails the answer: the place then stays counted too, which is never more
   open.

**The ceiling of give-backs.** Giving back follows "no label was read", not "nothing was paid": a photo of a table is
a paid call that reads no label. Without a ceiling, someone sending such photos all hour would be bounded by the
uploads budget instead of the scan allowance. So each give-back is remembered for one hour (an event in
`private.rate_events`, bucket `scan_giveback`, outside the `app:` budgets), and the 21st in an hour is refused. It is
counted under the same per-person lock as the reservations, so parallel give-backs cannot pass it, and it is a fixed
number in 0097: no AI budget setting changes it. Every give-back uses one of the 20, also that of a scan refused
before anything was sent to the AI (the platform budget or the person's share said no after the place was reserved):
the give-back does not know why the reading failed.

**A very slow reading ends in time.** The platform stops the route at 60 seconds, and a function stopped there gives
nothing back and records no usage. So the model's time ends 5 seconds earlier, counted from when the request came in, before the
sign-in is checked and the upload read (`server/ai/label-deadline.ts`). A request to the model waits at most what is left,
and with less than 5 seconds left it is not sent. That is looked at right before each one is sent, after the reservation,
the consent and the budget, since those take time too:

- **the first one not sent**: the budget's hold is settled at zero, the place is given back (it uses one of the 20) and in
  a batch the reading is given back;
- **the repair not sent**: the answer stays unusable, and what the first attempt really used is recorded.

**Why 5 seconds.** Every second kept free is taken from slow readings that would still have worked, so it is what the
worst way out needs: four small writes one after the other (the usage, once more if that failed, the place, the batch's
reading) at a second each, many times what one normally takes, and one second for what our own clock cannot see (the
platform starting the function, the answer going out). When it still takes longer, the place stays counted and the budget
keeps the hold, which is never more open.

**Without 0097** (the function is missing: `PGRST202`, or a `42883` that names it; or the server has no service role), the scan is
counted up front with `consume_app_rate_limit`, as before this change. That is never more open than today. Every other
database error refuses the scan, also a `42883` for another function that is missing inside it.

## Every path

| Path                                      | Hourly scans                          | Money (total budget and person's share)                                                                  |
| ----------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Label read and matched                    | counted once                          | recorded                                                                                                 |
| No consent                                | not counted (stopped before)          | nothing sent                                                                                             |
| Hourly scans used up                      | not counted (refused)                 | nothing sent                                                                                             |
| Platform budget or person's share refused | given back (uses one of the 20)       | nothing sent, nothing charged                                                                            |
| AI refused, failed, nonsense answer       | given back (see the ceiling)          | recorded (what it charged)                                                                               |
| Timeout                                   | given back (see the ceiling)          | recorded (the held amount when the real one is unknown)                                                  |
| Unreadable photo (`UPLOAD_REJECTED`)      | not counted (stopped before)          | nothing sent                                                                                             |
| No wine on the photo (`not-a-label`)      | given back (see the ceiling)          | recorded                                                                                                 |
| Our own error after the reading           | given back (see the ceiling)          | recorded                                                                                                 |
| A 21st failure in the hour                | counted                               | recorded                                                                                                 |
| Route stopped at 60 s before the end      | counted                               | recorded when the usage was written                                                                      |
| Lost answer in a Bulk Scan                | counted once                          | paid once: the batch keeps the answer, and the phone gets it back for free (`/scan-sessions/{id}/items`) |
| Lost answer of a single scan              | counted once (the server did read it) | paid once; a new scan is a new reading                                                                   |
| 0097 not applied                          | counted up front, as before           | as above                                                                                                 |

Tests:

- App: `server/privileged/rate-limits.test.ts` (which errors mean "0097 is missing"),
  `server/ai/label-deadline.test.ts` (the time), `server/ratelimit/service.test.ts` ("a ticket"), `server/scans/service.test.ts` and
  `server/purchase-check/service.test.ts` ("B9").
- Database: `supabase/tests/99_scan_reservations.test.sql` (who may call, one place left, release only own, only
  `app:scans`, only once, expired, the 20th and 21st give-back of an hour) and
  `scripts/db-scan-reservation-concurrency.sh` (parallel reservations with one place left, parallel releases of one
  event, reservations and give-backs at the same moment with exact counts, 30 give-backs at once of which exactly 20
  take; run in CI).

## Abuse guard

Failing on purpose (photos of nothing, over and over) is not free without end:

- **The ceiling of give-backs**: at most 20 per person in any hour, in the database (above). This holds whatever the
  AI budget settings are.
- **Uploads**: every scan is an upload. The `uploads` budget is counted before each scan and is never given back.
- **Money, where it is configured**: when the platform budget and the person's share are configured and can be
  checked, every sent call is held against them and its real cost recorded; when the share is gone, nothing more is
  sent. A label scan and a Koopcheck photo are `open` tasks (`ai/budget.ts`): when the budget cannot be checked or
  is not configured they go ahead without a hold, so this guard is not counted on here.
- **Give-back window**: only a reservation of the last 120 seconds can be given back, only by the server, only once.
- **Bulk Scan**: the caps per photo and per batch stay.

The lost answer of a single (non-batch) scan is still one counted reading. Remembering it without a batch would need
a stored record (another migration). Report first if that is wanted.
