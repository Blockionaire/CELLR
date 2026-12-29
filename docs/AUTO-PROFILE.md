# Automatic wine profile after an add (A5)

The AI wine profile can be written by itself after a wine is added, instead of only after a tap. It sits behind one
server switch, **`CELLR_AUTO_PROFILE`**. It is off unless the value is exactly `on`, and `CELLR_FEATURES=all` never
turns it on. It stays off until the owner decides.

Code: `apps/web/src/server/insights/auto-profile.ts` (`addThenProfile`, `profileAfterAdd`), `server/cellar/arrivals.ts`,
the `automatic` mode of `insights.generate` and `insights.reuse`, `requireHold` in `server/ai/budget.ts`, and
`app/api/v1/bottles/route.ts`. Tests: `server/insights/auto-profile.test.ts`, `server/privileged/ai-budget.test.ts`.

## What it does

POST `/api/v1/bottles` adds the bottles and answers first. With the switch on, the answer carries
`autoProfile: true`, and `after()` runs `profileAfterAdd`:

1. **Switch off**: nothing is read, nothing runs after the add, and the answer has no `autoProfile`.
2. **Replay**: a retry of the same add (same idempotency key) starts nothing.
3. **Bound to one household**: the household is read from the added bottles themselves. Every later read, claim and
   write is for that household. It stops (`moved`) when that is not, or no longer, the person's active household:
   at the start, after waiting for its turn, and again just before the paid answer is kept.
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
     does not answer within 5 s means no call. A person's own tap keeps its documented fail-open behaviour;
   - it never touches a wine that already has any profile (a tap may still rewrite an older one);
   - it never waits for a claim another request holds. It stops, and that request makes the profile;
   - no paid call may still run at the deadline.
8. **Quiet**: whatever stops it ends with no profile and the existing button. That covers no consent, the hourly
   limit, the budget or the person's share, the AI failing, and our own error. The log line `auto_profile_stopped`
   carries an error code only.

## Calm and bounded

There is no queue table. Every add reads the arrivals **of this person** in this household over the last ten
minutes: the wines whose first bottle they brought in then.

- **Ceiling**: only the first five of those get an automatic profile. A sixth wine in the same window gets none, even
  if it came in minutes later.
- **Unreadable window**: an arrival that cannot be found, or a window with more bottles than can be read at once,
  starts nothing (`unknown`).
- **Calm**: the five start 35 s apart, in the order they came in. Every add computes the same times from the same
  rows.
- **Deadline**: one absolute deadline per request, the route's 300 s from the moment the request came in, minus 25 s
  kept to record the usage and give the claims back. A wine starts only if its wait plus a whole profile fits before
  that deadline. A whole profile is the research call, the fallback call and a margin. The same deadline is passed to
  the generation, so neither call can start or run past it.

The rest keep the button, and the web's "Write N profiles" offer.

## One starter, not two

The web app asks for a profile by itself after an add (`features/cellar/hooks.ts`), and its Bulk Scan queue does so
for small batches (`features/scan/enrichment.ts`). When an add's answer says `autoProfile: true`, the server is the
one that starts it:

- the web skips its own request for that wine;
- for the rest of the page's life, the web's Bulk Scan queue pays for nothing unasked (`lib/server-profiles.ts`);
- the person can still tap. With the switch off, the web behaves exactly as before.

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
- the ceiling of five per person and window, and one attempt per wine.
