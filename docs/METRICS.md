# Metrics, AI costs and the AI budget

Internal reference for what the numbers mean. Counted by `public.platform_metrics()` (service role only) and
derived in `packages/domain/src/metrics.ts`.

## Activity and users

**Activity** is what people did in the database: AI calls (except ones the budget blocked), bottles added and
opened, tastings, joining a household, signing in (`auth.users.last_sign_in_at`), plus the optional
first-party events. Someone with do-not-track is never counted as inactive: their database activity counts
on its own.

| Metric                 | Definition                                                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| Registered             | Accounts (`profiles`).                                                                                         |
| New (7d / 30d)         | Accounts created in the last 7 / 30 days.                                                                      |
| DAU / WAU / MAU        | Distinct people with any activity in the last 1 / 7 / 30 days (rolling, UTC).                                  |
| Onboarded              | Has a display name and belongs to a household (the app's own onboarding rule).                                 |
| Activated              | Onboarded and has added at least one bottle. Rate = activated ÷ registered.                                    |
| 7-day retention        | Cohort: signed up 7–14 days ago. Retained: active again 7–14 days after signing up.                            |
| AI extraction (30d)    | AI label-extraction calls that returned valid structured output ÷ calls that reached the provider (see below). |
| Feature adoption (30d) | Distinct people per feature; also as a share of MAU.                                                           |

**AI extraction success is not scan success.** It counts whether the provider call for a label photo returned
output that passed its schema (`ai_usage.status = 'ok'` vs `error` / `timeout` / `invalid_output`). A valid answer
can still say "this is not a label" or name a wine the person then corrects; whether a scan actually recognised
the right wine is not stored on the server, so it is not measured here. Calls the budget blocked are excluded. A price
look-up that was answered without a completed search that reported a page counts as `invalid_output`: it may have passed
its schema, but it says nothing about the price.

Rates are `null` ("insufficient data") when there is nothing to divide by. First bottle added, account
created and onboarding completed are taken from the database, not from client events.

**Client events** (`analytics_events`, first-party, skipped under Do Not Track / GPC): scans, bottles,
ratings, Sommelier questions, Tonight recommendations (now their own event, never also counted as a
Sommelier question), 3D cellar opened (once per opening) and imports. They add detail; they are never the
only source for a headline number.

**Beta feedback is not a metric.** What testers send from Profile → Share feedback lives in its own table
(`beta_feedback`), never in `analytics_events`, and is never counted or joined into these numbers. It is an
explicit message, readable only in `/admin/feedback` (see `docs/BETA-OPERATIONS.md` §6).

## Wine Intelligence events (WI-06)

Two first-party events and one extra property, counted by `public.admin_wine_intelligence_metrics()` (service role
only) and shown on `/admin/sources`. Like every client event they are not sent at all under Do Not Track / GPC.

| Event                      | Sent                                                               | Properties (every value is a number, a flag or one of the fixed words listed)                                                                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wine_search_session`      | once per search field that made at least one request, when it ends | `surface` add / koopcheck / scan · `outcome` selected / left · `requests` (capped at 50) · `zero_results` · `limited` · `failed` · `slowest` under_250ms … over_1500ms · on a choice: `source` and `rank` 1 / 2_3 / 4_8 / 9_plus                                                          |
| `purchase_check_completed` | once per finished Koopcheck comparison                             | `entry` photo / search / typed · `knowledge` vintage_profile / stable_facts / catalog_only / none / off · `priced` (a flag, never the price). **Not** the advice and **not** the taste fit: both say something about the person, and neither is needed to see whether the feature is used |
| `wine_scan_completed`      | as before                                                          | new: `resolution` exact_candidate / ambiguous / not_found, only when the resolver answered                                                                                                                                                                                                |

`scan_review_completed` (Unified Scan): once per reviewed scan that ended in bottles or a wish. `outcome` found / choose
/ new / unread (what the scan said) · `choice` match / candidate / other_wine / new_wine (how the wine was settled) ·
`action` added / wished · `mode` single / batch (`same` until Scanner 2.0 removed that mode) · `vintage` dated / nv /
none. With `wine_scan_completed` it
gives scan conversion: readings that became bottles. Never the wine, the label text or the photo.

`bottle_photo_invite` (Unified Scan): the scan review's invitation to send bottle photos. `step` shown / accepted /
later / kept / sent / failed / not_needed · `photos` 0–3 · `wine` existing / new · `mode` single / batch. Invite
conversion = sent ÷ shown. Never a photo, a wine or the label's text.

Bulk Scan (Scanner 2.0), counts and words only: `bulk_scan_completed` once per finished batch (`photos`, `wines`,
`bottles`, `skipped`, `failed`) · `bulk_scan_added` per "add all reviewed" (`bottles` added, `failed` adds) ·
`bulk_scan_gated` when Bulk Scan was refused by the plan (`reason` premium_required / unavailable). What a batch cost
in readings is on its server session (`private.scan_sessions`: photos, readings, model calls, cache and text hits),
not in these events. Never a wine, a photo, a place or a price.

**Never in them:** what was typed, a wine's name or id, a source's name, a price, an advice, a person's ratings or
preferences. **They are not anonymous in storage:** like every product event, a row carries the account that sent
it (`analytics_events.user_id`). The admin counts join no person or household.

**The properties are untrusted.** A signed-in person can write any small JSON into their own event rows (through
`/api/v1/events`, or straight into the table). `admin_wine_intelligence_metrics` therefore counts a value under its
own name only when it is one of the fixed words above and as `other` otherwise, and clamps `requests` to 0–50 per
row. One hostile row adds at most 1 to a count; it cannot break the admin page or put its own text on it.
`searchSessionEvent` builds the search event from counters only, and a test asserts the typed text cannot appear.

**What they can and cannot answer.** Counts per field or per comparison, not per request: "search count" is the sum
of `requests`; latency is the slowest answer of a field in four buckets, not a p50 / p95 (the measured percentiles
are in `SEARCH_PERFORMANCE.md` and are from a test machine); "cancelled" requests are not counted. A zero-result
rate is "fields that saw at least one empty answer". Edit-after-confirm rates are not measured.

**Retention.** `analytics_events` has no automatic expiry today (unchanged by this epic). These events add one row
per search field used and one per Koopcheck. Deleting an account deletes its events with it (the existing cascade).

## AI cost (estimate)

- **Unit:** US dollars, stored as micro-USD (`ai_usage.cost_usd_micro`, 1 USD = 1 000 000).
- **How:** the usage the provider reported for the call (all attempts, including a repair) times the
  versioned price list in `apps/web/src/server/ai/pricing.ts` (`pricing_version` on every row).
  - Cached input is priced at the cached rate.
  - Web search adds its per-call fee. For mini models it also adds the fixed search-content tokens; this
    errs high.
  - The model is the one the provider says answered.
- **Unknown stays unknown:** no usage reported (timeout, dropped connection, error answer) or a model without
  a price gives `NULL`, never 0. Rows from before this change keep `NULL`; the legacy `cost_micro` column is
  always 0 and is not used.
- **Confirmed 0:** only a call the budget blocked before anything was sent (`status = 'budget_exhausted'`).
- **Not the bill:** this is an estimate for watching spend per user, household, task, model and day. The
  provider's invoice is the truth.
- **New prices or models:** add a new `PRICING_VERSION` and entry; recorded rows are never repriced.

## Price lookups: how they end

`private.price_lookup_counts` (migration 0090) counts the paid price lookups per UTC day: how they ended (`outcome`), the
first reason there was no value (`reason`), whether the wine has a vintage, and the web calls and pages added up. It names
no wine, page, price, person or household, and nobody but the database's owner reads it. In the SQL Editor (it only reads):

```sql
select outcome, reason, vintage_given, sum(lookups) as lookups,
       round(100.0 * sum(lookups) / sum(sum(lookups)) over (), 1) as percent,
       round(1.0 * sum(searches) / sum(lookups), 1) as web_calls, round(1.0 * sum(sources) / sum(lookups), 1) as pages
from private.price_lookup_counts
where day > (now() at time zone 'utc')::date - 30
group by 1, 2, 3 order by lookups desc;
```

| `outcome`        | Meaning                                                                                                                                                                       |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value`          | A price for this wine and vintage (`reason` is `-`)                                                                                                                           |
| `other_vintages` | None for this vintage, but one for others: shown as an indication, never as a value                                                                                           |
| `none`           | No price that counts                                                                                                                                                          |
| `failed`         | No answer (`reason` is how: `timeout`, `rate_limited`, …) or none that rests on a search (`no_search`: no search completed and reported a page). The person may try again now |

The reason is the check the best page of the answer failed: `no_source` (no page named), `not_opened` (the search
does not report it; an address the model only says it opened is not enough), `other_wine`, `no_price` (none for one bottle
with tax: in bond and per case do not count), `other_size`, `other_vintage`, `vintage_not_stated`, or `price_spread` (the
prices were too far apart). `failed` with `invalid` is an answer that was cut off or came without a completed search. Counting is done after the answer went out and never delays or fails a lookup, so a count can
be missing: these are shares to compare, not the bill.

## Platform AI budget

Optional server environment variables, plain dollars: `AI_BUDGET_DAILY_USD` and `AI_BUDGET_MONTHLY_USD` for everybody
together. For one person, inside those (migration 0092): `AI_BUDGET_PERSON_DAILY_USD`, `AI_BUDGET_PERSON_MONTHLY_USD`
and `AI_BUDGET_PERSON_START_USD`. Unset, empty or invalid means no limit of that kind (no start). Calendar day and month
are counted in UTC.

- Before every AI call, a deliberately high estimate is **held** with `public.ai_budget_hold`. Holds are
  serialised by an advisory lock, so simultaneous calls cannot both take the last room
  (`scripts/db-budget-concurrency.sh` checks this with 20 parallel sessions, and that a call which is settled at the same
  moment is not missed: usage and holds are read in one statement).
- **Spent** = recorded costs since the start of the UTC day / month. A call whose cost is unknown counts with
  its hold. Every call still in flight counts too.
- **Settling a call** (0092): its usage row is written and its hold removed in one step in the database
  (`public.ai_usage_settle`), both or neither, and once per hold: a second try changes nothing. The row gets **the date of
  the hold**. So an amount belongs to one UTC day and month from the moment room is taken for it: a call that runs over
  midnight counts for the day it began in, before and after it is settled, and cannot pass the limits of two days at once.
  A hold of another person or for another task is refused. A paid call whose hold is not there and was not settled before
  (cleared, or removed by hand) is kept apart in `private.ai_settled` and shown on `/admin` ("AI spent outside the limits"): when
  it began is not known, so it counts for no day, and never silently for today.
  If that step fails (or
  the process dies first), the hold is kept and keeps counting as spent for its UTC day and month: spending
  that was never accounted for is not forgotten. A hold counts for its own day and
  month only. Once its month has been over for a day it is cleared, all of that month together, unless it is in a person's name (0092): then it stays until its call's
  usage is recorded or the account is deleted, because it still counts towards their start.
- **Deleted accounts** (0092): an account's usage rows go with it, and what they had cost is added to
  `private.ai_spend_deleted`, one amount per UTC day and task for everybody who left, naming nobody. Only the running
  UTC month is kept; the hourly clean-up deletes a month that is over. The budget and
  "Platform budget" on `/admin` count it. The costs per period, model, task or person on `/admin` are made of usage rows
  and do not: after a deletion they can be lower than the budget's total.
- **One person** (0092): their day and their month, checked before the total, in the same step. The **start** is the first
  amount a person ever uses: until it is used up neither their day nor their month counts, so a whole cellar can be added at
  once, and a call that goes past it counts for the part beyond. It is worked out from all their usage and open holds, of
  whatever month, and not kept anywhere, so it is given once per account. The total always holds. Tasks other than reading a label stop at four fifths of the
  day and the month: the rest is kept for labels, so that scanning is the last thing to stop
  (`server/privileged/ai-budget.ts`). The person reads which of the two is used up and when it works again.
  What is held for one call is deliberately high (above), so a day has to be several times what a price lookup holds.
- Over budget: the call is not made. The feature takes its existing plain, no-AI path (the Sommelier says
  its limit is reached; scans fall back to typing the wine in). Everything else in the cellar keeps working.
- If the budget cannot be checked (no service role, migration not applied, database error), the call goes
  ahead and the error is logged. A broken guard does not switch AI off for everyone. **This is on purpose, for the five
  tasks there are now** (reading a label, the purchase check, wine profiles, prices, the Sommelier; `BUDGET_MODES` in
  `server/ai/budget.ts`; a new task is refused instead). While the check is broken none of the limits here holds, only the
  number of calls per person per hour. **So OpenAI's own limit stays necessary.**

### A household's price look-ups

`AI_PRICES_HOUSEHOLD_MONTHLY_USD` (plain dollars, optional) bounds what price look-ups may cost per calendar month
(UTC), for a household whoever of it asked, and for a person in whichever household they asked. Unset, empty, 0 or
invalid: looking up the prices of many wines at once is not offered (`GET /cellar/prices` says `offered: false`), and a
look-up on a wine's own page is bounded as before. Not offered either while migration 0090 is not applied, which keeps for
the household what was just looked up without a price.

- Before a look-up, the month's recorded `wine_valuation` rows of `ai_usage` are added up (a row without a known cost
  counts with its hold) with the high estimate of one more look-up (`server/privileged/price-month.ts`).
- When that cannot be read, a round stops and a look-up on a wine's own page goes ahead.
- It counts recorded look-ups, so requests at the same moment do not see each other. The clients ask one at a time;
  the hourly allowance per person and the platform budget above hold in every case.
- The amount is never sent to a client: a screen only says that the month's look-ups are used up, and until when.
- **With the amounts per person of 0092 both hold**, each on its own: first the household's month, before anything is held;
  then the look-up takes its room in the name of the person who asks, in their share and in the total, and settles that
  same hold. When a person's own day or month is used up a round stops and says until when. Nothing was sent then, so the wine
  is not left alone for it.
- A look-up that was paid for and has no usage row (it could not be written, or its hold was not there) is counted for the
  household's month by the server process that made it, for as long as that lives. A deleted account takes its rows along, so
  that household's month is lower by them; the platform's total is not.

**Planned, not built: one bound instead of two.** Migration 0092 gives every person a daily, a monthly and a
one-time starting amount for all AI calls. Once it has been live for a while, that can take the place of this bound:

- `AI_PRICES_HOUSEHOLD_MONTHLY_USD` and `server/privileged/price-month.ts` go. The button is offered where a daily or a
  monthly amount per person is set.
- Every look-up already takes its room in the platform budget first. 0092 checks the person's amounts in that same step,
  under a lock, so requests at the same moment do see each other (R-INS-1 in the register is then solved).
- The starting amount is for a whole cellar added at once: until it is used up, the day and the month do not count.
- A round does not go ahead when the amounts cannot be read. A look-up on a wine's own page still does.
- To decide then: whether the starting amount leaves room for the prices after the labels and the profiles; the hourly
  allowance, which spreads a large cellar over several hours; people who used more than the starting amount before it
  existed; and that the bound is then per person, no longer per household.

**Limitations of the platform budget.**

- This is an application-level guard, not a provider spending cap. Set a hard limit in the OpenAI
  dashboard as well.
- Estimates can be wrong in either direction for a single call.
- Usage from outside this app is not seen.
- An unreleased hold counts its (deliberately high) estimate, not the real cost, so after failed writes the
  budget errs on the careful side until the day / month rolls over. A person's start stays lower by that estimate for good.
  Such a call was cut off, or its usage could not be written after two tries (`ai_usage_not_recorded` in the server's log):
  what it really cost is not known here. `/admin` shows how many holds in somebody's name are more than a day old ("AI calls
  never settled"). A few do no harm; a number that grows is a fault to look for. What to do with one: `docs/MIGRATIONS.md`,
  "Release 0092". (Only a call of the server from before 0092 can leave its usage **and** its hold.)
- A usage report missing its input or output token count is treated as unknown (NULL cost, counted with its
  hold), never as zero. A missing cached-token count only means nothing is priced as cached (errs high).
- Per-user rate limits are unchanged and still apply first.

## Admin dashboard (`/admin`)

Read-only, for allowlisted admins (`CELLR_ADMIN_USER_IDS`). It shows the figures above from
`platform_metrics()`, plus `admin_*` functions (20261026000018_admin_dashboard.sql, service role only):

- **Users**: a paginated directory (25 per page, newest first) with signup date, last known activity (latest
  database action, first-party event or sign-in), onboarding/activation, households and bottles added. A user page
  shows counts only: no notes, messages, AI conversations, emails or tokens.
- **Product analytics**: per UTC day for 7, 30 or 90 days: sign-ups, active people (same activity as DAU), scans
  and AI extraction outcomes, Sommelier, wine profiles, valuations (all from `ai_usage`, calls blocked by the
  budget excluded), Tonight and 3D cellar (first-party events: a lower bound under Do Not Track / GPC), and
  bottles added. Engagement figures count uses, not people; adoption counts people.
- **AI & costs**: estimated spend (sum of `cost_usd_micro`) today, last 7 days, this month and per day; calls
  with unknown cost (`cost_usd_micro` NULL) shown apart with the amount the budget held for them; outcomes (rates
  over calls that reached the provider), tokens, web searches and their per-call fees ($10 / 1 000; search
  content tokens are inside input tokens and cannot be separated), average latency of successful calls; by task
  and by model. The legacy `cost_micro` is never read.
- **Recognition cache** (on the AI & costs page, 20261029000021_recognition_cache.sql): scans answered from an
  earlier confirmed identical photo (hits = vision calls avoided), scans that were not (misses), and the hit rate
  over scans that looked. Counted per scan photo in `bottle_images.cache_result`, never in `ai_usage` (a hit is
  not an AI call), and with no fingerprint, photo or person in the figures.
- **Shared wine profiles** (AI & costs page, 20261030000022_shared_wine_profiles.sql): profiles reused from the
  shared cache (hits = paid `wine_insight` research calls avoided), catalogue wines researched after looking
  (misses), the hit rate over those, the actual `wine_insight` calls, the number of shared profiles and those older
  than 12 months (for review only). Counted per household profile in `vintage_insights.cache_result`, never in
  `ai_usage`; the figures name no household.
- **Wine catalogue** (AI & costs page, 20261031000023_catalog_activation.sql): canonical producers, wines,
  aliases and vintages; bottles added in the window on catalogue wines vs the households' own wines (the share is
  the practical "found in the catalogue" rate: scans and typed wines both end in a bottle); own wines created.
  Counts only, nothing per person.
- **Sign-up and spending** (overview, 20270111000092_open_signup_guards.sql): accounts made in the last hour, the last 24
  hours and the seven days before those (every new `auth.users` row, also one that never finished, on the web and in the
  app); accounts older than 7 days that were never confirmed and never signed in; sign-in codes asked for and requests
  refused on CELLR's own server (whole UTC hours; codes the iPhone app asks for go to Supabase directly and are **not**
  in it); the most codes asked for in one hour of the last day for one address, never which (only as a warning); the
  most one person used of the AI this UTC day, never who; what accounts that are gone by now had used of it this UTC month;
  how many holds in somebody's name are more than a day old; and whether sign-in codes are counted at all.
  The warnings above it compare these with the thresholds in
  `packages/domain/src/admin.ts` (`WATCH`). They are shown on the page, not sent.
- **Platform budget**: recorded usage (cost, or hold when unknown) plus outstanding holds, against
  `AI_BUDGET_DAILY_USD` / `AI_BUDGET_MONTHLY_USD`. A hold is deleted when its usage is recorded, so nothing is
  counted twice (apart from the instant between the two writes). It is an application guard, not a provider cap.
