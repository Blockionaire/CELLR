# Automatic wine profile after an add (A5)

The AI wine profile can be written by itself after a wine is added, instead of only after a tap. It sits behind one
server switch, **`CELLR_AUTO_PROFILE`**. It is off unless the value is exactly `on` (no spaces around it: `on` is
off), and `CELLR_FEATURES=all` never turns it on.

**The switch stays off until the follow-up "before the switch may go on" (register 1.140.0) is merged and reviewed,**
then until the check list below is done, and then until the owner decides. That follow-up closes six findings of the
money review of #443: each added wine of a Bulk Scan keeps the server's flag across a reload; no value is looked up
without a profile; the ceiling of five counts over all the person's households; a hold that arrives after the 5 s
timer is given back (kept alive past the answer by the platform's `after`); the household, and that the wine still
has a bottle, are checked before every paid call; and the deadline counts from the route's entry, with nothing sent
once it has passed. Its review added: `autoProfile: true` only when the server can really do it, and the web's
"being written" state while it does.

## Before switching it on

1. Both budgets are set: the person's share (`AI_BUDGET_PERSON_DAILY_USD` or `AI_BUDGET_PERSON_MONTHLY_USD`) and the
   total (`AI_BUDGET_DAILY_USD` or `AI_BUDGET_MONTHLY_USD`). Without them the add never answers `autoProfile: true`,
   and the log says once which is missing (`auto_profile_cannot_run`).
2. Migration 0092 (`ai_budget_hold_for`) is in the database. Without it every automatic call is refused.
3. One test add of a wine new to the household: the answer has `autoProfile: true`, the "added" card says the
   analysis is being written, and the profile appears by itself within a few minutes.
4. The log of that add has no `ai_budget_unguarded` and no `auto_profile_stopped`.

Code: `apps/web/src/server/insights/auto-profile.ts` (`addThenProfile`, `profileAfterAdd`), `server/cellar/arrivals.ts`,
the `automatic` mode of `insights.generate` and `insights.reuse`, `requireHold` in `server/ai/budget.ts`, and
`app/api/v1/bottles/route.ts`. Tests: `server/insights/auto-profile.test.ts`, `server/privileged/ai-budget.test.ts`,
`server/ai/openai.test.ts` (the deadline), `features/scan/enrichment.test.ts` and `features/scan/queue.test.ts` (the flag
per wine, also across a reload), `features/cellar/profile-in-background.test.ts` (a single add).

## What it does

POST `/api/v1/bottles` adds the bottles and answers first. With the switch on, the answer carries
`autoProfile: true`, and `after()` runs `profileAfterAdd`. Only when the server can really do it
(`autoProfileCanRun` in `server/env.ts`): the switch, the AI key, the person's share and the total budget. Otherwise
the answer has no `autoProfile`, nothing runs after the add, and the web asks for the profile as before:

1. **Switch off**: nothing is read, nothing runs after the add, and the answer has no `autoProfile`.
2. **Replay**: a retry of the same add (same idempotency key) starts nothing.
3. **Bound to one household**: the household is read from the added bottles themselves. Every later read, claim and
   write is for that household. It stops (`moved`, or CONFLICT inside the generation) when that is not, or no
   longer, the person's active household: at the start, after waiting for its turn, right before every paid call
   (the fallback without search too), and again just before the paid answer is kept. Right before every paid call it
   also stops (`NOT_FOUND`) when the wine is gone or has no bottle left.
4. **First bottles only**: the wine's only bottles in the household (in any state, drunk ones included) are the
   bottles of this add. Otherwise nothing starts. This excludes:
   - a second photo of the same wine;
   - a bottle more of a wine already in the cellar;
   - a wine drunk years ago and bought again;
   - every wine a Wijnkelder import brought in. The import has its own route (`import_wijnkelder_once`) and never
     calls POST `/bottles`.
5. **Free first**: the household's own profile, or the shared profile of the same vintage (`insights.reuse`).
6. **Ceiling and turn**: see "Calm and bounded" below.
7. **Paid, more strictly than a tap**: `insights.generate(id, { automatic, householdId, deadline })`. It uses the same
   consent check, household claim (0087) and hourly profile limit (`insights`) as a tap. No limit is new and none is
   changed. On top of those:
   - **every call, the fallback without search too, requires a held budget** (`requireHold`). The person's share and
     the platform budget must both hold the estimate. A budget that is not configured, fails, lacks migration 0092 or
     does not answer within 5 s means no call. A hold the database still takes after those 5 s is given back at once
     (`ai_budget_hold_late` in the log), so it is not charged. A person's own tap keeps its documented fail-open
     behaviour;
   - it never touches a wine that already has any profile (a tap may still rewrite an older one);
   - it never waits for a claim another request holds. It stops, and that request makes the profile;
   - no paid call may still run at the deadline, and none is sent once it has passed.
8. **Quiet**: whatever stops it ends with no profile and the existing button. That covers no consent, the hourly
   limit, the budget or the person's share, the AI failing, and our own error. The log line `auto_profile_stopped`
   carries an error code only.

## Calm and bounded

There is no queue table. Every add reads the arrivals **of this person** in **all their households** over the last
ten minutes: the wines whose first bottle they brought into a household then (one arrival per household and wine).

- **Ceiling**: about five per ten minutes; the person's budget share is the real limit on what it can spend. Only
  the first five of those get an automatic profile, whichever households they came into. Five in
  one household, a switch, five in another is still five. A sixth wine in the same window gets none, even if it came
  in minutes later. (Arrivals are read under row-level security: a household the person left is no longer seen. The
  hourly profile limit and the person's money share still count every call.)
- **Unreadable window**: an arrival that cannot be found, or a window with more bottles than can be read at once,
  starts nothing (`unknown`).
- **Calm**: the five start 35 s apart, in the order they came in. Every add computes the same times from the same
  rows.
- **Deadline**: one absolute deadline per request, the route's 300 s from the moment the route was entered (`authed`
  hands it `startedAt`, taken before the origin check and the session lookup), minus 25 s kept to record the usage and
  give the claims back. A wine starts only if its wait plus a whole profile fits before
  that deadline. A whole profile is the research call, the fallback call and a margin. The same deadline is passed to
  the generation, so neither call can start or run past it.

The rest keep the button, and the web's "Write N profiles" offer.

## One starter, not two

The web app asks for a profile by itself after an add (`features/cellar/hooks.ts`), and its Bulk Scan queue does so
for small batches (`features/scan/enrichment.ts`). When an add's answer says `autoProfile: true`, the server is the
one that starts it:

- after a single add, the web asks for nothing for that wine: no profile, and no value either (a value is only looked
  up for a wine that has its profile, also with the switch off; `profileInBackground` in `features/cellar/hooks.ts`);
- in a Bulk Scan, each added wine keeps what its add's answer said (`serverProfiles`, stored with the batch, so also
  after a reload). The queue never pays unasked for a wine the server profiles, also when the server's own attempt
  failed. A wine for which that is not known (a recovered add, a batch stored before this) counts as one the server
  profiles;
- while the server may still be writing it (`SERVER_PROFILE_WAIT_MS`, five minutes from the add's answer, in
  `@cellr/domain`), the "added" card and the wine's page say the analysis is being written instead of offering the
  button, and read the profile again while they are on screen: every few seconds in the first minute, every ten
  seconds after it (`serverProfileWaitMs`). The iPhone wine page does the same for an add made in the app
  (`api/server-profiles.ts`). After that the button is back;
- in a Bulk Scan, such a wine is "being written" for that time: it is not in "Write N profiles", nothing is paid for
  it even when the person asks, and it is checked again for free on the same schedule. After it, what the server did
  not write (past the ceiling, or stopped) can be asked for;
- the person can still tap, or ask for "Write N profiles". With the switch off, the web behaves as before.

The claim (0087) only stops two requests paying for one wine at the same time. It is given back after a call whose
answer could not be kept, and a later request (a tap) may then pay again. So this is **one automatic attempt per
wine**, not a guarantee of one payment.

## Cost

How to work out the cost: one researched call (at most 2 web searches, the profile's output limit plus reasoning
room), priced with `server/ai/pricing.ts` and held up front with `estimateCost`. The fallback without search is much
cheaper. Reusing a profile costs nothing.

The worked figures for the owner's decision are in the pull request, not in this public repository.

## How the per-person limits hold it

These are all live:

- the hourly profile limit counts every automatic call;
- every call needs a hold against the person's daily and monthly share and the platform budget (never fail-open);
- the ceiling of about five per person and ten minutes, and one attempt per wine. The person's share is the real
  limit.
